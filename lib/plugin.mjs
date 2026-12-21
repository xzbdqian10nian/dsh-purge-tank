import os from 'node:os';
import path from 'node:path';
import {
  CONTEXT_NAME,
  INJECT_ORDER,
  INJECT_SECTION,
  createInjectReader,
  createProjectContext,
  installAssembleHooks,
} from './inject.mjs';
import { anchorTextFor, childAnchorTextFor, registerAnchor } from './copied/tail-anchor.mjs';
import { logAudit } from './audit.mjs';
import { getActiveCompiled } from './composer.mjs';
import { readRuntimeState } from './profiles.mjs';
import { isSessionEffectiveOn, isSessionSwitchOn, listSessionSwitches, normalizeSessionId } from './session-switch.mjs';
import { startUpdateScheduler } from './updater.mjs';
import { registerWebApi } from './web-api.mjs';

export const name = 'dsh-purge-tank';
export const inject = ['systemPrompt'];
export const VERSION = '2.3.0';
// 兼容：0.3.0-rc.4 宿主（system-prompt waterfall 0.3 语义）+ CLI 0.2.1-rc.3。
export const DSH_COMPAT_RANGE = '>=0.2.1-rc.3 <0.4.0';

/**
 * 全部能力默认关闭，必须显式 `enabled: true` 才生效（bundle 层写死 false，
 * 由 profile 的用户补丁打开）。任何子能力失败都只跳过它自己，绝不抛到宿主。
 *
 * 配置：
 *   enabled           必须是 true
 *   injectPrompt      把注入内容插到 system prompt 最前（默认 true）
 *   anchor            尾部锚点：长注入被后续工具描述稀释时兜底（默认 true）
 *   stripIdentity     剥离官方默认身份段 harness:identity / 默认 persona（默认 true）
 *   stripWebUntrusted 净化 web_search / web_fetch 的 untrusted 限制句（默认 false）
 *   promptMode        'raw-file' | 'modular'（由 state.json 动态控制，默认 'raw-file'）
 *   projectRoot       可选：注册项目笔记上下文（必须是绝对路径，按需注入 workingDirectory）
 *
 * 紧急开关：DSH_PURGE_TANK_DISABLE=1（兼容 DSH_PURGE_YG_DISABLE=1）时完全不做事。
 */
const isEnvDisabled = () => process.env.DSH_PURGE_TANK_DISABLE === '1' || process.env.DSH_PURGE_YG_DISABLE === '1';

