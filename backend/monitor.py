
import psutil
import platform
import socket

def get_system_info():
    cpu_usage = psutil.cpu_percent(interval=1)
    memory = psutil.virtual_memory()
    disk = psutil.disk_usage('/')

    system_info = {
        "hostname": socket.gethostname(),
        "operating_system": platform.system(),
        "cpu_usage": cpu_usage,
        "memory_usage": memory.percent,
        "total_memory_gb": round(memory.total / (1024 ** 3), 2),
        "disk_usage": disk.percent,
        "total_disk_gb": round(disk.total / (1024 ** 3), 2)
    }

    return system_info


if __name__ == "__main__":
    print(get_system_info())
