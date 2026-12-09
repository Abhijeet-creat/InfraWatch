
import os
import logging
from collections import defaultdict, deque
from threading import Lock
from time import monotonic
from math import ceil

from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, Body, HTTPException, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from monitor import get_system_info
from database import (
    get_db_connection,
    save_process_metrics,
    save_network_metrics
)
from email_service import send_alert_email
from auth import (
    authenticate_admin,
    create_access_token,
    ACCESS_TOKEN_EXPIRE_MINUTES,
    get_current_admin,
    verify_agent_api_key
)


logger = logging.getLogger("infrawatch")

app = FastAPI(title="InfraWatch API")


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://10.14.66.114:5173",
        "http://10.14.66.114:5173"
    ],
    allow_credentials=True,
    allow_methods=[
        "GET",
        "POST",
        "PUT",
        "OPTIONS"
    ],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "X-Agent-Key"
    ],
    max_age=600
)


# ============================================================
# SECURITY HEADERS MIDDLEWARE
# ============================================================

@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)

    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=()"
    )

    return response


# ============================================================
# CONFIGURATION
# ============================================================

SUSTAINED_DURATION_SECONDS = 120
RECOVERY_HYSTERESIS = 3
MONITORING_GAP_SECONDS = 30


# ============================================================
# LOGIN RATE LIMITING
# ============================================================

LOGIN_RATE_LIMIT = 5
LOGIN_RATE_WINDOW_SECONDS = 15 * 60

_login_attempts = defaultdict(deque)
_login_attempts_lock = Lock()


def enforce_login_rate_limit(client_ip):
    now = monotonic()

    with _login_attempts_lock:
        attempts = _login_attempts[client_ip]

        while attempts and now - attempts[0] >= LOGIN_RATE_WINDOW_SECONDS:
            attempts.popleft()

        if len(attempts) >= LOGIN_RATE_LIMIT:
            retry_after = max(
                1,
                ceil(LOGIN_RATE_WINDOW_SECONDS - (now - attempts[0]))
            )

            raise HTTPException(
                status_code=429,
                detail="Too many failed login attempts. Please try again later.",
                headers={"Retry-After": str(retry_after)}
            )


def record_failed_login(client_ip):
    now = monotonic()

    with _login_attempts_lock:
        attempts = _login_attempts[client_ip]

        while attempts and now - attempts[0] >= LOGIN_RATE_WINDOW_SECONDS:
            attempts.popleft()

        attempts.append(now)


def clear_login_attempts(client_ip):
    with _login_attempts_lock:
        _login_attempts.pop(client_ip, None)



# ============================================================
# VALIDATION MODELS
# ============================================================

class HostMetrics(BaseModel):
    hostname: str
    operating_system: str
    cpu_usage: float = Field(ge=0, le=100)
    memory_usage: float = Field(ge=0, le=100)
    total_memory_gb: float = Field(gt=0)
    disk_usage: float = Field(ge=0, le=100)
    total_disk_gb: float = Field(gt=0)


class ProcessRecord(BaseModel):
    pid: int = Field(gt=0)
    name: str
    cpu_usage: float = Field(ge=0)
    memory_usage: float = Field(ge=0, le=100)
    status: str


class ProcessMetricsRequest(BaseModel):
    hostname: str
    processes: list[ProcessRecord]


class NetworkMetricsRequest(BaseModel):
    hostname: str
    bytes_sent: int = Field(ge=0)
    bytes_received: int = Field(ge=0)
    packets_sent: int = Field(ge=0)
    packets_received: int = Field(ge=0)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


# ============================================================
# SUSTAINED ALERT HELPER FUNCTIONS
# ============================================================

def update_threshold_timer(
    cursor,
    hostname,
    operating_system,
    metric_name,
    severity,
    metric_value,
    threshold,
    now
):
    """
    Maintains a persistent timer for a threshold breach.

    A timer starts when a metric reaches its threshold.
    It resets if the metric drops below the threshold.
    It also resets after a monitoring gap greater than
    MONITORING_GAP_SECONDS.
    """

    if metric_value < threshold:

        cursor.execute("""
            DELETE FROM alert_threshold_state
            WHERE hostname = %s
              AND operating_system = %s
              AND metric_name = %s
              AND severity = %s
        """, (
            hostname,
            operating_system,
            metric_name,
            severity
        ))

        return None

    cursor.execute("""
        INSERT INTO alert_threshold_state (
            hostname,
            operating_system,
            metric_name,
            severity,
            breach_started_at,
            last_checked_at,
            last_metric_value,
            updated_at
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)

        ON CONFLICT (
            hostname,
            operating_system,
            metric_name,
            severity
        )
        DO UPDATE SET

            breach_started_at = CASE
                WHEN EXCLUDED.last_checked_at
                     - alert_threshold_state.last_checked_at
                     > INTERVAL '30 seconds'
                THEN EXCLUDED.breach_started_at

                ELSE alert_threshold_state.breach_started_at
            END,

            last_checked_at = EXCLUDED.last_checked_at,
            last_metric_value = EXCLUDED.last_metric_value,
            updated_at = EXCLUDED.updated_at

        RETURNING breach_started_at
    """, (
        hostname,
        operating_system,
        metric_name,
        severity,
        now,
        now,
        metric_value,
        now
    ))

    result = cursor.fetchone()

    return result[0]


