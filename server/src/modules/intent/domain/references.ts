import type { RepoRef } from '@devdigest/shared';
import { MAX_ISSUE_REFS, MAX_SKIPPED_REFS, MAX_SPEC_REFS, SPEC_DIRS, SPEC_EXTS } from '../constants.js';

/**
 * Parse the references a PR description points at — linked issues and
 * plan/spec documents — so the intent classifier can read them. Pure: nothing
 * is fetched here. The body is author-controlled, so every path is validated
 * (`isSafeRepoPath`) and every URL ref is redacted (`redactUrl`) before it is
 * displayed or logged.
 *
 * Deliberately NOT references: images/badges, links to code files (blob links
 * without a doc extension) and other github.com pages (commits, trees, compare)
 * — those aren't plans or specs, so they are ignored rather than reported.
 */

export type ParsedReference =
  | { kind: 'issue'; repo: RepoRef; number: number; ref: string }
  | { kind: 'spec_path'; path: string; ref: string }
  | { kind: 'spec_url'; url: string; ref: string }
  /** `target` = what the skipped ref would have been (labels its missing-context line). */
  | { kind: 'skipped'; ref: string; reason: string; target: 'issue' | 'spec' };

const LIMIT_REASON = 'reference limit reached';
const MAX_PATH_CHARS = 200;
const MAX_ISSUE_NUMBER = 1_000_000_000;

