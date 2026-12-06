# Changelog

- 2.1.0 2026-12-06 增加会话记录：每 150ms 快照本页正文（去重），按 thread id 落 localStorage；导出 `muse-threads-*.json`，含每个会话的 snapshots、最长快照、末次快照与 replaced_hint（正文变短=疑似被替换）。界面加「导出会话 / 清空」两个按钮。
- 2.0.1 2026-12-06 首次入库。四路抓取（fetch SSE / XHR / WebSocket 二进制帧 / DOM 120ms 快照），Proxy 包装构造器不破坏页面；带 @updateURL 热更新。
