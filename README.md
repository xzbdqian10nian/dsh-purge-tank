# dsh-purge-tank

适用于 **DeepSeek Harness Desktop (`0.2.2-rc.5`)** 与 **DSH CLI (`0.2.1-rc.3`)** 的非破坏式提示词注入与人设管理插件。

Non-destructive system-prompt injection, boilerplate identity stripping, tail anti-drift anchor, and floating UI dock for DeepSeek Harness Desktop and CLI.

---

## 核心特性

- **不改宿主 `app.asar`**：零文件篡改、零原生安装脚本、零外部 npm 运行时依赖，升级或卸载无残留。
- **双端兼容**：顶层仅声明 `['systemPrompt']`，`workingDirectory` 与 `webServer` 按需注入，同时支持桌面端与 `headless` CLI。
- **零 `complete: true` 冲突**：
  - 使用 `order: -2000` 置顶注入 `$DSH_HOME/prompt-inject.md`；
  - 通过全局 `system-prompt/assemble`（`{ global: true, prepend: true }`）剥离 `harness:identity` 与官方默认身份句，同时完整保留所有工具指导、`@` 引用、Plan Mode 与尾部 `dsh-purge:anchor`（`order: 10150`）；
  - 自带可卸载 `assemble` 轻包装兜底 `minimal` 等 `complete: true` 预设。
- **原生悬浮面板 + 设置页**：
  - 在**新会话首页「标准模式」旁**、**对话页顶部标签栏旁**与**右下角兜底入口**提供 `Purge Tank` 按钮；
  - 点击展开可拖拽、可缩放、支持 `Esc` 收起的毛玻璃悬浮面板（同步提供 **设置 → Purge Tank 注入** 面板）；
  - 支持免重启切换 3 项实时开关（注入开关 / 尾部锚点 / 剥离默认身份）、一键切换 `default` / `clean` 档案、快速派生自定义人设与在线编辑提示词（保存前自动备份旧文件到 `$DSH_HOME/dsh-purge-tank/backups/`）。

---

## 快速安装

> 安装桌面端前请先完全退出 DeepSeek Harness。

```bash
git clone https://github.com/xzbdqian10nian/dsh-purge-tank.git
cd dsh-purge-tank

# 运行单测与包契约校验
node --test test/*.test.mjs
node scripts/verify-package.mjs

# 预览安装目标（dry-run）
node scripts/install.mjs --surface desktop

# 正式安装到 desktop（使用 link: 协议，支持 all 同时安装 desktop + headless）
node scripts/install.mjs --surface desktop --yes
```

随后在对应的 profile（如 `~/.dsh/profiles/desktop/cordis.patch.yml`）中显式启用（插件 bundle 层默认保持 `enabled: false`）：

```yaml
- id: dsh-purge-tank
  config:
    enabled: true
    injectPrompt: true
    anchor: true
    stripIdentity: true
```

启动前可执行双端体检：

```bash
node scripts/preflight.mjs
```

---

## CLI 用法

```bash
# 查看当前 prompt-inject.md 状态、实时开关与最近审计记录
node bin/dsh-tank.mjs status

# 运行 desktop + headless 双端体检
node bin/dsh-tank.mjs preflight

# 列出内置提示词档案 / 查看当前匹配档案 / 切换档案（自动备份原文件）
node bin/dsh-tank.mjs profile list
node bin/dsh-tank.mjs profile hash
node bin/dsh-tank.mjs profile use clean
```

通过 CLI 运行 headless 会话（自动规避 Team ID 签名冲突）：

```bash
./scripts/dsh-cli.sh headless "你的指令"
```

---

## 紧急开关与卸载

- **紧急全局禁用**（无需修改配置文件）：设置环境变量 `DSH_PURGE_TANK_DISABLE=1` 后启动。
- **卸载**：先从 profile 的 `cordis.patch.yml` 中移除 `dsh-purge-tank` 覆盖项，再执行：

```bash
node scripts/install.mjs --surface desktop --uninstall --yes
```

---

## 许可证与署名

本项目基于 [Apache-2.0](LICENSE) 开源；上游来源与社区代码署名详见 [NOTICE](NOTICE)。
