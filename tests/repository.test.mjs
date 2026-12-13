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
const stubExport = await build({ stdin: { contents: "export { Repository } from './src/repository.ts'; export { CoverIndex, inspectCover } from './src/covers.ts'; export { TFile } from 'obsidian';", resolveDir: path.join(here, '..') }, bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'obsidian-test-api', setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: path.join(here, 'support/obsidian-stub.mjs') })); } }] });
const compiled = new Module(path.join(here, '.repository-unit.cjs'));
compiled.filename = path.join(here, '.repository-unit.cjs'); compiled.paths = Module._nodeModulePaths(here);
compiled._compile(stubExport.outputFiles[0].text, compiled.filename);
const api = compiled.exports;

function fixture(initial) {
  const contents = new Map(Object.entries(initial));
  const files = new Map([...contents.keys()].map(p => [p, new api.TFile(p)]));
  const app = {
    vault: {
      getFiles: () => [...files.values()].filter(f => f instanceof api.TFile),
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

test('父库中自动识别已有账号库，只读接入制作卡、选题、素材、经验和历史复盘入口', async () => {
  const root = '自媒体账号/'; const card = root + '03_内容制作/项目/项目_内容制作卡.md';
  const initial = {
    [root + '00_账号导航.md']: '# 导航',
    [root + '01_账号规划/账号.md']: '# 吴同学｜账号规划',
    [card]: '# 制作卡\n\n- **主推标题：我用 AI 做了一个工作台**\n- **核心价值：**找回创作上下文\n\n历史记录中提到已发布，但不应据此推断当前阶段或时间。',
    [root + '03_内容制作/项目/项目_口播提词稿.md']: '# 同一作品的脚本，不能算第二件作品',
    [root + '03_内容制作/W003/W003_画面与口播脚本.md']: '# 早期没有制作卡的作品',
    [root + '02_选题管理/一个想法.md']: '# 想法',
    [root + '02_选题管理/旧选题.md']: '以新版[内容制作卡](../03_内容制作/项目/项目_内容制作卡.md)为执行版本',
    [root + '04_参考素材/作品拆解/R001_案例.md']: '# 案例',
    [root + '04_参考素材/作品拆解/作品拆解模板.md']: '# 模板',
    [root + '07_经验总结/内容创作经验库.md']: '# 创作经验',
    [root + '06_数据复盘/历史数据.md']: '# 不知道采集时间的数据表',
    [root + '03_内容制作/项目/模板工程/示例库/03_作品/demo.md']: noteWithFrontmatter(original, body),
    [root + '03_内容制作/项目/Skill交付/内容制作卡.md']: '# 交付资料',
    ['其他账号/03_作品/native.md']: noteWithFrontmatter(original, body),
  };
  const f = fixture(initial); const s = await f.repo.read();
  assert.equal(s.library.existing, true); assert.equal(s.library.root, '自媒体账号'); assert.equal(s.owner, '吴同学');
  assert.equal(s.works.length, 3); assert.equal(s.materials.length, 1); assert.equal(s.knowledge.length, 1);
  assert.equal(s.publications.length, 0); assert.equal(s.library.references.length, 1);
  assert.equal(s.works.find(w => w.path === card).title, '我用 AI 做了一个工作台');
  assert.equal(s.works.find(w => w.path === card).summary, '找回创作上下文');
  assert.ok(s.works.every(w => w.status === 'unclassified'));
  assert.deepEqual(Object.fromEntries(f.contents), initial, '只读接入不应修改任何原笔记');
});

test('已有库支持保存属性、素材转选题和追加经验，正文自定义属性不丢失，新笔记写入原目录', async () => {
  const card = '03_内容制作/项目_内容制作卡.md', m = '04_参考素材/R001_素材.md', e = '07_经验总结/经验.md';
  const f = fixture({ '00_账号导航.md': '# 导航', [card]: noteWithFrontmatter({ tags: ['旧卡'], custom: { keep: true } }, body), [m]: '# 参考素材', [e]: '# 经验\n\n原来的经验正文' });
  let s = await f.repo.read(); const w = s.works[0];
  await f.repo.saveWork(w, { ...input(w), status: 'producing', featured: true });
  assert.equal(f.fm(card).kind, 'content'); assert.equal(f.fm(card).id, w.id);
  assert.deepEqual(f.fm(card).custom, { keep: true }); assert.deepEqual(f.fm(card).tags, ['旧卡']); assert.ok(f.contents.get(card).endsWith(body));
  s = await f.repo.read(); assert.equal(s.works[0].status, 'producing'); assert.equal(s.works[0].legacy, false);
  const created = await f.repo.createWork('新的选题', '新的价值', s.materials[0]);
  assert.ok(created.file.path.startsWith('03_内容制作/')); assert.equal(created.materialLinked, true);
  assert.equal(f.fm(m).kind, 'material'); assert.ok(f.contents.get(m).endsWith('# 参考素材'));
  assert.ok((await f.repo.capture('随手记', '记录')).path.startsWith('04_参考素材/'));
  await f.repo.saveExperience(s.knowledge[0], { title: '经验', summary: '摘要', scope: '适用条件', evidence: '', next_test: '继续验证', status: 'hypothesis' });
  assert.equal(f.fm(e).kind, 'experience'); assert.ok(f.contents.get(e).endsWith('原来的经验正文'));
});

test('旧作品先排期再重命名仍保留关联，计划不伪造实际发布或改写正文', async () => {
  const card = '自媒体账号/03_内容制作/项目_内容制作卡.md';
  const f = fixture({ '自媒体账号/00_账号导航.md': '# 导航', [card]: body });
  const s = await f.repo.read(); const w = s.works[0];
  const publication = await f.repo.savePlan(s, null, { content_id: w.id, platform: '小红书', date: '2026-12-13', time: '20:00' });
  assert.ok(publication.path.startsWith('自媒体账号/06_数据复盘/发布记录/'));
  assert.equal(f.fm(card).id, w.id); assert.equal(f.fm(card).status, 'unclassified'); assert.ok(f.contents.get(card).endsWith(body));
  const renamed = card.replace('项目_', '新名字_');
  const file = f.app.vault.getAbstractFileByPath(card); file.path = renamed;
  f.contents.set(renamed, f.contents.get(card)); f.contents.delete(card);
  const after = await f.repo.read(); assert.equal(after.works[0].id, w.id); assert.equal(after.publications[0].content_id, w.id);
  assert.equal(after.publications[0].published_at, '');
});

test('多账号库不擅自混合，手动选目录后工作，且拒绝越界目录与旧窗口类型覆盖', async () => {
  const a = '甲/03_内容制作/内容制作卡.md'; const b = '乙/03_内容制作/内容制作卡.md';
  const f = fixture({ '甲/00_账号导航.md': '# 甲', '乙/00_账号导航.md': '# 乙', [a]: body, [b]: body });
  assert.equal((await f.repo.read()).works.length, 0);
  f.repo.options = { layout: 'existing', root: '甲' }; const w = (await f.repo.read()).works[0]; assert.equal(w.path, a);
  f.contents.set(a, noteWithFrontmatter({ kind: 'material', title: '被其他程序改成了素材' }, body));
  await assert.rejects(f.repo.saveWork(w, { ...input(w), status: 'producing' }), /别处修改|类型已变化/);
  f.repo.options = { layout: 'existing', root: '../甲' }; await assert.rejects(f.repo.read(), /库内相对目录/);
});

test('标准模板库保持原读写目录，已有库接入不会纳入嵌套账号或改变自定义类型', async () => {
  const f = fixture({
    '01_账号档案/账号档案.md': noteWithFrontmatter({ kind: 'account', display_name: '我的账号' }, ''),
    [p]: noteWithFrontmatter(original, body),
    '参考/00_账号导航.md': '# 导航',
    '参考/03_内容制作/内容制作卡.md': body,
  });
  const s = await f.repo.read(); assert.equal(s.library.existing, false); assert.equal(s.works.length, 1);
  assert.ok((await f.repo.createWork('新作品', '')).file.path.startsWith('03_作品/'));
  const custom = fixture({ '00_账号导航.md': '# 导航', '03_内容制作/我的_内容制作卡.md': noteWithFrontmatter({ kind: 'custom', keep: true }, body) });
  assert.equal((await custom.repo.read()).works.length, 0);
});

test('首次引用原有经验时保存标识和原文，标题包含模板的真实制作卡仍会识别', async () => {
  const card = '03_内容制作/模板分享_内容制作卡.md', e = '07_经验总结/经验.md';
  const f = fixture({ '00_账号导航.md': '# 导航', [card]: body, [e]: '# 我的经验\n\n原始经验正文' });
  const s = await f.repo.read(); assert.equal(s.works.length, 1);
  const experience = s.knowledge[0];
  await f.repo.saveWork(s.works[0], { ...input(s.works[0]), status: 'drafting', experience_ids: [experience.id] });
  assert.equal(f.fm(e).id, experience.id); assert.equal(f.fm(e).title, '我的经验'); assert.ok(f.contents.get(e).endsWith('原始经验正文'));
  const after = await f.repo.read(); assert.deepEqual(after.works[0].experienceIds, [after.knowledge[0].id]);
});

test('封面按手选、正文、项目目录排序，重复链接去重，不选普通截图或别的项目', () => {
  const note = '账号/03_内容制作/项目/内容制作卡.md';
  const a = '账号/03_内容制作/项目/动效录屏/封面.png', b = '账号/03_内容制作/项目/封面/封面v2.png';
  const index = new api.CoverIndex([a, b, '账号/03_内容制作/另一个项目/封面/封面.png', '账号/03_内容制作/项目/screenshot.png']);
  const body = '![普通截图](./screenshot.png)\n\n- 成品封面：[竖版](./动效录屏/封面.png)\n- [封面](./动效录屏/封面.png)';
  const auto = api.inspectCover(note, body, {}, index);
  assert.equal(auto.path, a); assert.equal(auto.source, 'body'); assert.equal(auto.candidates.length, 2);
  assert.equal(api.inspectCover(note, body, { cover: b }, index).path, b);
  assert.equal(api.inspectCover(note, body, { cover: b, cover_mode: 'none' }, index).path, '');
  assert.equal(api.inspectCover(note, body, { cover: b, cover_mode: 'auto' }, index).path, a);
});

test('封面链接支持 wiki、相对路径、URI 空格、中文、括号、尺寸和封面章节；忽略代码及参考图', () => {
  const note = '项目/内容制作卡.md', image = '项目/封面/中文 (最终).png';
  const index = new api.CoverIndex([image, '项目/参考.png']);
  for (const body of [
    '封面：![[封面/中文 (最终).png|320]]',
    '封面：[成品](./封面/中文%20(最终).png)',
    '## 封面\n\n![竖版](<./封面/中文 (最终).png>)\n\n## 参考素材\n![截图](./参考.png)',
    '```md\n封面：![[不存在.png]]\n```\n<!-- 封面：[旧图](不存在.png) -->\n`封面：[假图](不存在.png)`\n参考封面：[参考](./参考.png)\n[成品封面](./封面/中文%20(最终).png)',
  ]) {
    const result = api.inspectCover(note, body, {}, index);
    assert.equal(result.source, 'body', body); assert.equal(result.path, image); assert.equal(result.issues.length, 0);
  }
});

test('多版、失效链接、同名歧义不猜封面，不按 v2 或时间选；候选不误排除参考网站主题', () => {
  const note = '项目/内容制作卡.md';
  const a = '项目/封面/3个参考网站_封面_v1.png', b = '项目/封面/3个参考网站_封面_v2.png';
  const index = new api.CoverIndex([a, b, '项目/封面/缩略检查.png', '项目/封面/参考_样张.png', '别的项目/封面/3个参考网站_封面_v1.png']);
  const multiple = api.inspectCover(note, '', {}, index); assert.equal(multiple.source, 'ambiguous'); assert.equal(multiple.path, ''); assert.equal(multiple.candidates.length, 2);
  const broken = api.inspectCover(note, '[封面](./封面/已删除.png)', {}, index); assert.equal(broken.source, 'broken'); assert.equal(broken.path, ''); assert.equal(broken.candidates.length, 2);
  const manual = api.inspectCover(note, '[封面](./封面/3个参考网站_封面_v2.png)', { cover: './不存在.png' }, index); assert.equal(manual.source, 'broken'); assert.equal(manual.path, '');
  const duplicate = index.resolve('3个参考网站_封面_v1.png', note); assert.equal(duplicate.path, ''); assert.match(duplicate.issue, /同名匹配/);
  assert.equal(api.inspectCover(note, '[封面](https://example.com/封面.png)', {}, new api.CoverIndex([])).path, '');
});

test('只读自动封面在保存其他属性后仍保持自动，手选、关闭、恢复与属性冲突正确处理', async () => {
  const card = '03_内容制作/项目/内容制作卡.md', image = '03_内容制作/项目/封面/封面.png';
  const originalBody = '# 作品\n\n[成品封面](./封面/封面.png)\n\n脚本正文';
  const f = fixture({ '00_账号导航.md': '# 导航', [card]: originalBody, [image]: 'image' });
  let work = (await f.repo.read()).works[0]; assert.equal(work.cover, image); assert.equal(f.contents.get(card), originalBody);
  await f.repo.saveWork(work, { ...input(work), cover: '', cover_mode: 'auto', title: '改标题' });
  assert.equal(f.fm(card).cover, ''); assert.equal(f.fm(card).cover_mode, 'auto'); assert.ok(f.contents.get(card).endsWith(originalBody));
  work = (await f.repo.read()).works[0]; assert.equal(work.coverInfo.source, 'body');
  await f.repo.saveWork(work, { ...input(work), cover: './封面/封面.png', cover_mode: 'manual' });
  assert.equal(f.fm(card).cover, image); work = (await f.repo.read()).works[0]; assert.equal(work.coverInfo.source, 'manual');
  await f.repo.saveWork(work, { ...input(work), cover: '', cover_mode: 'none' });
  assert.equal((await f.repo.read()).works[0].cover, '');
  await assert.rejects(f.repo.saveWork(work, { ...input(work), cover: '', cover_mode: 'auto' }), /别处修改/);
  work = (await f.repo.read()).works[0]; await f.repo.saveWork(work, { ...input(work), cover: '', cover_mode: 'auto' });
  assert.equal((await f.repo.read()).works[0].cover, image); assert.ok(f.contents.get(card).endsWith(originalBody));
});

test('历史截图可明确标记采集时间未知，保留抖音扩展指标；追加和更正发布时间不伪造采集时间', async () => {
  const path = '04_发布/P历史.md';
  const snapshot = { id: 'S历史', captured_at: null, time_unknown: true, received_on: '2026-12-13', recorded_at: '2026-12-13T08:00', window: '未知，非24小时数据', views: 2062, likes: 13, saves: 8, comments: 4, shares: 1, followers: 1, completion_rate: 5.06, two_second_skip_rate: 48.29, evidence: '用户后台截图' };
  const f = fixture({ [p]: noteWithFrontmatter(original, body), [path]: noteWithFrontmatter({ kind: 'publication', id: 'P历史', content_id: 'C1', platform: '抖音', published_at: '2026-12-12T14:35', metrics: [snapshot, { ...snapshot, id: 'bad', time_unknown: false }, { ...snapshot, id: 'bad-rate', completion_rate: 101 }] }, body) });
  let record = (await f.repo.read()).publications[0];
  assert.equal(record.metrics.length, 1); assert.equal(record.metricIssues, 2); assert.equal(record.metrics[0].captured_at, null);
  assert.equal(record.metrics[0].shares, 1); assert.equal(record.metrics[0].completion_rate, 5.06);
  await f.repo.saveActual(record, { published_at: '2026-12-12T14:36', post_url: '' });
  record = (await f.repo.read()).publications[0];
  await f.repo.appendMetric(record, { captured_at: '2026-12-13T08:00', window: '实际采集，非24小时', views: '2100', likes: '', saves: '', comments: '', evidence: '新采集截图' });
  assert.equal(f.fm(path).metrics[0].captured_at, null); assert.equal(f.fm(path).metrics.length, 4);
  assert.equal((await f.repo.read()).publications[0].metrics.length, 2);
  await assert.rejects(f.repo.appendMetric(record, { captured_at: '', window: '不能把收到时间冒充采集时间', views: '1', likes: '', saves: '', comments: '', evidence: '截图' }), /采集时间/);
});
