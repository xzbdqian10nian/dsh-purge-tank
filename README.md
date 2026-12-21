# dsh-purge-tank

给 DeepSeek Harness 加一层自己的提示词：**每个对话单独开关，默认关闭**。打开之后，你可以按自己写好的模块拼系统提示词、换人设、整理预设，还能在对话顶部随时关掉。不动宿主安装包，升级失败也能回退。

适合谁：想让 DeepSeek Harness 按自己的规则干活的人。装完后不占对话列表，不替你发消息，也不会偷偷改你的配置。

支持 **DeepSeek Harness Desktop 0.3.0-rc.4**（macOS / Windows / Linux）和 **DSH CLI 0.2.1-rc.3**。纯 JS 包，不区分 CPU 架构：macOS Apple Silicon（arm64）和 Intel（x64）用同一份，Windows x64 用同一份。宿主版本要求写在 `engines.dsh`：`>=0.2.1-rc.3 <0.4.0`。超出范围的版本会被宿主跳过，免得装上跑不起来。

## 每个对话开关（默认关闭）

- **默认关着**：新对话不会自动注入任何东西，系统提示词保持宿主原样。
- **想开再开**：对话顶部有 `Purge Tank · 已关闭/已开启` 的胶囊按钮，点一下只影响当前这个对话；插件详情页、设置页和悬浮面板里也有同一个开关。
- **关掉就撤回**：对已经注入过内容的老对话，关掉后下一轮会显式撤回本插件写入的提示词和锚点，不会继续留在上下文里。
- **子代理跟着父对话走**；总开关 `enabled` 仍然得是 `true`，每个对话的开关是在这之上的第二道开关。

开关状态存在 `~/.dsh/dsh-purge-tank/session-switch.json`，只记已开启的会话 id。文件坏了或太大，一律当全部关闭处理。切换后下一轮生效，不用重启。

## 能做什么

- **按模块拼提示词**：把提示词拆成身份、工作流、禁词、场景规则、锚点等 13 个条目，逐条开关、排序、编辑；支持 `{{char}}`、`{{user}}`、`{{traits}}`、`{{lang}}` 宏。
- **内置 4 套预设**：全能精修、日常开发精简（省约 70% Token）、创意写作、安全研究；可复制、另存、导入导出、从现有 `prompt-inject.md` 拆分导入，也兼容原来的单文件模式。
- **不碰宿主 `app.asar`**：不改宿主文件，也不需要额外 npm 依赖；升级或卸载留不下东西。顶层只声明 `['systemPrompt']`，workingDirectory 和 webServer 按需接入，桌面端和 headless CLI 都能用。
- **可选净化**：能去掉官方默认身份句，也能处理 `web_search`/`web_fetch` 里那两句「untrusted」限制，默认关闭，需要再开。
- **三个入口一致**：新会话首页、对话页顶部标签、右下角按钮，以及「设置 → Purge Tank 注入」。悬浮面板可拖拽、缩放、`Esc` 收起。
- **自己检查更新**：默认每 24 小时查一次（也可设成 0/12/24/168 小时，或 `DSH_PURGE_TANK_NO_UPDATE_CHECK=1` 关掉）。升级前会核对宿主版本、拦脏工作区，不覆盖你的 `prompt-inject.md` 和个人配置。

---

## 安装

先把 DeepSeek Harness 完全退出（托盘里也要退）。

### Windows x64

解压发布页的 `dsh-purge-tank-2.3.0-win.zip`，双击 `scripts\install-windows.cmd`。脚本会找到桌面端自带的 Node，把插件复制到 `%USERPROFILE%\.dsh\profiles\desktop\node_modules\dsh-purge-tank`，备份并登记 profile，写好后提示重启。详细说明见 [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md)。

### macOS（Intel / Apple Silicon 通用） / Linux

发布页只提供一份通用包 `dsh-purge-tank-2.3.0.tar.gz`，Mac 的 Apple Silicon 和 Intel 都用它；不需要单独下载芯片版。

```bash
git clone https://github.com/xzbdqian10nian/dsh-purge-tank.git
cd dsh-purge-tank
node scripts/verify-package.mjs
node scripts/install.mjs --surface desktop --yes   # 可选 --surface all 同时装 headless
```

也可以下载上面的通用包，解压后执行同样两条命令。

装完后，在 `~/.dsh/profiles/desktop/cordis.patch.yml` 里确认有这段（bundle 默认是关的，需要在这里显式打开）：

```yaml
- id: dsh-purge-tank
  config:
    enabled: true
    injectPrompt: true
    anchor: true
    stripIdentity: true
```

重启 DeepSeek Harness，打开任意对话，顶部的 `Purge Tank · 已关闭` 就是开关。

