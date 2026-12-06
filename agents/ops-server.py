#!/usr/bin/env python3
"""ops-server — 内网运维通道服务端（配合 ops-client.py）

帧格式：4 字节大端长度 + UTF-8 JSON。
用法：
  python3 ops-server.py --port 9700                 # 交互式，回车后输命令
  python3 ops-server.py --port 9700 --exec "id" --wait 10   # 单次执行后退出
"""
from __future__ import annotations
import argparse, asyncio, json, struct, sys, time

CLIENTS: dict[str, asyncio.StreamWriter] = {}
PENDING: dict[str, asyncio.Future] = {}
SEQ = 0


async def send(w, obj):
    data = json.dumps(obj).encode()
    w.write(struct.pack("!I", len(data)) + data)
    await w.drain()


async def read_frame(reader):
    head = await reader.readexactly(4)
    (n,) = struct.unpack("!I", head)
    body = await reader.readexactly(n)
    return json.loads(body)


async def handler(reader, writer):
    peer = writer.get_extra_info("peername")
    cid = "%s:%s" % (peer[0], peer[1]) if peer else "?"
    try:
        hello = await read_frame(reader)
        cid = hello.get("host", cid)
        CLIENTS[cid] = writer
        print("[server] online:", cid, flush=True)
        while True:
            msg = await read_frame(reader)
            t = msg.get("type")
            if t == "hb":
                await send(writer, {"type": "hb_ack"})
            elif t == "result":
                fut = PENDING.pop(msg.get("id"), None)
                if fut and not fut.done():
                    fut.set_result(msg)
                print("[server] result from%s rc=%s out=%dB err=%dB"% (
                    cid, msg.get("rc"), len(msg.get("out", "")), len(msg.get("err", ""))), flush=True)
    except (asyncio.IncompleteReadError, ConnectionResetError):
        pass
    except Exception as e:
        print("[server] handler error:", e, flush=True)
    finally:
        CLIENTS.pop(cid, None)
        print("[server] offline:", cid, flush=True)
        writer.close()


async def run_cmd(cmd, wait, target=None):
    global SEQ
    if not CLIENTS:
        print("[server] no client connected", flush=True)
        return None
    cid = target or next(iter(CLIENTS))
    SEQ += 1
    rid = str(SEQ)
    fut = asyncio.get_running_loop().create_future()
    PENDING[rid] = fut
    await send(CLIENTS[cid], {"type": "cmd", "id": rid, "cmd": cmd})
    print("[server] -> %s: %s" % (cid, cmd), flush=True)
    try:
        res = await asyncio.wait_for(fut, timeout=wait)
    except asyncio.TimeoutError:
        print("[server] timeout", flush=True)
        return None
    print(json.dumps(res, ensure_ascii=False, indent=1))
    return res


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=9700)
    ap.add_argument("--exec", dest="exec_cmd")
    ap.add_argument("--wait", type=float, default=30.0)
    a = ap.parse_args()
    server = await asyncio.start_server(handler, a.host, a.port)
    print("[server] listening on %s:%s" % (a.host, a.port), flush=True)
    try:
        if a.exec_cmd:
            for _ in range(int(a.wait * 10)):
                if CLIENTS:
                    break
                await asyncio.sleep(0.1)
            res = await run_cmd(a.exec_cmd, a.wait)
            return 0 if res is not None else 2
        while True:
            line = await asyncio.get_running_loop().run_in_executor(None, sys.stdin.readline)
            if not line:
                await asyncio.sleep(3600)
                continue
            cmd = line.strip()
            if cmd in {"quit", "exit"}:
                return 0
            if cmd:
                await run_cmd(cmd, 60)
    finally:
        for w in list(CLIENTS.values()):
            try:
                w.close()
            except Exception:
                pass
        server.close()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