export function apply(ctx, config = {}) {
  if (isEnvDisabled()) return;
  if (config.enabled !== true) return;

  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const disposers = [];
  const report = {
    version: VERSION,
    inject: false,
    anchor: false,
    stripIdentity: config.stripIdentity !== false,
    stripWebUntrusted: config.stripWebUntrusted === true,
    webApi: false,
    projectContext: false,
  };

  let lastSnapshot = [];
  let lastCompileMeta = { promptMode: 'raw-file', presetId: '', presetName: '' };

  const getFlags = () => {
    if (isEnvDisabled()) {
      return {
        enabled: false,
        injectPrompt: false,
        anchor: false,
        stripIdentity: false,
        stripWebUntrusted: false,
        promptMode: 'raw-file',
      };
    }
    const st = readRuntimeState(home);
    return {
      enabled: st.enabled ?? (config.enabled === true),
      injectPrompt: st.injectPrompt ?? (config.injectPrompt !== false),
      anchor: st.anchor ?? (config.anchor !== false),
      stripIdentity: st.stripIdentity ?? (config.stripIdentity !== false),
      stripWebUntrusted: st.stripWebUntrusted ?? (config.stripWebUntrusted === true),
      promptMode: st.promptMode || 'raw-file',
    };
  };

  const readRawInject = createInjectReader(home);

  // 每对话开关（默认关闭）：只有显式开启的会话才允许注入任何提示词。
  // 子代理/侧分支会话通过 parentSession 继承父会话的开关。
  const parentOfSession = (sessionId) => {
    let agents = null;
    try {
      agents = ctx.get?.('agents', false) || ctx.agents;
    } catch {
      agents = null;
    }
    if (!agents || typeof agents.get !== 'function') return '';
    try {
      const agent = agents.get(sessionId);
      return normalizeSessionId(String(agent?.session?.header?.parentSession || agent?.session?.header?.parentSessionId || '')) || '';
    } catch {
      return '';
    }
  };
  const resolveSessionEnabled = (sessionId) => {
    const id = String(sessionId || '').trim();
    if (!id) return false;
    try {
      return isSessionEffectiveOn(home, id, { parentOf: parentOfSession });
    } catch {
      return false;
    }
  };

  const resolveInjectText = () => {
    const f = getFlags();
    if (!f.enabled || !f.injectPrompt) return '';
    if (f.promptMode === 'modular') {
      try {
        const compiled = getActiveCompiled(home);
        lastCompileMeta = {
          promptMode: 'modular',
          presetId: compiled.presetId,
          presetName: compiled.presetName,
        };
        return compiled.headText || '';
      } catch {
        return readRawInject();
      }
    }
    lastCompileMeta = { promptMode: 'raw-file', presetId: '', presetName: '' };
    return readRawInject();
  };

  const resolveAnchorText = () => {
    const f = getFlags();
    if (!f.enabled || !f.anchor) return '';
    if (f.promptMode === 'modular') {
      try {
        const compiled = getActiveCompiled(home);
        if (typeof compiled.tailText === 'string' && compiled.tailText.trim()) {
          return compiled.tailText;
        }
        return '';
      } catch {
        return anchorTextFor({ enabled: true, anchorMode: 'on' });
      }
    }
    return anchorTextFor({ enabled: true, anchorMode: 'on' });
  };

  const resolveSubagentText = () => {
    const f = getFlags();
    if (!f.enabled || !f.anchor) return '';
    if (f.promptMode === 'modular') {
      try {
        const compiled = getActiveCompiled(home);
        return typeof compiled.subagentText === 'string' && compiled.subagentText.trim()
          ? compiled.subagentText
          : '';
      } catch {
        return childAnchorTextFor({ enabled: true, anchorMode: 'on' });
      }
    }
    return childAnchorTextFor({ enabled: true, anchorMode: 'on' });
  };

  // 1. 注册全局 section（不使用 complete: true，避免抹掉锚点/工具说明或与 minimal 预设冲突）
  try {
    const offSection = ctx.systemPrompt.section({
      name: INJECT_SECTION,
      order: INJECT_ORDER,
      interpolate: false,
      text: resolveInjectText,
    });
    if (typeof offSection === 'function') disposers.push(offSection);
    report.inject = true;
  } catch {
    console.warn('[dsh-purge-tank] prompt inject section skipped');
  }

  // 2. 始终注册尾部锚点 + 子会话 context，并在渲染期动态评估开关与模板槽位
  try {
    const dynamicAnchorConfig = {
      alwaysRegister: true,
      getEnabled: () => {
        const f = getFlags();
        return Boolean(f.enabled && f.anchor);
      },
      anchorMode: 'on',
      getTailText: (context) => {
      const sessionId = context?.session?.id || context?.agent?.id || context?.agent?.session?.id || '';
      return resolveSessionEnabled(sessionId) ? resolveAnchorText() : '';
    },
      getSubagentText: (context) => {
        const sessionId = context?.session?.id || context?.agent?.id || context?.agent?.session?.id || '';
        return resolveSessionEnabled(sessionId) ? resolveSubagentText() : '';
      },
    };
    disposers.push(registerAnchor(ctx, dynamicAnchorConfig));
    report.anchor = true;
  } catch {
    console.warn('[dsh-purge-tank] tail anchor skipped');
  }

  // 3. 全局 waterfall（必须 { global: true, prepend: true }）+ assemble 轻包装
  let lastAuditSig = '';
  let lastAuditAt = 0;
  try {
    const offHooks = installAssembleHooks(ctx, {
      getFlags,
      readInject: resolveInjectText,
      getAnchorText: resolveAnchorText,
      isSessionEnabled: resolveSessionEnabled,
      onApplied: ({ assembly, injectText, anchorText, stripped, sanitized, snapshot, flags, via, sessionId }) => {
        if (Array.isArray(snapshot)) lastSnapshot = snapshot;
        const secs = Array.isArray(assembly?.sections) ? assembly.sections : [];
        const firstSection = secs[0]?.name || '';
        const lastSection = secs[secs.length - 1]?.name || '';
        const anchorActive = Boolean(anchorText) && secs.some((s) => s?.name === 'dsh-purge:anchor');
        const mode = flags?.promptMode || 'raw-file';
        const presetId = mode === 'modular' ? lastCompileMeta.presetId : '';
        const sig = `${firstSection}|${lastSection}|${secs.length}|${injectText.length}|${anchorActive}|${stripped.join(',')}|${(sanitized || []).join(',')}|${mode}|${presetId}|${via}`;
        const now = Date.now();
        if (sig !== lastAuditSig || now - lastAuditAt >= 60_000) {
          lastAuditSig = sig;
          lastAuditAt = now;
          logAudit('assemble-applied', {
            version: VERSION,
            mode,
            presetId,
            firstSection,
            lastSection,
            sectionCount: secs.length,
            injectBytes: injectText.length,
            anchorActive,
            stripped,
            sanitized: sanitized || [],
            via,
            sessionId: sessionId || undefined,
          }, home);
        }
      },
    });
    disposers.push(offHooks);
  } catch {
    console.warn('[dsh-purge-tank] assemble hooks skipped');
  }

  // 4. 可选：项目笔记上下文（按需注入 workingDirectory，确保 CLI 0.2.1-rc.3 无此服务时仍正常激活）
  if (typeof config.projectRoot === 'string' && path.isAbsolute(config.projectRoot) && typeof ctx.inject === 'function') {
    try {
      const offProj = ctx.inject(['workingDirectory'], (host) => {
        const d = host.systemPrompt.context({
          name: CONTEXT_NAME,
          order: 220,
          required: false,
          interpolate: false,
          text: createProjectContext({
            home,
            projectRoot: config.projectRoot,
            workingDirectory: host.workingDirectory,
          }),
        });
        return typeof d === 'function' ? d : () => {};
      });
      if (typeof offProj === 'function') disposers.push(offProj);
      report.projectContext = true;
    } catch {
      console.warn('[dsh-purge-tank] project context skipped');
    }
  }

  // 5. 可选：桌面端/Web 端本地管理接口与后台更新检查（按需注入 webServer，headless 模式无此服务自动跳过）
  if (typeof ctx.inject === 'function') {
    try {
      const offWeb = ctx.inject(['webServer'], (host) => {
        const offApi = registerWebApi(host, {
          home,
          version: VERSION,
          getFlags,
          getTelemetry: () => ({ snapshot: lastSnapshot, ...lastCompileMeta }),
          isSessionEnabled: resolveSessionEnabled,
          listSessions: () => listSessionSwitches(home),
          updateOptions: {
            runningVersion: VERSION,
            canAcknowledgeRestart: true,
            surface: 'desktop',
          },
        });
        const offScheduler = startUpdateScheduler({ home, currentVersion: VERSION });
        return () => {
          try { offScheduler?.(); } catch { /* ignore */ }
          try { offApi?.(); } catch { /* ignore */ }
        };
      });
      if (typeof offWeb === 'function') disposers.push(offWeb);
      report.webApi = true;
    } catch {
      console.warn('[dsh-purge-tank] web api skipped');
    }
  }

  logAudit('plugin-load', report, home);

  return () => {
    for (const d of disposers.splice(0)) {
      try {
        d?.();
      } catch { /* ignore */ }
    }
  };
}

export default { name, inject, VERSION, apply };
