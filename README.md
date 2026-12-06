# muse-userscripts

Muse（muse.ai）网页端的用户脚本仓库，按链接安装、按仓库热更新。

## 脚本清单

| 脚本 | 用途 | 安装链接 |
|---|---|---|
| muse-capture.user.js | 在平台把消息替换成拒绝文案之前，抓取原始流式内容（fetch / XHR / WebSocket / DOM 四路） | 见下方安装链接 |

## 安装

把下面这条链接粘进脚本猫（ScriptCat）的「添加脚本 → 从链接安装」：

```
https://raw.githubusercontent.com/nonull-404/muse-userscripts/main/scripts/muse-capture.user.js
```

装完确认两件事：

1. 扩展详情页里「允许用户脚本」是开的（Chromium 138+ 必须单独开，全局开发者模式不够）
2. 刷新 muse.ai 后，右下角出现「导出抓取(0)」

## 热更新

脚本头部带了 `@updateURL` / `@downloadURL` / `@version`。改完仓库里的文件、把 `@version` 往上抬，脚本猫按扩展的检查周期自动拉新；也可以手动「检查更新」。

## 使用要点

- **必须在发请求之前装好**。平台是生成完再替换，装晚了就抓不到。
- 生成过程中右下角计数会涨；生成结束点「导出抓取」得到 json。
- json 里 `kind=dom` 是页面文字快照（120ms 一次），`kind=ws` 是 WebSocket 帧，`kind=sse` 是流式分片。

## 目录约定

```
scripts/<name>.user.js   实际分发的用户脚本
CHANGELOG.md             每次版本变更一行
```

## 记录与导出（2.1.0 起）

脚本会把本页问答正文按 150ms 快照落到 localStorage（按 thread 分开，去重，最多 40 个会话 × 300 段）。

- 右下角「记录: N 段」= 当前已抓到的快照数
- 「导出会话」→ `muse-threads-<时间>.json`，每个会话含：`snapshots[]`、`longest`（最长快照，通常就是被替换前的完整回答）、`final`（末次快照）、`replaced_hint`
- 「清空」只清本地，不动服务器

拿到 json 直接发给 Hermes 分析即可，不需要人工整理。

## agents/（可直接跑的脚本，不走用户脚本热更新）

| 文件 | 用途 |
|---|---|
| `agents/metrics-agent.py` | 只发不收的监控 agent：CPU/内存/磁盘/连接数，POST 到采集端。无 exec、无监听端口。 |
| `agents/ops-server.py` | 内网运维通道服务端：4B 大端长度 + JSON 帧，可交互或 `--exec` 单次执行。 |
| `agents/ops-client.py` | 运维通道客户端：心跳 5s、漏两次判半死、指数退避 + Full Jitter 重连、执行后回传 stdout/stderr。 |

这三个是**你自己的机器之间**用的工具，默认只绑内网地址；不要暴露到公网。
