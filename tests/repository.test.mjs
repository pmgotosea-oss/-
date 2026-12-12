import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Module from 'node:module';
import { parse, stringify } from 'yaml';
import { noteWithFrontmatter } from '../src/model.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// 生成 vault 所需的 TFile 与 Repository 使用同一个类，保留 instanceof 语义。
const stubExport = await build({ stdin: { contents: "export { Repository } from './src/repository.ts'; export { TFile } from 'obsidian';", resolveDir: path.join(here, '..') }, bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'obsidian-test-api', setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.join(here, 'support/obsidian-stub.mjs') })); } }] });
const compiled = new Module(path.join(here, '.repository-unit.cjs'));
compiled.filename = path.join(here, '.repository-unit.cjs'); compiled.paths = Module._nodeModulePaths(here);
compiled._compile(stubExport.outputFiles[0].text, compiled.filename);
const api = compiled.exports;

function fixture(initial) {
  const contents = new Map(Object.entries(initial));
  const files = new Map([...contents.keys()].map(p => [p, new api.TFile(p)]));
  const app = {
    vault: {
      getMarkdownFiles: () => [...files.values()].filter(f => f.extension === 'md'),
      read: async f => contents.get(f.path),
      getAbstractFileByPath: p => files.get(p),
      getResourcePath: f => 'app://vault/' + f.path,
      createFolder: async p => { files.set(p, { path: p }); },
      create: async (p, body) => { if (files.has(p)) throw new Error('already exists'); const f = new api.TFile(p); files.set(p, f); contents.set(p, body); return f; }
    },
    fileManager: { processFrontMatter: async (file, callback) => {
      const source = contents.get(file.path);
      const match = source.match(/^---\n([\s\S]*?)\n---\n/);
      const fm = match ? parse(match[1]) : {};
      callback(fm);
      contents.set(file.path, '---\n' + stringify(fm) + '---\n' + source.slice(match?.[0].length || 0));
    } }
  };
  return { repo: new api.Repository(app), contents, app, fm: p => parse(contents.get(p).match(/^---\n([\s\S]*?)\n---/)[1]) };
}
const p = '03_作品/C1_作品.md';
const original = { kind: 'content', id: 'C1', title: '旧标题', status: 'idea', summary: '价值', next_action: '写大纲', cover: '', featured: false, column: '工具', format: '图文', custom: { keep: ['a', 'b'] }, materials: ['[[02_素材/M1]]'] };
const body = '# 手写正文\n\n脚本不能丢失。\n\n- [x] 完成一次实测\n';
const input = w => ({ title: w.title, status: w.status, summary: w.summary, next_action: w.nextAction, cover: w.cover, featured: w.featured, column: w.column, format: w.format });

