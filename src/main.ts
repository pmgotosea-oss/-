import { App, Component, ItemView, MarkdownRenderChild, MarkdownRenderer, Menu, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf } from 'obsidian';
import { EXPERIENCE_STATUSES, MATERIAL_STATUSES, WORK_STATUSES, calendarDates, eventDateTime, hasReview, localToday, matchesQuery, published, shiftPeriod } from './model.mjs';
import { Repository } from './repository';
import { cleanRoot } from './integration';
import { renderCoverPicker } from './cover-picker';
import { cardHint, pendingWork, shortColumn } from './presentation.mjs';
import studioArtwork from './assets/studio.svg';
import guideMarkdown from './help.md';
import { ActualPublicationModal, ExperienceModal, MetricModal, ReviewModal, renderMetricTable } from './review-modals';
import type { Experience, Material, Snapshot, Work, WorkInput, Publication, Page } from './types';

const VIEW = 'creator-editorial-workspace';
const DEFAULT_COVER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(studioArtwork);
interface Preferences { autoOpen: boolean; gutter: number; layout: 'auto' | 'template' | 'existing'; root: string; showLibraryHint: boolean }
const number = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const statusLabel = (value: string) => (WORK_STATUSES as Record<string, string>)[value] || value || '待验证';
function el<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls = '', value?: string): HTMLElementTagNameMap[K] { const result = document.createElement(tag); if (cls) result.className = cls; if (value !== undefined) result.textContent = value; parent.append(result); return result; }
function button(parent: HTMLElement, label: string, cls: string, run: () => void | Promise<void>) { const b = el(parent, 'button', cls, label); b.type = 'button'; b.addEventListener('click', () => { void Promise.resolve().then(run).catch(error => { console.error('[创作手记]', error); new Notice(error instanceof Error ? error.message : '操作未完成，请重试'); }); }); return b; }

class GuideModal extends Modal {
  private renderer = new Component();
  onOpen() {
    this.modalEl.addClass('creator-guide-modal'); this.contentEl.addClass('creator-guide-content');
    this.renderer.load();
    void MarkdownRenderer.render(this.app, guideMarkdown, this.contentEl, '', this.renderer).catch(() => { this.contentEl.textContent = guideMarkdown; });
  }
  onClose() { this.renderer.unload(); this.contentEl.empty(); }
}

class PublicationModal extends Modal {
  constructor(private plugin: CreatorPlugin, private snapshot: Snapshot, private record: Publication | null, private date: string, private selectedId: string, private afterSave: (date: string) => void) { super(plugin.app); }
  onOpen() {
    this.modalEl.addClass('creator-publication-modal');
    const { contentEl } = this;
    const existing = this.record, actual = existing && published(existing);
    el(contentEl, 'div', 'creator-modal-kicker', actual ? 'PUBLISHED / 发布记录' : 'PUBLISHING PLAN / 内容排期');
    el(contentEl, 'h2', '', actual ? '查看这次发布' : existing ? '调整发布计划' : '为作品安排一个日期');
    const dt = existing ? eventDateTime(existing) : null;
    const data = { content_id: existing?.content_id || this.selectedId || this.snapshot.works[0]?.id || '', platform: existing?.platform || '小红书', date: dt?.date || this.date, time: dt?.time || '20:00' };
    new Setting(contentEl).setName('作品').addDropdown(dropdown => { this.snapshot.works.forEach(work => dropdown.addOption(work.id, work.title)); dropdown.setValue(data.content_id).setDisabled(!!existing || !!actual).onChange(value => { data.content_id = value; }); });
    new Setting(contentEl).setName('发布平台').addText(input => input.setValue(data.platform).setPlaceholder('小红书 / 抖音 / 其他平台').setDisabled(!!actual).onChange(value => { data.platform = value; }));
    new Setting(contentEl).setName(actual ? '实际发布日期' : '计划日期').addText(input => { input.inputEl.type = 'date'; input.setValue(data.date).setDisabled(!!actual).onChange(value => { data.date = value; }); });
    new Setting(contentEl).setName(actual ? '实际发布时间' : '计划时间').addText(input => { input.inputEl.type = 'time'; input.setValue(data.time).setDisabled(!!actual).onChange(value => { data.time = value; }); });
    el(contentEl, 'p', 'creator-modal-note', actual ? '实际发布和原计划分别保留。采集数据时，在发布笔记中继续追加快照。' : '每个平台独立保存一条发布记录。保存排期会更新本地笔记。');
    const errorEl = el(contentEl, 'div', 'creator-modal-error'); errorEl.setAttribute('role', 'alert');
    const actions = new Setting(contentEl);
    actions.addButton(b => b.setButtonText('取消').onClick(() => this.close()));
    if (actual && existing) {
      actions.addButton(b => b.setButtonText('打开发布笔记').onClick(() => { this.close(); void this.plugin.openNote(existing.path); }));
      actions.addButton(b => b.setButtonText('更正实际记录').onClick(() => { this.close(); new ActualPublicationModal(this.plugin, existing).open(); }));
      actions.addButton(b => b.setButtonText('追加数据').onClick(() => { this.close(); new MetricModal(this.plugin, existing).open(); }));
      actions.addButton(b => b.setButtonText('填写复盘').setCta().onClick(() => { this.close(); new ReviewModal(this.plugin, existing).open(); }));
    }
    else actions.addButton(b => b.setButtonText('保存计划').setCta().onClick(async () => {
      b.setDisabled(true); errorEl.textContent = '';
      try { await this.plugin.repository.savePlan(this.snapshot, existing, data); this.afterSave(data.date); this.close(); new Notice('发布计划已保存到笔记'); this.plugin.refreshAll(); }
      catch (error) { errorEl.textContent = error instanceof Error ? error.message : '保存未完成，请重试'; b.setDisabled(false); }
    }));
  }
  onClose() { this.contentEl.empty(); }
}

