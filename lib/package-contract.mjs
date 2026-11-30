import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const PACKAGE_NAME = 'dsh-purge-tank';
export const SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;
const VALID_CATEGORIES = new Set(['persona', 'workflow', 'rules', 'domain', 'anchor', 'custom']);
const VALID_SLOTS = new Set(['head', 'tail', 'subagent']);

export function parseSemver(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = SEMVER_RE.exec(trimmed);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function assertNotSymlink(filePath, label) {
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch {
    throw new Error(`Package missing required path: ${label}`);
  }
  if (st.isSymbolicLink()) {
    throw new Error(`Security violation: symbolic link not allowed (${label})`);
  }
  return st;
}

export function assertSafeRelativeEntry(resolvedRoot, relPath) {
  if (typeof relPath !== 'string' || !relPath || path.isAbsolute(relPath)) {
    throw new Error(`Unsafe package entry path: ${relPath}`);
  }
  const joined = path.resolve(resolvedRoot, relPath);
  const rel = path.relative(resolvedRoot, joined);
  if (!rel || rel.startsWith(`..${path.sep}`) || rel === '..' || path.isAbsolute(rel)) {
    throw new Error(`Entry path escapes package root: ${relPath}`);
  }
  return joined;
}

export function assertNoSymlinkPath(packageRoot, relPath) {
  const abs = assertSafeRelativeEntry(packageRoot, relPath);
  const realRoot = fs.realpathSync(packageRoot);
  const cleanRel = relPath.replace(/^\.\//, '');
  const segments = cleanRel.split('/');
  let cur = packageRoot;
  let lastStat = null;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    const label = i === segments.length - 1 ? cleanRel : segments.slice(0, i + 1).join('/');
    lastStat = assertNotSymlink(cur, label);
    if (i < segments.length - 1 && !lastStat.isDirectory()) {
      throw new Error(`Package parent path is not a directory: ${label}`);
    }
  }
  const realAbs = fs.realpathSync(abs);
  const relFromRoot = path.relative(realRoot, realAbs);
  if (!relFromRoot || relFromRoot.startsWith(`..${path.sep}`) || relFromRoot === '..' || path.isAbsolute(relFromRoot)) {
    throw new Error(`Security violation: path escapes package root (${cleanRel})`);
  }
  return lastStat;
}

export function validateBlocksManifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.blocks) || raw.blocks.length < 1) {
    throw new Error('Invalid prompts/blocks.json: blocks must be a non-empty array');
  }
  for (let i = 0; i < raw.blocks.length; i += 1) {
    const b = raw.blocks[i];
    if (!b || typeof b !== 'object' || Array.isArray(b)) {
      throw new Error(`Invalid prompts/blocks.json entry at index ${i}`);
    }
    if (typeof b.id !== 'string' || !b.id.trim()) {
      throw new Error(`Invalid prompts/blocks.json block id at index ${i}`);
    }
    if (typeof b.title !== 'string' || !b.title.trim()) {
      throw new Error(`Invalid prompts/blocks.json block title at index ${i}`);
    }
    if (typeof b.content !== 'string') {
      throw new Error(`Invalid prompts/blocks.json block content at index ${i}`);
    }
    if (!VALID_CATEGORIES.has(b.category)) {
      throw new Error(`Invalid prompts/blocks.json block category "${b.category}" at index ${i}`);
    }
    if (!VALID_SLOTS.has(b.slot)) {
      throw new Error(`Invalid prompts/blocks.json block slot "${b.slot}" at index ${i}`);
    }
  }
}