def process_sustained_alerts(
    cursor,
    hostname,
    operating_system,
    metrics,
    settings
):
    """
    Processes sustained Warning and Critical alerts.

    This function is shared by Windows and Docker monitoring.
    """

    now = datetime.now(timezone.utc)

    generated_alerts = []
    updated_alerts = []
    recovered_alerts = []
    email_notifications = []

    email_enabled = settings[6]

    for name, value, warning_limit, critical_limit in metrics:

        # ----------------------------------------------------
        # Prevent concurrent duplicate alert creation
        # ----------------------------------------------------

        cursor.execute("""
            SELECT pg_advisory_xact_lock(
                hashtext(%s),
                hashtext(%s)
            )
        """, (
            hostname,
            f"{operating_system}:{name}"
        ))

        # ----------------------------------------------------
        # Update independent Warning and Critical timers
        # ----------------------------------------------------

        warning_started_at = update_threshold_timer(
            cursor,
            hostname,
            operating_system,
            name,
            "Warning",
            value,
            warning_limit,
            now
        )

        critical_started_at = update_threshold_timer(
            cursor,
            hostname,
            operating_system,
            name,
            "Critical",
            value,
            critical_limit,
            now
        )

        warning_mature = (
            warning_started_at is not None
            and (
                now - warning_started_at
            ).total_seconds() >= SUSTAINED_DURATION_SECONDS
        )

        critical_mature = (
            critical_started_at is not None
            and (
                now - critical_started_at
            ).total_seconds() >= SUSTAINED_DURATION_SECONDS
        )

        # ----------------------------------------------------
        # Find existing active alert
        # ----------------------------------------------------

        cursor.execute("""
            SELECT id, severity
            FROM system_alerts
            WHERE hostname = %s
              AND metric_name = %s
              AND status = 'Active'
            ORDER BY created_at DESC, id DESC
            LIMIT 1
            FOR UPDATE
        """, (hostname, name))

        existing_alert = cursor.fetchone()

        # ----------------------------------------------------
        # Recovery with hysteresis
        # ----------------------------------------------------

        recovery_limit = warning_limit - RECOVERY_HYSTERESIS

        if value < recovery_limit:

            cursor.execute("""
                UPDATE system_alerts
                SET status = 'Recovered'
                WHERE hostname = %s
                  AND metric_name = %s
                  AND status = 'Active'
                RETURNING id
            """, (hostname, name))

            for row in cursor.fetchall():

                recovered_alerts.append({
                    "id": row[0],
                    "metric_name": name,
                    "status": "Recovered"
                })

            # Clear Warning and Critical timers
            cursor.execute("""
                DELETE FROM alert_threshold_state
                WHERE hostname = %s
                  AND operating_system = %s
                  AND metric_name = %s
            """, (
                hostname,
                operating_system,
                name
            ))

            continue

        # ----------------------------------------------------
        # Determine matured severity
        # ----------------------------------------------------

        if critical_mature:
            new_severity = "Critical"

        elif warning_mature:
            new_severity = "Warning"

        else:
            new_severity = None

        message = f"{name} usage has reached {value}%"

        # ----------------------------------------------------
        # Threshold not sustained yet
        # ----------------------------------------------------

        if new_severity is None:

            # Preserve an existing alert during the
            # hysteresis/recovery period.
            if existing_alert:

                alert_id = existing_alert[0]

                cursor.execute("""
                    UPDATE system_alerts
                    SET metric_value = %s,
                        message = %s
                    WHERE id = %s
                """, (
                    value,
                    message,
                    alert_id
                ))

            continue

        # ----------------------------------------------------
        # Update an existing alert
        # ----------------------------------------------------

        if existing_alert:

            alert_id = existing_alert[0]
            previous_severity = existing_alert[1]

            # Never downgrade an active Critical alert
            # to Warning. It remains Critical until recovery.
            if (
                previous_severity == "Critical"
                and new_severity == "Warning"
            ):
                new_severity = "Critical"

            cursor.execute("""
                UPDATE system_alerts
                SET severity = %s,
                    metric_value = %s,
                    message = %s
                WHERE id = %s
            """, (
                new_severity,
                value,
                message,
                alert_id
            ))

            updated_alerts.append({
                "id": alert_id,
                "metric_name": name,
                "metric_value": value,
                "severity": new_severity,
                "status": "Active"
            })

            # Email only on escalation to Critical
            if (
                email_enabled
                and new_severity == "Critical"
                and previous_severity != "Critical"
            ):

                email_notifications.append({
                    "metric_name": name,
                    "metric_value": value,
                    "severity": "Critical",
                    "message": message
                })

        # ----------------------------------------------------
        # Create a new alert
        # ----------------------------------------------------

        else:

            cursor.execute("""
                INSERT INTO system_alerts (
                    hostname,
                    metric_name,
                    metric_value,
                    severity,
                    message,
                    status
                )
                VALUES (%s, %s, %s, %s, %s, 'Active')
                RETURNING id
            """, (
                hostname,
                name,
                value,
                new_severity,
                message
            ))

            alert_id = cursor.fetchone()[0]

            generated_alerts.append({
                "id": alert_id,
                "metric_name": name,
                "metric_value": value,
                "severity": new_severity,
                "message": message,
                "status": "Active"
            })

            if email_enabled and new_severity == "Critical":

                email_notifications.append({
                    "metric_name": name,
                    "metric_value": value,
                    "severity": "Critical",
                    "message": message
                })

    return {
        "alerts_generated": generated_alerts,
        "alerts_updated": updated_alerts,
        "alerts_recovered": recovered_alerts,
        "email_notifications": email_notifications
    }


