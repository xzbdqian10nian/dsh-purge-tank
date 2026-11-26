window.__ModuleLoader__.load({
  id: 'dsh-purge-tank',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, Component } = React;

    const name = 'dsh-purge-tank';
    const inject = ['slots', 'locale'];
    const NS = 'settings.dsh-purge-tank';
    const DOCK_GEOM_KEY = 'dsh-purge-tank:dock-geom-v1';
    const DOCK_COMPOSER_CLEAR = 172;

    const zh = {
      nav: 'Purge Tank 注入',
      dockBtn: 'Purge Tank',
      dockClose: '收起',
      dockDragTitle: '拖动移动悬浮窗',
      title: 'DSH Purge Tank · 提示词与人设管理',
      subtitle: '不改宿主 app.asar、不用 complete:true 冲突覆盖；支持免重启切换开关、档案与人设。',
      refresh: '刷新状态',
      loading: '正在读取插件状态…',
      backendOff: '后端插件未激活（请检查桌面 profile 是否启用 dsh-purge-tank 并已重启）。',
      statusCard: '运行状态与组装证据',
      version: '插件版本',
      activeState: '当前状态',
      activeYes: '已激活',
      activeNo: '未激活',
      promptMeta: '当前提示词文件',
      matchedProfile: '匹配档案',
      lastAssemble: '最近一次组装审计',
      noAssembleYet: '本进程尚无对话组装记录，发送一条新消息后刷新即可看到首尾段落证据。',
      togglesCard: '即时开关（下一轮对话生效，免重启）',
      toggleInject: '注入 prompt-inject.md',
      toggleInjectDesc: '将 ~/.dsh/prompt-inject.md 置顶到 system prompt 最前（order -2000），保留所有工具说明。',
      toggleAnchor: '尾部防漂移锚点（dsh-purge:anchor）',
      toggleAnchorDesc: '在 system prompt 最末追加 recency 锚点（order 10150），防止长上下文稀释规则。',
      toggleStrip: '剥离官方默认身份句',
      toggleStripDesc: '移除 harness:identity 与默认 coding agent 身份句，避免双身份冲突。',
      profilesCard: '预设档案一键切换',
      profileDefault: '默认档（Little Code Sauce / 原样）',
      profileClean: 'Clean 档（小酱 / 允许反问 / 无推广）',
      applyProfile: '应用此档案',
      personaCard: '快速定制人设（基于 Clean / Default 派生）',
      personaName: '助手名字',
      userName: '你的称呼',
      personaTraits: '性格 / 风格描述',
      allowClarify: '允许在缺关键参数时先反问一句',
      previewPersona: '生成预览',
      savePersona: '保存并生效',
      editorCard: 'prompt-inject.md 全文编辑（保存前自动备份）',
      savePrompt: '保存提示词',
      saving: '保存中…',
      savedOk: '已保存，下轮对话自动生效（旧文件已自动备份）。',
      previewOk: '已生成预览到下方编辑框，确认后点击「保存提示词」即可生效。',
      boundaryTitle: '面板渲染异常',
    };

    const en = {
      nav: 'Purge Tank',
      dockBtn: 'Purge Tank',
      dockClose: 'Collapse',
      dockDragTitle: 'Drag to move floating panel',
      title: 'DSH Purge Tank · Prompt & Persona',
      subtitle: 'Non-destructive runtime injection without complete:true conflicts. Changes apply on next turn without restart.',
      refresh: 'Refresh',
      loading: 'Loading status…',
      backendOff: 'Backend plugin is not active. Ensure dsh-purge-tank is enabled in your desktop profile and restart.',
      statusCard: 'Runtime Status & Assembly Proof',
      version: 'Plugin Version',
      activeState: 'Status',
      activeYes: 'Active',
      activeNo: 'Disabled',
      promptMeta: 'Prompt File',
      matchedProfile: 'Matched Profile',
      lastAssemble: 'Last Assemble Audit',
      noAssembleYet: 'No assemble event recorded yet. Send a message and refresh to inspect section order.',
      togglesCard: 'Live Switches (Next Turn, No Restart)',
      toggleInject: 'Inject prompt-inject.md',
      toggleInjectDesc: 'Prepend ~/.dsh/prompt-inject.md to system prompt (order -2000) while preserving tool docs.',
      toggleAnchor: 'Tail Anti-Drift Anchor (dsh-purge:anchor)',
      toggleAnchorDesc: 'Append recency anchor at order 10150 to prevent rule dilution.',
      toggleStrip: 'Strip Official Boilerplate Identity',
      toggleStripDesc: 'Remove harness:identity and stock coding-agent persona prefix.',
      profilesCard: 'Preset Profiles',
      profileDefault: 'Default (Little Code Sauce / Original)',
      profileClean: 'Clean (Custom Persona / Clarify Enabled / No Ads)',
      applyProfile: 'Apply Profile',
      personaCard: 'Quick Persona Builder',
      personaName: 'Assistant Name',
      userName: 'User Name',
      personaTraits: 'Persona Traits',
      allowClarify: 'Allow clarifying questions when key parameters are missing',
      previewPersona: 'Preview in Editor',
      savePersona: 'Save & Apply',
      editorCard: 'Edit prompt-inject.md (Auto-backup before save)',
      savePrompt: 'Save Prompt',
      saving: 'Saving…',
      savedOk: 'Saved. Previous file backed up; active on next turn.',
      previewOk: 'Preview loaded into editor below. Click Save Prompt to write.',
      boundaryTitle: 'Panel Error',
    };

    const CSS = `
.dshptk-wrap { padding: 4px 0 28px; color: var(--dsw-alias-label-primary, inherit); font-size: 13px; line-height: 1.5; }
.dshptk-wrap.compact { padding: 12px 14px 20px; }
.dshptk-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); margin-bottom: 16px; }
.dshptk-title { font-size: 16px; font-weight: 600; margin: 0 0 4px; }
.dshptk-sub { font-size: 12px; color: var(--dsw-alias-label-secondary, #888); margin: 0; }
.dshptk-card { border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22)); border-radius: var(--dsw-radius-md, 8px); padding: 14px 16px; margin-bottom: 14px; background: var(--dsw-alias-bg-layer-2, transparent); }
.dshptk-card-title { font-size: 13px; font-weight: 600; margin: 0 0 10px; }
.dshptk-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
.dshptk-kv { padding: 8px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18)); }
.dshptk-k { font-size: 11px; color: var(--dsw-alias-label-tertiary, #888); }
.dshptk-v { font-size: 13px; font-weight: 500; margin-top: 2px; word-break: break-all; }
.dshptk-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 10px 0; border-top: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.14)); }
.dshptk-row:first-of-type { border-top: none; padding-top: 2px; }
.dshptk-row-title { font-size: 13px; font-weight: 500; }
.dshptk-row-desc { font-size: 12px; color: var(--dsw-alias-label-secondary, #888); margin-top: 2px; }
.dshptk-btn { border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); background: transparent; color: var(--dsw-alias-label-primary, inherit); border-radius: 6px; padding: 6px 12px; font-size: 12px; cursor: pointer; font-weight: 500; }
.dshptk-btn:hover { opacity: 0.85; }
.dshptk-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.dshptk-btn-primary { background: var(--dsw-alias-brand-primary, #2563eb); border-color: transparent; color: #fff; }
.dshptk-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.dshptk-input { width: 100%; box-sizing: border-box; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); background: var(--dsw-alias-bg-layer-4, transparent); color: var(--dsw-alias-label-primary, inherit); font-size: 13px; }
.dshptk-textarea { width: 100%; min-height: 240px; box-sizing: border-box; padding: 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.35)); background: var(--dsw-alias-bg-layer-4, transparent); color: var(--dsw-alias-label-primary, inherit); font-family: var(--ds-font-family-code, monospace); font-size: 12px; line-height: 1.45; resize: vertical; }
.dshptk-banner { padding: 8px 12px; border-radius: 6px; font-size: 12px; margin-bottom: 12px; }
.dshptk-banner-ok { border: 1px solid var(--dsw-alias-state-success-primary, #10b981); color: var(--dsw-alias-state-success-primary, #10b981); }
.dshptk-banner-err { border: 1px solid var(--dsw-alias-state-error-primary, #ef4444); color: var(--dsw-alias-state-error-primary, #ef4444); }
.dshptk-code { font-family: var(--ds-font-family-code, monospace); font-size: 11.5px; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18)); overflow-x: auto; white-space: pre-wrap; margin-top: 8px; }

.dshptk-hero-chip { display: inline-flex; align-items: center; margin-left: 6px; flex: 0 0 auto; }
.dshptk-hero-chip-btn { appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 50%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 10%, transparent); color: var(--dsw-alias-label-primary, currentColor); cursor: pointer; font-size: 12.5px; line-height: 1; font-weight: 500; white-space: nowrap; }
.dshptk-hero-chip-btn:hover { border-color: var(--dsw-alias-brand-primary, #10b981); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 18%, transparent); }
.dshptk-hero-chip-btn.on { border-color: var(--dsw-alias-brand-primary, #10b981); color: var(--dsw-alias-brand-primary, #10b981); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 18%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 32%, transparent); }
.dshptk-live-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--dsw-alias-brand-primary, #10b981); display: inline-block; flex: none; }

.dshptk-tab-chip { display: inline-flex; align-items: flex-end; flex: 0 0 auto; margin-left: 12px; }
.dshptk-tab-btn { appearance: none; position: relative; border: none; background: transparent; cursor: pointer; padding: 0 0 9px; font-size: 13px; font-weight: 500; line-height: 16px; color: var(--dsw-alias-label-tertiary, currentColor); white-space: nowrap; }
.dshptk-tab-btn:hover { color: var(--dsw-alias-label-primary, currentColor); }
.dshptk-tab-btn.on { color: var(--dsw-alias-brand-primary, #10b981); }
.dshptk-tab-btn.on:after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px; background: var(--dsw-alias-brand-primary, #10b981); }

.dshptk-launch { position: fixed; right: 16px; bottom: 16px; z-index: 10040; appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 55%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #ffffff) 72%, transparent); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); color: var(--dsw-alias-label-primary, #16140f); cursor: pointer; font-size: 12.5px; font-weight: 500; line-height: 1; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.16); pointer-events: auto; }
.dshptk-launch:hover { border-color: var(--dsw-alias-brand-primary, #10b981); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #10b981) 18%, transparent); }

.dshptk-dock { position: fixed; z-index: 10050; display: flex; flex-direction: column; min-width: 380px; min-height: 320px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); box-sizing: border-box; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1, #ffffff) 78%, transparent); backdrop-filter: blur(22px) saturate(1.35); -webkit-backdrop-filter: blur(22px) saturate(1.35); border: 1px solid color-mix(in srgb, var(--dsw-alias-border-l1, rgba(128,128,128,0.35)) 80%, transparent); border-radius: 12px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22); color: var(--dsw-alias-label-primary, inherit); overflow: hidden; }
.dshptk-dock[data-open="0"] { display: none; }
.dshptk-dock-head { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22)); cursor: grab; user-select: none; touch-action: none; }
.dshptk-dock-head:active { cursor: grabbing; }
.dshptk-dock-head b { font-size: 13px; font-weight: 600; }
.dshptk-dock-body { flex: 1; min-height: 0; overflow-y: auto; }
.dshptk-dock-resize-l { position: absolute; left: 0; top: 36px; bottom: 12px; width: 6px; cursor: ew-resize; }
.dshptk-dock-resize-r { position: absolute; right: 0; top: 36px; bottom: 12px; width: 6px; cursor: ew-resize; }
.dshptk-dock-resize-b { position: absolute; left: 12px; right: 12px; bottom: 0; height: 6px; cursor: ns-resize; }
.dshptk-dock-resize { position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize; }

.dshptk-hero-chip-btn, .dshptk-tab-btn, .dshptk-launch, .dshptk-dock, .dshptk-dock button, .dshptk-btn {
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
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

    function defaultDockGeom() {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const w = Math.min(600, Math.max(380, vw - 16));
      const y = 48;
      const h = Math.max(260, Math.min(640, vh - y - DOCK_COMPOSER_CLEAR));
      return { x: Math.max(8, vw - w - 12), y, w, h };
    }

    function clampDockGeom(g) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const w = Math.min(Math.max(380, Number(g && g.w) || 600), Math.max(380, vw - 16));
      const h = Math.min(Math.max(260, Number(g && g.h) || 520), Math.max(260, vh - 16));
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
      const timer = setTimeout(() => ctrl.abort(), 15000);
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
          throw new Error((data && data.error) || ('HTTP ' + res.status));
        }
        return data;
      } finally {
        clearTimeout(timer);
      }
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

    function PurgeSettingsPanel({ t, compact = false }) {
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [status, setStatus] = useState(null);
      const [profiles, setProfiles] = useState([]);
      const [editorText, setEditorText] = useState('');
      const [banner, setBanner] = useState(null);
      const [personaName, setPersonaName] = useState('小酱');
      const [userName, setUserName] = useState('Tank');
      const [personaTraits, setPersonaTraits] = useState('直接、务实、能落地的执行者');
      const [allowClarify, setAllowClarify] = useState(true);

      const loadAll = useCallback(async () => {
        setLoading(true);
        try {
          const [st, pr] = await Promise.all([
            apiFetch('/dsh-purge-tank/status'),
            apiFetch('/dsh-purge-tank/prompt'),
          ]);
          setStatus(st);
          setProfiles(Array.isArray(pr?.profiles) ? pr.profiles : []);
          setEditorText(pr?.prompt?.text || '');
          setBanner(null);
        } catch (err) {
          setBanner({ ok: false, text: (err && err.message) || t('backendOff') });
        } finally {
          setLoading(false);
        }
      }, [t]);

      useEffect(() => {
        injectCssOnce();
        loadAll();
      }, [loadAll]);

      const toggleFlag = async (key, nextVal) => {
        setBusy(true);
        try {
          const st = await apiFetch('/dsh-purge-tank/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ [key]: nextVal }),
          });
          setStatus(st);
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const onApplyProfile = async (profileId) => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/prompt', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'apply-profile', profileId }),
          });
          setEditorText(res?.prompt?.text || '');
          await loadAll();
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const onPersonaAction = async (previewOnly) => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/prompt', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: 'apply-persona',
              personaName,
              userName,
              personaTraits,
              allowClarify,
              previewOnly,
            }),
          });
          if (previewOnly) {
            setEditorText(res?.preview || '');
            setBanner({ ok: true, text: t('previewOk') });
          } else {
            setEditorText(res?.prompt?.text || '');
            await loadAll();
            setBanner({ ok: true, text: t('savedOk') });
          }
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const onSavePrompt = async () => {
        setBusy(true);
        try {
          const res = await apiFetch('/dsh-purge-tank/prompt', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'save', text: editorText }),
          });
          setEditorText(res?.prompt?.text || editorText);
          await loadAll();
          setBanner({ ok: true, text: t('savedOk') });
        } catch (err) {
          setBanner({ ok: false, text: String(err?.message || err) });
        } finally {
          setBusy(false);
        }
      };

      const flags = status?.flags || {};
      const promptInfo = status?.prompt || {};
      const lastAsm = status?.lastAssemble || null;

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

        banner && h('div', {
          className: 'dshptk-banner ' + (banner.ok ? 'dshptk-banner-ok' : 'dshptk-banner-err'),
        }, banner.text),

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
              h('div', { className: 'dshptk-k' }, t('promptMeta')),
              h('div', { className: 'dshptk-v' }, promptInfo.exists ? (promptInfo.bytes + ' B / ' + promptInfo.chars + ' chars') : 'missing')
            ),
            h('div', { className: 'dshptk-kv' },
              h('div', { className: 'dshptk-k' }, t('matchedProfile')),
              h('div', { className: 'dshptk-v' }, promptInfo.matchedProfile || '—')
            )
          ),
          h('div', { className: 'dshptk-code' },
            lastAsm
              ? ('[' + lastAsm.at + '] via=' + lastAsm.via + ' | first=' + lastAsm.firstSection + ' | last=' + lastAsm.lastSection + ' | sections=' + lastAsm.sectionCount + ' | injectChars=' + lastAsm.injectBytes + ' | stripped=' + (Array.isArray(lastAsm.stripped) ? lastAsm.stripped.join(',') : ''))
              : t('noAssembleYet')
          )
        ),

        h('div', { className: 'dshptk-card' },
          h('div', { className: 'dshptk-card-title' }, t('togglesCard')),
          [
            { key: 'injectPrompt', title: t('toggleInject'), desc: t('toggleInjectDesc') },
            { key: 'anchor', title: t('toggleAnchor'), desc: t('toggleAnchorDesc') },
            { key: 'stripIdentity', title: t('toggleStrip'), desc: t('toggleStripDesc') },
          ].map((item) => h('div', { key: item.key, className: 'dshptk-row' },
            h('div', null,
              h('div', { className: 'dshptk-row-title' }, item.title),
              h('div', { className: 'dshptk-row-desc' }, item.desc)
            ),
            h('input', {
              type: 'checkbox',
              checked: Boolean(flags[item.key]),
              disabled: busy || !status,
              onChange: (e) => toggleFlag(item.key, e.target.checked),
            })
          ))
        ),

        h('div', { className: 'dshptk-card' },
          h('div', { className: 'dshptk-card-title' }, t('profilesCard')),
          h('div', { className: 'dshptk-actions' },
            (profiles.length ? profiles : [
              { id: 'default', name: t('profileDefault') },
              { id: 'clean', name: t('profileClean') },
            ]).map((p) => h('button', {
              key: p.id,
              type: 'button',
              className: 'dshptk-btn' + (promptInfo.matchedProfile === p.id ? ' dshptk-btn-primary' : ''),
              disabled: busy || !status,
              onClick: () => onApplyProfile(p.id),
            }, p.id + ' · ' + p.name))
          )
        ),

        h('div', { className: 'dshptk-card' },
          h('div', { className: 'dshptk-card-title' }, t('personaCard')),
          h('div', { className: 'dshptk-grid', style: { marginBottom: '10px' } },
            h('label', null,
              h('div', { className: 'dshptk-k', style: { marginBottom: '4px' } }, t('personaName')),
              h('input', { className: 'dshptk-input', value: personaName, onChange: (e) => setPersonaName(e.target.value) })
            ),
            h('label', null,
              h('div', { className: 'dshptk-k', style: { marginBottom: '4px' } }, t('userName')),
              h('input', { className: 'dshptk-input', value: userName, onChange: (e) => setUserName(e.target.value) })
            ),
            h('label', null,
              h('div', { className: 'dshptk-k', style: { marginBottom: '4px' } }, t('personaTraits')),
              h('input', { className: 'dshptk-input', value: personaTraits, onChange: (e) => setPersonaTraits(e.target.value) })
            )
          ),
          h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', fontSize: '12px' } },
            h('input', { type: 'checkbox', checked: allowClarify, onChange: (e) => setAllowClarify(e.target.checked) }),
            t('allowClarify')
          ),
          h('div', { className: 'dshptk-actions' },
            h('button', { type: 'button', className: 'dshptk-btn', disabled: busy || !status, onClick: () => onPersonaAction(true) }, t('previewPersona')),
            h('button', { type: 'button', className: 'dshptk-btn dshptk-btn-primary', disabled: busy || !status, onClick: () => onPersonaAction(false) }, t('savePersona'))
          )
        ),

        h('div', { className: 'dshptk-card' },
          h('div', { className: 'dshptk-card-title' }, t('editorCard')),
          h('textarea', {
            className: 'dshptk-textarea',
            value: editorText,
            onChange: (e) => setEditorText(e.target.value),
          }),
          h('div', { className: 'dshptk-actions', style: { marginTop: '10px' } },
            h('button', {
              type: 'button',
              className: 'dshptk-btn dshptk-btn-primary',
              disabled: busy || !status || !editorText.trim(),
              onClick: onSavePrompt,
            }, busy ? t('saving') : t('savePrompt'))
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

    // 紧跟在工作区/标准模式芯片后面，避免被 heroOptions(margin-left:auto) 推到最右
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
      const btn = h('button', {
        type: 'button',
        className: 'dshptk-hero-chip-btn' + (st.open ? ' on' : ''),
        title: t('title'),
        onClick: () => toggleDock(),
      },
        h('span', { className: 'dshptk-live-dot', 'aria-hidden': 'true' }),
        t('dockBtn')
      );
      return createPortal(btn, host);
    }

    function TabRowPurgeMount({ t }) {
      const st = useDock();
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
      const btn = h('button', {
        type: 'button',
        className: 'dshptk-tab-btn' + (st.open ? ' on' : ''),
        title: t('title'),
        onClick: () => toggleDock(),
      }, t('dockBtn'));
      return createPortal(btn, host);
    }

    function PurgeLauncher({ t }) {
      const st = useDock();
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
      return h('button', {
        type: 'button',
        className: 'dshptk-launch',
        'data-testid': 'dsh-purge-tank-launch',
        title: t('title'),
        onClick: () => toggleDock(),
      },
        h('span', { className: 'dshptk-live-dot', 'aria-hidden': 'true' }),
        t('dockBtn')
      );
    }

    function PurgeDock({ t }) {
      const st = useDock();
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
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button',
            className: 'dshptk-btn',
            onClick: () => setDockOpen(false),
          }, t('dockClose'))
        ),
        h('div', { className: 'dshptk-dock-body' },
          h(ErrorBoundary, null, h(PurgeSettingsPanel, { t, compact: true }))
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

    function DockOverlay({ t }) {
      useEffect(() => {
        injectCssOnce();
      }, []);

      return h(React.Fragment, null,
        h(PurgeLauncher, { t }),
        h(PurgeDock, { t }),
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
      }, () => h(ErrorBoundary, null, h(DockOverlay, { t }))));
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
      }, () => h(ErrorBoundary, null, h(PurgeSettingsPanel, { t }))));
    }

    exports.name = name;
    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
