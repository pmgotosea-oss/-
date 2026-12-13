import type { CoverCandidate, CoverInfo, Metadata } from './types';

export const isImage = (path: string) => /\.(?:svg|png|jpe?g|webp|gif|avif)$/i.test(path);
const directory = (path: string) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
function normalize(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop(); }
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}
function target(raw: string) {
  let value = raw.trim().replace(/^!?\[\[|\]\]$/g, '').split('|')[0]!.trim().replace(/^<|>$/g, '');
  value = value.replace(/\\([ ()\[\]])/g, '$1');
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(value)) return '';
  value = value.split('#')[0]!.split('?')[0]!;
  try { return decodeURIComponent(value); } catch { return ''; }
}

export class CoverIndex {
  readonly images: string[];
  private paths: Set<string>;
  constructor(files: string[]) { this.images = files.filter(isImage).sort(); this.paths = new Set(this.images); }
  resolve(raw: string, note: string) {
    const value = target(raw);
    if (!value || !isImage(value)) return { path: '', issue: '不支持的图片路径：' + raw };
    const relative = normalize((directory(note) ? directory(note) + '/' : '') + value);
    if (/^\.\.?[\/\\]/.test(value)) return relative && this.paths.has(relative) ? { path: relative, issue: '' } : { path: '', issue: '封面链接失效：' + raw };
    const exact = normalize(value);
    if (exact && this.paths.has(exact)) return { path: exact, issue: '' };
    if (relative && this.paths.has(relative)) return { path: relative, issue: '' };
    const matches = this.images.filter(p => p === value || p.endsWith('/' + value));
    return matches.length === 1 ? { path: matches[0]!, issue: '' } : { path: '', issue: matches.length ? '封面路径有多个同名匹配，请重新选择：' + raw : '封面链接失效：' + raw };
  }
  nearby(note: string): CoverCandidate[] {
    const prefix = directory(note) ? directory(note) + '/' : '';
    return this.images.filter(path => {
      if (!path.startsWith(prefix)) return false;
      const relative = path.slice(prefix.length), parts = relative.split('/');
      if (parts.some(p => /缩略检查|缩略图|预览|preview|thumb|废稿|backup|archive|draft/i.test(p) || /^(?:参考(?:图|图片|封面)?|旧版)(?:$|[_ .-])/.test(p))) return false;
      return parts.length === 1 ? /封面|cover/i.test(relative) : /^(?:封面|covers?)$/i.test(parts[0]!);
    }).map(path => ({ path, source: 'folder' }));
  }
}

function bodyLinks(body: string): string[] {
  const result: string[] = [];
  let fence = '', coverHeading = 0;
  for (const raw of body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const marker = raw.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (marker) { if (!fence) fence = marker[0]!; else if (marker[0] === fence) fence = ''; continue; }
    if (fence) continue;
    const line = raw.replace(/`[^`]*`/g, '');
    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+)/);
    if (heading) { const level = heading[1]!.length; if (coverHeading && level <= coverHeading) coverHeading = 0; if (/封面|\bcover\b/i.test(heading[2]!) && !/参考|反例|废稿/.test(heading[2]!)) coverHeading = level; }
    if (/参考封面|封面参考|封面反例|废稿/.test(line)) continue;
    const labelled = /封面|\bcover\b/i.test(line);
    const links: { label: string; path: string }[] = [];
    for (const match of line.matchAll(/!?\[\[([^\]\n]+)\]\]/g)) links.push({ label: match[1]!, path: match[1]! });
    for (const match of line.matchAll(/!?\[([^\]\n]*)\]\(\s*(<[^>\n]+>|(?:\\.|[^()\n]|\([^()\n]*\))+?)\s*\)/g)) {
      links.push({ label: match[1]!, path: match[2]!.replace(/\s+["'][^"']*["']\s*$/, '').trim() });
    }
    for (const link of links) if ((labelled || coverHeading || /封面|\bcover\b/i.test(link.label)) && isImage(target(link.path))) result.push(link.path);
  }
  return [...new Set(result)];
}

export function inspectCover(note: string, body: string, metadata: Metadata, index: CoverIndex): CoverInfo {
  const raw = typeof metadata.cover === 'string' ? metadata.cover.trim() : '';
  const mode = metadata.cover_mode === 'none' ? 'none' : metadata.cover_mode === 'auto' ? 'auto' : raw ? 'manual' : 'auto';
  const candidates = new Map<string, CoverCandidate>(); const issues: string[] = [];
  const fromBody: string[] = [];
  for (const link of bodyLinks(body)) {
    const found = index.resolve(link, note);
    if (found.path) { candidates.set(found.path, { path: found.path, source: 'body' }); fromBody.push(found.path); }
    else issues.push(found.issue);
  }
  for (const candidate of index.nearby(note)) if (!candidates.has(candidate.path)) candidates.set(candidate.path, candidate);
  let path = '', source: CoverInfo['source'] = mode === 'none' ? 'none' : 'empty';
  if (mode === 'manual') {
    const manual = index.resolve(raw, note); path = manual.path;
    if (path) { source = 'manual'; candidates.set(path, { path, source: 'manual' }); }
    else { source = 'broken'; issues.unshift(manual.issue); }
  } else if (mode === 'auto') {
    const unique = [...new Set(fromBody)];
    if (issues.length) source = 'broken';
    else if (unique.length === 1) { path = unique[0]!; source = 'body'; }
    else if (unique.length > 1) source = 'ambiguous';
    else if (candidates.size === 1) { path = [...candidates.keys()][0]!; source = 'folder'; }
    else if (candidates.size > 1) source = 'ambiguous';
  }
  return { mode, path, source, candidates: [...candidates.values()], issues: [...new Set(issues)] };
}