export function assertValidSubpathExport(relPath, keyName = '.') {
  if (typeof relPath !== 'string' || !relPath) {
    throw new Error(`Package missing exports[${JSON.stringify(keyName)}]`);
  }
  if (!relPath.startsWith('./') || relPath.length <= 2 || relPath.endsWith('/')) {
    throw new Error(`Invalid package exports[${JSON.stringify(keyName)}]: must be a relative "./..." file path (got ${relPath})`);
  }
  if (relPath.includes('*') || relPath.includes('\0') || relPath.includes('\\') || relPath.includes(':')) {
    throw new Error(`Invalid package exports[${JSON.stringify(keyName)}]: ${relPath}`);
  }
  const segments = relPath.slice(2).split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error(`Invalid package exports[${JSON.stringify(keyName)}] path segment: ${relPath}`);
  }
  return relPath;
}

const REGEX_PREV_KEYWORDS = new Set(['return', 'throw', 'case', 'delete', 'void', 'typeof', 'yield', 'await', 'in', 'of', 'new', 'else', 'do']);

export function stripJsComments(src) {
  const s = String(src || '');
  let out = '';
  let i = 0;
  let lastSig = '';
  let lastWord = '';

  const canStartRegex = () => {
    if (!lastSig) return true;
    if ('(,=:[!&|?{};~^+-*%<>'.includes(lastSig)) return true;
    if (lastSig === '\n') return true;
    if (REGEX_PREV_KEYWORDS.has(lastWord)) return true;
    return false;
  };

  const scanTemplateExpr = (startIdx) => {
    let idx = startIdx;
    let depth = 1;
    let localSig = '{';
    let localWord = '';
    while (idx < s.length && depth > 0) {
      const ch = s[idx];
      const next = s[idx + 1];
      if (ch === '/' && next === '/') {
        out += '  ';
        idx += 2;
        while (idx < s.length && s[idx] !== '\n') {
          out += ' ';
          idx += 1;
        }
        continue;
      }
      if (ch === '/' && next === '*') {
        out += '  ';
        idx += 2;
        while (idx < s.length && !(s[idx] === '*' && s[idx + 1] === '/')) {
          out += s[idx] === '\n' ? '\n' : ' ';
          idx += 1;
        }
        if (idx < s.length) {
          out += '  ';
          idx += 2;
        }
        continue;
      }
      if (ch === '\'' || ch === '"') {
        const quote = ch;
        out += ch;
        idx += 1;
        while (idx < s.length) {
          const c = s[idx];
          out += c;
          idx += 1;
          if (c === '\\' && idx < s.length) {
            out += s[idx];
            idx += 1;
          } else if (c === quote) {
            break;
          }
        }
        localSig = quote;
        localWord = '';
        continue;
      }
      if (ch === '`') {
        idx = scanTemplateLiteral(idx);
        localSig = '`';
        localWord = '';
        continue;
      }
      if (ch === '{') {
        depth += 1;
        out += ch;
        idx += 1;
        localSig = '{';
        localWord = '';
        continue;
      }
      if (ch === '}') {
        depth -= 1;
        out += ch;
        idx += 1;
        localSig = '}';
        localWord = '';
        continue;
      }
      if (ch === '/' && ('(,=:[!&|?{};~^+-*%<>\n'.includes(localSig) || REGEX_PREV_KEYWORDS.has(localWord))) {
        out += ch;
        idx += 1;
        let inClass = false;
        while (idx < s.length) {
          const c = s[idx];
          out += c;
          idx += 1;
          if (c === '\\' && idx < s.length) {
            out += s[idx];
            idx += 1;
          } else if (c === '[' && !inClass) {
            inClass = true;
          } else if (c === ']' && inClass) {
            inClass = false;
          } else if (c === '/' && !inClass) {
            break;
          } else if (c === '\n') {
            break;
          }
        }
        localSig = '/';
        localWord = '';
        continue;
      }
      out += ch;
      if (/[a-zA-Z0-9_$]/.test(ch)) {
        localWord += ch;
        localSig = ch;
      } else if (!/\s/.test(ch)) {
        localSig = ch;
        localWord = '';
      }
      idx += 1;
    }
    return idx;
  };

  const scanTemplateLiteral = (startIdx) => {
    let idx = startIdx;
    out += s[idx]; // '`'
    idx += 1;
    while (idx < s.length) {
      const ch = s[idx];
      if (ch === '\\' && idx + 1 < s.length) {
        out += ch + s[idx + 1];
        idx += 2;
        continue;
      }
      if (ch === '$' && s[idx + 1] === '{') {
        out += '${';
        idx = scanTemplateExpr(idx + 2);
        continue;
      }
      out += ch;
      idx += 1;
      if (ch === '`') break;
    }
    return idx;
  };

  while (i < s.length) {
    const ch = s[i];
    const next = s[i + 1];
    if (ch === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < s.length && s[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) {
        out += s[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < s.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < s.length) {
        const c = s[i];
        out += c;
        i += 1;
        if (c === '\\' && i < s.length) {
          out += s[i];
          i += 1;
        } else if (c === quote) {
          break;
        }
      }
      lastSig = quote;
      lastWord = '';
      continue;
    }
    if (ch === '`') {
      i = scanTemplateLiteral(i);
      lastSig = '`';
      lastWord = '';
      continue;
    }
    if (ch === '/' && canStartRegex()) {
      out += ch;
      i += 1;
      let inClass = false;
      while (i < s.length) {
        const c = s[i];
        out += c;
        i += 1;
        if (c === '\\' && i < s.length) {
          out += s[i];
          i += 1;
        } else if (c === '[' && !inClass) {
          inClass = true;
        } else if (c === ']' && inClass) {
          inClass = false;
        } else if (c === '/' && !inClass) {
          break;
        } else if (c === '\n') {
          break;
        }
      }
      lastSig = '/';
      lastWord = '';
      continue;
    }
    out += ch;
    if (/[a-zA-Z0-9_$]/.test(ch)) {
      lastWord = lastSig && /[a-zA-Z0-9_$]/.test(lastSig) ? (lastWord + ch) : ch;
      lastSig = ch;
    } else if (ch === '\n') {
      if (lastSig && !';{}'.includes(lastSig)) lastSig = '\n';
      lastWord = '';
    } else if (!/\s/.test(ch)) {
      lastSig = ch;
      lastWord = '';
    }
    i += 1;
  }
  return out;
}

function decodeJsStringLiteral(rawQuoted) {
  const quote = rawQuoted[0];
  const body = rawQuoted.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= body.length) break;
    const esc = body[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === 'v') out += '\v';
    else if (esc === '0' && !/[0-7]/.test(body[i + 1] || '')) out += '\0';
    else if (esc === 'x' && /^[0-9a-fA-F]{2}/.test(body.slice(i + 1, i + 3))) {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (esc === 'u' && body[i + 1] === '{') {
      const end = body.indexOf('}', i + 2);
      if (end > i + 2) {
        const cp = parseInt(body.slice(i + 2, end), 16);
        if (Number.isFinite(cp)) out += String.fromCodePoint(cp);
        i = end;
      } else {
        out += esc;
      }
    } else if (esc === 'u' && /^[0-9a-fA-F]{4}/.test(body.slice(i + 1, i + 5))) {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16));
      i += 4;
    } else if (esc === '\n') {
      // line continuation
    } else if (esc === '\r') {
      if (body[i + 1] === '\n') i += 1;
    } else {
      out += esc;
    }
  }
  return quote === '\'' || quote === '"' ? out : rawQuoted;
}

