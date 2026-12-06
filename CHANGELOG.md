# Changelog

- 2.2.1 2026-12-06 新增 `agents/`：metrics-agent（只发不收，审计并修正 6 处缺陷）、ops-server / ops-client（内网运维通道，已做回环实测：cmd→echo→result rc=0）。
- 2.2.0 2026-12-06 导出瘦身：每会话只保留 best_text + final_text + 长度轨迹（trace），不再堆全量快照；5.3MB -> 约100KB。replaced_hint 由轨迹变短自动判定。
- 2.1.0 2026-12-06 增加会话记录：每 150ms 快照本页正文（去重），按 thread id 落 localStorage；导出 `muse-threads-*.json`，含每个会话的 snapshots、最长快照、末次快照与 replaced_hint（正文变短=疑似被替换）。界面加「导出会话 / 清空」两个按钮。
- 2.0.1 2026-12-06 首次入库。四路抓取（fetch SSE / XHR / WebSocket 二进制帧 / DOM 120ms 快照），Proxy 包装构造器不破坏页面；带 @updateURL 热更新。
