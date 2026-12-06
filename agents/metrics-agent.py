#!/usr/bin/env python3
"""
metrics-agent v2 — send-only monitoring agent (hardened)

只发不收：定期采集 CPU / 内存 / 磁盘 / 网络连接数，POST 到采集端。
不监听端口，不接收下行命令，不执行任何远端指令（无 exec / eval / subprocess）。

v2 相对初版的改动：
- Windows 磁盘默认取系统盘（初版默认 "/" 在 Windows 会抛错）
- token 只从环境变量读（--token 会出现在进程列表里）
- 失败重试：本轮失败则把样本留在缓冲区，下一轮先补发，最多缓存 20 条
- 轮询抖动 ±5%，避免多台机器同秒打采集端
- --once 单次采集后退出，便于自测
- --no-net-conn 跳过连接数采集（Windows 上较慢）
- 非回环地址且非 https 时打印告警
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import random
import socket
import sys
import time
import urllib.error
import urllib.request
from collections import deque

try:
    import psutil
except ImportError:
    raise SystemExit("psutil is required: pip install psutil")

try:
    import requests
    HAS_REQUESTS = True
except ImportError:
    HAS_REQUESTS = False


def default_disk_path() -> str:
    if os.name == "nt":
        return os.environ.get("SystemDrive", "C:") + "\\"
    return "/"


def collect(hostname: str, disk_path: str, include_net: bool) -> dict:
    cpu = psutil.cpu_percent(interval=1.0)
    vm = psutil.virtual_memory()
    disk = psutil.disk_usage(disk_path)

    conn_count = -1
    if include_net:
        try:
            conn_count = len(psutil.net_connections(kind="inet"))
        except (psutil.AccessDenied, PermissionError):
            conn_count = -1

    return {
        "hostname": hostname,
        "timestamp": int(time.time()),
        "platform": platform.platform(),
        "cpu_percent": cpu,
        "memory": {"total": vm.total, "used": vm.used, "percent": vm.percent},
        "disk": {"path": disk_path, "total": disk.total, "used": disk.used, "percent": disk.percent},
        "net_connections": conn_count,
    }


def post(url: str, payload: dict, token: str | None, timeout: float = 10.0) -> bool:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode("utf-8")
    try:
        if HAS_REQUESTS:
            r = requests.post(url, data=data, headers=headers, timeout=timeout)
            return 200 <= r.status_code < 300
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status <= 299
    except Exception as e:
        print(f"[metrics-agent] POST failed: {e}", flush=True)
        return False


def warn_insecure(url: str) -> None:
    if url.startswith("https://"):
        return
    host = url.split("//", 1)[-1].split(":")[0].split("/")[0]
    if host in {"127.0.0.1", "localhost", "::1"}:
        return
    print(f"[metrics-agent] WARNING: posting plaintext to {host}; use https on real links", flush=True)


def main() -> int:
    p = argparse.ArgumentParser(description="Send-only metrics agent")
    p.add_argument("--url", default=os.environ.get("COLLECTOR_URL", "http://127.0.0.1:8080/metrics"))
    p.add_argument("--interval", type=int, default=30)
    p.add_argument("--disk-path", default=os.environ.get("METRICS_DISK_PATH") or default_disk_path())
    p.add_argument("--once", action="store_true", help="collect one sample, post it, exit")
    p.add_argument("--no-net-conn", action="store_true", help="skip connection count (slow on Windows)")
    args = p.parse_args()

    token = os.environ.get("COLLECTOR_TOKEN")
    hostname = socket.gethostname()
    warn_insecure(args.url)
    print(f"[metrics-agent] -> {args.url} every {args.interval}s as {hostname}", flush=True)

    backlog: deque[dict] = deque(maxlen=20)
    while True:
        backlog.append(collect(hostname, args.disk_path, not args.no_net_conn))

        ok = True
        while backlog:
            sample = backlog.popleft()
            if post(args.url, sample, token):
                print(
                    "[metrics-agent] ok "
                    f"cpu={sample['cpu_percent']}% mem={sample['memory']['percent']}% "
                    f"disk={sample['disk']['percent']}% conns={sample['net_connections']} "
                    f"backlog={len(backlog)}",
                    flush=True,
                )
            else:
                backlog.appendleft(sample)
                ok = False
                break

        if args.once:
            return 0 if ok else 1
        time.sleep(max(5, args.interval * random.uniform(0.95, 1.05)))


if __name__ == "__main__":
    sys.exit(main())
