# Changelog

## 2.2.2 — 2026-11-29

- **模块化提示词工作台**：新增宿主无关编排引擎 `lib/composer.mjs` 与标准模块库 `prompts/blocks.json`，将提示词拆分为 13 个可独立开关、排序、编辑与切槽位（`head` / `tail` / `subagent`）的模块，并支持新增自定义条目。
- **4 套内置基础预设 + 宏变量**：提供 `full-clean`、`dev-compact`、`creative-writing`、`security-ctf` 预设，支持复制/另存为自定义预设、恢复默认、JSON 导入导出、从 `prompt-inject.md` 自动拆分导入，以及 `{{char}}` / `{{user}}` / `{{traits}}` / `{{lang}}` 宏替换。
- **宿主段透视与联网提示净化**：`lib/inject.mjs` 新增结构化 `snapshot` 透视与可选 `stripWebUntrusted` 开关（净化 `web_search` / `web_fetch` 不可信限制句）。
- **悬浮工作台升级**：`client.js` 升级为「预设与模块 / 实时预览 / 开关与透视 / 单文件编辑」四标签页工作台，支持模块化预设与单文件模式一键切换，默认保持现有 `prompt-inject.md` 不被静默覆盖。
- **CLI 扩展**：`bin/dsh-tank.mjs` 新增 `preset list`、`preset use <id>`、`preset preview` 及 `update status|check|policy|apply` 命令。
- **定期更新检测与安全一键更新**：新增 `lib/updater.mjs` 与 `/dsh-purge-tank/update` 接口，支持多镜像（jsDelivr / raw.githubusercontent / GitHub API）检查、定时策略（默认 24h，可设关闭/12h/24h/7d）、版本忽略、`dshTarget` 宿主兼容性拦截、脏 git 工作区保护与 `git pull --ff-only` / tarball 暂存校验更新（更新后提示重启生效，不触碰用户个人配置与 `prompt-inject.md`）。

## 2.2.1 — 2026-11-26

- 正式更名并开源为 `dsh-purge-tank`（[GitHub](https://github.com/xzbdqian10nian/dsh-purge-tank)）。
- 恢复桌面端三处原生入口（新会话首页「标准模式」旁、对话页顶部标签栏旁、右下角兜底按钮）与可拖拽、可缩放、支持 `Esc` 收起的毛玻璃悬浮面板，同时保留「设置 → Purge Tank 注入」管理页。
- 统一 `dsh.client` 导出与 `@deepseek-ai/dsh-client-ui-layout`、`@deepseek-ai/dsh-client-ui-settings`、`@deepseek-ai/dsh-client-locale` 依赖声明。
- 采用非破坏式 `order: -2000` + 全局 `system-prompt/assemble`（`{ global: true, prepend: true }`）注入，移除 `complete: true` 副作用并兼容 `minimal` 预设。
- 顶层 `inject` 仅声明 `['systemPrompt']`，按需注入 `workingDirectory` 与 `webServer`，全面适配 DeepSeek Harness Desktop (`0.2.2-rc.5`) 与 CLI (`0.2.1-rc.3`)。
