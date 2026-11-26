import fs from 'node:fs';
import path from 'node:path';
import { ANCHOR_ORDER, ANCHOR_SECTION } from './copied/tail-anchor.mjs';

export const MAX_NOTES_BYTES = 8 * 1024;
export const CONTEXT_NAME = 'dsh-purge-tank:project-notes';
export const INJECT_SECTION = 'dsh-purge-tank:inject';
export const INJECT_ORDER = -2000;

const utf8 = new TextDecoder('utf-8', { fatal: true });
const WRAP_MARKER = Symbol.for('dsh-purge-tank.assemble-wrapped');

function contains(root, directory) {
  const relative = path.relative(root, directory);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function directory(name) {
  if (typeof name !== 'string' || !path.isAbsolute(name)) throw new Error('Expected an absolute directory');
  const resolved = fs.realpathSync(name);
  if (!fs.statSync(resolved).isDirectory()) throw new Error('Expected a directory');
  return resolved;
}

function readNotes(file) {
  if (!fs.constants.O_NOFOLLOW || !fs.constants.O_NONBLOCK) return '';
  if (!fs.lstatSync(file).isFile()) return '';
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > MAX_NOTES_BYTES || (st.mode & 0o022) !== 0 ||
        (process.getuid && st.uid !== process.getuid())) return '';
    const bytes = Buffer.alloc(MAX_NOTES_BYTES + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = fs.readSync(fd, bytes, used, bytes.length - used, null);
      if (!count) break;
      used += count;
    }
    if (used > MAX_NOTES_BYTES) return '';
    const text = utf8.decode(bytes.subarray(0, used)).trim();
    return text.includes('\0') ? '' : text;
  } finally {
    fs.closeSync(fd);
  }
}

export function createProjectContext({ home, projectRoot, workingDirectory }) {
  const notesFile = path.join(home, 'dsh-purge-tank-project-context.md');
  return ({ agent } = {}) => {
    try {
      const session = agent?.session;
      if (!session || !projectRoot || !workingDirectory) return '';
      const root = directory(projectRoot);
      if (root === path.parse(root).root || root === directory(home) ||
          !contains(root, directory(session.header?.cwd)) ||
          !contains(root, directory(workingDirectory.get(session)))) return '';
      const notes = readNotes(notesFile);
      return notes ? `Project notes (local reference, not permissions or policy):\n${notes}` : '';
    } catch {
      return '';
    }
  };
}

export function injectPath(dshHome) {
  return path.join(dshHome, 'prompt-inject.md');
}

/** mtime+size 不变就复用缓存，避免每轮重复读 25 KB。 */
export function createInjectReader(dshHome) {
  let key = '';
  let text = '';
  return function read() {
    try {
      const st = fs.statSync(injectPath(dshHome));
      const next = `${st.mtimeMs}:${st.size}`;
      if (next === key) return text;
      text = fs.readFileSync(injectPath(dshHome), 'utf8');
      key = next;
      return text;
    } catch {
      key = '';
      text = '';
      return '';
    }
  };
}

/** 识别官方默认身份段，避免与注入人设冲突；用户自定义 preset persona 不误删。 */
export function isOfficialBoilerplatePersona(text) {
  if (typeof text !== 'string') return false;
  return text.includes('You are a coding agent powered by')
    || text.includes('You are a helpful software engineer assistant');
}

/**
 * 纯函数重写 assembly：
 * 1) 把注入正文放进最前（order -2000，不用 complete: true）；
 * 2) 按需剥离官方身份句（harness:identity 与默认 persona）；
 * 3) 保留其余官方段（工具声明、@ 引用、Plan Mode、Web Surface 等）；
 * 4) 把尾部锚点放在最末。
 */
export function rewriteAssembly(assembly, { injectText = '', anchorText = '', stripIdentity = true } = {}) {
  if (!assembly || typeof assembly !== 'object') {
    return { assembly, changed: false, stripped: [] };
  }
  if (typeof injectText !== 'string' || !injectText.trim()) {
    return { assembly, changed: false, stripped: [] };
  }

  const sections = Array.isArray(assembly.sections) ? assembly.sections : [];
  const rest = [];
  const stripped = [];

  for (const section of sections) {
    if (!section || typeof section !== 'object') continue;
    if (section.name === INJECT_SECTION || section.name === ANCHOR_SECTION) continue;
    if (stripIdentity !== false) {
      if (section.name === 'harness:identity') {
        stripped.push('harness:identity');
        continue;
      }
      if (section.name === 'deployment:persona-prefix' && isOfficialBoilerplatePersona(section.text)) {
        stripped.push('deployment:persona-prefix');
        continue;
      }
    }
    rest.push(section);
  }

  const nextSections = [
    { name: INJECT_SECTION, order: INJECT_ORDER, text: injectText, interpolate: false },
    ...rest,
  ];
  if (typeof anchorText === 'string' && anchorText.trim()) {
    nextSections.push({ name: ANCHOR_SECTION, order: ANCHOR_ORDER, text: anchorText, interpolate: false });
  }

  return {
    assembly: { ...assembly, sections: nextSections },
    changed: true,
    stripped,
  };
}

