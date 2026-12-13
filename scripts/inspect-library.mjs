// Runs the actual Repository reader with read-only filesystem access; never writes to the target vault.
import fs from 'node:fs/promises';
import path from 'node:path';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = process.argv.indexOf('--vault');
if (index < 0 || !process.argv[index + 1]) throw new Error('请提供 --vault <Obsidian库路径>');
const vaultRoot = path.resolve(process.argv[index + 1]);
const compiled = await build({ stdin: { contents: "export { Repository } from './src/repository.ts'; export { allowedPath } from './src/integration.ts'; export { TFile } from 'obsidian';", resolveDir: project }, bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'readonly-obsidian-api', setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.join(project, 'tests/support/obsidian-stub.mjs') })); } }] });
const module = new Module(path.join(project, '.readonly-inspect.cjs'));
module.filename = path.join(project, '.readonly-inspect.cjs'); module.paths = Module._nodeModulePaths(project);
module._compile(compiled.outputFiles[0].text, module.filename);
const { Repository, TFile, allowedPath } = module.exports;
const files = [];
async function walk(relative = '') {
  for (const item of await fs.readdir(path.join(vaultRoot, relative), { withFileTypes: true })) {
    const file = relative ? relative + '/' + item.name : item.name;
    if (!allowedPath(file) || item.isSymbolicLink()) continue;
    if (item.isDirectory()) await walk(file);
    else if (item.isFile()) files.push(new TFile(file));
  }
}
await walk();
const repository = new Repository({ vault: { getFiles: () => files, getMarkdownFiles: () => files.filter(f => f.extension === 'md'), read: file => fs.readFile(path.join(vaultRoot, file.path), 'utf8') } });
const snapshot = await repository.read();
console.log(JSON.stringify({ owner: snapshot.owner, library: snapshot.library, counts: { works: snapshot.works.length, materials: snapshot.materials.length, knowledge: snapshot.knowledge.length, publications: snapshot.publications.length }, publications: snapshot.publications.map(p => ({ id: p.id, platform: p.platform, published_at: p.published_at, workFound: snapshot.works.some(w => w.id === p.content_id), metrics: p.metrics.length, unknownTimeMetrics: p.metrics.filter(m => m.time_unknown).length, metricIssues: p.metricIssues, reviewed: !!p.reviewedAt && !!p.review.facts && !!p.review.hypothesis && !!p.review.next_test })), works: snapshot.works.map(w => ({ id: w.id, title: w.title, status: w.status, path: w.path, cover: w.coverInfo })) }, null, 2));
