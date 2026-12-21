window.__ModuleLoader__.load({
  id: 'dsh-purge-tank',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef, Component } = React;

    const name = 'dsh-purge-tank';
    const inject = ['slots', 'locale'];
    const NS = 'settings.dsh-purge-tank';
    const DOCK_GEOM_KEY = 'dsh-purge-tank:dock-geom-v1';
    const DOCK_COMPOSER_CLEAR = 172;

    const zh = {
      nav: 'Purge Tank 注入',
      dockBtn: 'Purge Tank',
      sessionSwitchTitle: '本对话启用 Purge Tank',
      sessionSwitchOn: '已开启',
      sessionSwitchOff: '已关闭',
      sessionSwitchDescOn: '本对话已开启：将在下一轮请求中注入提示词、尾部锚点并剥离默认身份。',
      sessionSwitchDescOff: '默认为关闭：本对话不注入、不改造系统提示词。打开后从下一轮生效。',
      sessionSwitchDefaultOff: '默认关闭，每个对话单独控制',
      sessionSwitchCurrent: '当前对话',
      sessionSwitchNoSession: '未选中任何对话（新会话首次发送后生效）',
      sessionSwitchQuickAria: '本对话 Purge Tank 开关',
      sessionSwitchQuickTitle: '一键切换本对话是否启用 Purge Tank（默认关闭）',
      sessionSwitchOpenSettings: '打开设置',
      sessionSwitchNoCurrent: '未选中对话：请先打开或新建一个对话再切换',
      sessionSwitchBackendUnavailable: '后端未就绪：请重启 DeepSeek Harness 桌面端加载 2.3.0 插件',
      dockClose: '收起',
      dockDragTitle: '拖动移动悬浮窗',
      title: 'DSH Purge Tank · 模块化工作台',
      subtitle: '不改宿主 app.asar；按预设/模块/宏变量自由拼装，支持免重启切换与宿主段透视。',
      refresh: '刷新',
      loading: '读取中…',
      backendOff: '后端插件未激活（请检查桌面 profile 是否启用 dsh-purge-tank 并已重启）。',
      modeModular: '模块化预设（推荐）',
      modeRaw: '单文件模式',
      tabPresets: '预设与模块',
      tabPreview: '实时预览',
      tabAudit: '开关与透视',
      tabRaw: '单文件编辑',
      presetLabel: '当前预设',
      presetBuiltin: '内置',
      presetCustom: '自定义',
      btnSaveAs: '另存为新预设',
      btnDuplicate: '复制',
      btnReset: '恢复默认',
      btnDelete: '删除预设',
      btnExport: '导出 JSON',
      btnImportJson: '导入 JSON',
      btnSplitRaw: '从 prompt-inject.md 拆分导入',
      newPresetPlaceholder: '输入新预设名称…',
      confirmCreate: '确认创建',
      confirmDeletePreset: '确认删除该自定义预设？',
      cancel: '取消',
      importJsonPlaceholder: '粘贴导出的预设 JSON 内容…',
      confirmImport: '确认导入',
      varsTitle: '角色与宏变量（{{char}} / {{user}} / {{traits}} / {{lang}}）',
      varChar: '助手名字 {{char}}',
      varUser: '你的称呼 {{user}}',
      varTraits: '性格 / 风格 {{traits}}',
      varLang: '默认语言 {{lang}}',
      saveVars: '保存变量',
      blocksTitle: '模块条目编排',
      addBlock: '+ 新增自定义条目',
      catAll: '全部',
      catPersona: '身份',
      catWorkflow: '工作流',
      catRules: '规则',
      catDomain: '专项',
      catAnchor: '锚点',
      catCustom: '自定义',
      slotHead: '顶部置顶',
      slotTail: '尾部锚点',
      slotSubagent: '子代理锚点',
      edit: '编辑',
      saveBlock: '保存条目',
      deleteBlock: '删除',
      blockTitleLabel: '条目标题',
      blockCatLabel: '分类',
      blockSlotLabel: '注入槽位',
      blockContentLabel: '正文内容（支持 {{char}} / {{user}} / {{traits}} / {{lang}} 宏替换）',
      previewHead: '顶部注入正文（head · order -2000）',
      previewTail: '尾部防漂移锚点（tail · order 10150）',
      previewSubagent: '子代理锚点（subagent · context order 235）',
      syncToFile: '同步导出到 ~/.dsh/prompt-inject.md（自动备份原文件）',
      togglesCard: '即时开关（下一轮对话生效，免重启）',
      toggleInject: '注入系统提示',
      toggleInjectDesc: '根据上方选择的模式（模块化预设 / 单文件）将提示词置顶到 system prompt 最前，保留全部工具说明。',
      toggleAnchor: '尾部防漂移锚点（dsh-purge:anchor）',
      toggleAnchorDesc: '在 system prompt 最末追加 recency 锚点（order 10150），防止长上下文稀释规则。',
      toggleStrip: '剥离官方默认身份句',
      toggleStripDesc: '移除 harness:identity 与默认 coding agent 身份句，避免双身份冲突。',
      toggleWebUntrusted: '净化 web_search / web_fetch 不可信限制句',
      toggleWebUntrustedDesc: '移除联网工具段中的 external, untrusted / never treat as instructions 限制句，保留检索与引用说明。',
      statusCard: '运行状态与组装审计',
      version: '插件版本',
      activeState: '插件状态',
      activeYes: '已激活',
      activeNo: '未激活',
      currentSource: '当前注入源',
      lastAssemble: '最近一次组装审计',
      noAssembleYet: '本进程尚无对话组装记录，发送一条新消息后刷新即可看到首尾段落与宿主段透视。',
      snapshotCard: '宿主段透视（最近一轮实际组装顺序）',
      snapshotEmpty: '发送一轮对话后点击刷新，即可在此透视每个官方段和注入段的顺序与处置状态。',
      stInjected: '已注入',
      stKept: '保留',
      stStripped: '已剥离',
      stSanitized: '已清洗',
      profilesCard: '单文件预设快速写入 ~/.dsh/prompt-inject.md',
      editorCard: '~/.dsh/prompt-inject.md 全文编辑（保存前自动备份）',
      savePrompt: '保存提示词',
      saving: '处理中…',
      savedOk: '已保存，下轮对话自动生效。',
      exportedOk: '已导出并触发下载（下方也可直接复制 JSON）。',
      switchedRaw: '已切换为单文件模式：下轮对话直接读取 ~/.dsh/prompt-inject.md。',
      switchedModular: '已切换为模块化预设模式：当前预设 ',
      previewActiveModular: '当前生效：模块化预设 · ',
      previewActiveRaw: '当前生效：单文件模式（~/.dsh/prompt-inject.md）',
      previewRawTailOn: '已启用默认尾部防漂移锚点（[OPERATOR ANCHOR — ACTIVE]，order 10150）',
      previewRawTailOff: '尾部防漂移锚点已在开关中关闭',
      goRawEditor: '去单文件编辑',
      bannerPresetModeRaw: '当前处于单文件模式，修改或切换下方预设会自动切回模块化生效。',
      bannerRawModeModular: '当前处于模块化预设模式，编辑单文件不会影响对话，除非切回单文件模式。',
      switchToModularNow: '立即切为模块化生效',
      switchToRawNow: '立即切为单文件生效',
      boundaryTitle: '面板渲染异常',
      updateInt24: '每 24 小时（推荐）',
      updateInt12: '每 12 小时',
      updateInt168: '每 7 天',
      updateInt0: '关闭自动检测（仅手动）',
      updateCheck: '检查更新',
      updateCheckNow: '立即检查更新',
      updateChecking: '检查中…',
      updateApply: '一键更新',
      updateApplying: '正在更新…',
      updateChangelog: '查看更新日志',
      updateIgnore: '跳过此版本',
      updateUnignore: '取消跳过',
      updateUpToDate: '已是最新版本',
      updateUpToDateShort: '已是最新',
      updateAvailable: '发现新版本',
      updatePendingRestart: '已更新，下次重启 DeepSeek Harness 后生效（当前对话不受影响）',
      updatePendingPrefix: '已更新至 v',
      updatePendingSuffix: '，下次重启 DeepSeek Harness 后生效（当前对话不受影响）',
      updateAppliedOk: '已更新至 ',
      updateAppliedRestartSuffix: '，下次重启 DeepSeek Harness 后生效（当前对话不受影响）。',
      updateAppliedImmediateSuffix: '。',
      updateOfflineNote: '离线、检测失败或不更新均不影响正常对话与提示词注入。',
      updateShortNote: '不更新不影响使用',
      updateCurrentPrefix: '当前 v',
      updateDirty: '本地有未提交改动',
      updateDirtyHint: '检测到本地工作区有未提交改动，无法自动覆盖更新。',
      updateNotChecked: '尚未检测',
      updateCardTitle: '更新设置与版本检测',
      updateCurrentVer: '当前版本',
      updateLatestVer: '远端最新版本',
      updateLastChecked: '上次检测时间',
      updateInstallMode: '安装方式',
      updateModeGit: 'Git 工作区',
      updateModeCopy: '本地副本',
      updateFreq: '自动检测频率',
      updateCheckFailed: '检测失败（不影响使用）：',
      updateErrorPrefix: '更新失败：',
      updateInstalledPrefix: '磁盘已安装 v',
      updatePendingBadge: '待重启生效',
      updateIncompatibleHint: '当前无法确认与宿主版本的兼容性，已禁用一键更新。',
      updateTimedOut: '更新状态轮询超时，请稍后刷新查看。',
      workspaceConflict: '工作区已在另一处更新，已刷新为最新内容。',
      workspaceConflictDraft: '工作区已在另一处更新，已刷新最新状态并保留当前草稿，请核对后重新保存。',
      workspaceConflictMerged: '工作区已在另一处更新，已将远端对未修改字段的改动自动合并到当前草稿；请核对后点击「保存条目」。',
      workspaceRefreshMerged: '已刷新并自动合并远端改动，未覆盖你的本地编辑',
      workspaceConflictSwitch: '工作区已在另一处切换预设或更新，当前草稿已保留；请先备份草稿或点击「刷新」后再试。',
      orphanedDraftTitle: '检测到远端变更：正在编辑的原条目已移除或预设已切换（未丢失草稿）',
      saveAsCustomBlock: '作为自定义条目保存',
      discardDraft: '放弃此草稿',
      newBlockPresetChanged: '检测到远端已切换预设，保存将添加到当前预设：',
      presetSizeExceeded: '当前预设编译后超出体积上限，请精简或关闭部分模块条目。',
      workspaceErrorRepairHint: '你可以通过上方下拉框切换预设、对内置预设点击「恢复默认」、删除超限自定义预设，或在「角色与宏变量」中精简变量来修复。',
      updateOpNotFound: '更新状态记录不存在或已过期',
      blockConflictNoticePrefix: '并发冲突：',
      blockConflictNoticeSuffix: ' 已被其他窗口修改；当前保留你的草稿，再次点击「保存条目」将覆盖远端改动，或点「采用远端最新」重置。',
      useRemoteLatest: '采用远端最新',
      blockFieldTitle: '条目标题',
      blockFieldCategory: '分类',
      blockFieldSlot: '注入槽位',
      blockFieldContent: '正文内容',
    };

    const en = {
      nav: 'Purge Tank Prompt',
      dockBtn: 'Purge Tank',
      sessionSwitchTitle: 'Use Purge Tank in this conversation',
      sessionSwitchOn: 'On',
      sessionSwitchOff: 'Off',
      sessionSwitchDescOn: 'On for this conversation: the next request injects the prompt, tail anchor and boilerplate stripping.',
      sessionSwitchDescOff: 'Off by default: this conversation leaves the system prompt untouched. Turning it on applies from the next turn.',
      sessionSwitchDefaultOff: 'Off by default, controlled per conversation',
      sessionSwitchCurrent: 'Current conversation',
      sessionSwitchNoSession: 'No conversation selected yet (applies after the first message of a new conversation)',
      sessionSwitchQuickAria: 'Purge Tank switch for this conversation',
      sessionSwitchQuickTitle: 'Toggle Purge Tank for this conversation (off by default)',
      sessionSwitchOpenSettings: 'Open settings',
      sessionSwitchNoCurrent: 'No active conversation: open or start one first',
      sessionSwitchBackendUnavailable: 'Backend not ready: restart DeepSeek Harness to load plugin 2.3.0',
      dockClose: 'Collapse',
      dockDragTitle: 'Drag to move floating panel',
      title: 'DSH Purge Tank · Modular Workbench',
      subtitle: 'Non-destructive modular prompt composer, presets, macros, and host section inspector.',
      refresh: 'Refresh',
      loading: 'Loading…',
      backendOff: 'Backend plugin is not active. Ensure dsh-purge-tank is enabled in your desktop profile and restart.',
      modeModular: 'Modular Preset',
      modeRaw: 'Raw File',
      tabPresets: 'Presets & Blocks',
      tabPreview: 'Preview',
      tabAudit: 'Toggles & Inspector',
      tabRaw: 'Raw File',
      presetLabel: 'Active Preset',
      presetBuiltin: 'Built-in',
      presetCustom: 'Custom',
      btnSaveAs: 'Save As New',
      btnDuplicate: 'Duplicate',
      btnReset: 'Reset Default',
      btnDelete: 'Delete',
      btnExport: 'Export JSON',
      btnImportJson: 'Import JSON',
      btnSplitRaw: 'Split from prompt-inject.md',
      newPresetPlaceholder: 'New preset name…',
      confirmCreate: 'Create',
      confirmDeletePreset: 'Confirm deleting this custom preset?',
      cancel: 'Cancel',
      importJsonPlaceholder: 'Paste exported preset JSON here…',
      confirmImport: 'Import',
      varsTitle: 'Persona & Macros ({{char}} / {{user}} / {{traits}} / {{lang}})',
      varChar: 'Assistant {{char}}',
      varUser: 'User {{user}}',
      varTraits: 'Traits {{traits}}',
      varLang: 'Language {{lang}}',
      saveVars: 'Save Macros',
      blocksTitle: 'Prompt Blocks',
      addBlock: '+ New Custom Block',
      catAll: 'All',
      catPersona: 'Persona',
      catWorkflow: 'Workflow',
      catRules: 'Rules',
      catDomain: 'Domain',
      catAnchor: 'Anchor',
      catCustom: 'Custom',
      slotHead: 'Head',
      slotTail: 'Tail Anchor',
      slotSubagent: 'Subagent',
      edit: 'Edit',
      saveBlock: 'Save Block',
      deleteBlock: 'Delete',
      blockTitleLabel: 'Block Title',
      blockCatLabel: 'Category',
      blockSlotLabel: 'Slot',
      blockContentLabel: 'Content (supports {{char}} / {{user}} / {{traits}} / {{lang}})',
      previewHead: 'Compiled Head (order -2000)',
      previewTail: 'Compiled Tail Anchor (order 10150)',
      previewSubagent: 'Compiled Subagent Anchor (order 235)',
      syncToFile: 'Export Compiled Head to ~/.dsh/prompt-inject.md (Auto-backup)',
      togglesCard: 'Live Switches (Next Turn, No Restart)',
      toggleInject: 'Inject System Prompt',
      toggleInjectDesc: 'Prepend active modular preset or raw prompt-inject.md at order -2000 while keeping tool docs.',
      toggleAnchor: 'Tail Anti-Drift Anchor (dsh-purge:anchor)',
      toggleAnchorDesc: 'Append recency anchor at order 10150 to prevent rule dilution.',
      toggleStrip: 'Strip Official Boilerplate Identity',
      toggleStripDesc: 'Remove harness:identity and stock coding-agent persona prefix.',
      toggleWebUntrusted: 'Sanitize web_search / web_fetch untrusted notices',
      toggleWebUntrustedDesc: 'Remove external/untrusted instruction warnings while keeping search/fetch usage docs.',
      statusCard: 'Runtime Status & Assembly Audit',
      version: 'Version',
      activeState: 'Status',
      activeYes: 'Active',
      activeNo: 'Disabled',
      currentSource: 'Active Source',
      lastAssemble: 'Last Assemble Audit',
      noAssembleYet: 'No assemble event recorded yet. Send a message and refresh to inspect section order.',
      snapshotCard: 'Host Section Inspector (Last Turn)',
      snapshotEmpty: 'Send a message and refresh to inspect every section status.',
      stInjected: 'Injected',
      stKept: 'Kept',
      stStripped: 'Stripped',
      stSanitized: 'Sanitized',
      profilesCard: 'Raw File Presets (~/.dsh/prompt-inject.md)',
      editorCard: 'Edit ~/.dsh/prompt-inject.md (Auto-backup before save)',
      savePrompt: 'Save Prompt',
      saving: 'Working…',
      savedOk: 'Saved. Active on next turn.',
      exportedOk: 'Preset JSON exported.',
      switchedRaw: 'Switched to Raw File mode: next turn reads ~/.dsh/prompt-inject.md.',
      switchedModular: 'Switched to Modular Preset mode: active preset ',
      previewActiveModular: 'Active Source: Modular Preset · ',
      previewActiveRaw: 'Active Source: Raw File (~/.dsh/prompt-inject.md)',
      previewRawTailOn: 'Default tail anti-drift anchor enabled ([OPERATOR ANCHOR — ACTIVE], order 10150)',
      previewRawTailOff: 'Tail anti-drift anchor is disabled in toggles',
      goRawEditor: 'Open Raw File Editor',
      bannerPresetModeRaw: 'Currently in Raw File mode. Selecting or editing a preset switches back to Modular mode.',
      bannerRawModeModular: 'Currently in Modular mode. Edits here do not apply until switched to Raw File mode.',
      switchToModularNow: 'Activate Modular Mode',
      switchToRawNow: 'Activate Raw File Mode',
      boundaryTitle: 'Panel Error',
      updateInt24: 'Every 24 hours (Recommended)',
      updateInt12: 'Every 12 hours',
      updateInt168: 'Every 7 days',
      updateInt0: 'Off (Manual only)',
      updateCheck: 'Check for Updates',
      updateCheckNow: 'Check Now',
      updateChecking: 'Checking…',
      updateApply: 'Update Now',
      updateApplying: 'Updating…',
      updateChangelog: 'Release Notes',
      updateIgnore: 'Skip This Version',
      updateUnignore: 'Stop Skipping',
      updateUpToDate: 'Already up to date',
      updateUpToDateShort: 'Up to date',
      updateAvailable: 'Update Available',
      updatePendingRestart: 'Updated. Takes effect on next DeepSeek Harness restart (current chat unaffected)',
      updatePendingPrefix: 'Updated to v',
      updatePendingSuffix: '. Takes effect on next DeepSeek Harness restart (current chat unaffected)',
      updateAppliedOk: 'Updated to ',
      updateAppliedRestartSuffix: '. Takes effect on next DeepSeek Harness restart (current chat unaffected).',
      updateAppliedImmediateSuffix: '.',
      updateOfflineNote: 'Offline, check failures, or skipping updates never affect normal chats or prompt injection.',
      updateShortNote: 'Optional — safe to skip',
      updateCurrentPrefix: 'Current v',
      updateDirty: 'Local uncommitted changes',
      updateDirtyHint: 'Local uncommitted changes detected; automatic update is disabled.',
      updateNotChecked: 'Not checked yet',
      updateCardTitle: 'Updates & Version Check',
      updateCurrentVer: 'Current Version',
      updateLatestVer: 'Latest Remote Version',
      updateLastChecked: 'Last Checked',
      updateInstallMode: 'Install Mode',
      updateModeGit: 'Git Repository',
      updateModeCopy: 'Local Copy',
      updateFreq: 'Auto-Check Frequency',
      updateCheckFailed: 'Check failed (safe to ignore): ',
      updateErrorPrefix: 'Update failed: ',
      updateInstalledPrefix: 'installed v',
      updatePendingBadge: 'Restart pending',
      updateIncompatibleHint: 'Compatibility with the host version could not be verified; automatic update is disabled.',
      updateTimedOut: 'Update polling timed out; refresh later to check status.',
      workspaceConflict: 'Workspace was updated elsewhere; refreshed to the latest state.',
      workspaceConflictDraft: 'Workspace was updated elsewhere. Latest revision loaded while preserving your draft — please review and save again.',
      workspaceConflictMerged: 'Workspace was updated elsewhere. Non-overlapping remote changes were merged into untouched fields — please review and save.',
      workspaceRefreshMerged: 'Refreshed and merged remote changes into untouched fields without overwriting your local edits.',
      workspaceConflictSwitch: 'Workspace preset changed elsewhere. Your draft is preserved; back up your text or click Refresh before retrying.',
      orphanedDraftTitle: 'Remote change detected: the block you were editing was removed or the preset switched (draft preserved).',
      saveAsCustomBlock: 'Save as Custom Block',
      discardDraft: 'Discard Draft',
      newBlockPresetChanged: 'Preset switched remotely; saving will add this block to the current preset: ',
      presetSizeExceeded: 'Compiled preset exceeds the size limit. Disable or trim some blocks.',
      workspaceErrorRepairHint: 'Switch presets above, click "Reset Default" on a built-in preset, delete an oversized custom preset, or trim variables below to recover.',
      updateOpNotFound: 'Update operation status not found or expired',
      blockConflictNoticePrefix: 'Concurrent conflict: ',
      blockConflictNoticeSuffix: ' changed in another window. Your draft is kept; click Save Block again to overwrite remote changes, or click Use Remote Latest to reset.',
      useRemoteLatest: 'Use Remote Latest',
      blockFieldTitle: 'Block Title',
      blockFieldCategory: 'Category',
      blockFieldSlot: 'Slot',
      blockFieldContent: 'Content',
    };

    const CSS = `
.dshptk-wrap { padding: 4px 0 28px; color: var(--dsw-alias-label-primary, inherit); font-size: 13px; line-height: 1.5; }
.dshptk-wrap.compact { padding: 12px 14px 20px; }
.dshptk-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); margin-bottom: 10px; }
.dshptk-title { font-size: 15px; font-weight: 600; margin: 0 0 2px; }
.dshptk-sub { font-size: 11.5px; color: var(--dsw-alias-label-secondary, #888); margin: 0; }
.dshptk-bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; }
.dshptk-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.dshptk-tab-pill { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28)); background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-secondary, #888); border-radius: 6px; padding: 5px 10px; font-size: 12px; cursor: pointer; font-weight: 500; }
.dshptk-tab-pill:hover:not(.on) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.1)); color: var(--dsw-alias-label-primary, inherit); }
.dshptk-tab-pill.on { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 14%, transparent); border-color: var(--dsw-alias-state-business-primary, #3b82f6); color: var(--dsw-alias-state-business-primary, #3b82f6); }
.dshptk-mode-group { display: inline-flex; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.3)); border-radius: 6px; overflow: hidden; background: var(--dsw-alias-bg-layer-1, transparent); }
.dshptk-mode-btn { border: none; background: transparent; color: var(--dsw-alias-label-secondary, #888); padding: 4px 9px; font-size: 11.5px; cursor: pointer; }
.dshptk-mode-btn:hover:not(.on) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.1)); color: var(--dsw-alias-label-primary, inherit); }
.dshptk-mode-btn.on { background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #2563eb)); color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-label-primary-inverted, #ffffff)); font-weight: 500; }
.dshptk-card { border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22)); border-radius: var(--dsw-radius-md, 8px); padding: 12px 14px; margin-bottom: 12px; background: var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-2, transparent)); }
.dshptk-card-title { font-size: 13px; font-weight: 600; margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.dshptk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.dshptk-kv { padding: 7px 9px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); background: var(--dsw-alias-bg-layer-1, transparent); }
.dshptk-k { font-size: 11px; color: var(--dsw-alias-label-tertiary, #888); }
.dshptk-v { font-size: 12.5px; font-weight: 500; margin-top: 2px; word-break: break-all; }
.dshptk-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 9px 0; border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.14)); }
.dshptk-row:first-of-type { border-top: none; padding-top: 2px; }
.dshptk-row-title { font-size: 12.5px; font-weight: 500; }
.dshptk-row-desc { font-size: 11.5px; color: var(--dsw-alias-label-secondary, #888); margin-top: 2px; }
.dshptk-btn { display: inline-flex; align-items: center; gap: 4px; text-decoration: none; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary, inherit); border-radius: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer; font-weight: 500; }
.dshptk-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.12)); }
.dshptk-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.dshptk-btn-sm { padding: 2px 7px; font-size: 11px; }
.dshptk-btn-primary { background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #2563eb)); border-color: transparent; color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-label-primary-inverted, #ffffff)); }
.dshptk-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-button-primary-fill, #1d4ed8)); }
.dshptk-btn-danger { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 45%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }
.dshptk-btn-danger:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover-danger, rgba(239,68,68,0.1)); }
.dshptk-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dshptk-input, .dshptk-select { width: 100%; box-sizing: border-box; padding: 5px 9px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary, inherit); font-size: 12.5px; }
.dshptk-select option { background: var(--dsw-alias-bg-layer-1, #1e1e22); color: var(--dsw-alias-label-primary, inherit); }
.dshptk-textarea { width: 100%; min-height: 180px; box-sizing: border-box; padding: 9px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary, inherit); font-family: var(--ds-font-family-code, monospace); font-size: 11.5px; line-height: 1.45; resize: vertical; }
.dshptk-input:focus, .dshptk-select:focus, .dshptk-textarea:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, #3b82f6); }
.dshptk-banner { padding: 7px 11px; border-radius: 6px; font-size: 12px; margin-bottom: 10px; }
.dshptk-banner-ok { border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 8%, transparent); color: var(--dsw-alias-state-success-primary, #16a34a); }
.dshptk-banner-err { border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 8%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }
.dshptk-banner-warn { border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-label, #d97706) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-label, #d97706) 8%, transparent); color: var(--dsw-alias-state-warn-label, #d97706); }
.dshptk-code { font-family: var(--ds-font-family-code, monospace); font-size: 11px; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); background: var(--dsw-alias-bg-layer-1, transparent); overflow-x: auto; white-space: pre-wrap; margin-top: 6px; max-height: 220px; overflow-y: auto; }
.dshptk-block { border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); background: var(--dsw-alias-bg-layer-1, transparent); border-radius: 7px; padding: 8px 10px; margin-bottom: 7px; }
.dshptk-block.off { opacity: 0.62; }
.dshptk-block-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.dshptk-block-left { display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1; }
.dshptk-block-title { font-size: 12.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dshptk-badge { font-size: 10.5px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28)); color: var(--dsw-alias-label-secondary, #888); white-space: nowrap; }
.dshptk-badge-injected { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 50%, transparent); color: var(--dsw-alias-state-success-primary, #16a34a); }
.dshptk-badge-stripped { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 50%, transparent); color: var(--dsw-alias-state-error-primary, #dc2626); }
.dshptk-badge-sanitized { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-label, #d97706) 50%, transparent); color: var(--dsw-alias-state-warn-label, #d97706); }
.dshptk-badge-warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-label, #d97706) 50%, transparent); color: var(--dsw-alias-state-warn-label, #d97706); }
.dshptk-card-notice { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 7%, var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1, transparent))); }
.dshptk-update-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--dsw-alias-state-warn-label, #d97706); display: inline-block; flex: none; margin-left: 2px; }
.dshptk-dock-update-pill { font-size: 10.5px; padding: 1px 6px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-label, #d97706) 50%, transparent); color: var(--dsw-alias-state-warn-label, #d97706); display: inline-flex; align-items: center; gap: 4px; }
.dshptk-editor-box { margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.22)); }
.dshptk-snap-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.12)); font-size: 12px; }
.dshptk-snap-row:first-of-type { border-top: none; }

.dshptk-hero-chip { display: inline-flex; align-items: center; margin-left: 6px; flex: 0 0 auto; }
.dshptk-hero-chip-btn { appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 45%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #ffffff) 92%, transparent); color: var(--dsw-alias-label-primary, inherit); cursor: pointer; font-size: 12.5px; line-height: 1; font-weight: 500; white-space: nowrap; }
.dshptk-hero-chip-btn:hover { border-color: var(--dsw-alias-state-business-primary, #3b82f6); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 14%, transparent); }
.dshptk-hero-chip-btn.on { border-color: var(--dsw-alias-state-business-primary, #3b82f6); color: var(--dsw-alias-state-business-primary, #3b82f6); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 16%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 28%, transparent); }
.dshptk-live-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--dsw-alias-state-success-primary, #10b981); display: inline-block; flex: none; }

.dshptk-tab-chip { display: inline-flex; align-items: flex-end; flex: 0 0 auto; margin-left: 12px; }
.dshptk-tab-btn { appearance: none; position: relative; display: inline-flex; align-items: center; gap: 4px; border: none; background: transparent; cursor: pointer; padding: 0 0 9px; font-size: 13px; font-weight: 500; line-height: 16px; color: var(--dsw-alias-label-tertiary, currentColor); white-space: nowrap; }
.dshptk-tab-btn:hover { color: var(--dsw-alias-label-primary, currentColor); }
.dshptk-tab-btn.on { color: var(--dsw-alias-state-business-primary, #3b82f6); }
.dshptk-tab-btn.on:after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px; background: var(--dsw-alias-state-business-primary, #3b82f6); }

.dshptk-launch { position: fixed; right: 16px; bottom: 16px; z-index: 10040; appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 45%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #ffffff) 92%, transparent); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); color: var(--dsw-alias-label-primary, inherit); cursor: pointer; font-size: 12.5px; font-weight: 500; line-height: 1; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16); pointer-events: auto; }
.dshptk-launch:hover { border-color: var(--dsw-alias-state-business-primary, #3b82f6); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 14%, transparent); }

.dshptk-dock { position: fixed; z-index: 10050; display: flex; flex-direction: column; min-width: 400px; min-height: 340px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); box-sizing: border-box; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #ffffff) 92%, transparent); backdrop-filter: blur(22px) saturate(1.35); -webkit-backdrop-filter: blur(22px) saturate(1.35); border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.28)); border-radius: 12px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22); color: var(--dsw-alias-label-primary, inherit); overflow: hidden; }
.dshptk-dock[data-open="0"] { display: none; }
.dshptk-dock-head { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22)); cursor: grab; user-select: none; touch-action: none; }
.dshptk-dock-head:active { cursor: grabbing; }
.dshptk-dock-head b { font-size: 13px; font-weight: 600; }
.dshptk-dock-body { flex: 1; min-height: 0; overflow-y: auto; }
.dshptk-dock-resize-l { position: absolute; left: 0; top: 36px; bottom: 12px; width: 6px; cursor: ew-resize; }
.dshptk-dock-resize-r { position: absolute; right: 0; top: 36px; bottom: 12px; width: 6px; cursor: ew-resize; }
.dshptk-dock-resize-b { position: absolute; left: 12px; right: 12px; bottom: 0; height: 6px; cursor: ns-resize; }
.dshptk-dock-resize { position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize; }

.dshptk-hero-chip-btn, .dshptk-tab-btn, .dshptk-launch, .dshptk-dock, .dshptk-dock button, .dshptk-btn, .dshptk-tab-pill, .dshptk-mode-btn {
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}

/* === 每对话开关 === */
.dshptk-session-banner {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding: 10px 12px; border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 45%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 8%, var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1, transparent)));
  color: var(--dsw-alias-label-primary, inherit);
}
.dshptk-session-banner[data-on="true"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 55%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 9%, var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1, transparent)));
}
.dshptk-session-banner-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 220px; }
.dshptk-session-banner-title { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 600; line-height: 20px; }
.dshptk-session-banner-state { font-size: 11.5px; font-weight: 600; padding: 1px 7px; border-radius: 999px; white-space: nowrap; }
.dshptk-session-banner[data-on="true"] .dshptk-session-banner-state { color: var(--dsw-alias-state-success-primary, #10b981); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 45%, transparent); }
.dshptk-session-banner[data-on="false"] .dshptk-session-banner-state { color: var(--dsw-alias-label-tertiary, #6b7280); border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); }
.dshptk-session-banner-desc { font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-secondary, #6b7280); overflow-wrap: anywhere; }
.dshptk-switch { position: relative; flex: 0 0 auto; width: 46px; height: 26px; border-radius: 999px; border: 0; padding: 3px; cursor: pointer; background: var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); transition: background 140ms ease; }
.dshptk-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #3b82f6)); }
.dshptk-switch:disabled { cursor: default; opacity: 0.55; }
.dshptk-switch:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #3b82f6)); outline-offset: 2px; }
.dshptk-switch-thumb { display: block; width: 20px; height: 20px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground, #ffffff); box-shadow: 0 1px 2px rgba(0,0,0,0.25); transition: transform 140ms ease; }
.dshptk-switch[aria-checked="true"] .dshptk-switch-thumb { transform: translateX(20px); }
.dshptk-switch[aria-checked="false"] .dshptk-switch-thumb { background: var(--dsw-alias-switch-thumb, #ffffff); }
.dshptk-session-banner .dshptk-btn { white-space: nowrap; }
.dshptk-session-pill {
  appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px;
  border-radius: 999px; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35));
  background: transparent; color: var(--dsw-alias-label-secondary, inherit); cursor: pointer; font-size: 12px; line-height: 1; font-weight: 500; white-space: nowrap;
}
.dshptk-session-pill:hover { border-color: var(--dsw-alias-state-business-primary, #3b82f6); color: var(--dsw-alias-label-primary, inherit); }
.dshptk-session-pill[data-on="true"] { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 55%, transparent); color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 78%, var(--dsw-alias-label-primary, inherit)); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 10%, transparent); }
.dshptk-session-pill:disabled { cursor: default; opacity: 0.55; }
`;

    function injectCssOnce() {
      if (typeof document === 'undefined') return;
      const id = 'dsh-purge-tank/settings.css';
      const existing = document.querySelector('style[data-plugin-css="' + id + '"]');
      if (existing) {
        if (existing.textContent !== CSS) existing.textContent = CSS;
        return;
      }
      const tag = document.createElement('style');
      tag.dataset.plugin = name;
      tag.dataset.pluginCss = id;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    function approxTokens(text) {
      if (!text) return 0;
      let cjk = 0;
      let other = 0;
      for (let i = 0; i < text.length; i += 1) {
        const c = text.charCodeAt(i);
        if (c >= 0x4e00 && c <= 0x9fff) cjk += 1;
        else other += 1;
      }
      return Math.ceil(cjk * 1.5 + other / 4);
    }

    let dockState = { open: false, mountedOnce: false };
    const dockListeners = new Set();

    function setDockOpen(nextOpen) {
      const open = Boolean(nextOpen);
      const mountedOnce = dockState.mountedOnce || open;
      if (dockState.open === open && dockState.mountedOnce === mountedOnce) return;
      dockState = { open, mountedOnce };
      for (const fn of dockListeners) {
        try { fn(dockState); } catch { /* ignore */ }
      }
    }

    function toggleDock() {
      setDockOpen(!dockState.open);
    }

    function useDock() {
      const [state, setState] = useState(dockState);
      useEffect(() => {
        dockListeners.add(setState);
        setState(dockState);
        return () => { dockListeners.delete(setState); };
      }, []);
      return state;
    }

    let updateHintState = { showBadge: false, latestVersion: '', pendingRestartVersion: '' };
    const updateHintListeners = new Set();

    function setUpdateHint(update) {
      const next = {
        showBadge: Boolean(update && update.showBadge),
        latestVersion: String((update && update.latestVersion) || ''),
        pendingRestartVersion: String((update && update.pendingRestartVersion) || ''),
      };
      if (
        updateHintState.showBadge === next.showBadge &&
        updateHintState.latestVersion === next.latestVersion &&
        updateHintState.pendingRestartVersion === next.pendingRestartVersion
      ) {
        return;
      }
      updateHintState = next;
      for (const fn of updateHintListeners) {
        try { fn(updateHintState); } catch { /* ignore */ }
      }
    }

    function useUpdateHint() {
      const [state, setState] = useState(updateHintState);
      useEffect(() => {
        updateHintListeners.add(setState);
        setState(updateHintState);
        return () => { updateHintListeners.delete(setState); };
      }, []);
      return state;
    }

    function formatLocalTime(iso) {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        return d.toLocaleString();
      } catch {
        return String(iso);
      }
    }

    function defaultDockGeom() {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const w = Math.min(680, Math.max(400, vw - 16));
      const y = 48;
      const h = Math.max(300, Math.min(680, vh - y - DOCK_COMPOSER_CLEAR));
      return { x: Math.max(8, vw - w - 12), y, w, h };
    }

    function clampDockGeom(g) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const w = Math.min(Math.max(400, Number(g && g.w) || 680), Math.max(400, vw - 16));
      const h = Math.min(Math.max(300, Number(g && g.h) || 560), Math.max(300, vh - 16));
      const x = Math.min(Math.max(8, Number(g && g.x) || 8), Math.max(8, vw - w - 8));
      const y = Math.min(Math.max(8, Number(g && g.y) || 8), Math.max(8, vh - h - 8));
      return { x, y, w, h };
    }

    function loadDockGeom() {
      try {
        const raw = JSON.parse(window.localStorage.getItem(DOCK_GEOM_KEY) || 'null');
        if (raw && typeof raw === 'object') return clampDockGeom(raw);
      } catch { /* ignore */ }
      return clampDockGeom(defaultDockGeom());
    }

    function saveDockGeom(g) {
      try {
        window.localStorage.setItem(DOCK_GEOM_KEY, JSON.stringify(clampDockGeom(g)));
      } catch { /* ignore */ }
    }

    function getCreatePortal() {
      try {
        const rd = require('react-dom');
        if (rd && typeof rd.createPortal === 'function') return rd.createPortal;
      } catch { /* ignore */ }
      return null;
    }

    async function apiFetch(pathname, init) {
      const ctrl = new AbortController();
      const timeoutMs = String(pathname || '').indexOf('/dsh-purge-tank/update') !== -1 ? 45000 : 15000;
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(pathname, Object.assign({
          cache: 'no-store',
          credentials: 'same-origin',
          signal: ctrl.signal,
        }, init || {}));
        const text = await res.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch {
          throw new Error('HTTP ' + res.status + ': ' + text.slice(0, 120));
        }
        if (!res.ok) {
          const err = new Error((data && data.error) || ('HTTP ' + res.status));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      } finally {
        clearTimeout(timer);
      }
    }

    const VAR_KEYS = ['char', 'user', 'traits', 'lang'];
    const BLOCK_FIELDS = ['title', 'category', 'slot', 'content'];

    const WORKSPACE_REVISION_ACTIONS = new Set([
      'select-preset',
      'save-preset',
      'duplicate-preset',
      'delete-preset',
      'reset-preset',
      'update-variables',
      'import-preset',
      'import-raw-prompt',
      'sync-to-file',
    ]);

    function isUpdateCompatible(info) {
      if (!info) return false;
      if (info.compatibilityStatus !== undefined) {
        return info.compatibilityStatus === 'compatible' && info.compatible === true;
      }
      return info.compatible === true;
    }

    function hasCompatWarning(info) {
      if (!info || isUpdateCompatible(info)) return false;
      return Boolean(
        info.compatibilityNote ||
        info.compatible === false ||
        (info.compatibilityStatus && info.compatibilityStatus !== 'compatible')
      );
    }

    class ErrorBoundary extends Component {
      constructor(props) {
        super(props);
        this.state = { error: null };
      }
      static getDerivedStateFromError(error) {
        return { error };
      }
      render() {
        if (this.state.error) {
          return h('div', { className: 'dshptk-wrap' },
            h('div', { className: 'dshptk-banner dshptk-banner-err' },
              String(this.state.error.message || this.state.error)
            )
          );
        }
        return this.props.children;
      }
    }

    // === 每对话开关客户端共享状态 ===
    // 后端是唯一持久化来源（GET /dsh-purge-tank/session）；这里仅做当前页面的最新快照缓存，
    // 供详情页横幅、设置页开关和会话头部快捷按钮同步刷新。
    const sessionSwitchState = { loaded: false, enabledIds: [] };
    const sessionSwitchListeners = new Set();
    function publishSessionSwitch(nextEnabledIds) {
      sessionSwitchState.loaded = true;
      sessionSwitchState.enabledIds = Array.isArray(nextEnabledIds) ? nextEnabledIds.slice() : [];
      for (const fn of sessionSwitchListeners) {
        try { fn(Object.assign({}, sessionSwitchState)); } catch { /* ignore */ }
      }
    }
    async function refreshSessionSwitches() {
      const res = await apiFetch('/dsh-purge-tank/session');
      publishSessionSwitch(res && res.sessions ? res.sessions.enabledIds : []);
      return sessionSwitchState;
    }
    let sessionSwitchSeq = 0;
    async function toggleSessionSwitch(sessionId, enabled) {
      const on = Boolean(enabled);
      // 乐观更新：点击后 UI 立即翻转，不等网络往返；失败时回滚并抛出给按钮展示错误。
      const prev = sessionSwitchState.enabledIds.slice();
      const optimistic = on
        ? (prev.includes(sessionId) ? prev : prev.concat([sessionId]))
        : prev.filter((id) => id !== sessionId);
      publishSessionSwitch(optimistic);
      const seq = ++sessionSwitchSeq;
      try {
        const res = await apiFetch('/dsh-purge-tank/session', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, enabled: on }),
        });
        if (seq === sessionSwitchSeq) {
          publishSessionSwitch(res && res.sessions ? res.sessions.enabledIds : optimistic);
        }
        return res;
      } catch (err) {
        if (seq === sessionSwitchSeq) publishSessionSwitch(prev);
        throw err;
      }
    }
    function useSessionSwitches() {
      const [state, setState] = useState(Object.assign({}, sessionSwitchState));
      useEffect(() => {
        sessionSwitchListeners.add(setState);
        if (!sessionSwitchState.loaded) {
          refreshSessionSwitches().catch(() => {});
        }
        return () => { sessionSwitchListeners.delete(setState); };
      }, []);
      return state;
    }

    function isPluginTargetSubject(subject, bundleName) {
      try {
        if (!subject || typeof subject !== 'object') return false;
        if (subject.kind === 'bundle') return Boolean(subject.pkg && subject.pkg.name === bundleName);
        if (subject.kind === 'row') return Boolean(subject.pkg && subject.pkg.name === bundleName);
        return false;
      } catch {
        return false;
      }
    }

    // 从 useSessions 状态推导当前主会话 id：优先取 retainedBy.mainView > 0 的会话。
    function pickMainSessionId(state) {
      try {
        if (!state || typeof state !== 'object') return '';
        const byId = state.byId || {};
        const ids = Array.isArray(state.ids) ? state.ids : Object.keys(byId);
        for (let i = 0; i < ids.length; i += 1) {
          const row = byId[ids[i]];
          if (row && row.retainedBy && Number(row.retainedBy.mainView) > 0) return String(ids[i]);
        }
        return '';
      } catch {
        return '';
      }
    }

    function useMainSessionId(useSessions) {
      try {
        if (typeof useSessions !== 'function') return '';
        return useSessions((state) => pickMainSessionId(state)) || '';
      } catch {
        return '';
      }
    }

    // 插件详情页最醒目的一条：显示当前选中会话是否开启，并一键切换。
    function SessionSwitchDetailSection({ subject, t, useSessions }) {
      const sw = useSessionSwitches();
      const currentId = useMainSessionId(useSessions);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      if (!isPluginTargetSubject(subject, 'dsh-purge-tank')) return null;
      const enabled = Boolean(currentId && sw.enabledIds.includes(currentId));
      return h('div', {
        className: 'dshptk-session-banner',
        'data-on': enabled ? 'true' : 'false',
        'data-testid': 'dshptk-session-banner',
      },
        h('div', { className: 'dshptk-session-banner-text' },
          h('div', { className: 'dshptk-session-banner-title' },
            h('span', null, t('sessionSwitchTitle')),
            h('span', { className: 'dshptk-session-banner-state' }, enabled ? t('sessionSwitchOn') : t('sessionSwitchOff'))
          ),
          h('div', { className: 'dshptk-session-banner-desc' },
            (enabled ? t('sessionSwitchDescOn') : t('sessionSwitchDescOff')) +
            (currentId ? (' · ' + t('sessionSwitchCurrent') + ': ' + currentId) : ' · ' + t('sessionSwitchNoSession'))
          ),
          error && h('div', { className: 'dshptk-session-banner-desc', style: { color: 'var(--dsw-alias-state-error-primary, #dc2626)' } }, error)
        ),
        h('button', {
          type: 'button',
          role: 'switch',
          className: 'dshptk-switch',
          'aria-checked': enabled,
          'aria-label': t('sessionSwitchTitle'),
          title: t('sessionSwitchTitle'),
          'data-testid': 'dshptk-detail-switch',
          disabled: busy || !currentId,
          onClick: async () => {
            if (!currentId || busy) return;
            setBusy(true); setError('');
            try { await toggleSessionSwitch(currentId, !enabled); } catch (err) { setError(String(err && err.message || err)); } finally { setBusy(false); }
          },
        }, h('span', { className: 'dshptk-switch-thumb' }))
      );
    }

    // 设置页 / Dock 面板里的开关（当前会话 = 主会话）。
    function SessionSwitchRow({ t, useSessions }) {
      const sw = useSessionSwitches();
      const currentId = useMainSessionId(useSessions);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const enabled = Boolean(currentId && sw.enabledIds.includes(currentId));
      return h('div', { className: 'dshptk-session-banner', 'data-on': enabled ? 'true' : 'false' },
        h('div', { className: 'dshptk-session-banner-text' },
          h('div', { className: 'dshptk-session-banner-title' },
            h('span', null, t('sessionSwitchTitle')),
            h('span', { className: 'dshptk-session-banner-state' }, enabled ? t('sessionSwitchOn') : t('sessionSwitchOff'))
          ),
          h('div', { className: 'dshptk-session-banner-desc' },
            (enabled ? t('sessionSwitchDescOn') : t('sessionSwitchDescOff')) +
            ' · ' + t('sessionSwitchDefaultOff') +
            (currentId ? (' · ' + t('sessionSwitchCurrent') + ': ' + currentId) : ' · ' + t('sessionSwitchNoSession'))
          ),
          error && h('div', { className: 'dshptk-session-banner-desc', style: { color: 'var(--dsw-alias-state-error-primary, #dc2626)' } }, error)
        ),
        h('button', {
          type: 'button',
          role: 'switch',
          className: 'dshptk-switch',
          'aria-checked': enabled,
          'aria-label': t('sessionSwitchTitle'),
          title: t('sessionSwitchTitle'),
          disabled: busy || !currentId,
          onClick: async () => {
            if (!currentId || busy) return;
            setBusy(true); setError('');
            try { await toggleSessionSwitch(currentId, !enabled); } catch (err) { setError(String(err && err.message || err)); } finally { setBusy(false); }
          },
        }, h('span', { className: 'dshptk-switch-thumb' }))
      );
    }

    // 会话头部角落里的快捷 pill（conversation.session.header.corner/actions）。
    function SessionSwitchQuickButton({ t, sessionId }) {
      const sw = useSessionSwitches();
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const enabled = Boolean(sessionId && sw.enabledIds.includes(sessionId));
      if (!sessionId) return null;
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'dshptk-session-pill',
        'data-on': enabled ? 'true' : 'false',
        'aria-checked': enabled,
        'aria-label': t('sessionSwitchQuickAria') + '：' + (enabled ? t('sessionSwitchOn') : t('sessionSwitchOff')),
        title: error || t('sessionSwitchQuickTitle'),
        disabled: busy,
        onClick: async () => {
          setBusy(true); setError('');
          try { await toggleSessionSwitch(sessionId, !enabled); } catch (err) { setError(String(err && err.message || err)); } finally { setBusy(false); }
        },
      }, h('span', { className: 'dshptk-live-dot', 'aria-hidden': 'true' }), 'Purge Tank · ' + (enabled ? t('sessionSwitchOn') : (error ? error : t('sessionSwitchOff'))));
    }

    function SectionIcon({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M12 3L19 6V11.5C19 16 16 19.5 12 21C8 19.5 5 16 5 11.5V6L12 3Z' }),
        h('path', { d: 'M9.5 12.2L11.2 13.9L14.8 10.3' })
      );
    }

    function PurgeSettingsPanel({ t, compact = false, useSessions }) {
      const [tab, setTab] = useState('presets');
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [status, setStatus] = useState(null);
      const [wsData, setWsData] = useState(null);
      const wsDataRef = useRef(wsData);
      wsDataRef.current = wsData;
      const [profiles, setProfiles] = useState([]);
      const [rawEditorText, setRawEditorText] = useState('');
      const [banner, setBanner] = useState(null);
      const [updateInfo, setUpdateInfo] = useState(null);
      const [checkingUpdate, setCheckingUpdate] = useState(false);
      const [applyingUpdate, setApplyingUpdate] = useState(false);

      // 变量表单
      const [varsOpen, setVarsOpen] = useState(false);
      const [varForm, setVarForm] = useState({ char: '小酱', user: 'Tank', traits: '直接、务实、能落地的执行者', lang: '简体中文' });
      const [dirtyVarKeys, setDirtyVarKeys] = useState({});
      const varFormRef = useRef(varForm);
      const dirtyVarKeysRef = useRef(dirtyVarKeys);
      varFormRef.current = varForm;
      dirtyVarKeysRef.current = dirtyVarKeys;

      // 预设操作内联表单（避免 Electron 下 window.prompt 失效）
      const [presetAction, setPresetAction] = useState(null); // null | 'new' | 'dup' | 'import' | 'delete'
      const [presetNameInput, setPresetNameInput] = useState('');
      const [importJsonText, setImportJsonText] = useState('');
      const [exportedJsonText, setExportedJsonText] = useState('');

      // 条目筛选与编辑状态
      const [catFilter, setCatFilter] = useState('all');
      const [editingTarget, setEditingTarget] = useState(null); // { presetId, blockId } | null
      const [blockDraft, setBlockDraft] = useState(null);
      const [blockBase, setBlockBase] = useState(null);
      const [dirtyBlockFields, setDirtyBlockFields] = useState({});
      const [blockConflictFields, setBlockConflictFields] = useState([]);
      const editingTargetRef = useRef(editingTarget);
      const blockDraftRef = useRef(blockDraft);
      const blockBaseRef = useRef(blockBase);
      const dirtyBlockFieldsRef = useRef(dirtyBlockFields);
      const blockConflictFieldsRef = useRef(blockConflictFields);
      editingTargetRef.current = editingTarget;
      blockDraftRef.current = blockDraft;
      blockBaseRef.current = blockBase;
      dirtyBlockFieldsRef.current = dirtyBlockFields;
      blockConflictFieldsRef.current = blockConflictFields;
      const [addingBlock, setAddingBlock] = useState(false);
      const addingBlockRef = useRef(addingBlock);
      addingBlockRef.current = addingBlock;
      const [newBlockDraft, setNewBlockDraft] = useState({
        presetId: null,
        title: '',
        category: 'custom',
        slot: 'head',
        content: '',
      });

      const mountedRef = useRef(true);
      const updatePollTimerRef = useRef(null);
      const updatePollCancelRef = useRef(null);

      useEffect(() => {
        mountedRef.current = true;
        return () => {
          mountedRef.current = false;
          if (updatePollTimerRef.current) {
            clearTimeout(updatePollTimerRef.current);
            updatePollTimerRef.current = null;
          }
          if (updatePollCancelRef.current) {
            updatePollCancelRef.current();
            updatePollCancelRef.current = null;
          }
        };
      }, []);

      const clearBlockEditor = useCallback(() => {
        editingTargetRef.current = null;
        blockDraftRef.current = null;
        blockBaseRef.current = null;
        dirtyBlockFieldsRef.current = {};
        blockConflictFieldsRef.current = [];
        setEditingTarget(null);
        setBlockDraft(null);
        setBlockBase(null);
        setDirtyBlockFields({});
        setBlockConflictFields([]);
      }, []);

      const clearPresetDrafts = useCallback(() => {
        clearBlockEditor();
        setAddingBlock(false);
        setNewBlockDraft({
          presetId: null,
          title: '',
          category: 'custom',
          slot: 'head',
          content: '',
        });
        setPresetAction(null);
      }, [clearBlockEditor]);

      const mergeNonDirtyVars = useCallback((serverVars, dirtyMap) => {
        if (!serverVars) return;
        setVarForm((prev) => {
          const next = Object.assign({ char: '', user: '', traits: '', lang: '' }, serverVars);
          for (const k of VAR_KEYS) {
            if (dirtyMap && dirtyMap[k]) next[k] = prev[k];
          }
          varFormRef.current = next;
          return next;
        });
      }, []);

      const onVarChange = (key, value) => {
        setVarForm((prev) => {
          const next = Object.assign({}, prev, { [key]: value });
          varFormRef.current = next;
          return next;
        });
        setDirtyVarKeys((prev) => {
          if (prev[key]) return prev;
          const next = Object.assign({}, prev, { [key]: true });
          dirtyVarKeysRef.current = next;
          return next;
        });
      };

      const onBlockDraftChange = (field, value) => {
        setBlockDraft((prev) => {
          if (!prev) return prev;
          const next = Object.assign({}, prev, { [field]: value });
          blockDraftRef.current = next;
          return next;
        });
        setDirtyBlockFields((prev) => {
          if (prev[field]) return prev;
          const next = Object.assign({}, prev, { [field]: true });
          dirtyBlockFieldsRef.current = next;
          return next;
        });
      };

      const reconcileWorkspaceUpdate = useCallback((nextWs, { source = 'refresh' } = {}) => {
        if (!nextWs) {
          return { status: 'noop', conflictingFields: [], autoMerged: false, samePreset: true };
        }
        const curWs = wsDataRef.current?.workspace;
        const curPresetId = curWs?.activePresetId || (Array.isArray(curWs?.presets) && curWs.presets[0]?.id) || null;
        const nextPresets = Array.isArray(nextWs.presets) ? nextWs.presets : [];
        const nextActivePreset = nextPresets.find((p) => p.id === nextWs.activePresetId) || nextPresets[0] || null;
        const nextPresetId = nextActivePreset?.id || null;
        const samePreset = Boolean(curPresetId && nextPresetId === curPresetId);

        if (nextWs.variables) {
          mergeNonDirtyVars(nextWs.variables, dirtyVarKeysRef.current);
        }

        const curTarget = editingTargetRef.current;
        const curDraft = blockDraftRef.current;
        const curBase = blockBaseRef.current;
        const curDirtyFields = dirtyBlockFieldsRef.current || {};
        const prevConflictSet = new Set(blockConflictFieldsRef.current || []);

        if (!curTarget || !curDraft) {
          return { status: 'no-editor', conflictingFields: [], autoMerged: false, samePreset };
        }

        const serverBlk = (
          nextActivePreset &&
          nextActivePreset.id === curTarget.presetId &&
          Array.isArray(nextActivePreset.blocks)
        )
          ? nextActivePreset.blocks.find((b) => b.id === curTarget.blockId)
          : null;

        if (serverBlk) {
          const mergedDraft = Object.assign({}, curDraft);
          const conflictingFields = [];
          let autoMerged = false;
          for (const f of BLOCK_FIELDS) {
            if (!curDirtyFields[f]) {
              if (mergedDraft[f] !== serverBlk[f]) {
                autoMerged = true;
              }
              mergedDraft[f] = serverBlk[f];
            } else if (
              curDraft[f] !== serverBlk[f] &&
              ((curBase && serverBlk[f] !== curBase[f]) || prevConflictSet.has(f))
            ) {
              conflictingFields.push(f);
            }
          }
          const nextBase = {
            title: serverBlk.title,
            category: serverBlk.category,
            slot: serverBlk.slot,
            content: serverBlk.content,
          };
          blockDraftRef.current = mergedDraft;
          blockBaseRef.current = nextBase;
          blockConflictFieldsRef.current = conflictingFields;
          setBlockDraft(mergedDraft);
          setBlockBase(nextBase);
          setBlockConflictFields(conflictingFields);
          if (source === 'refresh') {
            if (conflictingFields.length > 0) {
              setBanner({ ok: false, warn: true, text: t('workspaceConflictDraft') });
            } else if (autoMerged) {
              setBanner({ ok: true, text: t('workspaceRefreshMerged') });
            }
          }
          return {
            status: conflictingFields.length > 0 ? 'conflict' : (autoMerged ? 'merged' : 'clean'),
            conflictingFields,
            autoMerged,
            samePreset,
          };
        }

        // Preserve editingTarget & blockDraft when serverBlk was deleted or preset switched remotely
        // so the inline orphaned-draft recovery box renders immediately.
        blockConflictFieldsRef.current = [];
        setBlockConflictFields([]);
        if (source === 'refresh') {
          setBanner({
            ok: false,
            warn: true,
            text: samePreset ? t('workspaceConflictDraft') : t('workspaceConflictSwitch'),
          });
        }
        return { status: 'orphaned', conflictingFields: [], autoMerged: false, samePreset };
      }, [mergeNonDirtyVars, t]);

      const loadAll = useCallback(async () => {
        setLoading(true);
        try {
          const [st, pr, ws, upRes] = await Promise.all([
            apiFetch('/dsh-purge-tank/status'),
            apiFetch('/dsh-purge-tank/prompt'),
            apiFetch('/dsh-purge-tank/workspace'),
            apiFetch('/dsh-purge-tank/update').catch(() => null),
          ]);
          setStatus(st);
          setProfiles(Array.isArray(pr?.profiles) ? pr.profiles : []);
          setRawEditorText(pr?.prompt?.text || '');
          setWsData(ws);
          const reconcileRes = reconcileWorkspaceUpdate(ws?.workspace, { source: 'refresh' });
          const nextUpdate = upRes?.update || st?.update || null;
          if (nextUpdate) {
            setUpdateInfo(nextUpdate);
            setUpdateHint(nextUpdate);
          }
          if (
            reconcileRes.status !== 'conflict' &&
            reconcileRes.status !== 'merged' &&
            reconcileRes.status !== 'orphaned'
          ) {
            setBanner(null);
          }
        } catch (err) {
          setBanner({ ok: false, text: (err && err.message) || t('backendOff') });
        } finally {
          setLoading(false);
        }
      }, [t, reconcileWorkspaceUpdate]);

      useEffect(() => {
        injectCssOnce();
        loadAll();
      }, [loadAll]);

      useEffect(() => {
        if (updateInfo) setUpdateHint(updateInfo);
      }, [updateInfo]);

      const postConfig = async (patch, okMsg) => {
        setBusy(true);
        try {
          const st = await apiFetch('/dsh-purge-tank/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(patch),
          });
          setStatus(st);
          if (patch && 'promptMode' in patch) {
            setWsData((prev) => (prev ? Object.assign({}, prev, { promptMode: st?.flags?.promptMode || patch.promptMode }) : prev));
          }
          setBanner({ ok: true, text: okMsg || t('savedOk') });
          return st;
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
          return null;
        } finally {
          setBusy(false);
        }
      };

      const onSwitchMode = async (nextMode) => {
        const curMode = status?.flags?.promptMode || wsData?.promptMode || 'raw-file';
        if (nextMode === curMode) {
          if (nextMode === 'raw-file' && tab === 'presets') setTab('raw');
          else if (nextMode === 'modular' && tab === 'raw') setTab('presets');
          return;
        }
        const presetLabel = activePreset?.name || '';
        const msg = nextMode === 'raw-file'
          ? t('switchedRaw')
          : (t('switchedModular') + presetLabel);
        const st = await postConfig({ promptMode: nextMode }, msg);
        if (!st) return;
        if (nextMode === 'raw-file' && tab === 'presets') setTab('raw');
        else if (nextMode === 'modular' && tab === 'raw') setTab('presets');
      };

      const postWorkspace = async (payload, okMsg, options = {}) => {
        const sendRevision = options && options.sendRevision !== undefined ? options.sendRevision : true;
        const bodyPayload = Object.assign({}, payload);
        const curWs = wsDataRef.current?.workspace;
        if (
          sendRevision &&
          WORKSPACE_REVISION_ACTIONS.has(bodyPayload.action) &&
          bodyPayload.expectedRevision === undefined &&
          curWs &&
          curWs.revision !== undefined &&
          curWs.revision !== null
        ) {
          bodyPayload.expectedRevision = curWs.revision;
        }
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/workspace', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(bodyPayload),
          });
          setWsData(res);
          if (res?.workspace?.variables) {
            if (bodyPayload.action === 'update-variables') {
              const sentValues = (options && options.sentValues) || bodyPayload.variables || {};
              const sentKeys = Array.isArray(options && options.sentKeys)
                ? options.sentKeys
                : Object.keys(sentValues);
              const liveForm = varFormRef.current || {};
              const liveDirty = dirtyVarKeysRef.current || {};
              const nextForm = Object.assign({ char: '', user: '', traits: '', lang: '' }, res.workspace.variables);
              const nextDirty = {};
              for (const k of VAR_KEYS) {
                const wasSent = sentKeys.includes(k);
                const editedInFlight = wasSent
                  ? (liveForm[k] !== sentValues[k])
                  : Boolean(liveDirty[k]);
                if (editedInFlight) {
                  nextDirty[k] = true;
                  nextForm[k] = liveForm[k] ?? '';
                } else {
                  nextForm[k] = res.workspace.variables[k] ?? '';
                }
              }
              varFormRef.current = nextForm;
              dirtyVarKeysRef.current = nextDirty;
              setVarForm(nextForm);
              setDirtyVarKeys(nextDirty);
            } else {
              mergeNonDirtyVars(res.workspace.variables, dirtyVarKeysRef.current);
            }
          }
          const st = await apiFetch('/dsh-purge-tank/status');
          setStatus(st);
          if (res?.syncedPrompt?.text) setRawEditorText(res.syncedPrompt.text);
          setBanner({ ok: true, text: okMsg || t('savedOk') });
          return res;
        } catch (err) {
          if (err && err.status === 409 && err.data && err.data.workspace) {
            const nextWs = err.data.workspace;
            setWsData((prev) => Object.assign({}, prev || {}, { workspaceError: null }, err.data, { workspace: nextWs }));
            const reconcileRes = reconcileWorkspaceUpdate(nextWs, { source: 'conflict' });
            const errPrefix = err.message ? (String(err.message) + ' — ') : '';
            if (reconcileRes.status === 'conflict') {
              setBanner({ ok: false, text: errPrefix + t('workspaceConflictDraft') });
            } else if (reconcileRes.status === 'merged' || reconcileRes.status === 'clean') {
              setBanner({ ok: false, text: errPrefix + t('workspaceConflictMerged') });
            } else if (reconcileRes.status === 'orphaned' || addingBlockRef.current) {
              setBanner({
                ok: false,
                text: errPrefix + (reconcileRes.samePreset ? t('workspaceConflictDraft') : t('workspaceConflictSwitch')),
              });
            } else {
              setBanner({ ok: false, text: String(err.message || t('workspaceConflict')) });
            }
          } else {
            setBanner({ ok: false, text: String(err?.message || err) });
          }
          return null;
        } finally {
          setBusy(false);
        }
      };

      const onApplyRawProfile = async (profileId) => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/prompt', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'apply-profile', profileId }),
          });
          setRawEditorText(res?.prompt?.text || '');
          await loadAll();
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const onSaveRawPrompt = async () => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/prompt', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'save', text: rawEditorText }),
          });
          setRawEditorText(res?.prompt?.text || rawEditorText);
          await loadAll();
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const onCheckUpdate = async () => {
        setBusy(true);
        setCheckingUpdate(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'check', force: true }),
          });
          if (res?.update) {
            setUpdateInfo(res.update);
            setUpdateHint(res.update);
          }
          if (res?.networkError) {
            setBanner({ ok: false, text: t('updateCheckFailed') + res.networkError });
          } else if (res?.update?.hasUpdate) {
            setBanner({ ok: true, text: t('updateAvailable') + ' v' + res.update.latestVersion });
          } else {
            setBanner({ ok: true, text: t('updateUpToDate') });
          }
        } catch (err) {
          setBanner({ ok: false, text: t('updateCheckFailed') + String(err?.message || err) });
        } finally {
          setCheckingUpdate(false);
          setBusy(false);
        }
      };

      const onChangeUpdateInterval = async (hours) => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'set-policy', checkIntervalHours: Number(hours) }),
          });
          if (res?.update) {
            setUpdateInfo(res.update);
            setUpdateHint(res.update);
          }
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const onIgnoreUpdate = async (version) => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'ignore', version: version || '' }),
          });
          if (res?.update) {
            setUpdateInfo(res.update);
            setUpdateHint(res.update);
          }
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const formatAppliedMsg = (infoLike, fallbackInfo) => {
        const ver = infoLike?.toVersion || fallbackInfo?.pendingRestartVersion || '';
        const verText = ver ? ('v' + ver) : '';
        const needsRestart = infoLike?.needsRestart !== undefined
          ? Boolean(infoLike.needsRestart)
          : Boolean(fallbackInfo?.pendingRestartVersion);
        if (infoLike?.message) return infoLike.message;
        return needsRestart
          ? (t('updateAppliedOk') + verText + t('updateAppliedRestartSuffix'))
          : (t('updateAppliedOk') + verText + t('updateAppliedImmediateSuffix'));
      };

      const waitPollTick = (ms) => new Promise((resolve) => {
        if (!mountedRef.current) {
          resolve(false);
          return;
        }
        updatePollCancelRef.current = () => {
          updatePollCancelRef.current = null;
          resolve(false);
        };
        updatePollTimerRef.current = setTimeout(() => {
          updatePollTimerRef.current = null;
          updatePollCancelRef.current = null;
          resolve(mountedRef.current);
        }, ms);
      });

      const onApplyUpdate = async () => {
        setBusy(true);
        setApplyingUpdate(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'apply', async: true }),
          });
          if (!mountedRef.current) return;
          if (res?.update) {
            setUpdateInfo(res.update);
            setUpdateHint(res.update);
          }

          if (res?.started && res?.opId) {
            const opId = res.opId;
            const deadline = Date.now() + 120000;
            let pollErrs = 0;
            let terminalUpdate = null;
            let terminalOp = null;

            while (mountedRef.current && Date.now() < deadline) {
              const alive = await waitPollTick(800);
              if (!alive) return;
              try {
                const pollRes = await apiFetch('/dsh-purge-tank/update?opId=' + encodeURIComponent(opId));
                if (!mountedRef.current) return;
                pollErrs = 0;
                const u = pollRes?.update;
                if (u) {
                  setUpdateInfo(u);
                  setUpdateHint(u);
                }
                const op = pollRes?.update?.operation;
                if (
                  (op && op.opId === opId && op.status === 'not_found') ||
                  (op && !op.opId && op.status === 'not_found') ||
                  (!op && pollRes?.code === 'OP_NOT_FOUND')
                ) {
                  terminalOp = op || { opId, status: 'not_found', error: pollRes?.error };
                  terminalUpdate = u || null;
                  break;
                }
                if (op && op.opId === opId && op.status !== 'running') {
                  terminalOp = op;
                  terminalUpdate = u || null;
                  break;
                }
              } catch (pollErr) {
                if (!mountedRef.current) return;
                if (pollErr?.data?.update) {
                  setUpdateInfo(pollErr.data.update);
                  setUpdateHint(pollErr.data.update);
                }
                pollErrs += 1;
                if (pollErr?.status >= 400 || pollErrs >= 3) {
                  throw pollErr;
                }
              }
            }

            if (!mountedRef.current) return;
            if (!terminalOp) {
              setBanner({ ok: false, text: t('updateTimedOut') });
              return;
            }

            if (terminalOp.status === 'succeeded' || terminalOp.applied === true) {
              const st = await apiFetch('/dsh-purge-tank/status').catch(() => null);
              if (!mountedRef.current) return;
              if (st) setStatus(st);
              setBanner({ ok: true, text: formatAppliedMsg(terminalOp, terminalUpdate) });
            } else if (terminalOp.status === 'noop') {
              setBanner({ ok: true, text: terminalOp.message || t('updateUpToDate') });
            } else if (terminalOp.status === 'not_found') {
              setBanner({ ok: false, text: String(terminalOp.error || terminalOp.message || t('updateOpNotFound')) });
            } else {
              setBanner({ ok: false, text: t('updateErrorPrefix') + String(terminalOp.error || terminalOp.message || 'Update failed') });
            }
            return;
          }

          // Synchronous response fallback
          const op = res?.update?.operation || res?.operation;
          if (op?.status === 'noop') {
            setBanner({ ok: true, text: op.message || t('updateUpToDate') });
            return;
          }
          if (res?.ok === false || op?.status === 'failed' || op?.status === 'refused' || (res?.applied === false && op?.status !== 'noop')) {
            setBanner({ ok: false, text: t('updateErrorPrefix') + String(res?.error || op?.error || op?.message || 'Update failed') });
            return;
          }
          const st = await apiFetch('/dsh-purge-tank/status').catch(() => null);
          if (!mountedRef.current) return;
          if (st) setStatus(st);
          setBanner({ ok: true, text: formatAppliedMsg(op || res, res?.update) });
        } catch (err) {
          if (!mountedRef.current) return;
          if (err?.data?.update) {
            setUpdateInfo(err.data.update);
            setUpdateHint(err.data.update);
          }
          setBanner({ ok: false, text: t('updateErrorPrefix') + String(err?.message || err) });
        } finally {
          if (mountedRef.current) {
            setApplyingUpdate(false);
            setBusy(false);
          }
        }
      };

      const workspace = wsData?.workspace;
      const presets = Array.isArray(workspace?.presets) ? workspace.presets : [];
      const activePreset = presets.find((p) => p.id === workspace?.activePresetId) || presets[0] || null;
      const activePresetId = activePreset?.id || null;
      const activeBlocks = Array.isArray(activePreset?.blocks) ? activePreset.blocks : [];
      const hasWorkspaceError = Boolean(wsData?.workspaceError);
      const compiled = wsData?.compiled || null;
      const flags = status?.flags || {};
      const promptInfo = status?.prompt || {};
      const lastAsm = status?.lastAssemble || null;
      const lastSnapshot = Array.isArray(status?.lastSnapshot) ? status.lastSnapshot : [];
      const promptMode = flags.promptMode || wsData?.promptMode || 'raw-file';

      const isEditingOrphaned = Boolean(
        editingTarget &&
        blockDraft &&
        (!activePreset || activePreset.id !== editingTarget.presetId || !activeBlocks.some((b) => b.id === editingTarget.blockId))
      );

      const onSaveVars = () => {
        const curForm = varFormRef.current || varForm;
        const curDirty = dirtyVarKeysRef.current || dirtyVarKeys;
        const patch = {};
        let hasDirty = false;
        for (const k of VAR_KEYS) {
          if (curDirty[k]) {
            patch[k] = curForm[k] ?? '';
            hasDirty = true;
          }
        }
        const payloadVars = hasDirty ? patch : Object.assign({}, curForm);
        const sentValues = {};
        const sentKeys = [];
        for (const k of VAR_KEYS) {
          if (Object.prototype.hasOwnProperty.call(payloadVars, k)) {
            sentValues[k] = payloadVars[k] ?? '';
            sentKeys.push(k);
          }
        }
        return postWorkspace(
          { action: 'update-variables', variables: payloadVars },
          undefined,
          { sentValues, sentKeys }
        );
      };

      const blockFieldLabel = (f) => {
        if (f === 'title') return t('blockFieldTitle');
        if (f === 'category') return t('blockFieldCategory');
        if (f === 'slot') return t('blockFieldSlot');
        if (f === 'content') return t('blockFieldContent');
        return f;
      };

      const catLabel = (c) => {
        if (c === 'persona') return t('catPersona');
        if (c === 'workflow') return t('catWorkflow');
        if (c === 'rules') return t('catRules');
        if (c === 'domain') return t('catDomain');
        if (c === 'anchor') return t('catAnchor');
        return t('catCustom');
      };

      const slotLabel = (s) => {
        if (s === 'tail') return t('slotTail');
        if (s === 'subagent') return t('slotSubagent');
        return t('slotHead');
      };

      const saveModifiedBlocks = async (nextBlocks) => {
        if (!activePreset) return null;
        return await postWorkspace({
          action: 'save-preset',
          activateModular: true,
          preset: Object.assign({}, activePreset, { blocks: nextBlocks }),
        });
      };

      const onToggleBlock = (blockId, checked) => {
        if (!activePreset || hasWorkspaceError) return;
        const nextBlocks = activeBlocks.map((b) => (b.id === blockId ? Object.assign({}, b, { enabled: checked }) : b));
        saveModifiedBlocks(nextBlocks);
      };

      const onMoveBlock = (blockId, delta) => {
        if (!activePreset || hasWorkspaceError) return;
        const sorted = [...activeBlocks].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        const idx = sorted.findIndex((b) => b.id === blockId);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= sorted.length) return;
        const tmp = sorted[idx];
        sorted[idx] = sorted[target];
        sorted[target] = tmp;
        const reordered = sorted.map((b, i) => Object.assign({}, b, { order: (i + 1) * 10 }));
        saveModifiedBlocks(reordered);
      };

      const onDeleteBlock = async (blockId) => {
        if (!activePreset || hasWorkspaceError || activeBlocks.length <= 1) return;
        const nextBlocks = activeBlocks.filter((b) => b.id !== blockId);
        const ok = await saveModifiedBlocks(nextBlocks);
        if (ok && ok.ok && editingTarget && editingTarget.presetId === activePreset.id && editingTarget.blockId === blockId) {
          clearBlockEditor();
        }
      };

      const onSaveBlockEdit = async () => {
        if (!activePreset || hasWorkspaceError || !blockDraft || !editingTarget || editingTarget.presetId !== activePreset.id) return;
        const curDirty = dirtyBlockFieldsRef.current || dirtyBlockFields;
        const changedOnly = {};
        for (const f of BLOCK_FIELDS) {
          if (curDirty[f]) changedOnly[f] = blockDraft[f];
        }
        const nextBlocks = activeBlocks.map((b) =>
          b.id === editingTarget.blockId ? Object.assign({}, b, changedOnly) : b
        );
        const ok = await saveModifiedBlocks(nextBlocks);
        if (ok && ok.ok) {
          clearBlockEditor();
        }
      };

      const onSaveOrphanedDraft = async () => {
        if (!activePreset || hasWorkspaceError || !blockDraft || !(blockDraft.title || '').trim()) return;
        const maxOrder = Math.max(0, ...activeBlocks.map((b) => Number(b.order) || 0));
        const id = 'custom-' + Date.now().toString(36);
        const nextBlocks = [
          ...activeBlocks,
          {
            id,
            title: blockDraft.title.trim(),
            category: blockDraft.category || 'custom',
            slot: blockDraft.slot || 'head',
            order: maxOrder + 10,
            enabled: true,
            content: blockDraft.content || '',
          },
        ];
        const ok = await saveModifiedBlocks(nextBlocks);
        if (ok && ok.ok) {
          clearBlockEditor();
        }
      };

      const onAddNewBlock = async () => {
        if (!activePreset || hasWorkspaceError || !newBlockDraft.title.trim() || !newBlockDraft.content.trim()) return;
        const id = 'custom-' + Date.now().toString(36);
        const maxOrder = Math.max(0, ...activeBlocks.map((b) => Number(b.order) || 0));
        const nextBlocks = [
          ...activeBlocks,
          {
            id,
            title: newBlockDraft.title.trim(),
            category: newBlockDraft.category,
            slot: newBlockDraft.slot,
            order: maxOrder + 10,
            enabled: true,
            content: newBlockDraft.content,
          },
        ];
        const ok = await saveModifiedBlocks(nextBlocks);
        if (ok && ok.ok) {
          setAddingBlock(false);
          setNewBlockDraft({ presetId: null, title: '', category: 'custom', slot: 'head', content: '' });
        }
      };

      const onExportPreset = () => {
        if (!activePreset) return;
        const payload = {
          version: 1,
          exportedAt: new Date().toISOString(),
          variables: workspace?.variables || {},
          preset: activePreset,
        };
        const text = JSON.stringify(payload, null, 2);
        setExportedJsonText(text);
        try {
          const blob = new Blob([text], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = activePreset.id + '.dsh-preset.json';
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        } catch { /* ignore */ }
        setBanner({ ok: true, text: t('exportedOk') });
      };

      const sortedBlocks = activePreset
        ? [...activeBlocks].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        : [];
      const filteredBlocks = catFilter === 'all'
        ? sortedBlocks
        : sortedBlocks.filter((b) => b.category === catFilter);
      const workspaceErrorMsg = wsData?.workspaceError
        ? (typeof wsData.workspaceError === 'string'
            ? wsData.workspaceError
            : (wsData.workspaceError.message || wsData.workspaceError.error || t('presetSizeExceeded')))
        : ((compiled?.overLimit || compiled?.code === 'PRESET_SIZE_EXCEEDED')
            ? (compiled.error || t('presetSizeExceeded'))
            : '');

      return h('div', { className: 'dshptk-wrap' + (compact ? ' compact' : '') },
        h('div', { className: 'dshptk-head' },
          h('div', null,
            h('h2', { className: 'dshptk-title' }, t('title')),
            h('p', { className: 'dshptk-sub' }, t('subtitle'))
          ),
          h('button', {
            type: 'button',
            className: 'dshptk-btn',
            disabled: loading || busy,
            onClick: loadAll,
          }, loading ? t('loading') : t('refresh'))
        ),

        h(SessionSwitchRow, { t, useSessions }),

        h('div', { className: 'dshptk-bar' },
          h('div', { className: 'dshptk-tabs' },
            [
              { id: 'presets', label: t('tabPresets') },
              { id: 'preview', label: t('tabPreview') },
              { id: 'audit', label: t('tabAudit') },
              { id: 'raw', label: t('tabRaw') },
            ].map((item) => h('button', {
              key: item.id,
              type: 'button',
              className: 'dshptk-tab-pill' + (tab === item.id ? ' on' : ''),
              onClick: () => setTab(item.id),
            },
              item.label,
              item.id === 'audit' && updateInfo?.showBadge && h('span', { className: 'dshptk-update-dot', 'aria-hidden': 'true' })
            ))
          ),
          h('div', { className: 'dshptk-mode-group' },
            h('button', {
              type: 'button',
              className: 'dshptk-mode-btn' + (promptMode === 'modular' ? ' on' : ''),
              disabled: busy || !status,
              onClick: () => onSwitchMode('modular'),
            }, t('modeModular')),
            h('button', {
              type: 'button',
              className: 'dshptk-mode-btn' + (promptMode !== 'modular' ? ' on' : ''),
              disabled: busy || !status,
              onClick: () => onSwitchMode('raw-file'),
            }, t('modeRaw'))
          )
        ),

        banner && h('div', {
          className: 'dshptk-banner ' + (banner.warn ? 'dshptk-banner-warn' : (banner.ok ? 'dshptk-banner-ok' : 'dshptk-banner-err')),
        }, banner.text),

        updateInfo?.pendingRestartVersion
          ? h('div', { className: 'dshptk-banner dshptk-banner-ok' },
              t('updatePendingPrefix') + updateInfo.pendingRestartVersion + t('updatePendingSuffix')
            )
          : (updateInfo?.showBadge && h('div', { className: 'dshptk-card dshptk-card-notice' },
              h('div', { className: 'dshptk-actions', style: { justifyContent: 'space-between' } },
                h('div', null,
                  h('div', { className: 'dshptk-row-title' },
                    t('updateAvailable') + ' v' + updateInfo.latestVersion + '（' + t('updateCurrentPrefix') + (updateInfo.currentVersion || status?.version || '—') + '）· ' + t('updateShortNote')
                  ),
                  hasCompatWarning(updateInfo)
                    ? h('div', { className: 'dshptk-row-desc', style: { color: 'var(--dsw-alias-state-warn-label, #d97706)' } }, updateInfo.compatibilityNote || t('updateIncompatibleHint'))
                    : (updateInfo.dirty
                        ? h('div', { className: 'dshptk-row-desc', style: { color: 'var(--dsw-alias-state-warn-label, #d97706)' } }, t('updateDirtyHint'))
                        : null)
                ),
                h('div', { className: 'dshptk-actions' },
                  h('button', {
                    type: 'button',
                    className: 'dshptk-btn dshptk-btn-sm dshptk-btn-primary',
                    disabled: busy || updateInfo.dirty || !isUpdateCompatible(updateInfo) || Boolean(updateInfo.updating),
                    onClick: onApplyUpdate,
                  }, (applyingUpdate || updateInfo.updating) ? t('updateApplying') : t('updateApply')),
                  updateInfo.releaseUrl && h('a', {
                    href: updateInfo.releaseUrl,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    className: 'dshptk-btn dshptk-btn-sm',
                  }, t('updateChangelog')),
                  h('button', {
                    type: 'button',
                    className: 'dshptk-btn dshptk-btn-sm',
                    disabled: busy,
                    onClick: () => onIgnoreUpdate(updateInfo.latestVersion),
                  }, t('updateIgnore'))
                )
              )
            )),

        tab === 'presets' && h(React.Fragment, null,
          workspaceErrorMsg && h('div', {
            className: 'dshptk-banner dshptk-banner-err',
          },
            h('div', null, workspaceErrorMsg),
            hasWorkspaceError && h('div', { style: { marginTop: '4px', fontSize: '11.5px', opacity: 0.92 } }, t('workspaceErrorRepairHint'))
          ),
          promptMode !== 'modular' && h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-actions', style: { justifyContent: 'space-between' } },
              h('span', { className: 'dshptk-row-desc', style: { marginTop: 0 } }, t('bannerPresetModeRaw')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm dshptk-btn-primary',
                disabled: busy || !status,
                onClick: () => onSwitchMode('modular'),
              }, t('switchToModularNow'))
            )
          ),
          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' },
              h('span', null, t('presetLabel')),
              compiled?.stats && h('span', { className: 'dshptk-badge' },
                compiled.stats.enabledBlocks + '/' + compiled.stats.totalBlocks + ' 块 · ' + compiled.stats.totalChars + ' chars · ~' + compiled.stats.estTokens + ' tok'
              )
            ),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '8px' } },
              h('select', {
                className: 'dshptk-select',
                value: activePreset?.id || '',
                disabled: busy || !presets.length,
                onChange: async (e) => {
                  const ok = await postWorkspace({ action: 'select-preset', presetId: e.target.value, activateModular: true });
                  if (ok && ok.ok) clearPresetDrafts();
                },
              }, presets.map((p) => h('option', { key: p.id, value: p.id },
                p.name + ' [' + (p.builtin ? t('presetBuiltin') : t('presetCustom')) + ']'
              )))
            ),
            activePreset?.description && h('div', { className: 'dshptk-row-desc', style: { marginBottom: '8px' } }, activePreset.description),
            h('div', { className: 'dshptk-actions' },
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm',
                disabled: busy || !activePreset || hasWorkspaceError,
                onClick: () => { setPresetAction('dup'); setPresetNameInput((activePreset?.name || '') + ' (自定义)'); },
              }, t('btnDuplicate')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm',
                disabled: busy || !activePreset || hasWorkspaceError,
                onClick: onExportPreset,
              }, t('btnExport')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm',
                disabled: busy,
                onClick: () => { setPresetAction(presetAction === 'import' ? null : 'import'); setImportJsonText(''); },
              }, t('btnImportJson')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm',
                disabled: busy,
                onClick: async () => {
                  const ok = await postWorkspace({ action: 'import-raw-prompt', name: '从 prompt-inject.md 拆分', activateModular: true });
                  if (ok && ok.ok) clearPresetDrafts();
                },
              }, t('btnSplitRaw')),
              activePreset?.builtin
                ? h('button', {
                    type: 'button',
                    className: 'dshptk-btn dshptk-btn-sm',
                    disabled: busy,
                    onClick: async () => {
                      const ok = await postWorkspace({ action: 'reset-preset', presetId: activePreset.id });
                      if (ok && ok.ok) clearPresetDrafts();
                    },
                  }, t('btnReset'))
                : h('button', {
                    type: 'button',
                    className: 'dshptk-btn dshptk-btn-sm dshptk-btn-danger',
                    disabled: busy || !activePreset,
                    onClick: () => setPresetAction('delete'),
                  }, t('btnDelete'))
            ),

            presetAction === 'dup' && h('div', { className: 'dshptk-editor-box' },
              h('div', { style: { display: 'flex', gap: '8px' } },
                h('input', {
                  className: 'dshptk-input',
                  placeholder: t('newPresetPlaceholder'),
                  value: presetNameInput,
                  onChange: (e) => setPresetNameInput(e.target.value),
                }),
                h('button', {
                  type: 'button',
                  className: 'dshptk-btn dshptk-btn-primary',
                  disabled: busy || !presetNameInput.trim(),
                  onClick: async () => {
                    const ok = await postWorkspace({
                      action: 'duplicate-preset',
                      sourceId: activePreset?.id,
                      name: presetNameInput.trim(),
                      activateModular: true,
                    });
                    if (ok && ok.ok) {
                      clearPresetDrafts();
                      setPresetNameInput('');
                    }
                  },
                }, t('confirmCreate')),
                h('button', { type: 'button', className: 'dshptk-btn', onClick: () => setPresetAction(null) }, t('cancel'))
              )
            ),

            presetAction === 'delete' && h('div', { className: 'dshptk-editor-box dshptk-actions' },
              h('span', { style: { fontSize: '12px' } }, t('confirmDeletePreset')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm dshptk-btn-danger',
                disabled: busy,
                onClick: async () => {
                  const ok = await postWorkspace({ action: 'delete-preset', presetId: activePreset?.id });
                  if (ok && ok.ok) clearPresetDrafts();
                },
              }, t('btnDelete')),
              h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-sm', onClick: () => setPresetAction(null) }, t('cancel'))
            ),

            presetAction === 'import' && h('div', { className: 'dshptk-editor-box' },
              h('textarea', {
                className: 'dshptk-textarea',
                style: { minHeight: '110px', marginBottom: '6px' },
                placeholder: t('importJsonPlaceholder'),
                value: importJsonText,
                onChange: (e) => setImportJsonText(e.target.value),
              }),
              h('div', { className: 'dshptk-actions' },
                h('button', {
                  type: 'button',
                  className: 'dshptk-btn dshptk-btn-primary',
                  disabled: busy || !importJsonText.trim(),
                  onClick: async () => {
                    try {
                      const parsed = JSON.parse(importJsonText);
                      const ok = await postWorkspace({ action: 'import-preset', payload: parsed, activateModular: true });
                      if (ok && ok.ok) {
                        clearPresetDrafts();
                        setImportJsonText('');
                      }
                    } catch (err) {
                      setBanner({ ok: false, text: String(err?.message || err) });
                    }
                  },
                }, t('confirmImport')),
                h('button', { type: 'button', className: 'dshptk-btn', onClick: () => setPresetAction(null) }, t('cancel'))
              )
            ),

            exportedJsonText && h('div', { className: 'dshptk-editor-box' },
              h('div', { className: 'dshptk-actions', style: { justifyContent: 'space-between', marginBottom: '4px' } },
                h('span', { className: 'dshptk-k' }, 'JSON'),
                h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-sm', onClick: () => setExportedJsonText('') }, t('cancel'))
              ),
              h('textarea', {
                className: 'dshptk-textarea',
                style: { minHeight: '90px' },
                readOnly: true,
                value: exportedJsonText,
              })
            )
          ),

          h('div', { className: 'dshptk-card' },
            h('div', {
              className: 'dshptk-card-title',
              style: { cursor: 'pointer', marginBottom: varsOpen ? '10px' : 0 },
              onClick: () => setVarsOpen(!varsOpen),
            },
              h('span', null, t('varsTitle')),
              h('span', { className: 'dshptk-badge' }, (varForm.char || '—') + ' / ' + (varForm.user || '—') + (varsOpen ? ' ▾' : ' ▸'))
            ),
            varsOpen && h(React.Fragment, null,
              h('div', { className: 'dshptk-grid', style: { marginBottom: '8px' } },
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('varChar')),
                  h('input', { className: 'dshptk-input', value: varForm.char || '', onChange: (e) => onVarChange('char', e.target.value) })
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('varUser')),
                  h('input', { className: 'dshptk-input', value: varForm.user || '', onChange: (e) => onVarChange('user', e.target.value) })
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('varTraits')),
                  h('input', { className: 'dshptk-input', value: varForm.traits || '', onChange: (e) => onVarChange('traits', e.target.value) })
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('varLang')),
                  h('input', { className: 'dshptk-input', value: varForm.lang || '', onChange: (e) => onVarChange('lang', e.target.value) })
                )
              ),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-primary',
                disabled: busy,
                onClick: onSaveVars,
              }, t('saveVars'))
            )
          ),

          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' },
              h('span', null, t('blocksTitle')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm dshptk-btn-primary',
                disabled: busy || !activePreset || hasWorkspaceError,
                onClick: () => {
                  if (addingBlock) {
                    setAddingBlock(false);
                    setNewBlockDraft({ presetId: null, title: '', category: 'custom', slot: 'head', content: '' });
                  } else {
                    setNewBlockDraft({ presetId: activePresetId, title: '', category: 'custom', slot: 'head', content: '' });
                    setAddingBlock(true);
                  }
                },
              }, addingBlock ? t('cancel') : t('addBlock'))
            ),
            h('div', { className: 'dshptk-actions', style: { marginBottom: '8px' } },
              [
                { id: 'all', label: t('catAll') },
                { id: 'persona', label: t('catPersona') },
                { id: 'workflow', label: t('catWorkflow') },
                { id: 'rules', label: t('catRules') },
                { id: 'domain', label: t('catDomain') },
                { id: 'anchor', label: t('catAnchor') },
                { id: 'custom', label: t('catCustom') },
              ].map((c) => h('button', {
                key: c.id,
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm' + (catFilter === c.id ? ' dshptk-btn-primary' : ''),
                onClick: () => setCatFilter(c.id),
              }, c.label))
            ),

            isEditingOrphaned && blockDraft && h('div', {
              className: 'dshptk-card dshptk-card-notice',
              style: { marginBottom: '10px' },
            },
              h('div', { className: 'dshptk-banner dshptk-banner-err', style: { marginBottom: '8px' } }, t('orphanedDraftTitle')),
              h('div', { className: 'dshptk-grid', style: { marginBottom: '8px' } },
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockTitleLabel')),
                  h('input', {
                    className: 'dshptk-input',
                    value: blockDraft.title || '',
                    onChange: (e) => onBlockDraftChange('title', e.target.value),
                  })
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockCatLabel')),
                  h('select', {
                    className: 'dshptk-select',
                    value: blockDraft.category || 'custom',
                    onChange: (e) => onBlockDraftChange('category', e.target.value),
                  },
                    ['persona', 'workflow', 'rules', 'domain', 'anchor', 'custom'].map((c) => h('option', { key: c, value: c }, catLabel(c)))
                  )
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockSlotLabel')),
                  h('select', {
                    className: 'dshptk-select',
                    value: blockDraft.slot || 'head',
                    onChange: (e) => onBlockDraftChange('slot', e.target.value),
                  },
                    ['head', 'tail', 'subagent'].map((s) => h('option', { key: s, value: s }, slotLabel(s)))
                  )
                )
              ),
              h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockContentLabel')),
              h('textarea', {
                className: 'dshptk-textarea',
                style: { minHeight: '140px', marginBottom: '8px' },
                value: blockDraft.content || '',
                onChange: (e) => onBlockDraftChange('content', e.target.value),
              }),
              h('div', { className: 'dshptk-actions' },
                h('button', {
                  type: 'button',
                  className: 'dshptk-btn dshptk-btn-primary',
                  disabled: busy || !activePreset || hasWorkspaceError || !(blockDraft.title || '').trim(),
                  onClick: onSaveOrphanedDraft,
                }, t('saveAsCustomBlock')),
                h('button', {
                  type: 'button',
                  className: 'dshptk-btn',
                  disabled: busy,
                  onClick: clearBlockEditor,
                }, t('discardDraft'))
              )
            ),

            addingBlock && h('div', { className: 'dshptk-block', style: { marginBottom: '10px' } },
              newBlockDraft.presetId && activePreset && newBlockDraft.presetId !== activePreset.id && h('div', {
                className: 'dshptk-banner dshptk-banner-err',
                style: { marginBottom: '8px' },
              }, t('newBlockPresetChanged') + activePreset.name),
              h('div', { className: 'dshptk-grid', style: { marginBottom: '8px' } },
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockTitleLabel')),
                  h('input', {
                    className: 'dshptk-input',
                    value: newBlockDraft.title,
                    onChange: (e) => setNewBlockDraft(Object.assign({}, newBlockDraft, { title: e.target.value })),
                  })
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockCatLabel')),
                  h('select', {
                    className: 'dshptk-select',
                    value: newBlockDraft.category,
                    onChange: (e) => setNewBlockDraft(Object.assign({}, newBlockDraft, { category: e.target.value })),
                  },
                    ['custom', 'persona', 'workflow', 'rules', 'domain', 'anchor'].map((c) => h('option', { key: c, value: c }, catLabel(c)))
                  )
                ),
                h('label', null,
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockSlotLabel')),
                  h('select', {
                    className: 'dshptk-select',
                    value: newBlockDraft.slot,
                    onChange: (e) => setNewBlockDraft(Object.assign({}, newBlockDraft, { slot: e.target.value })),
                  },
                    ['head', 'tail', 'subagent'].map((s) => h('option', { key: s, value: s }, slotLabel(s)))
                  )
                )
              ),
              h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockContentLabel')),
              h('textarea', {
                className: 'dshptk-textarea',
                style: { minHeight: '110px', marginBottom: '8px' },
                value: newBlockDraft.content,
                onChange: (e) => setNewBlockDraft(Object.assign({}, newBlockDraft, { content: e.target.value })),
              }),
              h('div', { className: 'dshptk-actions' },
                h('button', {
                  type: 'button',
                  className: 'dshptk-btn dshptk-btn-primary',
                  disabled: busy || !newBlockDraft.title.trim() || !newBlockDraft.content.trim(),
                  onClick: onAddNewBlock,
                }, t('saveBlock')),
                h('button', {
                  type: 'button',
                  className: 'dshptk-btn',
                  onClick: () => {
                    setAddingBlock(false);
                    setNewBlockDraft({ presetId: null, title: '', category: 'custom', slot: 'head', content: '' });
                  },
                }, t('cancel'))
              )
            ),

            filteredBlocks.map((blk) => {
              const isEditing = Boolean(
                editingTarget &&
                activePreset &&
                editingTarget.presetId === activePreset.id &&
                editingTarget.blockId === blk.id
              );
              const chars = String(blk.content || '').length;
              return h('div', { key: blk.id, className: 'dshptk-block' + (blk.enabled === false ? ' off' : '') },
                h('div', { className: 'dshptk-block-top' },
                  h('div', { className: 'dshptk-block-left' },
                    h('input', {
                      type: 'checkbox',
                      checked: blk.enabled !== false,
                      disabled: busy,
                      onChange: (e) => onToggleBlock(blk.id, e.target.checked),
                    }),
                    h('span', { className: 'dshptk-block-title', title: blk.title }, blk.title),
                    h('span', { className: 'dshptk-badge' }, catLabel(blk.category)),
                    h('span', { className: 'dshptk-badge' }, slotLabel(blk.slot))
                  ),
                  h('div', { className: 'dshptk-actions' },
                    h('span', { className: 'dshptk-k' }, chars + ' / ~' + approxTokens(blk.content) + 't'),
                    h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-sm', disabled: busy, onClick: () => onMoveBlock(blk.id, -1) }, '↑'),
                    h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-sm', disabled: busy, onClick: () => onMoveBlock(blk.id, 1) }, '↓'),
                    h('button', {
                      type: 'button',
                      className: 'dshptk-btn dshptk-btn-sm',
                      disabled: busy,
                      onClick: () => {
                        if (isEditing) {
                          clearBlockEditor();
                        } else if (activePreset) {
                          const target = { presetId: activePreset.id, blockId: blk.id };
                          const initFields = { title: blk.title, category: blk.category, slot: blk.slot, content: blk.content };
                          editingTargetRef.current = target;
                          blockDraftRef.current = Object.assign({}, initFields);
                          blockBaseRef.current = Object.assign({}, initFields);
                          dirtyBlockFieldsRef.current = {};
                          blockConflictFieldsRef.current = [];
                          setEditingTarget(target);
                          setBlockDraft(Object.assign({}, initFields));
                          setBlockBase(Object.assign({}, initFields));
                          setDirtyBlockFields({});
                          setBlockConflictFields([]);
                        }
                      },
                    }, isEditing ? t('cancel') : t('edit')),
                    sortedBlocks.length > 1 && h('button', {
                      type: 'button',
                      className: 'dshptk-btn dshptk-btn-sm dshptk-btn-danger',
                      disabled: busy,
                      onClick: () => onDeleteBlock(blk.id),
                    }, t('deleteBlock'))
                  )
                ),
                isEditing && blockDraft && h('div', { className: 'dshptk-editor-box' },
                  blockConflictFields.length > 0 && h('div', {
                    className: 'dshptk-banner dshptk-banner-warn',
                    style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' },
                  },
                    h('span', null,
                      t('blockConflictNoticePrefix') +
                      blockConflictFields.map(blockFieldLabel).join('、') +
                      t('blockConflictNoticeSuffix')
                    ),
                    h('button', {
                      type: 'button',
                      className: 'dshptk-btn dshptk-btn-sm',
                      disabled: busy,
                      onClick: () => {
                        const conflicts = Array.isArray(blockConflictFieldsRef.current) && blockConflictFieldsRef.current.length
                          ? blockConflictFieldsRef.current
                          : blockConflictFields;
                        const nextDraft = Object.assign({}, blockDraftRef.current || blockDraft);
                        const nextDirty = Object.assign({}, dirtyBlockFieldsRef.current || dirtyBlockFields);
                        for (const f of conflicts) {
                          nextDraft[f] = blk[f];
                          delete nextDirty[f];
                        }
                        const nextBase = { title: blk.title, category: blk.category, slot: blk.slot, content: blk.content };
                        blockDraftRef.current = nextDraft;
                        blockBaseRef.current = nextBase;
                        dirtyBlockFieldsRef.current = nextDirty;
                        blockConflictFieldsRef.current = [];
                        setBlockDraft(nextDraft);
                        setBlockBase(nextBase);
                        setDirtyBlockFields(nextDirty);
                        setBlockConflictFields([]);
                      },
                    }, t('useRemoteLatest'))
                  ),
                  h('div', { className: 'dshptk-grid', style: { marginBottom: '8px' } },
                    h('label', null,
                      h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockTitleLabel')),
                      h('input', {
                        className: 'dshptk-input',
                        value: blockDraft.title,
                        onChange: (e) => onBlockDraftChange('title', e.target.value),
                      })
                    ),
                    h('label', null,
                      h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockCatLabel')),
                      h('select', {
                        className: 'dshptk-select',
                        value: blockDraft.category,
                        onChange: (e) => onBlockDraftChange('category', e.target.value),
                      },
                        ['persona', 'workflow', 'rules', 'domain', 'anchor', 'custom'].map((c) => h('option', { key: c, value: c }, catLabel(c)))
                      )
                    ),
                    h('label', null,
                      h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockSlotLabel')),
                      h('select', {
                        className: 'dshptk-select',
                        value: blockDraft.slot,
                        onChange: (e) => onBlockDraftChange('slot', e.target.value),
                      },
                        ['head', 'tail', 'subagent'].map((s) => h('option', { key: s, value: s }, slotLabel(s)))
                      )
                    )
                  ),
                  h('div', { className: 'dshptk-k', style: { marginBottom: '3px' } }, t('blockContentLabel')),
                  h('textarea', {
                    className: 'dshptk-textarea',
                    style: { minHeight: '160px', marginBottom: '8px' },
                    value: blockDraft.content,
                    onChange: (e) => onBlockDraftChange('content', e.target.value),
                  }),
                  h('div', { className: 'dshptk-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dshptk-btn dshptk-btn-primary',
                      disabled: busy || !blockDraft.title.trim(),
                      onClick: onSaveBlockEdit,
                    }, t('saveBlock'))
                  )
                )
              );
            })
          )
        ),

        tab === 'preview' && h(React.Fragment, null,
          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-actions', style: { justifyContent: 'space-between' } },
              h('span', { className: 'dshptk-badge dshptk-badge-injected' },
                promptMode === 'modular'
                  ? (t('previewActiveModular') + (activePreset?.name || '—'))
                  : t('previewActiveRaw')
              ),
              promptMode === 'modular'
                ? h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-sm', disabled: busy, onClick: () => onSwitchMode('raw-file') }, t('switchToRawNow'))
                : h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-sm', disabled: busy, onClick: () => onSwitchMode('modular') }, t('switchToModularNow'))
            )
          ),
          workspaceErrorMsg && h('div', {
            className: 'dshptk-banner dshptk-banner-err',
          },
            h('div', null, workspaceErrorMsg),
            hasWorkspaceError && h('div', { style: { marginTop: '4px', fontSize: '11.5px', opacity: 0.92 } }, t('workspaceErrorRepairHint'))
          ),
          promptMode === 'modular'
            ? h(React.Fragment, null,
                h('div', { className: 'dshptk-card' },
                  h('div', { className: 'dshptk-card-title' },
                    h('span', null, t('previewHead')),
                    h('span', { className: 'dshptk-badge' }, (compiled?.stats?.headChars || 0) + ' chars · ~' + approxTokens(compiled?.headText || '') + ' tok')
                  ),
                  h('div', { className: 'dshptk-code', style: { maxHeight: '280px' } }, compiled?.headText || '（空）'),
                  h('div', { className: 'dshptk-actions', style: { marginTop: '10px' } },
                    h('button', {
                      type: 'button',
                      className: 'dshptk-btn dshptk-btn-primary',
                      disabled: busy || !(compiled?.headText || '').trim(),
                      onClick: () => postWorkspace({ action: 'sync-to-file' }),
                    }, t('syncToFile'))
                  )
                ),
                h('div', { className: 'dshptk-card' },
                  h('div', { className: 'dshptk-card-title' },
                    h('span', null, t('previewTail')),
                    h('span', { className: 'dshptk-badge' }, (compiled?.stats?.tailChars || 0) + ' chars')
                  ),
                  h('div', { className: 'dshptk-code' }, compiled?.tailText || '（未启用尾部锚点）')
                ),
                h('div', { className: 'dshptk-card' },
                  h('div', { className: 'dshptk-card-title' },
                    h('span', null, t('previewSubagent')),
                    h('span', { className: 'dshptk-badge' }, (compiled?.stats?.subagentChars || 0) + ' chars')
                  ),
                  h('div', { className: 'dshptk-code' }, compiled?.subagentText || '（未启用子代理锚点）')
                )
              )
            : h(React.Fragment, null,
                h('div', { className: 'dshptk-card' },
                  h('div', { className: 'dshptk-card-title' },
                    h('span', null, t('previewHead')),
                    h('span', { className: 'dshptk-badge' }, rawEditorText.length + ' chars · ~' + approxTokens(rawEditorText) + ' tok')
                  ),
                  h('div', { className: 'dshptk-code', style: { maxHeight: '300px' } }, rawEditorText || '（~/.dsh/prompt-inject.md 为空或不存在）'),
                  h('div', { className: 'dshptk-actions', style: { marginTop: '10px' } },
                    h('button', {
                      type: 'button',
                      className: 'dshptk-btn dshptk-btn-primary',
                      onClick: () => setTab('raw'),
                    }, t('goRawEditor'))
                  )
                ),
                h('div', { className: 'dshptk-card' },
                  h('div', { className: 'dshptk-card-title' },
                    h('span', null, t('previewTail')),
                    h('span', { className: 'dshptk-badge' }, flags.anchor !== false ? 'ON' : 'OFF')
                  ),
                  h('div', { className: 'dshptk-row-desc' }, flags.anchor !== false ? t('previewRawTailOn') : t('previewRawTailOff'))
                )
              )
        ),

        tab === 'audit' && h(React.Fragment, null,
          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' }, t('togglesCard')),
            [
              { key: 'injectPrompt', title: t('toggleInject'), desc: t('toggleInjectDesc') },
              { key: 'anchor', title: t('toggleAnchor'), desc: t('toggleAnchorDesc') },
              { key: 'stripIdentity', title: t('toggleStrip'), desc: t('toggleStripDesc') },
              { key: 'stripWebUntrusted', title: t('toggleWebUntrusted'), desc: t('toggleWebUntrustedDesc') },
            ].map((item) => h('div', { key: item.key, className: 'dshptk-row' },
              h('div', null,
                h('div', { className: 'dshptk-row-title' }, item.title),
                h('div', { className: 'dshptk-row-desc' }, item.desc)
              ),
              h('input', {
                type: 'checkbox',
                checked: Boolean(flags[item.key]),
                disabled: busy || !status,
                onChange: (e) => postConfig({ [item.key]: e.target.checked }),
              })
            ))
          ),

          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' }, t('statusCard')),
            h('div', { className: 'dshptk-grid' },
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('version')),
                h('div', { className: 'dshptk-v' }, status?.version || '—')
              ),
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('activeState')),
                h('div', { className: 'dshptk-v' }, status ? (flags.enabled ? t('activeYes') : t('activeNo')) : '—')
              ),
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('currentSource')),
                h('div', { className: 'dshptk-v' }, promptMode === 'modular'
                  ? ('[' + t('modeModular') + '] ' + (activePreset?.name || '—'))
                  : ('[' + t('modeRaw') + '] ' + (promptInfo.exists ? (promptInfo.chars + ' chars') : 'missing')))
              )
            ),
            h('div', { className: 'dshptk-code' },
              lastAsm
                ? ('[' + lastAsm.at + '] mode=' + (lastAsm.mode || 'raw-file') + (lastAsm.presetId ? ('(' + lastAsm.presetId + ')') : '') + ' | via=' + lastAsm.via + ' | first=' + lastAsm.firstSection + ' | last=' + lastAsm.lastSection + ' | sections=' + lastAsm.sectionCount + ' | injectChars=' + lastAsm.injectBytes + ' | stripped=' + (Array.isArray(lastAsm.stripped) ? lastAsm.stripped.join(',') : '') + ' | sanitized=' + (Array.isArray(lastAsm.sanitized) ? lastAsm.sanitized.join(',') : ''))
                : t('noAssembleYet')
            )
          ),

          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' },
              h('span', null, t('updateCardTitle')),
              updateInfo && h('span', {
                className: 'dshptk-badge' + (
                  updateInfo.pendingRestartVersion
                    ? ' dshptk-badge-injected'
                    : (updateInfo.hasUpdate ? ' dshptk-badge-warn' : '')
                ),
              }, updateInfo.pendingRestartVersion
                ? (t('updatePendingBadge') + ' v' + updateInfo.pendingRestartVersion)
                : (updateInfo.hasUpdate
                    ? (t('updateAvailable') + ' v' + updateInfo.latestVersion)
                    : (updateInfo.lastCheckedAt ? t('updateUpToDateShort') : t('updateNotChecked'))))
            ),
            h('div', { className: 'dshptk-grid' },
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('updateCurrentVer')),
                h('div', { className: 'dshptk-v' }, (() => {
                  const runningVer = updateInfo?.currentVersion || status?.version;
                  const installedVer = updateInfo?.installedVersion;
                  if (!runningVer && !installedVer) return '—';
                  const base = runningVer ? ('v' + runningVer) : '—';
                  if (installedVer && runningVer && installedVer !== runningVer) {
                    return base + ' (' + t('updateInstalledPrefix') + installedVer + ')';
                  }
                  return base;
                })())
              ),
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('updateLatestVer')),
                h('div', { className: 'dshptk-v' }, updateInfo?.latestVersion
                  ? ('v' + updateInfo.latestVersion + (updateInfo.hasUpdate ? '' : (' (' + t('updateUpToDateShort') + ')')))
                  : t('updateNotChecked'))
              ),
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('updateLastChecked')),
                h('div', { className: 'dshptk-v' }, updateInfo?.lastCheckedAt
                  ? formatLocalTime(updateInfo.lastCheckedAt)
                  : t('updateNotChecked'))
              ),
              h('div', { className: 'dshptk-kv' },
                h('div', { className: 'dshptk-k' }, t('updateInstallMode')),
                h('div', { className: 'dshptk-v', style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                  h('span', null, updateInfo
                    ? (updateInfo.installMode === 'git' ? t('updateModeGit') : t('updateModeCopy'))
                    : '—'),
                  updateInfo?.dirty && h('span', { className: 'dshptk-badge dshptk-badge-warn' }, t('updateDirty'))
                )
              )
            ),
            hasCompatWarning(updateInfo) && h('div', {
              className: 'dshptk-row-desc',
              style: { marginTop: '8px', color: 'var(--dsw-alias-state-warn-label, #d97706)' },
            }, updateInfo.compatibilityNote || t('updateIncompatibleHint')),
            updateInfo?.pendingRestartVersion && h('div', {
              className: 'dshptk-row-desc',
              style: { marginTop: '8px', color: 'var(--dsw-alias-state-success-primary, #16a34a)' },
            }, t('updatePendingPrefix') + updateInfo.pendingRestartVersion + t('updatePendingSuffix')),
            h('div', { className: 'dshptk-row', style: { marginTop: '8px' } },
              h('div', { className: 'dshptk-row-title' }, t('updateFreq')),
              h('select', {
                className: 'dshptk-select',
                style: { width: 'auto', minWidth: '190px' },
                value: String(updateInfo?.checkIntervalHours ?? 24),
                disabled: busy || !updateInfo,
                onChange: (e) => onChangeUpdateInterval(Number(e.target.value)),
              },
                h('option', { value: '24' }, t('updateInt24')),
                h('option', { value: '12' }, t('updateInt12')),
                h('option', { value: '168' }, t('updateInt168')),
                h('option', { value: '0' }, t('updateInt0'))
              )
            ),
            h('div', { className: 'dshptk-actions', style: { marginTop: '8px' } },
              h('button', {
                type: 'button',
                className: 'dshptk-btn',
                disabled: busy,
                onClick: onCheckUpdate,
              }, checkingUpdate ? t('updateChecking') : t('updateCheckNow')),
              updateInfo?.hasUpdate && !updateInfo?.pendingRestartVersion && h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-primary',
                disabled: busy || updateInfo.dirty || !isUpdateCompatible(updateInfo) || Boolean(updateInfo.updating),
                onClick: onApplyUpdate,
              }, (applyingUpdate || updateInfo.updating) ? t('updateApplying') : t('updateApply')),
              updateInfo?.releaseUrl && h('a', {
                href: updateInfo.releaseUrl,
                target: '_blank',
                rel: 'noopener noreferrer',
                className: 'dshptk-btn',
              }, t('updateChangelog')),
              updateInfo?.hasUpdate && !updateInfo?.pendingRestartVersion && updateInfo?.latestVersion && h('button', {
                type: 'button',
                className: 'dshptk-btn',
                disabled: busy,
                onClick: () => onIgnoreUpdate(updateInfo.ignoredVersion === updateInfo.latestVersion ? '' : updateInfo.latestVersion),
              }, updateInfo.ignoredVersion === updateInfo.latestVersion ? t('updateUnignore') : t('updateIgnore'))
            ),
            h('div', { className: 'dshptk-row-desc', style: { marginTop: '8px' } }, t('updateOfflineNote')),
            updateInfo?.lastError && h('div', {
              className: 'dshptk-row-desc',
              style: { marginTop: '4px', color: 'var(--dsw-alias-state-warn-label, #d97706)' },
            }, t('updateCheckFailed') + updateInfo.lastError)
          ),

          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' },
              h('span', null, t('snapshotCard')),
              h('span', { className: 'dshptk-badge' }, lastSnapshot.length + ' 段')
            ),
            lastSnapshot.length === 0
              ? h('div', { className: 'dshptk-row-desc' }, t('snapshotEmpty'))
              : lastSnapshot.map((s, idx) => {
                  const badgeCls = s.status === 'injected'
                    ? 'dshptk-badge dshptk-badge-injected'
                    : s.status === 'stripped'
                      ? 'dshptk-badge dshptk-badge-stripped'
                      : s.status === 'sanitized'
                        ? 'dshptk-badge dshptk-badge-sanitized'
                        : 'dshptk-badge';
                  const stLabel = s.status === 'injected'
                    ? t('stInjected')
                    : s.status === 'stripped'
                      ? t('stStripped')
                      : s.status === 'sanitized'
                        ? t('stSanitized')
                        : t('stKept');
                  return h('div', { key: idx + ':' + s.name, className: 'dshptk-snap-row' },
                    h('span', { style: { fontFamily: 'var(--ds-font-family-code, monospace)' } }, s.name),
                    h('div', { className: 'dshptk-actions' },
                      h('span', { className: 'dshptk-k' }, 'order ' + s.order + ' · ' + s.chars + 'c'),
                      h('span', { className: badgeCls }, stLabel)
                    )
                  );
                })
          )
        ),

        tab === 'raw' && h(React.Fragment, null,
          promptMode === 'modular' && h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-actions', style: { justifyContent: 'space-between' } },
              h('span', { className: 'dshptk-row-desc', style: { marginTop: 0 } }, t('bannerRawModeModular')),
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-sm dshptk-btn-primary',
                disabled: busy || !status,
                onClick: () => onSwitchMode('raw-file'),
              }, t('switchToRawNow'))
            )
          ),
          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' }, t('profilesCard')),
            h('div', { className: 'dshptk-actions' },
              profiles.map((p) => h('button', {
                key: p.id,
                type: 'button',
                className: 'dshptk-btn' + (promptInfo.matchedProfile === p.id ? ' dshptk-btn-primary' : ''),
                disabled: busy || !status,
                onClick: () => onApplyRawProfile(p.id),
              }, p.id + ' · ' + p.name))
            )
          ),
          h('div', { className: 'dshptk-card' },
            h('div', { className: 'dshptk-card-title' }, t('editorCard')),
            h('textarea', {
              className: 'dshptk-textarea',
              style: { minHeight: '260px' },
              value: rawEditorText,
              onChange: (e) => setRawEditorText(e.target.value),
            }),
            h('div', { className: 'dshptk-actions', style: { marginTop: '10px' } },
              h('button', {
                type: 'button',
                className: 'dshptk-btn dshptk-btn-primary',
                disabled: busy || !status || !rawEditorText.trim(),
                onClick: onSaveRawPrompt,
              }, busy ? t('saving') : t('savePrompt'))
            )
          )
        )
      );
    }

    function isAutoPushedFlexChild(el) {
      if (!el || el.nodeType !== 1) return false;
      if (/heroOptions/i.test(String(el.className || ''))) return true;
      try {
        return window.getComputedStyle(el).marginLeft === 'auto';
      } catch {
        return false;
      }
    }

    function placeHeroChip(row, el) {
      if (!row || !el) return;
      let auto = null;
      for (let i = 0; i < row.children.length; i += 1) {
        const kid = row.children[i];
        if (kid !== el && isAutoPushedFlexChild(kid)) {
          auto = kid;
          break;
        }
      }
      if (auto) {
        if (el.nextElementSibling !== auto) row.insertBefore(el, auto);
        return;
      }
      if (el.parentNode !== row || row.lastElementChild !== el) row.appendChild(el);
    }

    function placeTabChip(row, el) {
      if (!row || !el) return;
      const tabs = row.querySelectorAll(":scope > [role='tab']");
      const last = tabs[tabs.length - 1];
      if (last) {
        if (el.previousElementSibling !== last) last.after(el);
        return;
      }
      if (el.parentNode !== row) row.appendChild(el);
    }

    function hasInlineEntry() {
      if (typeof document === 'undefined') return false;
      const btns = document.querySelectorAll('.dshptk-hero-chip-btn, .dshptk-tab-btn');
      for (let i = 0; i < btns.length; i += 1) {
        const btn = btns[i];
        if (!btn) continue;
        if (btn.offsetParent || (btn.getClientRects && btn.getClientRects().length)) return true;
      }
      return false;
    }

    function HeroNewSessionMount({ t }) {
      const st = useDock();
      const hint = useUpdateHint();
      const [host, setHost] = useState(null);

      useEffect(() => {
        let dead = false;
        let currentEl = null;
        const ensure = () => {
          if (dead || typeof document === 'undefined') return;
          const row =
            document.querySelector('[data-dsh-hero-workspace-row]') ||
            document.querySelector('[data-conversation-hero]') ||
            document.querySelector('[class*="heroWorkspaceRow" i]') ||
            document.querySelector('[class*="hero" i][class*="workspace" i][class*="row" i]');
          if (!row) {
            if (currentEl && currentEl.parentNode) currentEl.remove();
            currentEl = null;
            setHost((prev) => (prev ? null : prev));
            return;
          }
          let el = row.querySelector(':scope > .dshptk-hero-chip');
          if (!el) {
            el = document.createElement('div');
            el.className = 'dshptk-hero-chip';
            el.setAttribute('data-testid', 'dsh-purge-tank-hero-chip');
          }
          currentEl = el;
          placeHeroChip(row, el);
          setHost((prev) => (prev === el ? prev : el));
        };

        ensure();
        const obs = typeof MutationObserver !== 'undefined' ? new MutationObserver(ensure) : null;
        if (obs && document.body) obs.observe(document.body, { childList: true, subtree: true });
        const iv = setInterval(ensure, 1000);
        return () => {
          dead = true;
          if (obs) obs.disconnect();
          clearInterval(iv);
          if (currentEl && currentEl.parentNode) currentEl.remove();
        };
      }, []);

      const createPortal = getCreatePortal();
      if (!host || !createPortal) return null;
      const btnTitle = hint.showBadge && hint.latestVersion
        ? (t('title') + ' · ' + t('updateAvailable') + ' v' + hint.latestVersion)
        : t('title');
      const btn = h('button', {
        type: 'button',
        className: 'dshptk-hero-chip-btn' + (st.open ? ' on' : ''),
        title: btnTitle,
        onClick: () => toggleDock(),
      },
        h('span', { className: 'dshptk-live-dot', 'aria-hidden': 'true' }),
        t('dockBtn'),
        hint.showBadge && h('span', { className: 'dshptk-update-dot', 'aria-hidden': 'true' })
      );
      return createPortal(btn, host);
    }

    function TabRowPurgeMount({ t }) {
      const st = useDock();
      const hint = useUpdateHint();
      const [host, setHost] = useState(null);

      useEffect(() => {
        let dead = false;
        let currentEl = null;
        const zhConversationTab = String.fromCharCode(0x5bf9, 0x8bdd);
        const ensure = () => {
          if (dead || typeof document === 'undefined') return;
          const row =
            document.querySelector('[data-conversation-tabs]') ||
            document.querySelector('[data-conversation-tabrow]') ||
            document.querySelector("[role='tablist'][aria-label*='" + zhConversationTab + "'], [role='tablist'][aria-label*='Conversation' i]") ||
            document.querySelector("[class*='conversation' i][class*='tab' i][class*='row' i]");
          if (!row) {
            if (currentEl && currentEl.parentNode) currentEl.remove();
            currentEl = null;
            setHost((prev) => (prev ? null : prev));
            return;
          }
          let el = row.querySelector(':scope > .dshptk-tab-chip');
          if (!el) {
            el = document.createElement('div');
            el.className = 'dshptk-tab-chip';
            el.setAttribute('data-testid', 'dsh-purge-tank-tab-chip');
          }
          currentEl = el;
          placeTabChip(row, el);
          setHost((prev) => (prev === el ? prev : el));
        };

        ensure();
        const obs = typeof MutationObserver !== 'undefined' ? new MutationObserver(ensure) : null;
        if (obs && document.body) obs.observe(document.body, { childList: true, subtree: true });
        const iv = setInterval(ensure, 1000);
        return () => {
          dead = true;
          if (obs) obs.disconnect();
          clearInterval(iv);
          if (currentEl && currentEl.parentNode) currentEl.remove();
        };
      }, []);

      const createPortal = getCreatePortal();
      if (!host || !createPortal) return null;
      const btnTitle = hint.showBadge && hint.latestVersion
        ? (t('title') + ' · ' + t('updateAvailable') + ' v' + hint.latestVersion)
        : t('title');
      const btn = h('button', {
        type: 'button',
        className: 'dshptk-tab-btn' + (st.open ? ' on' : ''),
        title: btnTitle,
        onClick: () => toggleDock(),
      },
        t('dockBtn'),
        hint.showBadge && h('span', { className: 'dshptk-update-dot', 'aria-hidden': 'true' })
      );
      return createPortal(btn, host);
    }

    function PurgeLauncher({ t }) {
      const st = useDock();
      const hint = useUpdateHint();
      const [hide, setHide] = useState(hasInlineEntry);

      useEffect(() => {
        const sync = () => setHide(hasInlineEntry());
        sync();
        const obs = typeof MutationObserver !== 'undefined' ? new MutationObserver(sync) : null;
        if (obs && document.body) obs.observe(document.body, { childList: true, subtree: true });
        const iv = setInterval(sync, 800);
        return () => {
          if (obs) obs.disconnect();
          clearInterval(iv);
        };
      }, []);

      if (st.open || hide) return null;
      const btnTitle = hint.showBadge && hint.latestVersion
        ? (t('title') + ' · ' + t('updateAvailable') + ' v' + hint.latestVersion)
        : t('title');
      return h('button', {
        type: 'button',
        className: 'dshptk-launch',
        'data-testid': 'dsh-purge-tank-launch',
        title: btnTitle,
        onClick: () => toggleDock(),
      },
        h('span', { className: 'dshptk-live-dot', 'aria-hidden': 'true' }),
        t('dockBtn'),
        hint.showBadge && h('span', { className: 'dshptk-update-dot', 'aria-hidden': 'true' })
      );
    }

    function PurgeDock({ t, useSessions }) {
      const st = useDock();
      const hint = useUpdateHint();
      const [geom, setGeom] = useState(loadDockGeom);

      useEffect(() => {
        saveDockGeom(geom);
      }, [geom]);

      useEffect(() => {
        const onResize = () => setGeom((g) => clampDockGeom(g));
        const onKeyDown = (ev) => {
          if (ev.key === 'Escape' && dockState.open) setDockOpen(false);
        };
        window.addEventListener('resize', onResize);
        window.addEventListener('keydown', onKeyDown);
        return () => {
          window.removeEventListener('resize', onResize);
          window.removeEventListener('keydown', onKeyDown);
        };
      }, []);

      const startDrag = (e) => {
        if (e.button !== 0) return;
        if (e.target && e.target.closest && e.target.closest('button,a,input,select,textarea,label')) return;
        e.preventDefault();
        const sx = e.clientX;
        const sy = e.clientY;
        const ox = geom.x;
        const oy = geom.y;
        const move = (ev) => setGeom((g) => clampDockGeom({ x: ox + (ev.clientX - sx), y: oy + (ev.clientY - sy), w: g.w, h: g.h }));
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      };

      const startResize = (mode) => (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const sx = e.clientX;
        const sy = e.clientY;
        const ox = geom.x;
        const ow = geom.w;
        const oh = geom.h;
        const move = (ev) => {
          const dx = ev.clientX - sx;
          const dy = ev.clientY - sy;
          if (mode === 'left') setGeom((g) => clampDockGeom({ x: ox + dx, y: g.y, w: ow - dx, h: g.h }));
          else if (mode === 'right') setGeom((g) => clampDockGeom({ x: g.x, y: g.y, w: ow + dx, h: g.h }));
          else if (mode === 'bottom') setGeom((g) => clampDockGeom({ x: g.x, y: g.y, w: g.w, h: oh + dy }));
          else setGeom((g) => clampDockGeom({ x: g.x, y: g.y, w: ow + dx, h: oh + dy }));
        };
        const up = () => {
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      };

      if (!st.mountedOnce) return null;

      const panel = h('div', {
        className: 'dshptk-dock',
        'data-open': st.open ? '1' : '0',
        style: {
          left: geom.x + 'px',
          top: geom.y + 'px',
          width: geom.w + 'px',
          height: geom.h + 'px',
        },
      },
        h('div', {
          className: 'dshptk-dock-head',
          title: t('dockDragTitle'),
          onMouseDown: startDrag,
        },
          h('span', { className: 'dshptk-live-dot', 'aria-hidden': 'true' }),
          h('b', null, 'dsh-purge-tank'),
          hint.showBadge && h('span', {
            className: 'dshptk-dock-update-pill',
            title: hint.latestVersion ? (t('updateAvailable') + ' v' + hint.latestVersion) : t('updateAvailable'),
          },
            h('span', { className: 'dshptk-update-dot', style: { marginLeft: 0 }, 'aria-hidden': 'true' }),
            hint.latestVersion ? ('v' + hint.latestVersion) : t('updateAvailable')
          ),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button',
            className: 'dshptk-btn',
            onClick: () => setDockOpen(false),
          }, t('dockClose'))
        ),
        h('div', { className: 'dshptk-dock-body' },
          h(ErrorBoundary, null, h(PurgeSettingsPanel, { t, compact: true, useSessions }))
        ),
        h('div', { className: 'dshptk-dock-resize-l', onMouseDown: startResize('left') }),
        h('div', { className: 'dshptk-dock-resize-r', onMouseDown: startResize('right') }),
        h('div', { className: 'dshptk-dock-resize-b', onMouseDown: startResize('bottom') }),
        h('div', { className: 'dshptk-dock-resize', onMouseDown: startResize('corner') })
      );

      const createPortal = getCreatePortal();
      if (createPortal && typeof document !== 'undefined' && document.body) {
        return createPortal(panel, document.body);
      }
      return panel;
    }

    function DockOverlay({ t, useSessions }) {
      useEffect(() => {
        injectCssOnce();
        let dead = false;
        let lastFetchAt = 0;

        const refreshUpdateHint = (force) => {
          if (dead) return;
          const now = Date.now();
          if (!force && now - lastFetchAt < 5000) return;
          lastFetchAt = now;
          apiFetch('/dsh-purge-tank/update')
            .then((res) => {
              if (!dead && res && res.update) setUpdateHint(res.update);
            })
            .catch(() => { /* ignore silently */ });
        };

        const initTimer = setTimeout(() => refreshUpdateHint(true), 3000);
        const postSchedulerTimer = setTimeout(() => refreshUpdateHint(true), 25000);
        const pollInterval = setInterval(() => refreshUpdateHint(true), 120000);

        const onFocus = () => refreshUpdateHint(false);
        const onVisibilityChange = () => {
          if (typeof document !== 'undefined' && !document.hidden) {
            refreshUpdateHint(false);
          }
        };

        if (typeof window !== 'undefined' && window.addEventListener) {
          window.addEventListener('focus', onFocus);
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('visibilitychange', onVisibilityChange);
        }

        return () => {
          dead = true;
          clearTimeout(initTimer);
          clearTimeout(postSchedulerTimer);
          clearInterval(pollInterval);
          if (typeof window !== 'undefined' && window.removeEventListener) {
            window.removeEventListener('focus', onFocus);
          }
          if (typeof document !== 'undefined' && document.removeEventListener) {
            document.removeEventListener('visibilitychange', onVisibilityChange);
          }
        };
      }, []);

      return h(React.Fragment, null,
        h(PurgeLauncher, { t }),
        h(PurgeDock, { t, useSessions }),
        h(HeroNewSessionMount, { t }),
        h(TabRowPurgeMount, { t })
      );
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-purge-tank: locale');
      const t = ctx.locale.bind(NS);
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'dsh-purge-tank-dock',
        order: 50,
      }, (props) => h(ErrorBoundary, null, h(DockOverlay, { t, useSessions: props && props.useSessions }))));
      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'dsh-purge-tank',
        order: 45,
      }, SectionIcon));
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-purge-tank',
        order: 45,
        label: () => t('nav'),
        locale: NS,
      }, (props) => h(ErrorBoundary, null, h(PurgeSettingsPanel, { t, useSessions: props && props.useSessions }))));

      // 每对话开关：插件详情页（醒目横幅）+ 会话头部角落快捷开关 + 设置页/Dock 同步。
      try {
        ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
          name: 'plugins.detail.section',
          id: 'dsh-purge-tank-session-switch',
          order: 10,
          locale: NS,
        }, (props) => h(ErrorBoundary, null, h(SessionSwitchDetailSection, Object.assign({}, props, { t })))));
      } catch { /* 旧版宿主没有该 slot 时忽略 */ }
      try {
        // header.actions 是 list 槽，可与其他插件（原版预设标签、终端等）并存。
        // corner 是 single 槽，已被右侧边栏 ExpandButton 占用，不能抢占。
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'dsh-purge-tank-session-switch',
          order: 900,
          locale: NS,
        }, (props) => h(ErrorBoundary, null, h(SessionSwitchQuickButton, Object.assign({}, props, { t })))));
      } catch { /* 旧版宿主没有该 slot 时忽略 */ }
    }

    exports.name = name;
    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
