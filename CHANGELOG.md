# Changelog

## 2.2.1 — 2026-11-26

- 正式更名并开源为 `dsh-purge-tank`（[GitHub](https://github.com/xzbdqian10nian/dsh-purge-tank)）。
- 恢复桌面端三处原生入口（新会话首页「标准模式」旁、对话页顶部标签栏旁、右下角兜底按钮）与可拖拽、可缩放、支持 `Esc` 收起的毛玻璃悬浮面板，同时保留「设置 → Purge Tank 注入」管理页。
- 统一 `dsh.client` 导出与 `@deepseek-ai/dsh-client-ui-layout`、`@deepseek-ai/dsh-client-ui-settings`、`@deepseek-ai/dsh-client-locale` 依赖声明。
- 采用非破坏式 `order: -2000` + 全局 `system-prompt/assemble`（`{ global: true, prepend: true }`）注入，移除 `complete: true` 副作用并兼容 `minimal` 预设。
- 顶层 `inject` 仅声明 `['systemPrompt']`，按需注入 `workingDirectory` 与 `webServer`，全面适配 DeepSeek Harness Desktop (`0.2.2-rc.5`) 与 CLI (`0.2.1-rc.3`)。