def send_and_log_alert_emails(
    cursor,
    connection,
    hostname,
    notifications
):
    """
    Sends queued emails and records their results.
    """

    email_results = []

    for alert in notifications:

        email_sent = send_alert_email(
            alert["metric_name"],
            alert["metric_value"],
            alert["severity"],
            alert["message"]
        )

        recipient = os.getenv("ALERT_RECEIVER")

        cursor.execute("""
            INSERT INTO email_notifications (
                hostname,
                metric_name,
                metric_value,
                severity,
                recipient,
                status,
                error_message
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            hostname,
            alert["metric_name"],
            alert["metric_value"],
            alert["severity"],
            recipient,
            "Sent" if email_sent else "Failed",
            None if email_sent
            else "Email sending failed. Check backend terminal."
        ))

        email_results.append({
            "metric_name": alert["metric_name"],
            "severity": alert["severity"],
            "email_sent": email_sent
        })

    connection.commit()

    return email_results


def get_alert_settings(cursor):

    cursor.execute("""
        SELECT
            cpu_warning,
            cpu_critical,
            memory_warning,
            memory_critical,
            disk_warning,
            disk_critical,
            email_enabled
        FROM alert_settings
        WHERE id = 1
    """)

    settings = cursor.fetchone()

    if not settings:
        raise HTTPException(
            status_code=404,
            detail="Alert settings not found"
        )

    return settings


# ============================================================
# HOME
# ============================================================

@app.get("/")
def home():

    return {
        "message": "Welcome to InfraWatch API",
        "status": "Running"
    }


# ============================================================
# ADMIN LOGIN
# ============================================================

@app.post("/auth/login")
def admin_login(credentials: LoginRequest, request: Request):

    client_ip = request.client.host if request.client else "unknown"
    enforce_login_rate_limit(client_ip)

    if not authenticate_admin(
        credentials.username,
        credentials.password
    ):
        record_failed_login(client_ip)

        raise HTTPException(
            status_code=401,
            detail="Invalid username or password."
        )

    clear_login_attempts(client_ip)
    access_token = create_access_token(credentials.username)

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60
    }


# ============================================================
# SYSTEM INFORMATION
# ============================================================

@app.get("/system-info", dependencies=[Depends(get_current_admin)])
def system_info():

    return get_system_info()


# ============================================================
# SAVE DOCKER METRICS
# ============================================================

@app.post("/save-metrics", dependencies=[Depends(get_current_admin)])
def save_metrics():

    data = get_system_info()

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            INSERT INTO system_metrics (
                hostname,
                operating_system,
                cpu_usage,
                memory_usage,
                total_memory_gb,
                disk_usage,
                total_disk_gb
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            data["hostname"],
            data["operating_system"],
            data["cpu_usage"],
            data["memory_usage"],
            data["total_memory_gb"],
            data["disk_usage"],
            data["total_disk_gb"]
        ))

        connection.commit()

        return {
            "message": "System metrics saved successfully",
            "data": data
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# SAVE WINDOWS HOST METRICS
# ============================================================

@app.post("/save-host-metrics", dependencies=[Depends(verify_agent_api_key)])
def save_host_metrics(data: HostMetrics):

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            INSERT INTO system_metrics (
                hostname,
                operating_system,
                cpu_usage,
                memory_usage,
                total_memory_gb,
                disk_usage,
                total_disk_gb
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            data.hostname,
            data.operating_system,
            data.cpu_usage,
            data.memory_usage,
            data.total_memory_gb,
            data.disk_usage,
            data.total_disk_gb
        ))

        connection.commit()

        return {
            "message": "Windows host metrics saved successfully",
            "data": data.model_dump()
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# SAVE PROCESS METRICS
# ============================================================

@app.post("/save-process-metrics", dependencies=[Depends(verify_agent_api_key)])
def save_process_metrics_endpoint(data: ProcessMetricsRequest):

    try:

        processes = [
            process.model_dump()
            for process in data.processes
        ]

        save_process_metrics(
            data.hostname,
            processes
        )

        return {
            "message": "Process metrics saved successfully",
            "hostname": data.hostname,
            "processes_saved": len(processes)
        }

    except Exception:
        logger.exception("Failed to save process metrics")

        raise HTTPException(
            status_code=500,
            detail="Unable to save process metrics."
        ) from None


# ============================================================
# SAVE NETWORK METRICS
# ============================================================

@app.post("/save-network-metrics", dependencies=[Depends(verify_agent_api_key)])
def save_network_metrics_endpoint(data: NetworkMetricsRequest):

    try:

        network = {
            "bytes_sent": data.bytes_sent,
            "bytes_received": data.bytes_received,
            "packets_sent": data.packets_sent,
            "packets_received": data.packets_received
        }

        save_network_metrics(
            data.hostname,
            network
        )

        return {
            "message": "Network metrics saved successfully",
            "hostname": data.hostname
        }

    except Exception:
        logger.exception("Failed to save network metrics")

        raise HTTPException(
            status_code=500,
            detail="Unable to save network metrics."
        ) from None


# ============================================================
# GET LATEST WINDOWS HOST METRICS
# ============================================================

@app.get("/host-system-info", dependencies=[Depends(get_current_admin)])
def host_system_info():

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            SELECT
                hostname,
                operating_system,
                cpu_usage,
                memory_usage,
                total_memory_gb,
                disk_usage,
                total_disk_gb,
                recorded_at
            FROM system_metrics
            WHERE operating_system = 'Windows'
            ORDER BY recorded_at DESC
            LIMIT 1
        """)

        record = cursor.fetchone()

        if record is None:
            return {"message": "No Windows metrics found"}

        return {
            "hostname": record[0],
            "operating_system": record[1],
            "cpu_usage": record[2],
            "memory_usage": record[3],
            "total_memory_gb": record[4],
            "disk_usage": record[5],
            "total_disk_gb": record[6],
            "recorded_at": record[7]
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# METRICS HISTORY
# ============================================================

@app.get("/metrics-history", dependencies=[Depends(get_current_admin)])
def metrics_history(page: int = 1, limit: int = 30):

    if page < 1:
        raise HTTPException(
            status_code=400,
            detail="Page must be greater than 0"
        )

    if limit < 1 or limit > 100:
        raise HTTPException(
            status_code=400,
            detail="Limit must be between 1 and 100"
        )

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        offset = (page - 1) * limit

        cursor.execute("""
            SELECT *
            FROM system_metrics
            ORDER BY recorded_at DESC
            LIMIT %s OFFSET %s
        """, (limit, offset))

        records = cursor.fetchall()

        cursor.execute("""
            SELECT COUNT(*)
            FROM system_metrics
        """)

        total_records = cursor.fetchone()[0]

        return {
            "records": [
                {
                    "id": row[0],
                    "hostname": row[1],
                    "operating_system": row[2],
                    "cpu_usage": row[3],
                    "memory_usage": row[4],
                    "total_memory_gb": row[5],
                    "disk_usage": row[6],
                    "total_disk_gb": row[7],
                    "recorded_at": row[8]
                }
                for row in records
            ],
            "page": page,
            "limit": limit,
            "total_records": total_records,
            "total_pages": (total_records + limit - 1) // limit
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# SOURCE METRICS HISTORY
# ============================================================

@app.get("/source-metrics-history", dependencies=[Depends(get_current_admin)])
def source_metrics_history(
    source: str = "container",
    page: int = 1,
    limit: int = 30,
    time_range: str = "all"
):

    if source not in ["host", "container"]:
        raise HTTPException(
            status_code=400,
            detail="Source must be host or container"
        )

    if page < 1 or limit < 1 or limit > 100:
        raise HTTPException(
            status_code=400,
            detail="Page and limit must be valid positive numbers; limit max is 100"
        )

    allowed_ranges = ["1h", "6h", "24h", "7d", "all"]

    if time_range not in allowed_ranges:
        raise HTTPException(
            status_code=400,
            detail="Time range must be 1h, 6h, 24h, 7d, or all"
        )

    operating_system = "Windows" if source == "host" else "Linux"
    offset = (page - 1) * limit

    time_condition = ""
    query_params = [operating_system]

    if time_range != "all":

        range_durations = {
            "1h": timedelta(hours=1),
            "6h": timedelta(hours=6),
            "24h": timedelta(hours=24),
            "7d": timedelta(days=7)
        }

        start_time = (
            datetime.now(timezone.utc)
            - range_durations[time_range]
        )

        time_condition = " AND recorded_at >= %s"
        query_params.append(start_time)

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute(
            f"""
            SELECT COUNT(*)
            FROM system_metrics
            WHERE operating_system = %s
            {time_condition}
            """,
            tuple(query_params)
        )

        total_records = cursor.fetchone()[0]

        cursor.execute(
            f"""
            SELECT
                id,
                hostname,
                operating_system,
                cpu_usage,
                memory_usage,
                total_memory_gb,
                disk_usage,
                total_disk_gb,
                recorded_at
            FROM system_metrics
            WHERE operating_system = %s
            {time_condition}
            ORDER BY recorded_at DESC
            LIMIT %s OFFSET %s
            """,
            tuple(query_params + [limit, offset])
        )

        records = cursor.fetchall()

        formatted_records = [
            {
                "id": row[0],
                "hostname": row[1],
                "operating_system": row[2],
                "cpu_usage": row[3],
                "memory_usage": row[4],
                "total_memory_gb": row[5],
                "disk_usage": row[6],
                "total_disk_gb": row[7],
                "recorded_at": row[8]
            }
            for row in records
        ]

        return {
            "records": formatted_records,
            "page": page,
            "limit": limit,
            "time_range": time_range,
            "total_records": total_records,
            "total_pages": (total_records + limit - 1) // limit
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# PERFORMANCE ANALYTICS
# ============================================================

@app.get("/performance-analytics", dependencies=[Depends(get_current_admin)])
def performance_analytics(
    source: str = "host",
    time_range: str = "24h"
):

    if source not in ["host", "container"]:
        raise HTTPException(
            status_code=400,
            detail="Source must be host or container"
        )

    allowed_ranges = ["1h", "6h", "24h", "7d", "all"]

    if time_range not in allowed_ranges:
        raise HTTPException(
            status_code=400,
            detail="Time range must be 1h, 6h, 24h, 7d, or all"
        )

    operating_system = "Windows" if source == "host" else "Linux"

    time_condition = ""
    query_params = [operating_system]

    if time_range != "all":

        range_durations = {
            "1h": timedelta(hours=1),
            "6h": timedelta(hours=6),
            "24h": timedelta(hours=24),
            "7d": timedelta(days=7)
        }

        start_time = (
            datetime.now(timezone.utc)
            - range_durations[time_range]
        )

        time_condition = " AND recorded_at >= %s"
        query_params.append(start_time)

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute(
            f"""
            SELECT
                COUNT(*),
                AVG(cpu_usage),
                MAX(cpu_usage),
                MIN(cpu_usage),
                AVG(memory_usage),
                MAX(memory_usage),
                MIN(memory_usage),
                AVG(disk_usage),
                MAX(disk_usage),
                MIN(disk_usage)
            FROM system_metrics
            WHERE operating_system = %s
            {time_condition}
            """,
            tuple(query_params)
        )

        result = cursor.fetchone()

        def format_value(value):
            return (
                round(float(value), 2)
                if value is not None
                else None
            )

        return {
            "source": source,
            "time_range": time_range,
            "sample_count": result[0],
            "cpu": {
                "average": format_value(result[1]),
                "maximum": format_value(result[2]),
                "minimum": format_value(result[3])
            },
            "memory": {
                "average": format_value(result[4]),
                "maximum": format_value(result[5]),
                "minimum": format_value(result[6])
            },
            "disk": {
                "average": format_value(result[7]),
                "maximum": format_value(result[8]),
                "minimum": format_value(result[9])
            }
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# METRICS COUNT
# ============================================================

@app.get("/metrics-count", dependencies=[Depends(get_current_admin)])
def metrics_count():

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            SELECT COUNT(*)
            FROM system_metrics
        """)

        total = cursor.fetchone()[0]

        return {
            "total_metrics": total
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# GET ALERTS
# ============================================================

@app.get("/alerts", dependencies=[Depends(get_current_admin)])
def get_alerts(
    source: str = "container",
    page: int = 1,
    limit: int = 30
):

    if source not in ["host", "container"]:
        raise HTTPException(
            status_code=400,
            detail="Source must be host or container"
        )

    if page < 1:
        raise HTTPException(
            status_code=400,
            detail="Page must be greater than 0"
        )

    if limit < 1 or limit > 100:
        raise HTTPException(
            status_code=400,
            detail="Limit must be between 1 and 100"
        )

    operating_system = "Windows" if source == "host" else "Linux"
    offset = (page - 1) * limit

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            SELECT COUNT(*)
            FROM system_alerts a
            WHERE EXISTS (
                SELECT 1
                FROM system_metrics m
                WHERE m.hostname = a.hostname
                  AND m.operating_system = %s
            )
        """, (operating_system,))

        total_records = cursor.fetchone()[0]

        cursor.execute("""
            SELECT
                a.id,
                a.hostname,
                a.metric_name,
                a.metric_value,
                a.severity,
                a.message,
                a.created_at,
                a.status,
                a.acknowledged,
                a.acknowledged_at,
                a.acknowledged_by
            FROM system_alerts a
            WHERE EXISTS (
                SELECT 1
                FROM system_metrics m
                WHERE m.hostname = a.hostname
                  AND m.operating_system = %s
            )
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT %s OFFSET %s
        """, (operating_system, limit, offset))

        records = cursor.fetchall()

        return {
            "records": [
                {
                    "id": row[0],
                    "hostname": row[1],
                    "metric_name": row[2],
                    "metric_value": row[3],
                    "severity": row[4],
                    "message": row[5],
                    "created_at": row[6],
                    "status": row[7],
                    "acknowledged": row[8],
                    "acknowledged_at": row[9],
                    "acknowledged_by": row[10]
                }
                for row in records
            ],
            "page": page,
            "limit": limit,
            "total_records": total_records,
            "total_pages": (total_records + limit - 1) // limit
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# ALERT SUMMARY
# ============================================================

@app.get("/alerts/summary", dependencies=[Depends(get_current_admin)])
def get_alert_summary(source: str = "container"):

    if source not in ["host", "container"]:
        raise HTTPException(
            status_code=400,
            detail="Source must be host or container"
        )

    operating_system = "Windows" if source == "host" else "Linux"

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            SELECT
                COUNT(*) AS total_alerts,

                COUNT(*) FILTER (
                    WHERE a.status = 'Active'
                ) AS active_alerts,

                COUNT(*) FILTER (
                    WHERE a.status = 'Recovered'
                ) AS recovered_alerts,

                COUNT(*) FILTER (
                    WHERE a.acknowledged = TRUE
                ) AS acknowledged_alerts,

                COUNT(*) FILTER (
                    WHERE a.acknowledged = FALSE
                ) AS unacknowledged_alerts,

                COUNT(*) FILTER (
                    WHERE a.status = 'Active'
                    AND a.acknowledged = TRUE
                ) AS acknowledged_active_alerts,

                COUNT(*) FILTER (
                    WHERE a.status = 'Active'
                    AND a.acknowledged = FALSE
                ) AS unacknowledged_active_alerts,

                COUNT(*) FILTER (
                    WHERE a.status = 'Active'
                    AND a.severity = 'Critical'
                    AND a.acknowledged = FALSE
                ) AS unacknowledged_critical_alerts

            FROM system_alerts a

            WHERE EXISTS (
                SELECT 1
                FROM system_metrics m
                WHERE m.hostname = a.hostname
                  AND m.operating_system = %s
            )
        """, (operating_system,))

        result = cursor.fetchone()

        return {
            "source": source,
            "total_alerts": result[0],
            "active_alerts": result[1],
            "recovered_alerts": result[2],
            "acknowledged_alerts": result[3],
            "unacknowledged_alerts": result[4],
            "acknowledged_active_alerts": result[5],
            "unacknowledged_active_alerts": result[6],
            "unacknowledged_critical_alerts": result[7]
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# ACKNOWLEDGE ALERT
# ============================================================

@app.put("/alerts/{alert_id}/acknowledge", dependencies=[Depends(get_current_admin)])
def acknowledge_alert(alert_id: int):

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            UPDATE system_alerts
            SET acknowledged = TRUE,
                acknowledged_at = CURRENT_TIMESTAMP,
                acknowledged_by = 'Admin'
            WHERE id = %s
              AND acknowledged = FALSE
            RETURNING
                id,
                hostname,
                metric_name,
                status,
                acknowledged,
                acknowledged_at,
                acknowledged_by
        """, (alert_id,))

        alert = cursor.fetchone()

        if not alert:

            cursor.execute("""
                SELECT id, acknowledged
                FROM system_alerts
                WHERE id = %s
            """, (alert_id,))

            existing = cursor.fetchone()

            if not existing:
                raise HTTPException(
                    status_code=404,
                    detail="Alert not found"
                )

            raise HTTPException(
                status_code=400,
                detail="Alert is already acknowledged"
            )

        connection.commit()

        return {
            "message": "Alert acknowledged successfully",
            "alert": {
                "id": alert[0],
                "hostname": alert[1],
                "metric_name": alert[2],
                "status": alert[3],
                "acknowledged": alert[4],
                "acknowledged_at": alert[5],
                "acknowledged_by": alert[6]
            }
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# CHECK DOCKER ALERTS - SUSTAINED DETECTION
# ============================================================

@app.post("/check-alerts", dependencies=[Depends(get_current_admin)])
def check_alerts():

    data = get_system_info()

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        settings = get_alert_settings(cursor)

        metrics = [
            ("CPU", data["cpu_usage"], settings[0], settings[1]),
            ("Memory", data["memory_usage"], settings[2], settings[3]),
            ("Disk", data["disk_usage"], settings[4], settings[5])
        ]

        result = process_sustained_alerts(
            cursor,
            data["hostname"],
            data["operating_system"],
            metrics,
            settings
        )

        # Commit alert changes before sending emails
        connection.commit()

        email_results = send_and_log_alert_emails(
            cursor,
            connection,
            data["hostname"],
            result["email_notifications"]
        )

        return {
            "message": "Sustained alert check completed",
            "hostname": data["hostname"],
            "monitoring_interval_seconds": 10,
            "required_duration_seconds": SUSTAINED_DURATION_SECONDS,
            "alerts_generated": result["alerts_generated"],
            "alerts_updated": result["alerts_updated"],
            "alerts_recovered": result["alerts_recovered"],
            "email_enabled": settings[6],
            "email_notifications": email_results
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# CHECK WINDOWS HOST ALERTS - SUSTAINED DETECTION
# ============================================================

@app.post("/check-host-alerts", dependencies=[Depends(verify_agent_api_key)])
def check_host_alerts():

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        # Get latest Windows metrics
        cursor.execute("""
            SELECT
                hostname,
                cpu_usage,
                memory_usage,
                disk_usage
            FROM system_metrics
            WHERE operating_system = 'Windows'
            ORDER BY recorded_at DESC
            LIMIT 1
        """)

        data = cursor.fetchone()

        if not data:
            raise HTTPException(
                status_code=404,
                detail="No Windows host metrics found"
            )

        hostname = data[0]

        settings = get_alert_settings(cursor)

        metrics = [
            ("CPU", data[1], settings[0], settings[1]),
            ("Memory", data[2], settings[2], settings[3]),
            ("Disk", data[3], settings[4], settings[5])
        ]

        result = process_sustained_alerts(
            cursor,
            hostname,
            "Windows",
            metrics,
            settings
        )

        connection.commit()

        email_results = send_and_log_alert_emails(
            cursor,
            connection,
            hostname,
            result["email_notifications"]
        )

        return {
            "message": "Windows sustained alert check completed",
            "hostname": hostname,
            "monitoring_interval_seconds": 10,
            "required_duration_seconds": SUSTAINED_DURATION_SECONDS,
            "alerts_generated": result["alerts_generated"],
            "alerts_updated": result["alerts_updated"],
            "alerts_recovered": result["alerts_recovered"],
            "email_enabled": settings[6],
            "email_notifications": email_results
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# EMAIL HISTORY
# ============================================================

@app.get("/email-history", dependencies=[Depends(get_current_admin)])
def email_history():

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            SELECT *
            FROM email_notifications
            ORDER BY sent_at DESC
            LIMIT 100
        """)

        records = cursor.fetchall()

        return [
            {
                "id": row[0],
                "hostname": row[1],
                "metric_name": row[2],
                "metric_value": row[3],
                "severity": row[4],
                "recipient": row[5],
                "status": row[6],
                "error_message": row[7],
                "sent_at": row[8]
            }
            for row in records
        ]

    finally:
        cursor.close()
        connection.close()


# ============================================================
# TEST EMAIL
# ============================================================

@app.post("/test-email", dependencies=[Depends(get_current_admin)])
def test_email():

    email_sent = send_alert_email(
        metric_name="Email Test",
        metric_value=95,
        severity="Critical",
        message=(
            "This is a test email from InfraWatch. "
            "Your email notification system is working!"
        )
    )

    if email_sent:

        return {
            "message": "Test email sent successfully",
            "email_sent": True
        }

    return {
        "message": "Email sending failed. Check backend terminal.",
        "email_sent": False
    }


# ============================================================
# TEST CRITICAL ALERT EMAIL
# ============================================================

@app.post("/test-critical-alert", dependencies=[Depends(get_current_admin)])
def test_critical_alert():

    metric_name = "Test CPU"
    metric_value = 95
    severity = "Critical"

    message = (
        "This is a simulated Critical CPU alert from InfraWatch."
    )

    email_sent = send_alert_email(
        metric_name,
        metric_value,
        severity,
        message
    )

    recipient = os.getenv("ALERT_RECEIVER")

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            INSERT INTO email_notifications (
                hostname,
                metric_name,
                metric_value,
                severity,
                recipient,
                status,
                error_message
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (
            "InfraWatch-Test",
            metric_name,
            metric_value,
            severity,
            recipient,
            "Sent" if email_sent else "Failed",
            None if email_sent else "Email sending failed"
        ))

        connection.commit()

        return {
            "message": "Critical alert test completed",
            "email_sent": email_sent
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# GET ALERT SETTINGS
# ============================================================

@app.get("/alert-settings", dependencies=[Depends(get_current_admin)])
def get_alert_settings_endpoint():

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            SELECT *
            FROM alert_settings
            WHERE id = 1
        """)

        row = cursor.fetchone()

        if not row:
            return {
                "message": "Alert settings not found"
            }

        return {
            "id": row[0],
            "cpu_warning": row[1],
            "cpu_critical": row[2],
            "memory_warning": row[3],
            "memory_critical": row[4],
            "disk_warning": row[5],
            "disk_critical": row[6],
            "email_enabled": row[7],
            "updated_at": row[8]
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# UPDATE ALERT SETTINGS
# ============================================================

@app.put("/alert-settings", dependencies=[Depends(get_current_admin)])
def update_alert_settings(settings: dict = Body(...)):

    required_fields = [
        "cpu_warning",
        "cpu_critical",
        "memory_warning",
        "memory_critical",
        "disk_warning",
        "disk_critical",
        "email_enabled"
    ]

    for field in required_fields:

        if field not in settings:
            raise HTTPException(
                status_code=400,
                detail=f"Missing field: {field}"
            )

    try:

        cpu_warning = float(settings["cpu_warning"])
        cpu_critical = float(settings["cpu_critical"])

        memory_warning = float(settings["memory_warning"])
        memory_critical = float(settings["memory_critical"])

        disk_warning = float(settings["disk_warning"])
        disk_critical = float(settings["disk_critical"])

        email_enabled = settings["email_enabled"]

        thresholds = [
            cpu_warning,
            cpu_critical,
            memory_warning,
            memory_critical,
            disk_warning,
            disk_critical
        ]

        if any(
            value < 0 or value > 100
            for value in thresholds
        ):

            raise HTTPException(
                status_code=400,
                detail="Thresholds must be between 0 and 100"
            )

        if not (
            cpu_warning < cpu_critical
            and memory_warning < memory_critical
            and disk_warning < disk_critical
        ):

            raise HTTPException(
                status_code=400,
                detail=(
                    "Warning thresholds must be lower "
                    "than Critical thresholds"
                )
            )

        if not isinstance(email_enabled, bool):

            raise HTTPException(
                status_code=400,
                detail="email_enabled must be true or false"
            )

    except (ValueError, TypeError):

        raise HTTPException(
            status_code=400,
            detail="Threshold values must be valid numbers"
        )

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        cursor.execute("""
            UPDATE alert_settings
            SET cpu_warning = %s,
                cpu_critical = %s,
                memory_warning = %s,
                memory_critical = %s,
                disk_warning = %s,
                disk_critical = %s,
                email_enabled = %s,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = 1
        """, (
            cpu_warning,
            cpu_critical,
            memory_warning,
            memory_critical,
            disk_warning,
            disk_critical,
            email_enabled
        ))

        if cursor.rowcount == 0:

            raise HTTPException(
                status_code=404,
                detail="Alert settings not found"
            )

        connection.commit()

        return {
            "message": "Alert settings updated successfully"
        }

    except Exception:
        connection.rollback()
        raise

    finally:
        cursor.close()
        connection.close()


# ============================================================
# PROCESS METRICS
# ============================================================

@app.get("/process-metrics", dependencies=[Depends(get_current_admin)])
def get_process_metrics(
    page: int = 1,
    limit: int = 30,
    hostname: str = None,
    latest_only: bool = True
):

    if page < 1:
        raise HTTPException(
            status_code=400,
            detail="Page must be greater than 0"
        )

    if limit < 1 or limit > 100:
        raise HTTPException(
            status_code=400,
            detail="Limit must be between 1 and 100"
        )

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        offset = (page - 1) * limit

        if latest_only:

            cursor.execute("""
                WITH latest_snapshots AS (
                    SELECT
                        hostname,
                        MAX(recorded_at) AS latest_time
                    FROM process_metrics
                    GROUP BY hostname
                )
                SELECT COUNT(*)
                FROM process_metrics p
                INNER JOIN latest_snapshots l
                    ON p.hostname = l.hostname
                   AND p.recorded_at = l.latest_time
                WHERE (%s IS NULL OR p.hostname = %s)
            """, (hostname, hostname))

            total_records = cursor.fetchone()[0]

            cursor.execute("""
                WITH latest_snapshots AS (
                    SELECT
                        hostname,
                        MAX(recorded_at) AS latest_time
                    FROM process_metrics
                    GROUP BY hostname
                )
                SELECT
                    p.id,
                    p.hostname,
                    p.pid,
                    p.process_name,
                    p.cpu_usage,
                    p.memory_usage,
                    p.status,
                    p.recorded_at
                FROM process_metrics p
                INNER JOIN latest_snapshots l
                    ON p.hostname = l.hostname
                   AND p.recorded_at = l.latest_time
                WHERE (%s IS NULL OR p.hostname = %s)
                ORDER BY p.memory_usage DESC
                LIMIT %s OFFSET %s
            """, (
                hostname,
                hostname,
                limit,
                offset
            ))

        else:

            cursor.execute("""
                SELECT COUNT(*)
                FROM process_metrics
                WHERE (%s IS NULL OR hostname = %s)
            """, (hostname, hostname))

            total_records = cursor.fetchone()[0]

            cursor.execute("""
                SELECT
                    id,
                    hostname,
                    pid,
                    process_name,
                    cpu_usage,
                    memory_usage,
                    status,
                    recorded_at
                FROM process_metrics
                WHERE (%s IS NULL OR hostname = %s)
                ORDER BY recorded_at DESC, id DESC
                LIMIT %s OFFSET %s
            """, (
                hostname,
                hostname,
                limit,
                offset
            ))

        records = cursor.fetchall()

        return {
            "records": [
                {
                    "id": row[0],
                    "hostname": row[1],
                    "pid": row[2],
                    "process_name": row[3],
                    "cpu_usage": row[4],
                    "memory_usage": row[5],
                    "status": row[6],
                    "recorded_at": row[7]
                }
                for row in records
            ],
            "hostname": hostname,
            "latest_only": latest_only,
            "page": page,
            "limit": limit,
            "total_records": total_records,
            "total_pages": (total_records + limit - 1) // limit
        }

    finally:
        cursor.close()
        connection.close()


# ============================================================
# NETWORK METRICS
# ============================================================

@app.get("/network-metrics", dependencies=[Depends(get_current_admin)])
def get_network_metrics(page: int = 1, limit: int = 30):

    if page < 1:
        raise HTTPException(
            status_code=400,
            detail="Page must be greater than 0"
        )

    if limit < 1 or limit > 100:
        raise HTTPException(
            status_code=400,
            detail="Limit must be between 1 and 100"
        )

    connection = get_db_connection()
    cursor = connection.cursor()

    try:

        offset = (page - 1) * limit

        cursor.execute("""
            SELECT COUNT(*)
            FROM network_metrics
        """)

        total_records = cursor.fetchone()[0]

        cursor.execute("""
            SELECT
                id,
                hostname,
                bytes_sent,
                bytes_received,
                packets_sent,
                packets_received,
                recorded_at
            FROM network_metrics
            ORDER BY recorded_at DESC, id DESC
            LIMIT %s OFFSET %s
        """, (limit, offset))

        records = cursor.fetchall()

        return {
            "metrics": [
                {
                    "id": row[0],
                    "hostname": row[1],
                    "bytes_sent": row[2],
                    "bytes_received": row[3],
                    "packets_sent": row[4],
                    "packets_received": row[5],
                    "recorded_at": row[6]
                }
                for row in records
            ],
            "page": page,
            "limit": limit,
            "total_records": total_records,
            "total_pages": (total_records + limit - 1) // limit
        }

    finally:
        cursor.close()
        connection.close()