test('保存作品属性保留正文、id、自定义字段与素材关联', async () => {
  const f = fixture({ [p]: noteWithFrontmatter(original, body) });
  const w = (await f.repo.read()).works[0];
  await f.repo.saveWork(w, { ...input(w), title: '新标题', status: 'producing', next_action: '录屏' });
  assert.equal(f.fm(p).title, '新标题'); assert.equal(f.fm(p).id, 'C1');
  assert.deepEqual(f.fm(p).custom, original.custom); assert.deepEqual(f.fm(p).materials, original.materials);
  assert.ok(f.contents.get(p).endsWith(body)); assert.ok(f.contents.has(p));
});
test('外部正文编辑可以保留，外部属性编辑必须拒绝覆盖', async () => {
  const f = fixture({ [p]: noteWithFrontmatter(original, body) }); const w = (await f.repo.read()).works[0];
  f.contents.set(p, f.contents.get(p) + '\nAgent 新增段落\n');
  await f.repo.saveWork(w, { ...input(w), title: '新标题' });
  assert.ok(f.contents.get(p).endsWith('Agent 新增段落\n'));
  const before = f.contents.get(p);
  await assert.rejects(f.repo.saveWork(w, { ...input(w), title: '过期窗口' }), /别处修改/);
  assert.equal(f.contents.get(p), before);
});
test('缺失封面与已变化的作品标识不会写入', async () => {
  const f = fixture({ [p]: noteWithFrontmatter(original, body) }); const w = (await f.repo.read()).works[0];
  await assert.rejects(f.repo.saveWork(w, { ...input(w), cover: '不存在.png' }), /封面不存在/);
  f.contents.set(p, noteWithFrontmatter({ ...original, id: 'C2' }, body));
  await assert.rejects(f.repo.saveWork(w, input(w)), /标识已变化/);
});
test('素材转选题创建双向关联，保留来源正文与已有作品关联', async () => {
  const m = '02_素材/M1.md';
  const f = fixture({ [m]: noteWithFrontmatter({ kind: 'material', title: '一条素材', status: 'inbox', content_ids: ['C0'], source: 'https://example.com', custom: '保留' }, body) });
  const material = (await f.repo.read()).materials[0];
  const result = await f.repo.createWork('从素材产生的选题', '回答一个问题', material);
  assert.equal(result.materialLinked, true);
  const work = f.fm(result.file.path);
  assert.deepEqual(work.materials, ['[[02_素材/M1]]']); assert.equal(work.status, 'idea');
  assert.deepEqual(f.fm(m).content_ids, ['C0', work.id]); assert.equal(f.fm(m).status, 'linked'); assert.equal(f.fm(m).custom, '保留');
  assert.ok(f.contents.get(m).endsWith(body));
});
test('素材回写失败时仍保留新作品并明确返回关联未完成', async () => {
  const m = '02_素材/M1.md'; const f = fixture({ [m]: noteWithFrontmatter({ kind: 'material', title: '素材' }, body) });
  const material = (await f.repo.read()).materials[0]; f.app.fileManager.processFrontMatter = async () => { throw new Error('写入失败'); };
  const result = await f.repo.createWork('选题', '价值', material);
  assert.equal(result.materialLinked, false); assert.deepEqual(f.fm(result.file.path).materials, ['[[02_素材/M1]]']);
});
test('编辑素材不覆盖正文与 content_ids，重复作品 id 会阻止模糊关联', async () => {
  const m = '02_素材/M1.md'; const f = fixture({ [m]: noteWithFrontmatter({ kind: 'material', title: '素材', content_ids: ['C1'] }, body) });
  const material = (await f.repo.read()).materials[0];
  await f.repo.saveMaterial(material, { title: '整理后', summary: '摘要', source: '访谈', status: 'archived' });
  assert.deepEqual(f.fm(m).content_ids, ['C1']); assert.ok(f.contents.get(m).endsWith(body));
  const duplicate = fixture({ [p]: noteWithFrontmatter(original, body), '03_作品/C2.md': noteWithFrontmatter(original, '# 第二条') });
  await assert.rejects(duplicate.repo.read(), /id 重复/);
});

const pubPath = '04_发布/P1.md';
const planned = { kind: 'publication', id: 'P1', content_id: 'C1', platform: '小红书', planned_at: '2026-12-12T20:00', published_at: '', post_url: '', custom: ['保留'] };
const metricData = { captured_at: '2026-12-13T20:00', window: '发布后 24 小时', views: '123', likes: '0', saves: '', comments: '', evidence: '截图.png' };
const reviewData = { facts: '观众提出了安装问题，见原始评论。', hypothesis: '前置条件可能不够清楚。', next_test: '下一次提前展示安装条件。' };
const experienceData = { title: '先交代使用条件', summary: '提前展示安装要求。', scope: '有安装要求的教程', evidence: '', next_test: '比较观众提问。', status: 'hypothesis' };
async function publication(f) { return (await f.repo.read()).publications[0]; }