class NewNoteModal extends Modal {
  constructor(private plugin: CreatorPlugin, private captureOnly: boolean, private material?: Material) { super(plugin.app); }
  onOpen() {
    el(this.contentEl, 'div', 'creator-modal-kicker', this.captureOnly ? 'COLLECT / 素材收件箱' : 'NEW STORY / 新作品');
    el(this.contentEl, 'h2', '', this.captureOnly ? '先记下来，稍后再整理。' : '从一个值得做的想法开始。');
    this.modalEl.addClass('creator-publication-modal');
    let title = this.material?.title || '', summary = this.material?.summary || '';
    new Setting(this.contentEl).setName(this.captureOnly ? '一句想法' : '作品标题').addText(input => input.setValue(title).setPlaceholder(this.captureOnly ? '一个问题、一句观察或一个链接' : '这条内容想讲什么？').onChange(value => { title = value; }));
    new Setting(this.contentEl).setName(this.captureOnly ? '补充记录' : '给谁看，有什么价值').addTextArea(input => input.setValue(summary).onChange(value => { summary = value; }));
    if (this.material) el(this.contentEl, 'p', 'creator-modal-note', '将保留原素材，并在新作品中加入来源链接。可以先调整成作品的标题与价值。');
    const errorEl = el(this.contentEl, 'div', 'creator-modal-error'); errorEl.setAttribute('role', 'alert');
    new Setting(this.contentEl).addButton(b => b.setButtonText('取消').onClick(() => this.close())).addButton(b => b.setButtonText(this.captureOnly ? '存入收件箱' : '建立作品卡').setCta().onClick(async () => {
      if (!title.trim()) { errorEl.textContent = '请先填写标题'; return; }
      b.setDisabled(true);
      try {
        if (this.captureOnly) { const file = await this.plugin.repository.capture(title.trim(), summary); this.close(); this.plugin.refreshAll(); await this.plugin.openNote(file.path); }
        else { const result = await this.plugin.repository.createWork(title.trim(), summary, this.material); this.close(); this.plugin.refreshAll(); await this.plugin.openNote(result.file.path); if (!result.materialLinked) new Notice('作品已创建并保留来源链接；原素材未能更新，请在素材属性 content_ids 中补充作品 id。', 10000); }
      }
      catch (error) { errorEl.textContent = error instanceof Error ? error.message : '保存未完成'; b.setDisabled(false); }
    }));
  }
  onClose() { this.contentEl.empty(); }
}

class WorkModal extends Modal {
  constructor(private plugin: CreatorPlugin, private work: Work, private knowledge: Experience[] = []) { super(plugin.app); }
  onOpen() {
    this.modalEl.addClass('creator-publication-modal');
    el(this.contentEl, 'div', 'creator-modal-kicker', 'STORY DETAILS / 作品属性'); el(this.contentEl, 'h2', '', '让下一步更清楚。');
    const w = this.work;
    const data: WorkInput = { title: w.title, status: w.status, summary: w.summary, next_action: w.nextAction, cover: typeof w.metadata.cover === 'string' ? w.metadata.cover : '', cover_mode: w.coverInfo?.mode || (w.cover ? 'manual' : 'auto'), featured: w.featured, column: w.column, format: w.format, experience_ids: [...w.experienceIds] };
    new Setting(this.contentEl).setName('作品标题').addText(input => input.setValue(data.title).onChange(value => { data.title = value; }));
    new Setting(this.contentEl).setName('创作阶段').setDesc('记录创作进度；实际发布仍以独立发布记录为准。').addDropdown(dropdown => { if (!(w.status in WORK_STATUSES)) dropdown.addOption(w.status, w.status); Object.entries(WORK_STATUSES).forEach(([key, label]) => dropdown.addOption(key, label)); dropdown.setValue(data.status).onChange(value => { data.status = value; }); });
    new Setting(this.contentEl).setName('内容价值').addTextArea(input => input.setValue(data.summary).onChange(value => { data.summary = value; }));
    new Setting(this.contentEl).setName('下一步').addTextArea(input => input.setValue(data.next_action).setPlaceholder('下一次打开这张卡，要做哪件事？').onChange(value => { data.next_action = value; }));
    new Setting(this.contentEl).setName('栏目').addText(input => input.setValue(data.column).onChange(value => { data.column = value; }));
    new Setting(this.contentEl).setName('内容形式').addText(input => input.setValue(data.format).setPlaceholder('图文 / 录屏视频 / 其他形式').onChange(value => { data.format = value; }));
    renderCoverPicker(this.contentEl, this.plugin.app, this.plugin.repository, w, data);
    new Setting(this.contentEl).setName('作为本周主线').setDesc('首页显示排序最靠前的主线作品；排序可在笔记 order 属性中调整。').addToggle(toggle => toggle.setValue(data.featured).onChange(value => { data.featured = value; }));
    if (this.knowledge.length) {
      el(this.contentEl, 'h3', '', '参考经验');
      for (const experience of this.knowledge) new Setting(this.contentEl).setName(experience.title).setDesc(((EXPERIENCE_STATUSES as Record<string, string>)[experience.status] || experience.status) + ' · ' + (experience.scope || '适用条件待补充')).addToggle(toggle => toggle.setValue(data.experience_ids.includes(experience.id)).onChange(value => { data.experience_ids = value ? [...new Set([...data.experience_ids, experience.id])] : data.experience_ids.filter(id => id !== experience.id); }));
    }
    el(this.contentEl, 'p', 'creator-modal-note', w.legacy ? '这是原有制作卡，创作阶段待核对。保存会在原笔记顶部补入工作台属性，保留文件名和正文；正文中的历史状态由你自行更新。' : `保存属性后，原文件名、正文、素材和发布记录保留。正文顶部的标题可在笔记中自行调整。`);
    const errorEl = el(this.contentEl, 'div', 'creator-modal-error'); errorEl.setAttribute('role', 'alert');
    new Setting(this.contentEl).addButton(b => b.setButtonText('取消').onClick(() => this.close())).addButton(b => b.setButtonText('保存属性').setCta().onClick(async () => {
      b.setDisabled(true); errorEl.textContent = '';
      try { await this.plugin.repository.saveWork(w, data); this.close(); this.plugin.refreshAll(); new Notice('作品属性已保存'); }
      catch (error) { errorEl.textContent = error instanceof Error ? error.message : '保存未完成'; b.setDisabled(false); }
    }));
  }
  onClose() { this.contentEl.empty(); }
}

class MaterialModal extends Modal {
  constructor(private plugin: CreatorPlugin, private material: Material) { super(plugin.app); }
  onOpen() {
    this.modalEl.addClass('creator-publication-modal'); el(this.contentEl, 'div', 'creator-modal-kicker', 'COLLECT / 素材属性'); el(this.contentEl, 'h2', '', '留下值得再看的线索。');
    const data = { title: this.material.title, summary: this.material.summary, source: this.material.source, status: this.material.status };
    new Setting(this.contentEl).setName('素材标题').addText(input => input.setValue(data.title).onChange(value => { data.title = value; }));
    new Setting(this.contentEl).setName('摘要').addTextArea(input => input.setValue(data.summary).onChange(value => { data.summary = value; }));
    new Setting(this.contentEl).setName('来源').addText(input => input.setValue(data.source).setPlaceholder('链接、观众问题或出处').onChange(value => { data.source = value; }));
    new Setting(this.contentEl).setName('整理状态').addDropdown(dropdown => { if (!(data.status in MATERIAL_STATUSES)) dropdown.addOption(data.status, data.status); Object.entries(MATERIAL_STATUSES).forEach(([key, label]) => dropdown.addOption(key, label)); dropdown.setValue(data.status).onChange(value => { data.status = value; }); });
    el(this.contentEl, 'p', 'creator-modal-note', '保存属性会保留原笔记的正文和作品关联。详细摘录与观察可在原笔记中继续记录。');
    const errorEl = el(this.contentEl, 'div', 'creator-modal-error'); errorEl.setAttribute('role', 'alert');
    new Setting(this.contentEl).addButton(b => b.setButtonText('取消').onClick(() => this.close())).addButton(b => b.setButtonText('保存属性').setCta().onClick(async () => {
      b.setDisabled(true); errorEl.textContent = '';
      try { await this.plugin.repository.saveMaterial(this.material, data); this.close(); this.plugin.refreshAll(); new Notice('素材属性已保存'); }
      catch (error) { errorEl.textContent = error instanceof Error ? error.message : '保存未完成'; b.setDisabled(false); }
    }));
  }
  onClose() { this.contentEl.empty(); }
}

