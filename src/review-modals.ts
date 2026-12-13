import { Modal, Notice, Setting } from 'obsidian';
import type CreatorPlugin from './main';
import type { Experience, ExperienceInput, MetricInput, Publication } from './types';
import { EXPERIENCE_STATUSES, localNow } from './model.mjs';

function el(parent: HTMLElement, tag: string, cls: string, value: string) { const node = document.createElement(tag); node.className = cls; node.textContent = value; parent.append(node); return node; }
function prepare(modal: Modal, kicker: string, title: string) { modal.modalEl.addClass('creator-publication-modal'); el(modal.contentEl, 'div', 'creator-modal-kicker', kicker); el(modal.contentEl, 'h2', '', title); }
function saveAction(modal: Modal, label: string, save: () => Promise<void>) {
  const error = el(modal.contentEl, 'div', 'creator-modal-error', ''); error.setAttribute('role', 'alert');
  new Setting(modal.contentEl).addButton(b => b.setButtonText('取消').onClick(() => modal.close())).addButton(b => b.setButtonText(label).setCta().onClick(async () => {
    b.setDisabled(true); error.textContent = '';
    try { await save(); modal.close(); } catch (failure) { error.textContent = failure instanceof Error ? failure.message : '保存未完成，请重试'; b.setDisabled(false); }
  }));
}
export function renderMetricTable(parent: HTMLElement, record: Publication) {
  if (record.metricIssues) el(parent, 'p', 'creator-data-warning', '存在无法识别的数据快照，原数据已保留，请打开发布笔记检查。');
  if (!record.metrics.length) { el(parent, 'p', 'creator-muted', '还没有数据快照。未采集的数据保持留空。'); return; }
  const scroll = el(parent, 'div', 'creator-metric-scroll', ''); const table = document.createElement('table'); table.className = 'creator-metric-table'; scroll.append(table);
  const extended = record.metrics.some(m => [m.shares, m.followers, m.completion_rate, m.two_second_skip_rate].some(v => v !== undefined && v !== null));
  if (record.metrics.some(m => m.time_unknown)) el(parent, 'p', 'creator-data-warning', '部分历史截图的采集时间未知。收到或整理时间不代替采集时间，不作为 24 小时或 7 天数据比较；未知时间快照保留记录顺序。');
  const head = table.createTHead().insertRow(); ['采集时间 / 窗口', '阅读或播放', '点赞', '收藏', '评论', ...(extended ? ['分享', '完播率', '2 秒跳出率', '吸粉量'] : []), '证据来源'].forEach(value => { const cell = document.createElement('th'); cell.textContent = value; head.append(cell); });
  const body = table.createTBody();
  [...record.metrics].sort((a, b) => a.captured_at && b.captured_at ? b.captured_at.localeCompare(a.captured_at) : a.captured_at ? -1 : b.captured_at ? 1 : 0).forEach(metric => {
    const percent = (v: number | null | undefined) => v === undefined || v === null ? null : v.toFixed(2) + '%';
    const time = metric.captured_at ? metric.captured_at.replace('T', ' ') : '采集时间未知';
    const row = body.insertRow(); [time + ' / ' + metric.window, metric.views, metric.likes, metric.saves, metric.comments, ...(extended ? [metric.shares, percent(metric.completion_rate), percent(metric.two_second_skip_rate), metric.followers] : []), metric.evidence].forEach(value => { row.insertCell().textContent = value === null || value === undefined ? '—' : String(value); });
  });
}
export class ActualPublicationModal extends Modal {
  constructor(private plugin: CreatorPlugin, private record: Publication) { super(plugin.app); }
  onOpen() {
    prepare(this, 'PUBLISHED / 实际发布', this.record.published_at ? '更正实际发布记录' : '记下这次实际发布');
    const data = { published_at: this.record.published_at || localNow(), post_url: this.record.postUrl };
    new Setting(this.contentEl).setName('实际发布时间').addText(input => { input.inputEl.type = 'datetime-local'; input.setValue(data.published_at.slice(0, 16)).onChange(value => { data.published_at = value; }); });
    new Setting(this.contentEl).setName('作品链接').setDesc('可后补；填写完整的 http 或 https 链接。').addText(input => input.setValue(data.post_url).onChange(value => { data.post_url = value; }));
    el(this.contentEl, 'p', 'creator-modal-note', `${this.record.platform} · 原计划 ${this.record.planned_at.replace('T', ' ') || '未填写'}。保存会记录实际时间并保留原计划，仅更新本地笔记。`);
    saveAction(this, '保存实际发布', async () => { await this.plugin.repository.saveActual(this.record, data); this.plugin.refreshAll(); new Notice('实际发布已记录'); });
  }
  onClose() { this.contentEl.empty(); }
}
export class MetricModal extends Modal {
  constructor(private plugin: CreatorPlugin, private record: Publication) { super(plugin.app); }
  onOpen() {
    prepare(this, 'OBSERVE / 数据快照', '把这次观察单独留下。');
    const data: MetricInput = { captured_at: localNow(), window: '', views: '', likes: '', saves: '', comments: '', evidence: '' };
    new Setting(this.contentEl).setName('采集时间').addText(input => { input.inputEl.type = 'datetime-local'; input.setValue(data.captured_at).onChange(value => { data.captured_at = value; }); });
    new Setting(this.contentEl).setName('观察窗口').setDesc('例如：发布后 24 小时、发布后 7 天。').addText(input => input.onChange(value => { data.window = value; }));
    for (const [key, label] of [['views', '阅读或播放'], ['likes', '点赞'], ['saves', '收藏'], ['comments', '评论']] as const) new Setting(this.contentEl).setName(label).addText(input => { input.inputEl.type = 'number'; input.inputEl.min = '0'; input.inputEl.step = '1'; input.setPlaceholder('未采集则留空').onChange(value => { data[key] = value; }); });
    new Setting(this.contentEl).setName('原始证据来源').setDesc('后台截图的库内路径、来源链接或抄录说明。').addTextArea(input => input.onChange(value => { data.evidence = value; }));
    el(this.contentEl, 'p', 'creator-modal-note', '每次保存追加一条快照，保留历史记录。不同平台与观察窗口的数据分别记录。');
    saveAction(this, '追加这次快照', async () => { await this.plugin.repository.appendMetric(this.record, data); this.plugin.refreshAll(); new Notice('数据快照已追加'); });
  }
  onClose() { this.contentEl.empty(); }
}
export class ReviewModal extends Modal {
  constructor(private plugin: CreatorPlugin, private record: Publication) { super(plugin.app); }
  onOpen() {
    prepare(this, 'REFLECT / 发布复盘', '给下一次，留一点依据。');
    el(this.contentEl, 'p', 'creator-modal-note', this.record.platform + ' / 实际发布 ' + this.record.published_at.replace('T', ' '));
    renderMetricTable(this.contentEl, this.record); const data = { ...this.record.review };
    for (const [key, label, hint] of [['facts', '观察到的事实', '记录数据、评论与原始依据。'], ['hypothesis', '可能的解释', '解释暂时作为判断，证据不足也如实写下。'], ['next_test', '下一次验证', '下一条内容准备改动什么，如何观察效果？']] as const) new Setting(this.contentEl).setName(label).setDesc(hint).addTextArea(input => input.setValue(data[key]).onChange(value => { data[key] = value; }));
    el(this.contentEl, 'p', 'creator-modal-note', '保存后，此平台的本次发布标记为已复盘。原笔记正文、其他平台记录和历史快照保留。');
    saveAction(this, '保存这次复盘', async () => { await this.plugin.repository.saveReview(this.record, data); this.plugin.refreshAll(); new Notice('本次发布的复盘已保存'); });
  }
  onClose() { this.contentEl.empty(); }
}
export class ExperienceModal extends Modal {
  constructor(private plugin: CreatorPlugin, private record?: Publication, private experience?: Experience) { super(plugin.app); }
  onOpen() {
    prepare(this, 'KEEP / 可复用的经验', this.experience ? '补充这条经验' : '留给下一次创作。');
    const e = this.experience;
    const data: ExperienceInput = { title: e?.title || '', summary: e?.summary || this.record?.review.hypothesis || '', scope: e?.scope || '', evidence: e?.evidence || '', next_test: e?.nextTest || this.record?.review.next_test || '', status: e?.status || 'hypothesis' };
    for (const [key, label] of [['title', '经验标题'], ['summary', '经验内容'], ['scope', '适用条件'], ['evidence', '验证证据'], ['next_test', '下一次验证']] as const) {
      const setting = new Setting(this.contentEl).setName(label);
      if (key === 'title') setting.addText(input => input.setValue(data[key]).onChange(value => { data[key] = value; }));
      else setting.addTextArea(input => input.setValue(data[key]).onChange(value => { data[key] = value; }));
    }
    new Setting(this.contentEl).setName('验证状态').setDesc('新经验默认待验证；标记有验证依据时，需要补充实际证据。').addDropdown(dropdown => { Object.entries(EXPERIENCE_STATUSES).forEach(([key, label]) => dropdown.addOption(key, label)); dropdown.setValue(data.status).onChange(value => { data.status = value; }); });
    el(this.contentEl, 'p', 'creator-modal-note', this.record ? '将保留来源作品与本次发布的关联。之后可在其他作品的「编辑属性」中选择参考这条经验。' : '原始来源与正文保留，更新仅写入经验属性。');
    saveAction(this, '保存经验', async () => {
      if (e) await this.plugin.repository.saveExperience(e, data);
      else if (this.record) await this.plugin.repository.createExperience(this.record, data);
      else throw new Error('缺少经验来源');
      this.plugin.refreshAll(); new Notice('经验已保存');
    });
  }
  onClose() { this.contentEl.empty(); }
}
