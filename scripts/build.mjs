import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
const vaultIndex = process.argv.indexOf('--vault');
if (vaultIndex >= 0 && !process.argv[vaultIndex + 1]) throw new Error('--vault 需要目录路径');
const target = path.join(path.resolve(root, vaultIndex >= 0 ? process.argv[vaultIndex + 1] : '示例库'), '.obsidian', 'plugins', manifest.id);
await fs.mkdir(target, { recursive: true });
await build({ entryPoints: [path.join(root, 'src/main.ts')], bundle: true, external: ['obsidian'], platform: 'browser', format: 'cjs', target: 'es2020', loader: { '.svg': 'text', '.md': 'text' }, outfile: path.join(target, 'main.js'), logLevel: 'info' });
await fs.copyFile(path.join(root, 'manifest.json'), path.join(target, 'manifest.json'));
await fs.copyFile(path.join(root, 'LICENSE'), path.join(target, 'LICENSE'));
const styles = await Promise.all(['styles.css', 'obsidian.css'].map(name => fs.readFile(path.join(root, 'src', name), 'utf8')));
await fs.writeFile(path.join(target, 'styles.css'), styles.join('\n'), 'utf8');
console.log('插件已构建：' + target);
