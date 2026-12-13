export function shortColumn(value) {
  return String(value || '').split(/[\/／|｜\n]/)[0].trim().replace(/[。；;，,]+$/, '');
}
const generic = new Set(['打开属性写下下一步行动', '补齐受众与内容价值', '补充这条内容想给谁看能带来什么', '打开属性写下下一步', '明确受众内容价值和已有依据']);
function useful(value) {
  const text = String(value || '').trim();
  return text && !generic.has(text.replace(/[\s，,。.!！、：:；;]/g, '')) ? text : '';
}
export function cardHint(work) {
  const next = useful(work.nextAction);
  return next ? '下一步：' + next : useful(work.summary);
}
export function pendingWork(work) { return !['published', 'reviewed', 'archived', 'retired'].includes(work.status); }
