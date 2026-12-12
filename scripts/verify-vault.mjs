import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { eventDateTime } from '../src/model.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vaultIndex = process.argv.indexOf('--vault');
const vault = path.resolve(root, vaultIndex >= 0 ? process.argv[vaultIndex + 1] : '示例库');
const blank = process.argv.includes('--blank');
async function walk(folder) { const list = await fs.readdir(folder, { withFileTypes: true }); return (await Promise.all(list.map(entry => entry.isDirectory() ? walk(path.join(folder, entry.name)) : [path.join(folder, entry.name)]))).flat(); }
const files = await walk(vault);
const names = new Set(files.map(file => path.relative(vault, file).replaceAll('\\', '/')));
const problems = [];
for (const name of names) if (/^\.obsidian\/workspace(?:-mobile)?\.json$/.test(name) || name === '.obsidian/plugins/creator-editorial-workspace/data.json') problems.push('发行库不应包含本地会话或用户设置：' + name);
const works = new Map();
const records = [];
let materials = 0, experiences = 0, accounts = [];
let links = 0;
for (const file of files) {
  const name = path.relative(vault, file).replaceAll('\\', '/');
  if (name.endsWith('.base')) {
    const base = parse(await fs.readFile(file, 'utf8'));
    if (!Array.isArray(base.views) || !base.filters?.and?.some(filter => filter.includes('file.inFolder('))) problems.push(name + ' 缺少视图或目录范围');
  }
  if (name.endsWith('.json')) JSON.parse(await fs.readFile(file, 'utf8'));
  if (!name.endsWith('.md')) continue;
  const content = await fs.readFile(file, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = match ? parse(match[1]) : {};
  if (fm.kind === 'material' && name.startsWith('02_素材/')) materials++;
  if (fm.kind === 'experience' && name.startsWith('05_经验/')) experiences++;
  if (fm.kind === 'account') accounts.push(fm);
  if (blank && fm.example === true) problems.push(name + ' 空白库不应含示例记录');
  if (name.startsWith('03_作品/') && fm.kind === 'content') {
    if (!fm.id || works.has(fm.id)) problems.push(name + ' 作品标识缺失或重复');
    works.set(fm.id, fm);
    if (fm.cover && !names.has(fm.cover)) problems.push(name + ' 封面不存在');
  }
  if (fm.kind === 'publication') records.push({ name, fm });
  for (const link of content.matchAll(/\[\[([^\]]+)\]\]/g)) {
    links++;
    const target = link[1].split('|')[0].split('#')[0];
    if (!target) continue;
    if (![target, target + '.md', path.posix.join(path.posix.dirname(name), target), path.posix.join(path.posix.dirname(name), target + '.md')].some(candidate => names.has(candidate))) problems.push(name + ' 链接不存在：' + target);
  }
}
for (const { name, fm } of records) { if (!works.has(fm.content_id)) problems.push(name + ' 关联作品不存在'); if (!eventDateTime(fm)) problems.push(name + ' 发布或计划日期无效'); }
for (const file of ['main.js', 'manifest.json', 'styles.css']) if (!names.has('.obsidian/plugins/creator-editorial-workspace/' + file)) problems.push('插件缺少 ' + file);
if (blank && (works.size || records.length || materials || experiences)) problems.push('空白库应从零条创作记录开始');
if (blank && (accounts.length !== 1 || accounts[0].display_name !== '我的创作间')) problems.push('空白库账号未使用默认名称');
const manifest = JSON.parse(await fs.readFile(path.join(vault, '.obsidian/plugins/creator-editorial-workspace/manifest.json'), 'utf8'));
const expected = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
if (manifest.version !== expected.version) problems.push('插件版本不一致');
if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
else console.log(JSON.stringify({ status: 'passed', variant: blank ? 'blank' : 'demo', files: files.length, works: works.size, publications: records.length, materials, experiences, checkedLinks: links, version: manifest.version }, null, 2));