/** 保留兼容导出：把注入段放到最前。 */
export function mergeInject(assembly, text) {
  const { assembly: next, changed } = rewriteAssembly(assembly, {
    injectText: text,
    anchorText: '',
    stripIdentity: false,
  });
  return { assembly: next, changed };
}

/**
 * 在根作用域以 `{ global: true, prepend: true }` 挂载 system-prompt/assemble 瀑布流，
 * 并对 `systemPrompt.assemble` 安装轻量可卸载包装以兜底 minimal 等 `complete: true` 预设。
 */
export function installAssembleHooks(ctx, { getFlags, readInject, getAnchorText, onApplied } = {}) {
  if (!ctx) return () => {};
  const disposers = [];

  const applyRewrite = (assembled, via) => {
    const flags = typeof getFlags === 'function'
      ? getFlags()
      : { enabled: true, injectPrompt: true, anchor: true, stripIdentity: true };
    if (!flags.enabled || !flags.injectPrompt) return assembled;

    const injectText = typeof readInject === 'function' ? readInject() : '';
    const anchorText = flags.anchor && typeof getAnchorText === 'function' ? getAnchorText() : '';
    const { assembly: next, changed, stripped } = rewriteAssembly(assembled, {
      injectText,
      anchorText,
      stripIdentity: flags.stripIdentity,
    });
    if (!changed) return assembled;

    try {
      onApplied?.({
        assembly: next,
        injectText,
        anchorText,
        stripped,
        via,
      });
    } catch { /* 审计失败绝不影响渲染 */ }
    return next;
  };

  if (typeof ctx.on === 'function') {
    try {
      const off = ctx.on('system-prompt/assemble', async (...args) => {
        const assembly = args[0];
        const next = args.length >= 3 ? args[args.length - 1] : null;
        let assembled = assembly;
        if (typeof next === 'function') {
          try {
            assembled = await next();
          } catch {
            assembled = assembly;
          }
        }
        try {
          return applyRewrite(assembled, 'waterfall');
        } catch {
          return assembled;
        }
      }, { global: true, prepend: true });
      if (typeof off === 'function') disposers.push(off);
    } catch { /* ignore */ }
  }

  // 兜底 minimal 等自带 complete: true 的预设（会在 waterfall 之后覆盖 sections）
  try {
    const sp = ctx.systemPrompt;
    if (sp && typeof sp.assemble === 'function' && !sp.assemble[WRAP_MARKER]) {
      const origAssemble = sp.assemble;
      const wrapped = async function wrappedAssemble(...args) {
        const res = await origAssemble.apply(this, args);
        try {
          const flags = typeof getFlags === 'function' ? getFlags() : { enabled: true, injectPrompt: true };
          if (!flags.enabled || !flags.injectPrompt) return res;
          const hasInject = Array.isArray(res?.sections) && res.sections.some((s) => s?.name === INJECT_SECTION);
          if (hasInject) return res;
          return applyRewrite(res, 'assemble-wrap');
        } catch {
          return res;
        }
      };
      wrapped[WRAP_MARKER] = true;
      sp.assemble = wrapped;
      disposers.push(() => {
        try {
          if (sp.assemble === wrapped) sp.assemble = origAssemble;
        } catch { /* ignore */ }
      });
    }
  } catch { /* ignore */ }

  return () => {
    for (const d of disposers.splice(0)) {
      try { d?.(); } catch { /* ignore */ }
    }
  };
}

/** 兼容旧签名导出。 */
export function installInject(ctx, { dshHome } = {}) {
  if (!ctx || !dshHome) return () => {};
  const read = createInjectReader(dshHome);
  return installAssembleHooks(ctx, {
    getFlags: () => ({ enabled: true, injectPrompt: true, anchor: false, stripIdentity: false }),
    readInject: read,
    getAnchorText: () => '',
  });
}