class Dashboard extends Component {
  private root!: HTMLDivElement;
  private anchor = localToday();
  private view: 'week' | 'month' = 'week';
  private snapshot!: Snapshot;
  private generation = 0;
  private page: Page = 'home';
  private queries: Record<Page, string> = { home: '', materials: '', ideas: '', production: '', review: '' };
  private filters: Record<Page, string> = { home: 'all', materials: 'inbox', ideas: 'all', production: 'all', review: 'all' };
  private platform = 'all';
  constructor(private plugin: CreatorPlugin, private container: HTMLElement) { super(); }
  onload() { this.root = el(this.container, 'div', 'creator-editorial'); this.plugin.dashboards.add(this); void this.refresh(); }
  onunload() { this.generation++; this.plugin.dashboards.delete(this); this.root.remove(); }
  async refresh() {
    const version = ++this.generation;
    try { const snapshot = await this.plugin.repository.read(); if (version !== this.generation) return; this.snapshot = snapshot; this.render(); }
    catch (error) { if (version === this.generation) { this.root.empty(); el(this.root, 'p', 'creator-load-error', '读取笔记时出现问题：' + (error instanceof Error ? error.message : '请重试')); } }
  }
  private cover(parent: HTMLElement, work: Work | undefined, cls: string) {
    const frame = el(parent, 'div', cls);
    const source = work?.cover && this.plugin.repository.coverPath(work.cover);
    if (work?.coverInfo?.mode === 'none') {
      frame.classList.add('creator-cover-fallback'); el(frame, 'span', 'ed-serif creator-cover-fallback-label', '创作有迹。');
    } else {
      let usingDefault = !source;
      const img = el(frame, 'img', 'creator-cover'); img.src = source || DEFAULT_COVER;
      img.alt = source ? work?.title || '作品封面' : '创作有迹 · 默认封面'; img.loading = cls === 'creator-hero-art' ? 'eager' : 'lazy';
      img.addEventListener('error', () => {
        if (!usingDefault) { usingDefault = true; img.src = DEFAULT_COVER; img.alt = '创作有迹 · 默认封面'; }
        else { img.remove(); frame.classList.add('creator-cover-fallback'); el(frame, 'span', 'ed-serif creator-cover-fallback-label', '创作有迹。'); }
      });
    }
    return frame;
  }
  private displayTitle(work: Work) {
    let title = work.title.trim();
    const owner = this.snapshot.owner;
    if (owner && title.startsWith(owner) && /^[｜|·:：]/.test(title.slice(owner.length).trimStart())) title = title.slice(owner.length).replace(/^[\s｜|·:：]+/, '');
    title = title.replace(/[\s｜|·:：]*(?:内容制作卡|制作卡)$/, '').trim();
    return title || work.title;
  }
  private workMeta(parent: HTMLElement, work: Work) {
    const meta = el(parent, 'div', 'creator-work-meta');
    el(meta, 'span', 'creator-work-status', statusLabel(work.status));
    const column = shortColumn(work.column);
    if (column) { const label = el(meta, 'span', 'creator-work-column', column); label.title = work.column; }
    if (work.coverInfo && ['broken', 'ambiguous'].includes(work.coverInfo.source)) {
      const flag = button(meta, work.coverInfo.source === 'broken' ? '修复封面' : '选封面', 'creator-cover-flag', () => new WorkModal(this.plugin, work, this.snapshot.knowledge).open());
      flag.title = work.coverInfo.issues.join('\n') || `${work.coverInfo.candidates.length} 张候选，点击选择`;
    }
  }
  private menuItem(menu: Menu, title: string, icon: string, run: () => void | Promise<void>) {
    menu.addItem(item => item.setTitle(title).setIcon(icon).onClick(() => { void Promise.resolve().then(run).catch(error => new Notice(error instanceof Error ? error.message : '操作未完成，请重试')); }));
  }
  private workActions(parent: HTMLElement, work: Work, hero = false) {
    const actions = el(parent, 'div', 'creator-work-actions' + (hero ? ' creator-hero-actions' : ''));
    const records = this.snapshot.publications.filter(record => record.content_id === work.id && published(record)).sort((a, b) => b.published_at.localeCompare(a.published_at));
    const primary = button(actions, records.length ? '查看发布 ↗' : hero ? '继续这条内容 ↗' : '继续创作 ↗', 'creator-primary-action', () => {
      if (!records.length) return this.plugin.openNote(work.path);
      if (records.length === 1) return this.plugin.openNote(records[0]!.path);
      const menu = new Menu(); records.forEach(record => this.menuItem(menu, record.platform + ' · ' + record.published_at.replace('T', ' '), 'file-text', () => this.plugin.openNote(record.path)));
      const rect = primary.getBoundingClientRect(); menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 }, primary.ownerDocument);
    });
    const more = button(actions, '⋯', 'creator-more-actions', () => {
      const menu = new Menu();
      this.menuItem(menu, '打开正文', 'file-text', () => this.plugin.openNote(work.path));
      this.menuItem(menu, '编辑属性', 'sliders-horizontal', () => new WorkModal(this.plugin, work, this.snapshot.knowledge).open());
      this.menuItem(menu, '安排发布', 'calendar', () => this.plan(null, this.anchor, work.id));
      if (work.cover) this.menuItem(menu, '查看封面原图', 'image', () => this.plugin.openNote(work.cover));
      const related = this.snapshot.knowledge.filter(e => work.experienceIds.includes(e.id));
      if (related.length) { menu.addSeparator(); related.forEach(e => this.menuItem(menu, '参考经验：' + e.title, 'book-open', () => this.plugin.openNote(e.path))); }
      const rect = more.getBoundingClientRect(); menu.showAtPosition({ x: rect.left, y: rect.bottom + 4 }, more.ownerDocument);
    });
    more.setAttribute('aria-label', '更多操作：' + this.displayTitle(work)); more.setAttribute('aria-haspopup', 'menu'); more.title = '编辑属性、安排发布等';
  }
  private render() {
    const scrollParent = this.container.closest('.view-content');
    const oldScroll = scrollParent?.scrollTop || 0;
    this.root.empty(); this.root.style.setProperty('--ed-gutter', this.plugin.preferences.gutter + 'px');
    const main = el(this.root, 'main', 'ed-main');
    const top = el(main, 'header', 'ed-topline');
    const owner = el(top, 'div', 'ed-owner', this.snapshot.owner); el(owner, 'span', '', 'PERSONAL STUDIO');
    const tools = el(top, 'div', 'creator-top-tools');
    const nav = el(tools, 'nav', 'ed-nav'); nav.setAttribute('aria-label', '内容工作台导航');
    for (const [page, label] of [['home', '首页'], ['materials', '素材'], ['ideas', '选题'], ['production', '制作']] as const) {
      const item = button(nav, label, '', () => this.navigate(page)); if (this.page === page) item.setAttribute('aria-current', 'page');
    }
    button(nav, '排期', '', () => { if (this.page !== 'home') this.navigate('home'); this.root.querySelector('#creator-schedule')?.scrollIntoView({ block: 'start' }); });
    const reviewNav = button(nav, '复盘', '', () => this.navigate('review')); if (this.page === 'review') reviewNav.setAttribute('aria-current', 'page');
    const quick = el(tools, 'div', 'creator-quick-actions'); quick.setAttribute('aria-label', '创作快捷操作');
    button(quick, '随手记', '', () => new NewNoteModal(this.plugin, true).open()); button(quick, '＋ 新建作品', 'creator-new-work', () => new NewNoteModal(this.plugin, false).open());
    const masthead = el(main, 'div', 'ed-masthead');
    const titles = { home: ['A JOURNAL OF IDEAS & THINGS MADE', this.snapshot.journal], materials: ['COLLECT / A NOTEBOOK OF POSSIBILITIES', '素材手记'], ideas: ['STORIES / FROM IDEAS TO SOMETHING REAL', '选题目录'], production: ['MAKE / ONE THING AT A TIME', '制作现场'], review: ['REFLECT / SOMETHING TO TAKE FORWARD', '发布之后'] };
    const title = el(masthead, 'div'); el(title, 'div', 'ed-kicker', titles[this.page][0]); el(title, 'h1', 'ed-serif', titles[this.page][1]);
    const volume = el(masthead, 'div', 'ed-volume'); el(volume, 'strong', '', new Date().toLocaleString('en', { month: 'long' })); el(volume, 'div', '', new Date().getFullYear() + ' / VOL. 01');
    if (this.plugin.preferences.showLibraryHint && this.snapshot.library?.existing && this.snapshot.works.some(w => w.status === 'unclassified')) {
      const notice = el(main, 'div', 'creator-library-notice');
      el(notice, 'span', '', '已接入原有笔记 · 标为「待核对」的作品请打开属性确认阶段。保存属性时补入工作台字段，原正文保留。');
      button(notice, '知道了，不再提示', 'creator-dismiss-hint', () => this.plugin.setLibraryHint(false));
    }
    if (this.page !== 'home') { if (this.page === 'review') this.renderReview(main); else this.renderLibrary(main); this.renderFooter(main); if (scrollParent) scrollParent.scrollTop = oldScroll; return; }
    const featured = this.snapshot.works.find(work => work.featured) || this.snapshot.works[0];
    const hero = el(main, 'section', 'ed-hero'); hero.setAttribute('aria-label', '本周主线');
    const visual = el(hero, 'div');
    const visualButton = button(visual, '', 'creator-hero-button', () => featured ? this.plugin.openNote(featured.path) : new NewNoteModal(this.plugin, false).open());
    visualButton.setAttribute('aria-label', featured ? '打开作品卡：' + featured.title : '建立第一条作品'); this.cover(visualButton, featured, 'creator-hero-art');
    const credit = el(visual, 'div', 'ed-photo-credit'); el(credit, 'span', '', '01 / ' + (shortColumn(featured?.column) || '我的内容')); el(credit, 'span', '', 'PERSONAL PROJECT');
    const copy = el(hero, 'div', 'ed-hero-copy'); const chapter = el(copy, 'div', 'ed-chapter'); el(chapter, 'span', '', '01'); el(chapter, 'span', '', '本周主线 / FEATURED');
    const heroTitle = el(copy, 'h2', 'ed-serif', featured ? this.displayTitle(featured) : '从一条想法，开始自己的创作。'); heroTitle.title = featured?.title || '';
    const deck = el(copy, 'p', 'ed-deck', featured?.summary || '建立一张作品卡，记录受众、内容价值和下一步。'); deck.title = featured?.summary || '';
    if (featured) { this.workMeta(copy, featured); this.workActions(copy, featured, true); }
    else button(copy, '建立第一条作品 ↗', 'creator-primary-action', () => new NewNoteModal(this.plugin, false).open());
    this.renderCalendar(main);
    const upcoming = this.snapshot.works.filter(work => work.id !== featured?.id && pendingWork(work)).slice(0, 3);
    const index = el(main, 'section', 'ed-section'); const head = el(index, 'header', 'ed-section-heading'); const indexTitle = el(head, 'div'); el(indexTitle, 'div', 'ed-kicker', "03 / ON THE EDITOR'S DESK"); el(indexTitle, 'h3', 'ed-serif', '接下来，想做这些。'); button(head, '全部作品 ↗', 'creator-small-link', () => this.navigate('ideas'));
    const cards = el(index, 'div', 'ed-index');
    if (!upcoming.length) { el(cards, 'p', 'creator-empty', '新建作品后，会在这里看到接下来想做的内容。'); }
    upcoming.forEach(work => {
      const article = el(cards, 'article', 'ed-index-article');
      const link = button(article, '', 'creator-index-cover-button', () => this.plugin.openNote(work.path)); link.setAttribute('aria-label', '打开作品：' + work.title); this.cover(link, work, 'ed-index-art');
      const details = el(article, 'div', 'creator-index-copy');
      this.workMeta(details, work);
      const workTitle = el(details, 'h4', 'ed-serif'); const titleButton = button(workTitle, this.displayTitle(work), '', () => this.plugin.openNote(work.path)); titleButton.title = work.title;
      this.workActions(details, work);
    });
    const lower = el(main, 'div', 'ed-lower');
    const materials = el(lower, 'section'); el(materials, 'h4', 'ed-serif', '素材收件箱 / COLLECT'); const material = this.snapshot.materials[0]; if (material) { button(materials, material.title, 'creator-note-link', () => this.plugin.openNote(material.path)); el(materials, 'p', '', material.summary); } else button(materials, '记下一条灵感 ＋', '', () => new NewNoteModal(this.plugin, true).open());
    const knowledge = el(lower, 'section'); el(knowledge, 'h4', 'ed-serif', '留给下一次的经验 / REFLECT'); const experience = this.snapshot.knowledge[0]; if (experience) { button(knowledge, experience.title, 'creator-note-link', () => this.plugin.openNote(experience.path)); el(knowledge, 'p', '', experience.summary); } else el(knowledge, 'p', '', '从真实制作和反馈中，留下值得复用的经验。');
    this.renderFooter(main);
    if (scrollParent) scrollParent.scrollTop = oldScroll;
  }
  private navigate(page: Page) { this.page = page; this.render(); this.container.closest('.view-content')?.scrollTo({ top: 0 }); }
  private renderFooter(main: HTMLElement) {
    const footer = el(main, 'footer', 'ed-bottom'); el(footer, 'span', '', 'FIND YOUR OWN RHYTHM.');
    const links = el(footer, 'div', 'creator-footer-links');
    button(links, '账号档案', '', () => this.plugin.openNote(this.plugin.repository.notePath('account')));
    button(links, '使用指南', '', () => this.plugin.openGuide());
    if (this.snapshot.library?.existing) button(links, '原库导航', '', () => this.plugin.openNote(this.plugin.repository.notePath('guide')));
  }
  private renderLibrary(main: HTMLElement) {
    const page = this.page;
    const intros = { home: '', materials: '先留下线索，再决定它会长成什么。', ideas: '把值得做的想法，写成有依据的下一条内容。', production: '每条内容保留一张作品卡，把下一步往前推进。', review: '' };
    el(main, 'p', 'creator-page-intro ed-serif', intros[page]);
    const toolbar = el(main, 'div', 'creator-library-toolbar');
    const search = el(toolbar, 'input', 'creator-search'); search.type = 'search'; search.placeholder = page === 'materials' ? '搜索素材、摘要与来源' : '搜索作品、栏目与下一步'; search.setAttribute('aria-label', search.placeholder); search.value = this.queries[page];
    const filters = el(toolbar, 'div', 'creator-filters'); filters.setAttribute('aria-label', '筛选状态');
    const statuses = page === 'materials' ? MATERIAL_STATUSES : WORK_STATUSES;
    const choices = [['all', '全部'], ...Object.entries(statuses).filter(([key]) => page !== 'production' || ['unclassified', 'drafting', 'producing', 'ready'].includes(key))];
    const filterButtons: HTMLButtonElement[] = [];
    for (const [key, label] of choices) { const b = button(filters, label!, '', () => { this.filters[page] = key!; update(); }); b.dataset.filter = key; filterButtons.push(b); }
    const count = el(main, 'p', 'creator-result-count'); count.setAttribute('role', 'status');
    const results = el(main, 'div', 'creator-library-results');
    const update = () => {
      results.empty(); filterButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === this.filters[page])));
      if (page === 'materials') {
        const materials = this.snapshot.materials.filter(m => (this.filters[page] === 'all' || m.status === this.filters[page]) && matchesQuery([m.title, m.summary, m.source], this.queries[page]));
        count.textContent = `${materials.length} 条素材 / 共 ${this.snapshot.materials.length} 条`;
        if (!materials.length) this.emptyState(results, '这里留给下一条线索。', '试试其他筛选，或者用「随手记」留下第一条素材。');
        materials.forEach(material => this.materialRow(results, material));
      } else {
        const works = this.snapshot.works.filter(w => (page !== 'production' || ['unclassified', 'drafting', 'producing', 'ready'].includes(w.status)) && (this.filters[page] === 'all' || w.status === this.filters[page]) && matchesQuery([w.title, w.summary, w.column, w.format, w.nextAction], this.queries[page]));
        count.textContent = `${works.length} 条作品 / ${page === 'production' ? '制作阶段与待核对内容' : '全部创作阶段'}`;
        if (page === 'production') {
          if (works.some(w => w.status === 'unclassified')) {
            const pending = el(results, 'section', 'creator-pending-works'); el(pending, 'h3', 'ed-serif', '待核对 · 原有制作卡');
            const grid = el(pending, 'div', 'creator-story-grid'); works.filter(w => w.status === 'unclassified').forEach(w => this.workCard(grid, w, true));
          }
          const board = el(results, 'div', 'creator-production-board');
          for (const status of ['drafting', 'producing', 'ready']) {
            if (this.filters[page] !== 'all' && this.filters[page] !== status) continue;
            const lane = el(board, 'section', 'creator-lane'); const items = works.filter(w => w.status === status);
            const head = el(lane, 'header', 'creator-lane-heading'); el(head, 'h3', 'ed-serif', statusLabel(status)); el(head, 'span', '', String(items.length));
            if (!items.length) el(lane, 'p', 'creator-lane-empty', '这一栏暂时留白。');
            items.forEach(w => this.workCard(lane, w, true));
          }
        } else {
          if (!works.length) this.emptyState(results, '给下一个想法留个位置。', '试试其他筛选，或点击顶部「新建作品」。');
          const grid = el(results, 'div', 'creator-story-grid'); works.forEach(w => this.workCard(grid, w));
        }
      }
    };
    search.addEventListener('input', () => { this.queries[page] = search.value; update(); }); update();
  }
  private emptyState(parent: HTMLElement, title: string, detail: string) { const box = el(parent, 'div', 'creator-empty-state'); el(box, 'h3', 'ed-serif', title); el(box, 'p', '', detail); }
  private materialRow(parent: HTMLElement, material: Material) {
    const row = el(parent, 'article', 'creator-material-row');
    const info = el(row, 'div', 'creator-material-copy'); el(info, 'div', 'ed-kicker', (MATERIAL_STATUSES as Record<string, string>)[material.status] || material.status);
    const heading = el(info, 'h2', 'ed-serif'); button(heading, material.title, '', () => this.plugin.openNote(material.path));
    el(info, 'p', '', material.summary || '还没有摘要，打开原笔记继续记录。'); if (material.source) el(info, 'p', 'creator-source', '来源 / ' + material.source);
    const linked = this.snapshot.works.filter(w => material.contentIds.includes(w.id) || w.materials.some(link => link.split('|')[0].replace(/^\[\[/, '').replace(/\]\]$/, '').replace(/\.md$/, '') === material.path.replace(/\.md$/, '')));
    if (linked.length) { const related = el(info, 'div', 'creator-related'); el(related, 'span', '', '关联作品'); linked.forEach(w => button(related, w.title, '', () => this.plugin.openNote(w.path))); }
    const actions = el(row, 'div', 'creator-row-actions'); button(actions, '整理属性', '', () => new MaterialModal(this.plugin, material).open()); button(actions, linked.length ? '再建一个选题' : '转为选题', 'creator-text-action', () => new NewNoteModal(this.plugin, false, material).open());
  }
  private workCard(parent: HTMLElement, work: Work, compact = false) {
    const article = el(parent, 'article', 'creator-story-card' + (compact ? ' creator-story-compact' : ''));
    const cover = button(article, '', 'creator-card-cover', () => this.plugin.openNote(work.path)); cover.setAttribute('aria-label', '打开作品：' + work.title); this.cover(cover, work, 'creator-card-art');
    this.workMeta(article, work);
    const heading = el(article, 'h2', 'ed-serif'); const titleButton = button(heading, this.displayTitle(work), '', () => this.plugin.openNote(work.path)); titleButton.title = work.title;
    const hint = cardHint(work);
    if (hint) { const line = el(article, 'p', 'creator-card-hint', hint); line.title = hint; }
    this.workActions(article, work);
  }
  private renderReview(main: HTMLElement) {
    el(main, 'p', 'creator-page-intro ed-serif', '留住事实，也留住下一次想验证的问题。');
    if (this.snapshot.library?.references.length) {
      const refs = el(main, 'div', 'creator-legacy-reviews'); el(refs, 'p', 'creator-muted', '原库的历史台账与复盘保留在这里。尚未拆成逐平台发布记录，不计入日历或统计。');
      this.snapshot.library.references.forEach(note => button(refs, note.title + ' ↗', '', () => this.plugin.openNote(note.path)));
    }
    const toolbar = el(main, 'div', 'creator-library-toolbar');
    const search = el(toolbar, 'input', 'creator-search'); search.type = 'search'; search.placeholder = '搜索作品、平台与复盘'; search.setAttribute('aria-label', search.placeholder); search.value = this.queries.review;
    const platform = el(toolbar, 'select', 'creator-platform-select'); platform.setAttribute('aria-label', '筛选发布平台');
    const all = el(platform, 'option', '', '全部平台'); all.value = 'all';
    for (const name of [...new Set(this.snapshot.publications.map(p => p.platform))].sort()) { const option = el(platform, 'option', '', name || '未填写平台'); option.value = name; }
    if (![...platform.options].some(option => option.value === this.platform)) this.platform = 'all'; platform.value = this.platform;
    const filters = el(toolbar, 'div', 'creator-filters'); const buttons: HTMLButtonElement[] = [];
    for (const [key, label] of [['all', '全部'], ['planned', '计划中'], ['pending', '待复盘'], ['reviewed', '已复盘']]) { const b = button(filters, label!, '', () => { this.filters.review = key!; update(); }); b.dataset.filter = key; buttons.push(b); }
    const count = el(main, 'p', 'creator-result-count'); count.setAttribute('role', 'status'); const rows = el(main, 'div', 'creator-publication-list');
    const update = () => {
      rows.empty(); buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === this.filters.review)));
      const records = this.snapshot.publications.filter(p => {
        const work = this.snapshot.works.find(w => w.id === p.content_id); const state = !published(p) ? 'planned' : hasReview(p) ? 'reviewed' : 'pending';
        return (this.platform === 'all' || p.platform === this.platform) && (this.filters.review === 'all' || this.filters.review === state) && matchesQuery([work?.title, p.platform, p.review.facts, p.review.hypothesis, p.review.next_test], this.queries.review);
      }).sort((a, b) => (eventDateTime(b)?.date || '').localeCompare(eventDateTime(a)?.date || '') || a.path.localeCompare(b.path));
      count.textContent = `${records.length} 条分平台发布记录 · 数据按采集时间与观察窗口分别保留`;
      if (!records.length) this.emptyState(rows, '发布之后，再回来坐一会儿。', '先在首页安排发布；实际发布后，在这里记录时间、数据与反馈。');
      records.forEach(record => this.publicationRow(rows, record));
    };
    search.addEventListener('input', () => { this.queries.review = search.value; update(); }); platform.addEventListener('change', () => { this.platform = platform.value; update(); }); update();
    const section = el(main, 'section', 'ed-section creator-experience-section'); const header = el(section, 'header', 'ed-section-heading'); const title = el(header, 'div'); el(title, 'div', 'ed-kicker', 'KEEP / NOTES TO THE NEXT SELF'); el(title, 'h3', 'ed-serif', '留给下一次的经验。'); el(header, 'span', 'creator-muted', this.snapshot.knowledge.length + ' 条记录');
    const grid = el(section, 'div', 'creator-experience-grid');
    if (!this.snapshot.knowledge.length) this.emptyState(grid, '让经验从一次真实复盘开始。', '保存发布复盘后，点击「沉淀经验」，再到作品属性中选择参考。');
    this.snapshot.knowledge.forEach(experience => {
      const article = el(grid, 'article', 'creator-experience-card'); el(article, 'div', 'ed-kicker', (EXPERIENCE_STATUSES as Record<string, string>)[experience.status] || experience.status);
      const heading = el(article, 'h2', 'ed-serif'); button(heading, experience.title, '', () => this.plugin.openNote(experience.path));
      el(article, 'p', '', experience.summary || '打开原笔记查看经验内容。'); el(article, 'p', 'creator-muted', '适用条件 / ' + (experience.scope || '尚未填写'));
      const refs = el(article, 'div', 'creator-related');
      this.snapshot.works.filter(w => experience.contentIds.includes(w.id)).forEach(w => button(refs, '来源：' + w.title, '', () => this.plugin.openNote(w.path)));
      const source = this.snapshot.publications.find(p => p.id === experience.sourcePublicationId); if (source) button(refs, '来源发布：' + source.platform, '', () => this.plugin.openNote(source.path));
      const uses = this.snapshot.works.filter(w => w.experienceIds.includes(experience.id)); if (uses.length) { el(refs, 'span', '', '被参考'); uses.forEach(w => button(refs, w.title, '', () => this.plugin.openNote(w.path))); }
      const actions = el(article, 'div', 'creator-card-actions'); button(actions, '编辑经验', '', () => new ExperienceModal(this.plugin, undefined, experience).open()); button(actions, '打开原笔记', '', () => this.plugin.openNote(experience.path));
    });
  }
  private publicationRow(parent: HTMLElement, record: Publication) {
    const work = this.snapshot.works.find(w => w.id === record.content_id); const actual = published(record); const reviewed = hasReview(record);
    const row = el(parent, 'article', 'creator-publication-row');
    const cover = button(row, '', 'creator-publication-cover', () => this.plugin.openNote(work?.path || record.path)); cover.setAttribute('aria-label', '打开作品：' + (work?.title || record.content_id)); this.cover(cover, work, 'creator-publication-art');
    const copy = el(row, 'div', 'creator-publication-copy'); el(copy, 'div', 'ed-kicker', record.platform + ' / ' + (reviewed ? '已复盘' : actual ? '待复盘' : '计划中') + (record.metadata.example === true ? ' / 演示记录' : ''));
    const heading = el(copy, 'h2', 'ed-serif'); button(heading, work?.title || '未找到关联作品：' + record.content_id, '', () => this.plugin.openNote(work?.path || record.path));
    el(copy, 'p', 'creator-muted', (actual ? '实际发布 / ' + record.published_at : '计划发布 / ' + record.planned_at).replace('T', ' '));
    if (actual && record.planned_at) el(copy, 'p', 'creator-original-plan', '原计划 / ' + record.planned_at.replace('T', ' '));
    if (reviewed) el(copy, 'p', 'creator-review-next', '下一次 / ' + record.review.next_test);
    const actions = el(copy, 'div', 'creator-card-actions');
    if (!actual) { button(actions, '调整计划', '', () => this.plan(record)); button(actions, '记录已发布', '', () => new ActualPublicationModal(this.plugin, record).open()); }
    else {
      button(actions, '追加数据', '', () => new MetricModal(this.plugin, record).open()); button(actions, reviewed ? '查看与补充复盘' : '填写复盘', '', () => new ReviewModal(this.plugin, record).open());
      if (reviewed) button(actions, '沉淀经验', '', () => new ExperienceModal(this.plugin, record).open());
      button(actions, '更正实际记录', '', () => new ActualPublicationModal(this.plugin, record).open());
    }
    button(actions, '打开发布笔记', '', () => this.plugin.openNote(record.path));
    if (record.postUrl) { try { const url = new URL(record.postUrl); if (['https:', 'http:'].includes(url.protocol)) { const link = el(actions, 'a', '', '平台作品'); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; } } catch { /* 原始属性保留，非法链接不作为可点击入口。 */ } }
    if (actual) { const details = el(copy, 'details', 'creator-metric-details'); el(details, 'summary', '', `数据快照 · ${record.metrics.length} 次采集`); renderMetricTable(details, record); }
  }
  private plan(record: Publication | null, date = this.anchor, workId = '') { if (!this.snapshot.works.length) { new Notice('先建立一条作品，再安排发布'); return; } new PublicationModal(this.plugin, this.snapshot, record, date, workId, nextDate => { this.anchor = nextDate; }).open(); }
  private renderCalendar(main: HTMLElement) {
    const section = el(main, 'section', 'ed-section'); section.id = 'creator-schedule'; const header = el(section, 'header', 'ed-section-heading'); const title = el(header, 'div'); el(title, 'div', 'ed-kicker', '02 / THE WEEK AHEAD'); el(title, 'h3', 'ed-serif', '让创作，有自己的节奏。');
    const controls = el(header, 'div', 'ed-calendar-controls'); const range = el(controls, 'div', 'ed-period-control');
    const previous = button(range, '‹', '', () => { this.anchor = shiftPeriod(this.anchor, -1, this.view); this.render(); }); previous.setAttribute('aria-label', this.view === 'week' ? '上一周' : '上个月');
    const days = calendarDates(this.anchor, this.view); const fmt = (d: string) => d.slice(5).replace('-', '.'); el(range, 'span', '', this.view === 'week' ? fmt(days[0]!) + ' — ' + fmt(days[6]!) : this.anchor.slice(0, 7).replace('-', ' / '));
    const next = button(range, '›', '', () => { this.anchor = shiftPeriod(this.anchor, 1, this.view); this.render(); }); next.setAttribute('aria-label', this.view === 'week' ? '下一周' : '下个月');
    button(controls, '今天', '', () => { this.anchor = localToday(); this.render(); }); const views = el(controls, 'div', 'ed-view-controls');
    for (const [key, label] of [['week', '周'], ['month', '月']] as const) { const b = button(views, label, '', () => { this.view = key; this.render(); }); b.setAttribute('aria-pressed', String(this.view === key)); }
    const grid = el(section, 'div', 'ed-calendar' + (this.view === 'month' ? ' ed-month' : '')); grid.setAttribute('aria-label', this.view === 'week' ? '本周发布排期' : '本月发布排期');
    const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
    days.forEach((day: string, i: number) => {
      const cell = el(grid, 'div', 'ed-day'); if (day === localToday()) cell.dataset.today = ''; if (this.view === 'month' && day.slice(0, 7) !== this.anchor.slice(0, 7)) cell.dataset.outside = '';
      const weekday = el(cell, 'div', 'ed-weekday', this.view === 'week' || i < 7 ? weekdays[i % 7] : ''); if (day === localToday()) el(weekday, 'span', '', '今天'); el(cell, 'div', 'ed-date', day.slice(8)); const list = el(cell, 'div', 'ed-day-events');
      const records = this.snapshot.publications.filter(record => eventDateTime(record)?.date === day).sort((a, b) => (eventDateTime(a)?.time || '').localeCompare(eventDateTime(b)?.time || ''));
      records.forEach(record => { const work = this.snapshot.works.find(w => w.id === record.content_id); const dt = eventDateTime(record)!; const b = button(list, '', 'ed-event', () => this.plan(record)); b.setAttribute('aria-label', `${work?.title || '未关联作品'}，${record.platform}，${day} ${dt.time}，${published(record) ? '已发布' : '计划发布'}`); if (this.view === 'week') this.cover(b, work, 'ed-mini-cover'); el(b, 'span', 'ed-event-title', work?.title || '未关联作品'); el(b, 'span', 'ed-event-meta', dt.time + ' · ' + record.platform + ' / ' + (published(record) ? '已发布' : '计划')); });
      if (!records.length) { const add = button(list, '＋', 'ed-add-day', () => this.plan(null, day)); add.setAttribute('aria-label', '在 ' + day + ' 添加发布计划'); }
    });
    const caption = el(section, 'div', 'ed-calendar-caption'); el(caption, 'span', '', '点击作品查看排期 · 调整后写入发布笔记'); const legend = el(caption, 'span'); el(legend, 'span', 'ed-planned ed-published', '已发布'); el(legend, 'span', '', '　'); el(legend, 'span', 'ed-planned', '计划发布');
  }
}