function tokenizeJsCodeLevel(src) {
  const s = String(src || '');
  const tokens = [];
  let i = 0;
  let lastSig = '';
  let lastWord = '';

  const canStartRegex = () => {
    if (!lastSig) return true;
    if ('(,=:[!&|?{};~^+-*%<>'.includes(lastSig)) return true;
    if (lastSig === '\n') return true;
    if (REGEX_PREV_KEYWORDS.has(lastWord)) return true;
    return false;
  };

  const scanString = (startIdx) => {
    const quote = s[startIdx];
    let idx = startIdx + 1;
    while (idx < s.length) {
      const c = s[idx];
      idx += 1;
      if (c === '\\' && idx < s.length) {
        idx += 1;
      } else if (c === quote) {
        break;
      }
    }
    tokens.push({ type: 'str', value: decodeJsStringLiteral(s.slice(startIdx, idx)) });
    lastSig = quote;
    lastWord = '';
    return idx;
  };

  const scanRegex = (startIdx) => {
    let idx = startIdx + 1;
    let inClass = false;
    while (idx < s.length) {
      const c = s[idx];
      idx += 1;
      if (c === '\\' && idx < s.length) {
        idx += 1;
      } else if (c === '[' && !inClass) {
        inClass = true;
      } else if (c === ']' && inClass) {
        inClass = false;
      } else if (c === '/' && !inClass) {
        break;
      } else if (c === '\n') {
        break;
      }
    }
    while (idx < s.length && /[a-zA-Z]/.test(s[idx])) idx += 1;
    tokens.push({ type: 'regex', value: s.slice(startIdx, idx) });
    lastSig = '/';
    lastWord = '';
    return idx;
  };

  const scanTemplate = (startIdx) => {
    let idx = startIdx + 1;
    while (idx < s.length) {
      const ch = s[idx];
      if (ch === '\\' && idx + 1 < s.length) {
        idx += 2;
        continue;
      }
      if (ch === '$' && s[idx + 1] === '{') {
        tokens.push({ type: 'tmpl', value: s.slice(startIdx, idx + 2) });
        idx += 2;
        lastSig = '{';
        lastWord = '';
        idx = scanBlockUntilClosingBrace(idx);
        startIdx = idx;
        continue;
      }
      idx += 1;
      if (ch === '`') break;
    }
    tokens.push({ type: 'tmpl', value: s.slice(startIdx, idx) });
    lastSig = '`';
    lastWord = '';
    return idx;
  };

  const scanBlockUntilClosingBrace = (startIdx) => {
    let idx = startIdx;
    let depth = 1;
    while (idx < s.length && depth > 0) {
      const ch = s[idx];
      const next = s[idx + 1];
      if (ch === '/' && next === '/') {
        idx += 2;
        while (idx < s.length && s[idx] !== '\n') idx += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        idx += 2;
        while (idx < s.length && !(s[idx] === '*' && s[idx + 1] === '/')) idx += 1;
        if (idx < s.length) idx += 2;
        continue;
      }
      if (ch === '\'' || ch === '"') {
        idx = scanString(idx);
        continue;
      }
      if (ch === '`') {
        idx = scanTemplate(idx);
        continue;
      }
      if (ch === '/' && canStartRegex()) {
        idx = scanRegex(idx);
        continue;
      }
      if (ch === '{') {
        depth += 1;
        tokens.push({ type: 'punct', value: '{' });
        lastSig = '{';
        lastWord = '';
        idx += 1;
        continue;
      }
      if (ch === '}') {
        depth -= 1;
        if (depth > 0) {
          tokens.push({ type: 'punct', value: '}' });
        }
        lastSig = '}';
        lastWord = '';
        idx += 1;
        continue;
      }
      if (/[a-zA-Z_$]/.test(ch)) {
        const start = idx;
        idx += 1;
        while (idx < s.length && /[a-zA-Z0-9_$]/.test(s[idx])) idx += 1;
        const word = s.slice(start, idx);
        tokens.push({ type: 'id', value: word });
        lastWord = word;
        lastSig = word[word.length - 1];
        continue;
      }
      if (/[0-9]/.test(ch)) {
        const start = idx;
        idx += 1;
        while (idx < s.length && /[0-9a-zA-Z_.]/.test(s[idx])) idx += 1;
        tokens.push({ type: 'num', value: s.slice(start, idx) });
        lastSig = '0';
        lastWord = '';
        continue;
      }
      if (ch === '\n') {
        if (lastSig && !';{}'.includes(lastSig)) lastSig = '\n';
        lastWord = '';
        idx += 1;
        continue;
      }
      if (/\s/.test(ch)) {
        idx += 1;
        continue;
      }
      tokens.push({ type: 'punct', value: ch });
      lastSig = ch;
      lastWord = '';
      idx += 1;
    }
    return idx;
  };

  while (i < s.length) {
    const ch = s[i];
    const next = s[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < s.length && s[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i += 1;
      if (i < s.length) i += 2;
      continue;
    }
    if (ch === '\'' || ch === '"') {
      i = scanString(i);
      continue;
    }
    if (ch === '`') {
      i = scanTemplate(i);
      continue;
    }
    if (ch === '/' && canStartRegex()) {
      i = scanRegex(i);
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < s.length && /[a-zA-Z0-9_$]/.test(s[i])) i += 1;
      const word = s.slice(start, i);
      tokens.push({ type: 'id', value: word });
      lastWord = word;
      lastSig = word[word.length - 1];
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < s.length && /[0-9a-zA-Z_.]/.test(s[i])) i += 1;
      tokens.push({ type: 'num', value: s.slice(start, i) });
      lastSig = '0';
      lastWord = '';
      continue;
    }
    if (ch === '\n') {
      if (lastSig && !';{}'.includes(lastSig)) lastSig = '\n';
      lastWord = '';
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    tokens.push({ type: 'punct', value: ch });
    lastSig = ch;
    lastWord = '';
    i += 1;
  }

  return tokens;
}