test('记录实际发布保留原计划、正文和另一平台，旧排期窗口无法改写实际发布', async () => {
  const other = '04_发布/P2.md'; const f = fixture({ [p]: noteWithFrontmatter(original, body), [pubPath]: noteWithFrontmatter(planned, body), [other]: noteWithFrontmatter({ ...planned, id: 'P2', platform: '抖音' }, body) });
  const before = f.contents.get(other); const record = await publication(f); const snapshot = await f.repo.read();
  await f.repo.saveActual(record, { published_at: '2026-12-12T20:12', post_url: 'https://example.com/post' });
  assert.equal(f.fm(pubPath).planned_at, planned.planned_at); assert.equal(f.fm(pubPath).published_at, '2026-12-12T20:12'); assert.deepEqual(f.fm(pubPath).custom, ['保留']); assert.ok(f.contents.get(pubPath).endsWith(body)); assert.equal(f.contents.get(other), before);
  await assert.rejects(f.repo.savePlan(snapshot, record, { content_id: 'C1', platform: '小红书', date: '2026-12-14', time: '20:00' }), /别处修改/);
});
test('不同窗口追加快照合并历史，未采集不是零，实际时间不能晚于快照', async () => {
  const f = fixture({ [pubPath]: noteWithFrontmatter({ ...planned, published_at: '2026-12-12T20:00' }, body) }); const record = await publication(f);
  await f.repo.appendMetric(record, metricData); await f.repo.appendMetric(record, { ...metricData, captured_at: '2026-12-14T20:00', window: '48 小时', views: '150' });
  const metrics = f.fm(pubPath).metrics; assert.equal(metrics.length, 2); assert.equal(metrics[0].views, 123); assert.equal(metrics[0].likes, 0); assert.equal(metrics[0].saves, null); assert.notEqual(metrics[0].id, metrics[1].id); assert.ok(f.contents.get(pubPath).endsWith(body));
  await assert.rejects(f.repo.saveActual(await publication(f), { published_at: '2026-12-14T20:00', post_url: '' }), /采集时间/);
});
test('格式异常的快照不会被覆盖，尚未实际发布不能采集或复盘', async () => {
  const f = fixture({ [pubPath]: noteWithFrontmatter({ ...planned, metrics: '手写历史' }, body) }); const record = await publication(f);
  assert.equal(record.metricIssues, 1); await assert.rejects(f.repo.appendMetric(record, metricData), /实际发布/); await assert.rejects(f.repo.saveReview(record, reviewData), /实际发布/);
  f.contents.set(pubPath, noteWithFrontmatter({ ...planned, published_at: '2026-12-12T20:00', metrics: '手写历史' }, body));
  const before = f.contents.get(pubPath); await assert.rejects(f.repo.appendMetric(await publication(f), metricData), /不是列表/); assert.equal(f.contents.get(pubPath), before);
});
test('复盘保留自定义字段与快照，经验保留来源，后续作品可以引用经验', async () => {
  const f = fixture({ [p]: noteWithFrontmatter(original, body), [pubPath]: noteWithFrontmatter({ ...planned, published_at: '2026-12-12T20:00', review: { custom: '原始备注' } }, body) });
  let record = await publication(f); await assert.rejects(f.repo.createExperience(record, experienceData), /先保存/);
  await f.repo.appendMetric(record, metricData); await f.repo.saveReview(record, reviewData);
  assert.equal(f.fm(pubPath).review.custom, '原始备注'); assert.equal(f.fm(pubPath).metrics.length, 1); assert.ok(f.contents.get(pubPath).endsWith(body));
  await assert.rejects(f.repo.saveReview(record, reviewData), /别处修改/);
  record = await publication(f); const file = await f.repo.createExperience(record, experienceData); const saved = f.fm(file.path);
  assert.deepEqual(saved.content_ids, ['C1']); assert.equal(saved.source_publication_id, 'P1'); assert.equal(saved.source_publication, '[[04_发布/P1]]'); assert.equal(saved.status, 'hypothesis');
  const snapshot = await f.repo.read(); const w = snapshot.works[0]; await f.repo.saveWork(w, { ...input(w), experience_ids: [saved.id] });
  assert.deepEqual(f.fm(p).experience_ids, [saved.id]);
  await f.repo.saveExperience(snapshot.knowledge[0], { ...experienceData, summary: '补充细节' }); assert.equal(f.fm(file.path).source_publication_id, 'P1');
});
test('实际发布被外部修改后，旧采集窗口和旧实际记录窗口都拒绝覆盖', async () => {
  const f = fixture({ [pubPath]: noteWithFrontmatter({ ...planned, published_at: '2026-12-12T20:00' }, body) }); const record = await publication(f);
  f.contents.set(pubPath, noteWithFrontmatter({ ...planned, published_at: '2026-12-12T21:00' }, body));
  await assert.rejects(f.repo.appendMetric(record, metricData), /别处修改/);
  await assert.rejects(f.repo.saveActual(record, { published_at: '2026-12-12T20:00', post_url: '' }), /别处修改/);
});
test('零条创作记录的库可以从随手记走到发布复盘与经验，不依赖示例 id', async () => {
  const f = fixture({ '01_账号档案/账号档案.md': noteWithFrontmatter({ kind: 'account', display_name: '我的创作间' }, '# 账号') });
  assert.equal((await f.repo.read()).works.length, 0);
  await f.repo.capture('一个观众问题', '如何开始？');
  const material = (await f.repo.read()).materials[0]; await f.repo.createWork('回答观众问题', '走完首次使用流程', material);
  let snapshot = await f.repo.read(); const w = snapshot.works[0];
  await f.repo.saveWork(w, { ...input(w), status: 'ready', experience_ids: [] });
  await f.repo.savePlan(await f.repo.read(), null, { content_id: w.id, platform: '我的平台', date: '2026-12-12', time: '20:00' });
  let record = await publication(f); await f.repo.saveActual(record, { published_at: '2026-12-12T20:12', post_url: '' });
  record = await publication(f); await f.repo.appendMetric(record, metricData); await f.repo.saveReview(record, reviewData);
  await f.repo.createExperience(await publication(f), experienceData); snapshot = await f.repo.read();
  assert.equal(snapshot.works.length, 1); assert.equal(snapshot.publications.length, 1); assert.equal(snapshot.knowledge.length, 1);
  assert.equal(snapshot.publications[0].metrics.length, 1); assert.deepEqual(snapshot.knowledge[0].contentIds, [w.id]);
});
