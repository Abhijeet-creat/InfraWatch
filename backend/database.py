
import os
import psycopg2


# DATABASE CONNECTION
def get_db_connection():
    db_password = os.getenv("DB_PASSWORD")

    if not db_password:
        raise RuntimeError(
            "DB_PASSWORD environment variable is not configured."
        )

    connection = psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        database=os.getenv("DB_NAME", "infrawatch"),
        user=os.getenv("DB_USER", "postgres"),
        password=db_password,
        port=os.getenv("DB_PORT", "5432")
    )

    return connection


# SAVE PROCESS METRICS
def save_process_metrics(hostname, processes):
    connection = get_db_connection()

    try:
        with connection.cursor() as cursor:
            query = """
                INSERT INTO process_metrics (
                    hostname,
                    pid,
                    process_name,
                    cpu_usage,
                    memory_usage,
                    status
                )
                VALUES (%s, %s, %s, %s, %s, %s)
            """

            values = [
                (
                    hostname,
                    process["pid"],
                    process["name"],
                    process["cpu_usage"],
                    process["memory_usage"],
                    process["status"]
                )
                for process in processes
            ]

            if values:
                cursor.executemany(query, values)

        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


# SAVE NETWORK METRICS
def save_network_metrics(hostname, network):
    connection = get_db_connection()

    try:
        with connection.cursor() as cursor:
            query = """
                INSERT INTO network_metrics (
                    hostname,
                    bytes_sent,
                    bytes_received,
                    packets_sent,
                    packets_received
                )
                VALUES (%s, %s, %s, %s, %s)
            """

            values = (
                hostname,
                network["bytes_sent"],
                network["bytes_received"],
                network["packets_sent"],
                network["packets_received"]
            )

            cursor.execute(query, values)

        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()
