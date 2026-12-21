# Windows 安装 dsh-purge-tank（DeepSeek Harness 插件）

适用于 **DeepSeek Harness Desktop 0.3.0-rc.4（Windows）**。整个文件夹就是包，无需联网、无需 `git clone`。

## 1. 退出 DeepSeek Harness

确认桌面端和托盘里的进程都已退出。

## 2. 双击安装

直接双击 `scripts\install-windows.cmd`（或在 PowerShell 中执行 `powershell -ExecutionPolicy Bypass -File .\scripts\install-windows.ps1`）。

脚本会自动：

- 找到 `%USERPROFILE%\.dsh\profiles\desktop`（或 `DSH_HOME` 指定的目录）；
- 把插件文件复制到 profile 的 `node_modules\dsh-purge-tank`（旧版本自动备份）；
- 在 profile 的 `package.json` 里登记 `dsh-purge-tank` 依赖和 bundle（原有配置保留，另存 `.bak-时间` 备份）；
- 在 `cordis.patch.yml` 中补上 `dsh-purge-tank` 的 `enabled: true` 配置（原文件同样备份）。

> 如果提示找不到 Node：先安装 Node.js 22+，或先启动一次 DeepSeek Harness Desktop（脚本会自动用桌面端自带的 `node.exe`）。

## 3. 启动并开关

重启 DeepSeek Harness Desktop。每个对话默认是关闭的，需要哪个对话开启，就在该对话顶部点击 **Purge Tank** 胶囊按钮，或在 **设置 → Purge Tank 注入** 里打开。开关只影响当前对话，且下一轮生效。

## 卸载

1. 在 `cordis.patch.yml` 中删掉 `dsh-purge-tank` 那一段；
2. 删除 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-purge-tank`；
3. 从 profile `package.json` 的 `dependencies` 和 `dsh.profile.bundles` 中移除 `dsh-purge-tank`；
4. 重启桌面端。