const URL_RE = /\bhttps?:\/\/[^\s<>()[\]{}"'`|\\^]+/gi;
const MD_LINK_TARGET_RE = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const CROSS_REPO_ISSUE_RE = /(?<![\w/.-])([A-Za-z0-9][\w-]{0,38})\/([\w.-]{1,100})#(\d+)\b/g;
const SAME_REPO_ISSUE_RE = /(?<![\w/&#])#(\d+)\b/g;
const BARE_SPEC_PATH_RE = new RegExp(
  `(?<![\\w./-])((?:${SPEC_DIRS.join('|')})/[\\w./-]+?(?:${SPEC_EXTS.map((e) => e.replace('.', '\\.')).join('|')}))(?![\\w-])`,
  'gi',
);
const GITHUB_ISSUE_RE = /^\/([^/]+)\/([^/]+)\/(?:issues|pull)\/(\d+)\/?$/;
const GITHUB_BLOB_RE = /^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|svg|webp)$/i;
const IGNORED_HOST_RE =
  /^(img\.shields\.io|badgen\.net|(user-images|private-user-images|camo|avatars)\.githubusercontent\.com)$/i;

// External (non-GitHub) links count as plan/spec/ticket references only when they look like a
// document; anything else (marketing pages, the "Generated with Claude Code" attribution link,
// demos…) is ignored instead of being fetched as a spec and capping confidence as low-context.
const DOC_HOST_RE =
  /(^|\.)(notion\.so|notion\.site|docs\.google\.com|atlassian\.net|linear\.app|gitbook\.io|readthedocs\.io|readthedocs\.org|coda\.io|raw\.githubusercontent\.com|gist\.github\.com|gist\.githubusercontent\.com)$/i;
const DOC_PATH_SEGMENTS = new Set(['docs', 'doc', 'spec', 'specs', 'plan', 'plans', 'rfc', 'rfcs', 'adr', 'adrs', 'design', 'wiki', 'prd']);

function isDocLikeUrl(url: URL): boolean {
  if (DOC_HOST_RE.test(url.hostname)) return true;
  const path = url.pathname.toLowerCase();
  if (SPEC_EXTS.some((ext) => path.endsWith(ext))) return true;
  return path.split('/').some((seg) => DOC_PATH_SEGMENTS.has(seg));
}

/** origin + pathname — no query string or fragment (they may carry tokens). */
export function redactUrl(u: string): string {
  try {
    const url = new URL(u);
    return `${url.origin}${url.pathname}`;
  } catch {
    return u.split(/[?#]/)[0] ?? '';
  }
}

function hasSpecExt(p: string): boolean {
  const lower = p.toLowerCase();
  return SPEC_EXTS.some((ext) => lower.endsWith(ext));
}

/** Relative repo path to a doc: no `..`/`.` segments, no `\` or NUL, ≤200 chars, doc extension. */
export function isSafeRepoPath(p: string): boolean {
  if (!p || p.length > MAX_PATH_CHARS) return false;
  if (p.startsWith('/') || p.startsWith('-') || p.includes('\\') || p.includes('\0')) return false;
  if (!p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..')) return false;
  return hasSpecExt(p);
}

type Candidate = { pos: number; key: string; ref: ParsedReference };

function sameRepo(repo: RepoRef, owner: string, name: string): boolean {
  return repo.owner.toLowerCase() === owner.toLowerCase() && repo.name.toLowerCase() === name.toLowerCase();
}

function issueRef(repo: RepoRef, owner: string, name: string, n: number): ParsedReference {
  const local = sameRepo(repo, owner, name);
  return {
    kind: 'issue',
    repo: local ? { owner: repo.owner, name: repo.name } : { owner, name },
    number: n,
    ref: local ? `#${n}` : `${owner}/${name}#${n}`,
  };
}

const issueKey = (r: Extract<ParsedReference, { kind: 'issue' }>) =>
  `issue:${r.repo.owner}/${r.repo.name}#${r.number}`.toLowerCase();

function decodePath(p: string): string | null {
  try {
    return decodeURIComponent(p);
  } catch {
    return null;
  }
}

/** Classify one absolute URL; `null` = not a reference (image, code link, self link…). */
function classifyUrl(raw: string, repo: RepoRef, selfNumber: number): ParsedReference | null {
  const trimmed = raw.replace(/[.,;:!?]+$/, '');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (IMAGE_EXT_RE.test(url.pathname) || IGNORED_HOST_RE.test(url.hostname)) return null;
  const host = url.hostname.toLowerCase();
  if ((host === 'github.com' || host === 'www.github.com') && url.pathname.startsWith('/user-attachments/')) {
    return null;
  }
  const isGitHub = host === 'github.com' || host === 'www.github.com';
  if (!isGitHub && !isDocLikeUrl(url)) return null; // not a plan/spec/ticket link
  if (url.protocol === 'http:') {
    return { kind: 'skipped', ref: redactUrl(trimmed), reason: 'only https URLs are fetched', target: 'spec' };
  }
  if (url.protocol !== 'https:') return null;

  if (host === 'github.com' || host === 'www.github.com') {
    const issue = GITHUB_ISSUE_RE.exec(url.pathname);
    if (issue) {
      const [, owner = '', name = '', num = ''] = issue;
      const n = Number(num);
      if (!(n > 0 && n < MAX_ISSUE_NUMBER)) return null;
      if (sameRepo(repo, owner, name) && n === selfNumber) return null;
      return issueRef(repo, owner, name, n);
    }
    const blob = GITHUB_BLOB_RE.exec(url.pathname);
    if (blob) {
      const [, owner = '', name = '', ref = '', rest = ''] = blob;
      const path = decodePath(rest);
      if (!path || !isSafeRepoPath(path)) return null;
      if (sameRepo(repo, owner, name)) return { kind: 'spec_path', path, ref: path };
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${name}/${ref}/${rest}`;
      return { kind: 'spec_url', url: rawUrl, ref: redactUrl(rawUrl) };
    }
    return null; // other GitHub pages (commits, trees, compare…) are not documents
  }
  return { kind: 'spec_url', url: url.toString(), ref: redactUrl(url.toString()) };
}

function refKey(r: ParsedReference): string {
  switch (r.kind) {
    case 'issue':
      return issueKey(r);
    case 'spec_path':
      return `path:${r.path}`;
    case 'spec_url':
      return `url:${r.url}`;
    case 'skipped':
      return `skipped:${r.ref}`;
  }
}

/** Replace a matched span with spaces so later patterns can't match inside it. */
function blank(text: string, start: number, length: number): string {
  return text.slice(0, start) + ' '.repeat(length) + text.slice(start + length);
}

export function parseReferences(
  body: string | null,
  repo: { owner: string; name: string },
  selfNumber: number,
): ParsedReference[] {
  if (!body || body.trim().length === 0) return [];
  // Fenced code blocks are examples, not references.
  let text = body.replace(/```[\s\S]*?(```|$)|~~~[\s\S]*?(~~~|$)/g, (m) => ' '.repeat(m.length));
  const found: Candidate[] = [];
  const add = (pos: number, ref: ParsedReference | null) => {
    if (ref) found.push({ pos, key: refKey(ref), ref });
  };

  // 1. Absolute URLs (issues, blob links, documents, http → skipped).
  for (const m of [...text.matchAll(URL_RE)]) {
    add(m.index, classifyUrl(m[0], repo, selfNumber));
    text = blank(text, m.index, m[0].length);
  }
  // 2. Relative markdown link targets to docs.
  for (const m of [...text.matchAll(MD_LINK_TARGET_RE)]) {
    const target = (m[1] ?? '').split(/[?#]/)[0] ?? '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      const path = decodePath(target.replace(/^(\.\/)+/, '').replace(/^\/+/, ''));
      if (path && isSafeRepoPath(path)) add(m.index, { kind: 'spec_path', path, ref: path });
    }
    text = blank(text, m.index, m[0].length);
  }
  // 3. Bare doc paths under the spec directories.
  for (const m of [...text.matchAll(BARE_SPEC_PATH_RE)]) {
    const path = m[1] ?? '';
    if (isSafeRepoPath(path)) add(m.index, { kind: 'spec_path', path, ref: path });
    text = blank(text, m.index, m[0].length);
  }
  // 4. Cross-repo issue refs (owner/repo#123), then same-repo (#123).
  for (const m of [...text.matchAll(CROSS_REPO_ISSUE_RE)]) {
    const [, owner = '', name = '', num = ''] = m;
    const n = Number(num);
    if (n > 0 && n < MAX_ISSUE_NUMBER && !(sameRepo(repo, owner, name) && n === selfNumber)) {
      add(m.index, issueRef(repo, owner, name, n));
    }
    text = blank(text, m.index, m[0].length);
  }
  for (const m of [...text.matchAll(SAME_REPO_ISSUE_RE)]) {
    const n = Number(m[1]);
    if (n > 0 && n < MAX_ISSUE_NUMBER && n !== selfNumber) add(m.index, issueRef(repo, repo.owner, repo.name, n));
  }

  // Order of appearance, deduped; caps turn the overflow into `skipped`.
  found.sort((a, b) => a.pos - b.pos);
  const seen = new Set<string>();
  const out: ParsedReference[] = [];
  let issues = 0;
  let specs = 0;
  let skipped = 0;
  const pushSkipped = (ref: string, reason: string, target: 'issue' | 'spec') => {
    if (skipped < MAX_SKIPPED_REFS) out.push({ kind: 'skipped', ref, reason, target });
    skipped += 1;
  };
  for (const { key, ref } of found) {
    if (seen.has(key)) continue;
    seen.add(key);
    if (ref.kind === 'skipped') pushSkipped(ref.ref, ref.reason, ref.target);
    else if (ref.kind === 'issue') {
      if (issues < MAX_ISSUE_REFS) out.push(ref);
      else pushSkipped(ref.ref, LIMIT_REASON, 'issue');
      issues += 1;
    } else {
      if (specs < MAX_SPEC_REFS) out.push(ref);
      else pushSkipped(ref.ref, LIMIT_REASON, 'spec');
      specs += 1;
    }
  }
  return out;
}