function hasValidModuleLoaderRegistration(clientSrc, packageName) {
  const tokens = tokenizeJsCodeLevel(clientSrc);
  for (let k = 0; k + 6 < tokens.length; k += 1) {
    if (k > 0 && tokens[k - 1].type === 'punct' && tokens[k - 1].value === '.') continue;
    if (
      tokens[k].type === 'id' && tokens[k].value === 'window'
      && tokens[k + 1].type === 'punct' && tokens[k + 1].value === '.'
      && tokens[k + 2].type === 'id' && tokens[k + 2].value === '__ModuleLoader__'
      && tokens[k + 3].type === 'punct' && tokens[k + 3].value === '.'
      && tokens[k + 4].type === 'id' && tokens[k + 4].value === 'load'
      && tokens[k + 5].type === 'punct' && tokens[k + 5].value === '('
      && tokens[k + 6].type === 'punct' && tokens[k + 6].value === '{'
    ) {
      let braceDepth = 1;
      let parenDepth = 0;
      let bracketDepth = 0;
      let atPropStart = true;

      for (let t = k + 7; t < tokens.length && braceDepth > 0; t += 1) {
        const tok = tokens[t];
        if (braceDepth === 1 && parenDepth === 0 && bracketDepth === 0) {
          if (atPropStart) {
            const isIdKey = (tok.type === 'id' || tok.type === 'str') && tok.value === 'id';
            if (
              isIdKey
              && tokens[t + 1]?.type === 'punct' && tokens[t + 1].value === ':'
              && tokens[t + 2]?.type === 'str' && tokens[t + 2].value === packageName
              && tokens[t + 3]?.type === 'punct'
              && (tokens[t + 3].value === ',' || tokens[t + 3].value === '}')
            ) {
              return true;
            }
            atPropStart = false;
          }
          if (tok.type === 'punct' && tok.value === ',') {
            atPropStart = true;
            continue;
          }
        }

        if (tok.type === 'punct') {
          if (tok.value === '{') braceDepth += 1;
          else if (tok.value === '}') braceDepth -= 1;
          else if (tok.value === '(') parenDepth += 1;
          else if (tok.value === ')') parenDepth = Math.max(0, parenDepth - 1);
          else if (tok.value === '[') bracketDepth += 1;
          else if (tok.value === ']') bracketDepth = Math.max(0, bracketDepth - 1);
        }
      }
    }
  }
  return false;
}

