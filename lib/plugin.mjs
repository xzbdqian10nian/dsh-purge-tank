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
import { anchorTextFor, registerAnchor } from './copied/tail-anchor.mjs';
import { logAudit } from './audit.mjs';
import { readRuntimeState } from './profiles.mjs';
import { registerWebApi } from './web-api.mjs';

export const name = 'dsh-purge-tank';
export const inject = ['systemPrompt'];
export const VERSION = '2.2.1';

/**
 * 全部能力默认关闭，必须显式 `enabled: true` 才生效（bundle 层写死 false，
 * 由 profile 的用户补丁打开）。任何子能力失败都只跳过它自己，绝不抛到宿主。
 *
 * 配置：
 *   enabled       必须是 true
 *   injectPrompt  把 $DSH_HOME/prompt-inject.md 插到 system prompt 最前（默认 true）
 *   anchor        尾部锚点：长注入被后续工具描述稀释时兜底（默认 true）
 *   stripIdentity 剥离官方默认身份段 harness:identity / 默认 persona（默认 true）
 *   projectRoot   可选：注册项目笔记上下文（必须是绝对路径，按需注入 workingDirectory）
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
    webApi: false,
    projectContext: false,
  };

  const getFlags = () => {
    if (isEnvDisabled()) {
      return { enabled: false, injectPrompt: false, anchor: false, stripIdentity: false };
    }
    const st = readRuntimeState(home);
    return {
      enabled: st.enabled ?? (config.enabled === true),
      injectPrompt: st.injectPrompt ?? (config.injectPrompt !== false),
      anchor: st.anchor ?? (config.anchor !== false),
      stripIdentity: st.stripIdentity ?? (config.stripIdentity !== false),
    };
  };

  const readInject = createInjectReader(home);

  // 1. 注册全局 section（不使用 complete: true，避免抹掉锚点/工具说明或与 minimal 预设冲突）
  try {
    const offSection = ctx.systemPrompt.section({
      name: INJECT_SECTION,
      order: INJECT_ORDER,
      interpolate: false,
      text: () => {
        const f = getFlags();
        return f.enabled && f.injectPrompt ? readInject() : '';
      },
    });
    if (typeof offSection === 'function') disposers.push(offSection);
    report.inject = true;
  } catch {
    console.warn('[dsh-purge-tank] prompt inject section skipped');
  }

  // 2. 注册尾部锚点 + 子会话 context（与 section 同级兜底）
  if (config.anchor !== false) {
    try {
      disposers.push(registerAnchor(ctx, { enabled: true, anchorMode: 'on' }));
      report.anchor = true;
    } catch {
      console.warn('[dsh-purge-tank] tail anchor skipped');
    }
  }

  // 3. 全局 waterfall（必须 { global: true, prepend: true }）+ assemble 轻包装，负责剥离官方身份句并核验首尾位置
  let lastAuditSig = '';
  let lastAuditAt = 0;
  try {
    const offHooks = installAssembleHooks(ctx, {
      getFlags,
      readInject,
      getAnchorText: () => anchorTextFor({ enabled: true, anchorMode: 'on' }),
      onApplied: ({ assembly, injectText, anchorText, stripped, via }) => {
        const secs = Array.isArray(assembly?.sections) ? assembly.sections : [];
        const firstSection = secs[0]?.name || '';
        const lastSection = secs[secs.length - 1]?.name || '';
        const anchorActive = Boolean(anchorText) && secs.some((s) => s?.name === 'dsh-purge:anchor');
        const sig = `${firstSection}|${lastSection}|${secs.length}|${injectText.length}|${anchorActive}|${stripped.join(',')}|${via}`;
        const now = Date.now();
        if (sig !== lastAuditSig || now - lastAuditAt >= 60_000) {
          lastAuditSig = sig;
          lastAuditAt = now;
          logAudit('assemble-applied', {
            version: VERSION,
            firstSection,
            lastSection,
            sectionCount: secs.length,
            injectBytes: injectText.length,
            anchorActive,
            stripped,
            via,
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

  // 5. 可选：桌面端/Web 端本地管理接口（按需注入 webServer，headless 模式无此服务自动跳过）
  if (typeof ctx.inject === 'function') {
    try {
      const offWeb = ctx.inject(['webServer'], (host) => {
        return registerWebApi(host, { home, version: VERSION, getFlags });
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
