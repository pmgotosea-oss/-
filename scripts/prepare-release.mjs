import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
const versionRoot = path.join(root, '.release', manifest.version);
await fs.mkdir(versionRoot, { recursive: true });
const release = await fs.mkdtemp(path.join(versionRoot, 'build-'));
for (const blank of [false, true]) {
  const vault = path.join(release, blank ? '空白库' : '示例库');
  const commands = [
    ['scripts/seed-vault.mjs', '--out', vault, ...(blank ? ['--blank'] : [])],
    ['scripts/build.mjs', '--vault', vault],
    ['scripts/verify-vault.mjs', '--vault', vault, ...(blank ? ['--blank'] : [])]
  ];
  for (const args of commands) { const child = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' }); if (child.error) throw child.error; if (child.status !== 0) process.exit(child.status || 1); }
}
await fs.writeFile(path.join(versionRoot, 'current.json'), JSON.stringify({ version: manifest.version, build_directory: path.basename(release) }, null, 2) + '\n');
console.log('干净发行库已准备完成：' + release);
