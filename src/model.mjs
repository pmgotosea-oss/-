export const WORK_STATUSES = { unclassified: '待核对', idea: '待验证', drafting: '方案设计', producing: '制作中', ready: '待发布', published: '已发布', reviewed: '已复盘' };
export const MATERIAL_STATUSES = { inbox: '待整理', linked: '已关联', archived: '已归档' };
export const EXPERIENCE_STATUSES = { hypothesis: '待验证', validated: '有验证依据', retired: '暂不沿用' };
export const WORK_FIELDS = ['title', 'status', 'summary', 'next_action', 'cover', 'cover_mode', 'featured', 'column', 'format', 'experience_ids'];
export function workPatch(data) {
  if (typeof data.title !== 'string' || !data.title.trim()) throw new Error('请填写作品标题');
  if (!Object.prototype.hasOwnProperty.call(WORK_STATUSES, data.status)) throw new Error('请选择有效的作品阶段');
  if (data.cover_mode !== undefined && !['auto', 'manual', 'none'].includes(data.cover_mode)) throw new Error('请选择有效的封面模式');
  return Object.fromEntries(WORK_FIELDS.filter(key => key !== 'cover_mode' || data.cover_mode !== undefined).map(key => [key, key === 'experience_ids' ? [...new Set(Array.isArray(data[key]) ? data[key].filter(v => typeof v === 'string') : [])] : key === 'featured' ? data.featured === true : String(data[key] ?? '').trim()]));
}
export function assertUnchanged(current, expected, fields) {
  if (fields.some(key => JSON.stringify(current[key]) !== JSON.stringify(expected[key]))) throw new Error('笔记属性已在别处修改，请关闭窗口后重新打开，避免覆盖新内容');
}
export function matchesQuery(values, query) {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const haystack = values.filter(value => typeof value === 'string').join(' ').toLocaleLowerCase();
  return words.every(word => haystack.includes(word));
}
const DAY = 86400000;
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export function localToday(now = new Date()) { return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; }
export function localNow(now = new Date()) { return `${localToday(now)}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`; }
export function shiftDay(value, offset) { if (!isDate(value)) throw new Error('日期无效'); return new Date(new Date(value + 'T12:00:00Z').getTime() + offset * DAY).toISOString().slice(0, 10); }
export function weekStart(value) { return shiftDay(value, -((new Date(value + 'T12:00:00Z').getUTCDay() + 6) % 7)); }
export function shiftPeriod(value, amount, view) {
  if (view === 'week') return shiftDay(value, amount * 7);
  const d = new Date(value + 'T12:00:00Z');
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + amount, 1, 12)).toISOString().slice(0, 10);
}
export function calendarDates(anchor, view = 'week') {
  if (!isDate(anchor)) throw new Error('日期无效');
  if (view === 'week') return Array.from({ length: 7 }, (_, i) => shiftDay(weekStart(anchor), i));
  const d = new Date(anchor + 'T12:00:00Z');
  const first = `${anchor.slice(0, 7)}-01`;
  const start = weekStart(first);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).toISOString().slice(0, 10);
  const days = Math.round((new Date(last + 'T12:00:00Z').getTime() - new Date(start + 'T12:00:00Z').getTime()) / DAY) + 1;
  return Array.from({ length: Math.max(35, Math.ceil(days / 7) * 7) }, (_, i) => shiftDay(start, i));
}
export function splitDateTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return null;
  const date = value.slice(0, 10), time = value.slice(11, 16);
  if (!isDate(date) || Number(time.slice(0, 2)) > 23 || Number(time.slice(3, 5)) > 59 || (value.length === 19 && Number(value.slice(17)) > 59)) return null;
  return { date, time };
}
export function published(record) { return !!splitDateTime(record.published_at); }
export function eventDateTime(record) { return splitDateTime(record.published_at) || splitDateTime(record.planned_at); }
export function validatePlan({ content_id, platform, date, time }, workIds) {
  if (!workIds.includes(content_id)) throw new Error('请选择已有作品');
  if (typeof platform !== 'string' || !platform.trim()) throw new Error('请填写发布平台');
  if (!splitDateTime(`${date}T${time}`)) throw new Error('请填写有效的日期和时间');
}
export function publicationPatch(existing, plan) {
  if (published(existing)) throw new Error('已发布记录不能通过排期操作改写');
  return { content_id: plan.content_id, platform: plan.platform.trim(), planned_at: `${plan.date}T${plan.time}` };
}
export function httpUrl(value) {
  const raw = String(value ?? '').trim(); if (!raw) return '';
  let url; try { url = new URL(raw); } catch { throw new Error('请填写完整的 http 或 https 链接'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('请填写 http 或 https 链接');
  return raw;
}
export function actualPublicationPatch(data) {
  if (!splitDateTime(data.published_at)) throw new Error('请填写有效的实际发布时间');
  return { published_at: data.published_at, post_url: httpUrl(data.post_url) };
}
export function reviewPatch(data) {
  for (const key of ['facts', 'hypothesis', 'next_test']) if (typeof data[key] !== 'string' || !data[key].trim()) throw new Error('请填写观察到的事实、可能的解释和下一次验证');
  return { facts: data.facts.trim(), hypothesis: data.hypothesis.trim(), next_test: data.next_test.trim() };
}
export function hasReview(record) {
  return published(record) && !!splitDateTime(record.reviewedAt ?? record.reviewed_at) && ['facts', 'hypothesis', 'next_test'].every(key => typeof record.review?.[key] === 'string' && !!record.review[key].trim());
}
export function metricPatch(data, publishedAt) {
  if (!splitDateTime(publishedAt)) throw new Error('先记录实际发布，再采集数据');
  if (!splitDateTime(data.captured_at) || data.captured_at.slice(0, 16) < publishedAt.slice(0, 16)) throw new Error('采集时间必须有效，且不早于实际发布');
  if (!data.window?.trim() || !data.evidence?.trim()) throw new Error('请填写观察窗口与原始证据来源');
  const counts = {};
  for (const key of ['views', 'likes', 'saves', 'comments']) {
    const value = String(data[key] ?? '').trim();
    if (value && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) throw new Error('数据请填写非负整数；未采集的项目留空');
    counts[key] = value ? Number(value) : null;
  }
  if (Object.values(counts).every(value => value === null)) throw new Error('至少填写一项已采集的数据');
  return { captured_at: data.captured_at, window: data.window.trim(), ...counts, evidence: data.evidence.trim() };
}
export function experiencePatch(data) {
  for (const key of ['title', 'summary', 'scope', 'next_test']) if (!data[key]?.trim()) throw new Error('请填写经验标题、内容、适用条件和下一次验证');
  if (!Object.prototype.hasOwnProperty.call(EXPERIENCE_STATUSES, data.status)) throw new Error('请选择有效的经验状态');
  if (data.status === 'validated' && !data.evidence?.trim()) throw new Error('标记有验证依据时，请补充实际证据');
  return Object.fromEntries(['title', 'summary', 'scope', 'evidence', 'next_test', 'status'].map(key => [key, String(data[key] ?? '').trim()]));
}
export function wikiTarget(value) { return typeof value === 'string' ? value.replace(/^\[\[/, '').replace(/\]\]$/, '').split('|')[0].split('#')[0].replace(/\.md$/, '') : ''; }
export function safeTitle(value) { return String(value).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, 80).replace(/[. ]+$/, '') || '未命名'; }
export function noteWithFrontmatter(data, body) { return `---\n${Object.entries(data).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n\n${body.trim()}\n`; }
