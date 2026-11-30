# dsh-purge-tank

适用于 **DeepSeek Harness Desktop (`0.2.2-rc.5`)** 与 **DSH CLI (`0.2.1-rc.3`)** 的非破坏式模块化提示词编排、身份清洗与人设管理插件。

Non-destructive modular system-prompt composer, preset/macro manager, boilerplate identity stripping, tail anti-drift anchor, and floating UI dock for DeepSeek Harness Desktop and CLI.

---

## 核心特性

- **不改宿主 `app.asar`**：零文件篡改、零原生安装脚本、零外部 npm 运行时依赖，升级或卸载无残留。
- **双端兼容**：顶层仅声明 `['systemPrompt']`，`workingDirectory` 与 `webServer` 按需注入，同时支持桌面端与 `headless` CLI。
- **零 `complete: true` 冲突**：
  - 使用 `order: -2000` 置顶注入，并通过全局 `system-prompt/assemble`（`{ global: true, prepend: true }`）剥离 `harness:identity` 与官方默认身份句，同时完整保留工具指导与尾部 `dsh-purge:anchor`（`order: 10150`）；
  - 可选净化 `web_search` / `web_fetch` 段中的 `external, untrusted` 限制句；
  - 自带可卸载 `assemble` 轻包装兜底 `minimal` 等 `complete: true` 预设。
- **酒馆式模块化工作台（v2.2.2 新增）**：
  - **多预设切换与保存**：内置 `full-clean`（全能精修）、`dev-compact`（日常开发精简，省约 70% Token）、`creative-writing`（创意写作/角色扮演）、`security-ctf`（安全研究专项）4 套预设，支持复制另存、自定义预设、恢复默认、JSON 导入/导出与从 `prompt-inject.md` 一键拆分导入；
  - **独立模块编排**：将提示词切分为身份、工作流、硬性禁词、拒绝对抗、场景规则、创意写作、CTF/渗透路由、家规、反推广、尾部锚点、子代理锚点等 13 个独立条目，支持逐条开关、上下排序、原地微调、切换注入槽位（`head` / `tail` / `subagent`）以及新增自定义条目；
  - **角色与宏变量**：支持 `{{char}}`、`{{user}}`、`{{traits}}`、`{{lang}}` 宏替换；
  - **实时预览与宿主段透视**：实时查看编译后的顶部/尾部/子代理输出与估算 Token，并在「开关与透视」页查看最近一轮每个官方段的顺序及状态（`已注入` / `保留` / `已剥离` / `已清洗`）；
  - **向后兼容**：默认保留 `单文件模式`（`~/.dsh/prompt-inject.md`），可随时在工作台顶部一键切换。
- **原生悬浮面板 + 设置页**：在**新会话首页「标准模式」旁**、**对话页顶部标签栏旁**、**右下角兜底入口**与 **设置 → Purge Tank 注入** 提供一致体验，支持拖拽、缩放与 `Esc` 收起。
- **定期检测与安全一键更新**：支持定期检查 GitHub 多镜像版本元数据（默认每 24 小时，可在 `0 / 12 / 24 / 168` 小时之间切换或设环境变量 `DSH_PURGE_TANK_NO_UPDATE_CHECK=1` 禁用），带红点提示与忽略版本机制；更新前校验 `dshTarget` 宿主兼容性、拦截脏工作区与非法重定向，支持 `git pull --ff-only` 与 tarball 暂存校验后覆盖（绝不覆盖 `~/.dsh/prompt-inject.md` 与个人配置）。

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

## 紧急开关与卸载

- **紧急全局禁用**（无需修改配置文件）：设置环境变量 `DSH_PURGE_TANK_DISABLE=1` 后启动。
- **卸载**：先从 profile 的 `cordis.patch.yml` 中移除 `dsh-purge-tank` 覆盖项，再执行：

```bash
node scripts/install.mjs --surface desktop --uninstall --yes
```

---

## 许可证与署名

本项目基于 [Apache-2.0](LICENSE) 开源；上游来源与社区代码署名详见 [NOTICE](NOTICE)。
