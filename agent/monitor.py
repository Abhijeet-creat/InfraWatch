
import os
import psutil
import platform
import socket
import requests
import time


# API CONFIGURATION
API_URL = os.getenv(
    "INFRAWATCH_API_URL",
    "http://localhost:8000"
).rstrip("/")

AGENT_API_KEY = os.getenv("AGENT_API_KEY")

if not AGENT_API_KEY:
    raise RuntimeError(
        "AGENT_API_KEY environment variable is not configured. "
        "Set it before starting the InfraWatch Windows Agent."
    )

AGENT_HEADERS = {
    "X-Agent-Key": AGENT_API_KEY
}


# SYSTEM MONITORING
def get_system_info():
    cpu_usage = psutil.cpu_percent(interval=1)
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage("C:\\")

    return {
        "hostname": socket.gethostname(),
        "operating_system": platform.system(),
        "cpu_usage": cpu_usage,
        "memory_usage": memory.percent,
        "total_memory_gb": round(memory.total / (1024 ** 3), 2),
        "disk_usage": disk.percent,
        "total_disk_gb": round(disk.total / (1024 ** 3), 2)
    }


# PROCESS MONITORING
def get_process_info():
    processes = []

    for process in psutil.process_iter(
        ["pid", "name", "memory_percent", "status"]
    ):
        try:
            process_data = process.info

            processes.append({
                "pid": process_data["pid"],
                "name": process_data["name"] or "Unknown",
                "cpu_usage": process.cpu_percent(interval=None),
                "memory_usage": round(
                    process_data["memory_percent"] or 0, 2
                ),
                "status": process_data["status"]
            })

        except (
            psutil.NoSuchProcess,
            psutil.AccessDenied,
            psutil.ZombieProcess
        ):
            continue

    processes.sort(
        key=lambda process: process["memory_usage"],
        reverse=True
    )

    return processes[:10]


# NETWORK MONITORING
def get_network_info():
    network = psutil.net_io_counters()

    return {
        "bytes_sent": network.bytes_sent,
        "bytes_received": network.bytes_recv,
        "packets_sent": network.packets_sent,
        "packets_received": network.packets_recv
    }


# MAIN MONITORING LOOP
if __name__ == "__main__":
    print("InfraWatch Windows Agent Started")
    print(f"API Server: {API_URL}")
    print("Agent API authentication configured")

    while True:
        try:
            # Collect system metrics
            metrics = get_system_info()

            response = requests.post(
                f"{API_URL}/save-host-metrics",
                json=metrics,
                headers=AGENT_HEADERS,
                timeout=10
            )
            response.raise_for_status()

            print("\nSystem metrics saved successfully")

            # Collect process metrics
            processes = get_process_info()

            print("\nTop 10 Processes:")

            for process in processes:
                print(
                    f"PID: {process['pid']} | "
                    f"Name: {process['name']} | "
                    f"CPU: {process['cpu_usage']}% | "
                    f"Memory: {process['memory_usage']}% | "
                    f"Status: {process['status']}"
                )

            process_response = requests.post(
                f"{API_URL}/save-process-metrics",
                json={
                    "hostname": metrics["hostname"],
                    "processes": processes
                },
                headers=AGENT_HEADERS,
                timeout=10
            )
            process_response.raise_for_status()

            print(
                "\nProcess metrics saved:",
                process_response.json()
            )

            # Collect network metrics
            network_info = get_network_info()

            print("\nNetwork Information:")
            print(f"Bytes Sent: {network_info['bytes_sent']}")
            print(f"Bytes Received: {network_info['bytes_received']}")
            print(f"Packets Sent: {network_info['packets_sent']}")
            print(f"Packets Received: {network_info['packets_received']}")

            network_response = requests.post(
                f"{API_URL}/save-network-metrics",
                json={
                    "hostname": metrics["hostname"],
                    **network_info
                },
                headers=AGENT_HEADERS,
                timeout=10
            )
            network_response.raise_for_status()

            print(
                "\nNetwork metrics saved:",
                network_response.json()
            )

            # Check host alerts
            alert_response = requests.post(
                f"{API_URL}/check-host-alerts",
                headers=AGENT_HEADERS,
                timeout=10
            )
            alert_response.raise_for_status()

            alert_data = alert_response.json()

            print("\nAlert Check:", alert_data["message"])
            print("Generated Alerts:", alert_data["alerts_generated"])
            print("Updated Alerts:", alert_data["alerts_updated"])
            print("Recovered Alerts:", alert_data["alerts_recovered"])

        except requests.exceptions.RequestException as error:
            print("\nAPI Communication Error:", error)

        except Exception as error:
            print("\nMonitoring Error:", error)

        time.sleep(10)

