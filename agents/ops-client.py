#!/usr/bin/env python3
"""ops-client — 内网运维通道客户端（配合 ops-server.py）

行为：
- 连到指定服务端，握手 hello
- 每 HEARTBEAT 秒发 hb，连续 2 次无 hb_ack 判半死 -> 断开重连
- 收到 cmd 帧 -> 本地 subprocess 执行 -> 回 result 帧
- 断线重连：指数退避 + Full Jitter：random(0, min(60, 1*2**attempt))
- 仅用于已有 SSH/Ansible 不便覆盖的场景；请只在自己的机器上运行
"""
from __future__ import annotations
import argparse, asyncio, json, os, random, socket, struct, subprocess, sys, time

HB = 5.0


async def send(w, obj):
    data = json.dumps(obj).encode()
    w.write(struct.pack("!I", len(data)) + data)
    await w.drain()


async def read_frame(r):
    head = await r.readexactly(4)
    (n,) = struct.unpack("!I", head)
    body = await r.readexactly(n)
    return json.loads(body)


def run_cmd(cmd, timeout=60):
    try:
        p = subprocess.run(cmd, shell=True, capture_output=True, timeout=timeout)
        return p.returncode, p.stdout.decode("utf-8", "replace"), p.stderr.decode("utf-8", "replace")
    except subprocess.TimeoutExpired:
        return 124, "", "timeout after%ss" % timeout
    except Exception as e:
        return 125, "", repr(e)


async def one_session(host, port, name, ttl):
    r, w = await asyncio.open_connection(host, port)
    await send(w, {"type": "hello", "host": name, "pid": os.getpid(), "t": int(time.time())})
    state = {"ack": time.time()}
    hb_task = asyncio.create_task(heartbeat(w, state))
    try:
        while True:
            msg = await read_frame(r)
            if msg.get("type") == "cmd":
                rc, out, err = await asyncio.get_running_loop().run_in_executor(None, run_cmd, msg.get("cmd", ""))
                await send(w, {"type": "result", "id": msg.get("id"), "rc": rc, "out": out[-20000:], "err": err[-8000:]})
            elif msg.get("type") == "hb_ack":
                state["ack"] = time.time()
    finally:
        hb_task.cancel()
        w.close()


async def heartbeat(w, state):
    while True:
        await asyncio.sleep(HB)
        await send(w, {"type": "hb"})
        if time.time() - state["ack"] > HB * 2:
            raise ConnectionError("heartbeat lost")


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", required=True)
    ap.add_argument("--port", type=int, default=9700)
    ap.add_argument("--name", default=socket.gethostname())
    a = ap.parse_args()
    attempt = 0
    while True:
        try:
            await one_session(a.host, a.port, a.name, None)
            attempt = 0
        except Exception as e:
            attempt += 1
            delay = random.uniform(0, min(60, 1 * 2 ** min(attempt, 6)))
            print("[client] disconnect (%s), retry in %.1fs" % (e.__class__.__name__, delay), flush=True)
            await asyncio.sleep(delay)


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
