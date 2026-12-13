import type { Metadata } from './types';

export interface LibraryOptions { layout: 'auto' | 'template' | 'existing'; root: string }
export const DEFAULT_LIBRARY: LibraryOptions = { layout: 'auto', root: '' };
const excluded = new Set(['模板工程', 'node_modules', '.git', '.obsidian', '.release', '.test-runtime', '发行', '示例库', '空白库', 'Skill交付', '演示成品', '视觉方案', '简历素材']);
export function allowedPath(path: string) { return !path.split('/').some(part => part.startsWith('.') || excluded.has(part)); }
export function cleanRoot(value: string) {
  const root = value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (root.split('/').some(part => part === '..' || part === '.') || /[:\x00-\x1f]/.test(root)) throw new Error('请填写库内相对目录，例如「自媒体账号」，不要填写磁盘路径或 ..');
  return root;
}
export function detectedRoots(paths: string[]) { return paths.filter(p => allowedPath(p) && /(^|\/)00_账号导航\.md$/.test(p)).map(p => p.replace(/(^|\/)00_账号导航\.md$/, '')).sort(); }
export function resolveLibrary(paths: string[], options: LibraryOptions) {
  if (options.layout === 'template') return { existing: false, root: '' };
  if (options.layout === 'existing') return { existing: true, root: cleanRoot(options.root) };
  // A standard vault keeps its existing behavior, even if reference material contains another library.
  if (paths.includes('01_账号档案/账号档案.md')) return { existing: false, root: '' };
  const roots = detectedRoots(paths);
  return roots.length === 1 ? { existing: true, root: roots[0]! } : { existing: false, root: '' };
}
export function libraryFolders(library: { existing: boolean; root: string }) {
  const prefix = library.root ? library.root + '/' : '';
  const names = library.existing ? { works: '03_内容制作', publications: '06_数据复盘/发布记录', materials: '04_参考素材', knowledge: '07_经验总结' } : { works: '03_作品', publications: '04_发布', materials: '02_素材', knowledge: '05_经验' };
  return Object.fromEntries(Object.entries(names).map(([key, value]) => [key, prefix + value])) as typeof names;
}
export function legacyKind(relative: string, siblings: string[]): 'content' | 'material' | 'experience' | '' {
  const name = relative.split('/').slice(-1)[0] || '';
  if (!allowedPath(relative) || /(?:模板|索引)\.md$|^(?:00_|README|SKILL)/i.test(name)) return '';
  if (relative.startsWith('02_选题管理/')) return 'content';
  if (relative.startsWith('03_内容制作/')) {
    if (/(?:内容制作卡|制作卡)\.md$/.test(name)) return 'content';
    const directory = relative.slice(0, relative.lastIndexOf('/') + 1);
    if (/(?:口播与录屏脚本|画面与口播脚本)\.md$/.test(name) && !siblings.some(p => p.startsWith(directory) && !p.slice(directory.length).includes('/') && /制作卡\.md$/.test(p))) return 'content';
  }
  if (relative.startsWith('04_参考素材/') && /^R\d+[_｜ -]/.test(name)) return 'material';
  if (relative.startsWith('07_经验总结/')) return 'experience';
  return '';
}
// Reversible path encoding avoids hash collisions; the id is persisted before creating any relationships.
export function legacyId(path: string) { return 'L:' + encodeURIComponent(path); }
export function supersededIdea(source: string, relative: string, siblings: string[]) {
  if (!relative.startsWith('02_选题管理/')) return false;
  const target = source.slice(0, 4096).match(/以新版\[内容制作卡\]\(([^)]+\.md)\)为执行版本/)?.[1];
  if (!target) return false;
  let decoded: string; try { decoded = decodeURIComponent(target); } catch { return false; }
  const parts = relative.split('/').slice(0, -1);
  for (const part of decoded.split('/')) { if (part === '..') parts.pop(); else if (part !== '.') parts.push(part); }
  const resolved = parts.join('/');
  return siblings.includes(resolved) && legacyKind(resolved, siblings) === 'content';
}
function plain(value: string) { return value.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim(); }
export function legacyFields(source: string, basename: string, fm: Metadata): Metadata {
  const field = (labels: string[]) => {
    const pattern = new RegExp('^\\s*[-*]\\s+(?:\\*\\*)?(?:' + labels.join('|') + ')[：:]?\\s*(?:\\*\\*)?[：:]?\\s*(.+)$', 'm');
    return plain(source.match(pattern)?.[1] || '');
  };
  const heading = plain(source.match(/^#\s+(.+)$/m)?.[1] || basename);
  return {
    title: typeof fm.title === 'string' ? fm.title : field(['主推标题', '已确认标题', '暂定标题']) || heading,
    summary: typeof fm.summary === 'string' ? fm.summary : field(['核心价值', '本篇承诺', '内容价值', '一句话结论']),
    next_action: typeof fm.next_action === 'string' ? fm.next_action : '',
    column: typeof fm.column === 'string' ? fm.column : field(['栏目', '内容方向']),
    format: typeof fm.format === 'string' ? fm.format : field(['内容形式', '形式']),
  };
}