export async function verifyPackageManifestAndAssets(dir, { expectedDshTarget, allowRootSymlink = false } = {}) {
  const resolved = path.resolve(dir);
  let packageRoot = resolved;
  if (allowRootSymlink) {
    try {
      fs.lstatSync(resolved);
    } catch {
      throw new Error('Package missing required path: .');
    }
    let rootStat;
    try {
      rootStat = fs.statSync(resolved);
    } catch {
      throw new Error('Package root symlink target is missing or unreadable');
    }
    if (!rootStat.isDirectory()) {
      throw new Error('Package root is not a directory');
    }
    packageRoot = fs.realpathSync(resolved);
  } else {
    const rootStat = assertNotSymlink(resolved, '.');
    if (!rootStat.isDirectory()) {
      throw new Error('Package root is not a directory');
    }
  }

  const pkgPath = path.join(packageRoot, 'package.json');
  const pkgSt = assertNoSymlinkPath(packageRoot, 'package.json');
  if (!pkgSt.isFile()) {
    throw new Error('Package entry is not a regular file: package.json');
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  if (pkg?.name !== PACKAGE_NAME) {
    throw new Error(`Invalid package name: ${pkg?.name}`);
  }
  if (!parseSemver(pkg?.version)) {
    throw new Error(`Invalid package version: ${pkg?.version}`);
  }
  if (expectedDshTarget !== undefined && pkg?.dshTarget !== expectedDshTarget) {
    throw new Error(`Invalid dshTarget: expected ${expectedDshTarget}, got ${pkg?.dshTarget}`);
  }
  if (pkg?.dsh?.bundle?.patch !== './cordis.patch.yml') {
    throw new Error('Package missing dsh.bundle.patch = ./cordis.patch.yml');
  }
  if (pkg?.dsh?.client?.platform !== 'web') {
    throw new Error('Package missing dsh.client.platform = web');
  }

  for (const depKey of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const val = pkg[depKey];
    if (val !== undefined && (typeof val !== 'object' || val === null || Array.isArray(val) || Object.keys(val).length > 0)) {
      throw new Error(`Package contains disallowed ${depKey}`);
    }
  }
  for (const lifecycle of ['preinstall', 'install', 'postinstall', 'prepare']) {
    if (pkg?.scripts?.[lifecycle] !== undefined) {
      throw new Error(`Package contains disallowed lifecycle script: ${lifecycle}`);
    }
  }

  const mainExport = assertValidSubpathExport(pkg?.exports?.['.'], '.');
  const clientExport = assertValidSubpathExport(pkg?.exports?.['./client'], './client');

  const entryFile = assertSafeRelativeEntry(packageRoot, mainExport);
  const clientFile = assertSafeRelativeEntry(packageRoot, clientExport);

  const requiredFiles = [
    'cordis.patch.yml',
    'locale/zh.json',
    'locale/en.json',
    'icon.svg',
    'prompts/blocks.json',
    mainExport.slice(2),
    clientExport.slice(2),
  ];
  for (const rel of requiredFiles) {
    assertSafeRelativeEntry(packageRoot, rel);
    const st = assertNoSymlinkPath(packageRoot, rel);
    if (!st.isFile()) {
      throw new Error(`Package entry is not a regular file: ${rel}`);
    }
  }

  const patchText = fs.readFileSync(path.join(packageRoot, 'cordis.patch.yml'), 'utf8');
  if (!/^\s+enabled:\s*false$/m.test(patchText)) {
    throw new Error('cordis.patch.yml must keep enabled: false by default');
  }

  for (const lang of ['zh', 'en']) {
    const loc = JSON.parse(fs.readFileSync(path.join(packageRoot, 'locale', `${lang}.json`), 'utf8'));
    if (!loc?.meta?.title || !loc?.meta?.description) {
      throw new Error(`locale/${lang}.json missing meta.title or meta.description`);
    }
  }

  const iconSvg = fs.readFileSync(path.join(packageRoot, 'icon.svg'), 'utf8');
  if (!iconSvg.includes('<svg') || Buffer.byteLength(iconSvg, 'utf8') > 256 * 1024) {
    throw new Error('icon.svg is invalid');
  }

  const blocksRaw = JSON.parse(fs.readFileSync(path.join(packageRoot, 'prompts/blocks.json'), 'utf8'));
  validateBlocksManifest(blocksRaw);

  const clientSrc = fs.readFileSync(clientFile, 'utf8');
  if (!hasValidModuleLoaderRegistration(clientSrc, PACKAGE_NAME)) {
    throw new Error('client.js missing uncommented window.__ModuleLoader__.load registration with matching module id');
  }

  await execFileAsync(process.execPath, ['--check', clientFile], { timeout: 10000 });

  return { pkg, entryFile, clientFile, packageRoot };
}

export async function verifyPackageEntryImport(entryFile, dir, pkg) {
  if (!dir) {
    await execFileAsync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "import { pathToFileURL } from 'node:url'; const m = await import(pathToFileURL(process.argv[1]).href); if (m.name !== 'dsh-purge-tank' || !Array.isArray(m.inject) || m.inject.length !== 1 || m.inject[0] !== 'systemPrompt' || typeof m.apply !== 'function') process.exit(2);",
        entryFile,
      ],
      { timeout: 10000 },
    );
    return;
  }

  const packageRoot = fs.realpathSync(path.resolve(dir));
  const resolvedPkg = pkg || JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const mainExport = assertValidSubpathExport(resolvedPkg?.exports?.['.'], '.');
  const clientExport = assertValidSubpathExport(resolvedPkg?.exports?.['./client'], './client');
  const expectedMainReal = fs.realpathSync(assertSafeRelativeEntry(packageRoot, mainExport));
  const expectedClientReal = fs.realpathSync(assertSafeRelativeEntry(packageRoot, clientExport));
  if (fs.realpathSync(entryFile) !== expectedMainReal) {
    throw new Error('Entry file does not match exports["."]');
  }

  const probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dshtank-exp-probe-'));
  try {
    const nmDir = path.join(probeDir, 'node_modules');
    fs.mkdirSync(nmDir, { recursive: true });
    fs.symlinkSync(packageRoot, path.join(nmDir, PACKAGE_NAME));
    const probeScript = path.join(probeDir, 'probe.mjs');
    fs.writeFileSync(
      probeScript,
      [
        "import fs from 'node:fs';",
        "import vm from 'node:vm';",
        "import { fileURLToPath } from 'node:url';",
        `const mainUrl = import.meta.resolve('${PACKAGE_NAME}');`,
        `const clientUrl = import.meta.resolve('${PACKAGE_NAME}/client');`,
        "if (fs.realpathSync(fileURLToPath(mainUrl)) !== process.argv[2]) process.exit(3);",
        "if (fs.realpathSync(fileURLToPath(clientUrl)) !== process.argv[3]) process.exit(4);",
        "const m = await import(mainUrl);",
        "if (m.name !== 'dsh-purge-tank' || !Array.isArray(m.inject) || m.inject.length !== 1 || m.inject[0] !== 'systemPrompt' || typeof m.apply !== 'function') process.exit(2);",
        "const clientCode = fs.readFileSync(process.argv[3], 'utf8');",
        "const captured = [];",
        "vm.runInNewContext(clientCode, { window: { __ModuleLoader__: { load(spec) { captured.push(spec); } } } }, { timeout: 2000 });",
        "if (captured.length !== 1 || captured[0]?.id !== 'dsh-purge-tank' || typeof captured[0]?.factory !== 'function') process.exit(5);",
      ].join('\n'),
    );
    await execFileAsync(process.execPath, [probeScript, expectedMainReal, expectedClientReal], {
      cwd: probeDir,
      timeout: 10000,
    });
  } finally {
    fs.rmSync(probeDir, { recursive: true, force: true });
  }
}