class EditorialView extends ItemView {
  private dashboard?: Dashboard;
  constructor(leaf: WorkspaceLeaf, private plugin: CreatorPlugin) { super(leaf); }
  getViewType() { return VIEW; }
  getDisplayText() { return '创作手记'; }
  getIcon() { return 'book-open'; }
  async onOpen() { this.contentEl.addClass('creator-workspace-view'); this.dashboard = new Dashboard(this.plugin, this.contentEl); this.addChild(this.dashboard); }
  async onClose() { if (this.dashboard) this.removeChild(this.dashboard); }
}
class EmbeddedHome extends MarkdownRenderChild {
  constructor(container: HTMLElement, private plugin: CreatorPlugin) { super(container); }
  onload() { this.addChild(new Dashboard(this.plugin, this.containerEl)); }
}
class CreatorSettings extends PluginSettingTab {
  constructor(app: App, private plugin: CreatorPlugin) { super(app, plugin); }
  display() {
    const { containerEl } = this; containerEl.empty(); el(containerEl, 'h2', '', '创作手记');
    const current = this.plugin.repository.library;
    el(containerEl, 'p', '', current.existing ? `当前接入：${current.root || '笔记库根目录'}（已有内容库）` : '当前接入：模板标准目录');
    let layout = this.plugin.preferences.layout, root = this.plugin.preferences.root;
    new Setting(containerEl).setName('内容目录模式').setDesc('自动识别唯一的「00_账号导航.md」。多个账号库时，请手动指定目录。').addDropdown(d => d.addOption('auto', '自动识别').addOption('template', '模板标准目录').addOption('existing', '已有内容库').setValue(layout).onChange(value => { layout = value as Preferences['layout']; }));
    new Setting(containerEl).setName('已有内容库的位置').setDesc('相对于当前 Obsidian 库，例如「自媒体账号」。本身就是账号库时留空。已有内容库模式使用原有的 02_选题管理、03_内容制作等目录。').addText(input => input.setValue(root || (current.existing ? current.root : '')).onChange(value => { root = value; }));
    if (!root && current.existing) root = current.root;
    const error = el(containerEl, 'p', 'creator-modal-error');
    new Setting(containerEl).addButton(b => b.setButtonText('保存接入设置').onClick(async () => {
      try {
        const normalized = cleanRoot(root);
        if (layout === 'existing' && normalized && !this.app.vault.getAbstractFileByPath(normalized)) throw new Error('这个库内目录不存在，请检查路径');
        this.plugin.preferences.layout = layout; this.plugin.preferences.root = normalized;
        await this.plugin.savePreferences(); this.plugin.refreshAll(); this.display(); new Notice('内容库接入设置已保存');
      } catch (e) { error.textContent = e instanceof Error ? e.message : '保存未完成'; }
    }));
    new Setting(containerEl).setName('打开笔记库时显示首页').addToggle(toggle => toggle.setValue(this.plugin.preferences.autoOpen).onChange(async value => { this.plugin.preferences.autoOpen = value; await this.plugin.savePreferences(); }));
    new Setting(containerEl).setName('显示旧笔记接入提示').setDesc('关闭后不再显示首页接入说明，作品的待核对状态保持原样。').addToggle(toggle => toggle.setValue(this.plugin.preferences.showLibraryHint).onChange(async value => { try { await this.plugin.setLibraryHint(value); } catch { toggle.setValue(this.plugin.preferences.showLibraryHint); new Notice('提示设置保存失败，请重试'); } }));
    new Setting(containerEl).setName('首页页边留白').setDesc('在窄屏上自动缩小。').addSlider(slider => slider.setLimits(24, 64, 2).setValue(this.plugin.preferences.gutter).setDynamicTooltip().onChange(async value => { this.plugin.preferences.gutter = value; await this.plugin.savePreferences(); this.plugin.refreshAll(); }));
  }
}
export default class CreatorPlugin extends Plugin {
  repository!: Repository;
  preferences: Preferences = { autoOpen: true, gutter: 46, layout: 'auto', root: '', showLibraryHint: true };
  dashboards = new Set<Dashboard>();
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  async onload() {
    const saved = await this.loadData(); this.preferences = { autoOpen: saved?.autoOpen !== false, gutter: Math.min(64, Math.max(24, number(saved?.gutter, 46))), layout: ['auto', 'template', 'existing'].includes(saved?.layout) ? saved.layout : 'auto', root: typeof saved?.root === 'string' ? saved.root : '', showLibraryHint: saved?.showLibraryHint !== false };
    this.repository = new Repository(this.app, this.preferences);
    this.registerView(VIEW, leaf => new EditorialView(leaf, this));
    this.addRibbonIcon('book-open', '打开创作手记', () => { void this.openHome(); });
    this.addCommand({ id: 'open-home', name: '打开首页', callback: () => { void this.openHome(); } });
    this.addCommand({ id: 'open-guide', name: '打开使用指南', callback: () => this.openGuide() });
    this.addCommand({ id: 'new-work', name: '新建作品卡', callback: () => new NewNoteModal(this, false).open() });
    this.addCommand({ id: 'quick-capture', name: '随手记一条灵感', callback: () => new NewNoteModal(this, true).open() });
    this.registerMarkdownCodeBlockProcessor('creator-home', (_source, element, context) => context.addChild(new EmbeddedHome(element, this)));
    this.registerObsidianProtocolHandler('creator-editorial-workspace', () => { void this.openHome(); });
    this.registerEvent(this.app.vault.on('create', () => this.refreshAll()));
    this.registerEvent(this.app.vault.on('modify', () => this.refreshAll()));
    this.registerEvent(this.app.vault.on('delete', () => this.refreshAll()));
    this.registerEvent(this.app.vault.on('rename', () => this.refreshAll()));
    this.addSettingTab(new CreatorSettings(this.app, this));
    this.app.workspace.onLayoutReady(() => { if (this.preferences.autoOpen) void this.openHome(); });
  }
  async savePreferences() { await this.saveData(this.preferences); this.repository.options = this.preferences; }
  openGuide() { new GuideModal(this.app).open(); }
  async setLibraryHint(show: boolean) {
    const previous = this.preferences.showLibraryHint; this.preferences.showLibraryHint = show;
    try { await this.savePreferences(); this.refreshAll(); }
    catch (error) { this.preferences.showLibraryHint = previous; throw error; }
  }
  async openHome() { const existing = this.app.workspace.getLeavesOfType(VIEW)[0]; const leaf = existing || this.app.workspace.getLeaf('tab'); if (!existing) await leaf.setViewState({ type: VIEW, active: true }); await this.app.workspace.revealLeaf(leaf); }
  async openNote(path: string) { const file = this.app.vault.getAbstractFileByPath(path); if (!(file instanceof TFile)) { new Notice('没有找到这条笔记：' + path); return; } await this.app.workspace.getLeaf('tab').openFile(file); }
  refreshAll() { if (this.refreshTimer) clearTimeout(this.refreshTimer); this.refreshTimer = setTimeout(() => { this.refreshTimer = null; for (const dashboard of this.dashboards) void dashboard.refresh(); }, 180); }
  onunload() { if (this.refreshTimer) clearTimeout(this.refreshTimer); }
}