CLI 启动脚本：macOS/Linux 用 `./scripts/dsh-cli.sh headless "你的指令"`；Windows 用 `scripts\dsh-cli.cmd` 或 `scripts\dsh-cli.ps1`。需要 Node 22+；没有的话脚本会试着找桌面端自带的 Node。

体检：`node scripts/preflight.mjs`。运行测试：`node --test test/*.test.mjs`。

## CLI 用法

```bash
# 查看当前模式、激活预设、prompt-inject.md 状态与最近审计记录
node bin/dsh-tank.mjs status

# 模块化预设管理
node bin/dsh-tank.mjs preset list
node bin/dsh-tank.mjs preset use dev-compact
node bin/dsh-tank.mjs preset preview

# 单文件档案管理
node bin/dsh-tank.mjs profile list
node bin/dsh-tank.mjs profile hash
node bin/dsh-tank.mjs profile use clean

# 运行 desktop + headless 双端体检
node bin/dsh-tank.mjs preflight

# 检查更新、调整检查周期与安全一键更新
node bin/dsh-tank.mjs update status
node bin/dsh-tank.mjs update check
node bin/dsh-tank.mjs update policy 24
node bin/dsh-tank.mjs update apply
```

通过 CLI 运行 headless 会话（自动规避 Team ID 签名冲突）：

```bash
./scripts/dsh-cli.sh headless "你的指令"
```

---

## 多目标注入：Codex CLI 与 Antigravity (`agy`)

可将同一套模块化预设（头部规则 + 尾部抗漂移锚点）非破坏式同步到 **Codex CLI**（`~/.codex`）与 **Antigravity**（`~/.gemini/config/plugins/purge-tank`），无需修改全局 `~/.codex/config.toml`。

```bash
# 安装并同步（支持 codex | agy | all）
node bin/dsh-tank.mjs target install all --preset dev-compact

# 查看目标状态、校验文件与 Hook 注入
node bin/dsh-tank.mjs target status
node bin/dsh-tank.mjs target verify all

# 切换预设并一键同步已安装目标
node bin/dsh-tank.mjs preset use full-clean --sync

# 单独同步、临时禁用/启用、卸载
node bin/dsh-tank.mjs target sync codex --mode profile --tail per-turn
node bin/dsh-tank.mjs target disable all
node bin/dsh-tank.mjs target enable all
node bin/dsh-tank.mjs target uninstall all
```

- **Codex 注入模式（`--mode`）**：
  - `profile`（默认）：生成 `~/.codex/purge-tank.config.toml`（`developer_instructions`），通过 `codex -p purge-tank` 按需启用，不改动 `config.toml` 与 `AGENTS.md`。
  - `agents`：在 `~/.codex/AGENTS.md` 内维护带标记的托管区块（首次写入前自动备份原文件）。
  - `both`：同时写入独立 profile 与 `AGENTS.md` 托管区块。
  - `replace`：在 profile 中使用 `model_instructions_file` 指向 `head.md`（完全替换默认指令）。
  - `hooks-only`：仅通过 `SessionStart` / `UserPromptSubmit` Hook 注入，不写 profile 与 `AGENTS.md`。
- **尾部锚点模式（`--tail`）**：
  - `per-turn`（默认）：每轮用户提交前注入尾部抗漂移锚点（AGY 按 `conversationId + lastUserInput + sha256` 自动去重）。
  - `session-start`：仅在会话启动时注入一次。
  - `off`：关闭尾部锚点注入（保留头部规则）。
- **Codex `/hooks` 一次性信任提示**：首次在 Codex 中启用 `~/.codex/hooks.json` 时，需在 Codex 交互界面运行一次 `/hooks`（或按提示确认信任）以激活项目/全局 Hook 执行；更换预设（`preset use --sync` / `target sync`）不会重写 `codex-hook.mjs` 或 `hooks.json`。

---

## 紧急开关与卸载

- **紧急全局禁用**（无需修改配置文件）：设置环境变量 `DSH_PURGE_TANK_DISABLE=1` 后启动。
- **卸载**：先从 profile 的 `cordis.patch.yml` 中移除 `dsh-purge-tank` 覆盖项，再执行：

```bash
node scripts/install.mjs --surface desktop --uninstall --yes
```

---

## 仓库

- 源码：[github.com/xzbdqian10nian/dsh-purge-tank](https://github.com/xzbdqian10nian/dsh-purge-tank)
- 更新记录：[CHANGELOG.md](CHANGELOG.md)
- 问题反馈：[Issues](https://github.com/xzbdqian10nian/dsh-purge-tank/issues)

---

## 许可证与署名

本项目基于 [Apache-2.0](LICENSE) 开源；上游来源与社区代码署名详见 [NOTICE](NOTICE)。
