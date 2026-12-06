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
