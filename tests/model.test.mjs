import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { calendarDates, shiftPeriod, splitDateTime, eventDateTime, publicationPatch, noteWithFrontmatter, validatePlan, workPatch, matchesQuery, actualPublicationPatch, metricPatch, experiencePatch, hasReview } from '../src/model.mjs';
import { cardHint, pendingWork, shortColumn } from '../src/presentation.mjs';

test('月历覆盖跨年周、闰日和需要六行的月份', () => {
  assert.equal(calendarDates('2026-12-12', 'month')[0], '2026-11-30');
  assert.equal(calendarDates('2026-03-12', 'month').length, 42);
  assert.ok(calendarDates('2028-02-20', 'month').includes('2028-02-29'));
  assert.equal(shiftPeriod('2026-12-31', 1, 'month'), '2027-01-01');
  assert.deepEqual(calendarDates('2027-01-01'), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
});
test('拒绝日历中不存在的日期和越界时间', () => {
  assert.equal(splitDateTime('2026-02-29T20:00'), null);
  assert.equal(splitDateTime('2026-12-12T24:01'), null);
  assert.equal(splitDateTime('2026-12-12T20:00:99'), null);
  assert.throws(() => validatePlan({ content_id: 'missing', platform: '小红书', date: '2026-12-12', time: '20:00' }, ['C001']));
});
test('实际发布、快照与经验有独立校验，空指标和真实零分别保留', () => {
  assert.throws(() => actualPublicationPatch({ published_at: '2026-12-12T20:00', post_url: 'javascript:alert(1)' }), /http/);
  const data = { captured_at: '2026-12-13T20:00', window: '24 小时', views: '0', likes: '', saves: '2', comments: '', evidence: '后台截图.png' };
  const result = metricPatch(data, '2026-12-12T20:00'); assert.equal(result.views, 0); assert.equal(result.likes, null);
  assert.throws(() => metricPatch({ ...data, views: '-1' }, '2026-12-12T20:00'), /非负整数/);
  assert.throws(() => metricPatch(data, '2026-12-14T20:00'), /采集时间/);
  assert.throws(() => experiencePatch({ title: '经验', summary: '判断', scope: '场景', next_test: '下一次', status: 'validated', evidence: '' }), /证据/);
  assert.equal(hasReview({ published_at: '2026-12-12T20:00', reviewed_at: '2026-12-13T20:00', review: { facts: '', hypothesis: '解释', next_test: '下一步' } }), false);
});
test('实际发布优先显示，调整计划不覆盖实际记录或其他平台', () => {
  const published = { id: 'P001', content_id: 'C001', platform: '小红书', planned_at: '2026-12-11T20:00', published_at: '2026-12-12T21:00' };
  const draft = { id: 'P002', content_id: 'C001', platform: '抖音', planned_at: '2026-12-13T20:00', published_at: '' };
  const plan = { content_id: 'C001', platform: '抖音', date: '2026-12-15', time: '19:30' };
  assert.deepEqual(eventDateTime(published), { date: '2026-12-12', time: '21:00' });
  assert.throws(() => publicationPatch(published, plan), /已发布/);
  assert.equal(publicationPatch(draft, plan).planned_at, '2026-12-15T19:30');
  assert.equal(published.published_at, '2026-12-12T21:00');
  assert.equal(draft.planned_at, '2026-12-13T20:00');
});
test('带引号、冒号和换行的用户输入仍生成有效 frontmatter', () => {
  const title = '一个 "好" 选题: 新想法\n第二行';
  const note = noteWithFrontmatter({ title, kind: 'content' }, '# 正文');
  assert.equal(parse(note.split('---')[1]).title, title);
});
test('作品属性拒绝空标题和非法阶段，搜索可以跨字段组合关键词', () => {
  assert.throws(() => workPatch({ title: '   ', status: 'idea' }), /标题/);
  assert.throws(() => workPatch({ title: '标题', status: 'unknown' }), /阶段/);
  assert.equal(matchesQuery(['用 AI 录屏', '工具实测', '补充讲解'], 'ai 讲解'), true);
  assert.equal(matchesQuery(['用 AI 录屏'], 'AI 网站'), false);
});

test('卡片只展示有意义的一条辅助信息，拍摄说明不混入短栏目，原文本保留', () => {
  const work = { column: '工具实测局 / 效率工作流。 / 真实录屏＋本人旁白', nextAction: '打开属性，写下下一步行动。', summary: '用报告成品说明一次完整的汇报流程。' };
  assert.equal(shortColumn(work.column), '工具实测局');
  assert.equal(cardHint(work), work.summary);
  assert.equal(cardHint({ nextAction: '补录前两秒的结果演示。', summary: work.summary }), '下一步：补录前两秒的结果演示。');
  assert.equal(cardHint({ nextAction: '', summary: '' }), '');
  assert.equal(cardHint({ nextAction: '明确受众、内容价值和已有依据', summary: '' }), '');
  assert.equal(work.nextAction, '打开属性，写下下一步行动。');
});

test('首页接下来区排除已发布、已复盘和归档作品，保留真正待制作的阶段', () => {
  const stages = ['unclassified', 'idea', 'drafting', 'producing', 'ready', 'published', 'reviewed', 'archived', 'retired'];
  assert.deepEqual(stages.filter(status => pendingWork({ status })), stages.slice(0, 5));
});
