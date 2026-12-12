import { App, TFile, getFrontMatterInfo, normalizePath, parseYaml } from 'obsidian';
import { WORK_FIELDS, actualPublicationPatch, assertUnchanged, experiencePatch, hasReview, localNow, localToday, metricPatch, noteWithFrontmatter, publicationPatch, published, reviewPatch, safeTitle, splitDateTime, validatePlan, wikiTarget, workPatch } from './model.mjs';
import type { Metadata, Material, Snapshot, Publication, Work, WorkInput, Experience, ExperienceInput, Metric, MetricInput, ReviewInput } from './types';
const FOLDERS = { works: '03_作品', publications: '04_发布', materials: '02_素材', knowledge: '05_经验' };
const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
const number = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const object = (value: unknown): Metadata => value && typeof value === 'object' && !Array.isArray(value) ? value as Metadata : {};
function readMetrics(value: unknown): Metric[] { return Array.isArray(value) ? value.filter(item => item && typeof item === 'object' && splitDateTime(item.captured_at) && typeof item.window === 'string' && typeof item.evidence === 'string' && ['views', 'likes', 'saves', 'comments'].every(key => item[key] === null || Number.isSafeInteger(item[key]) && item[key] >= 0)) : []; }
function assertPublication(fm: Metadata, record: Publication) {
  if (fm.kind !== 'publication' || fm.id !== record.id) throw new Error('发布记录标识已变化，请重新打开');
  assertUnchanged(fm, record.metadata, ['content_id', 'platform', 'published_at']);
}
export function frontmatter(source: string): Metadata { const info = getFrontMatterInfo(source); if (!info.exists) return {}; const result = parseYaml(info.frontmatter); return result && typeof result === 'object' && !Array.isArray(result) ? result as Metadata : {}; }
function uid(prefix: string) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

export class Repository {
  constructor(private app: App) {}
  async read(): Promise<Snapshot> {
    const snapshot: Snapshot = { owner: '我的创作间', journal: '创作手记', works: [], publications: [], materials: [], knowledge: [] };
    const files = this.app.vault.getMarkdownFiles().filter(file => /^(01_账号档案|02_素材|03_作品|04_发布|05_经验)\//.test(file.path));
    await Promise.all(files.map(async file => {
      const fm = frontmatter(await this.app.vault.read(file));
      if (fm.kind === 'account') { snapshot.owner = text(fm.display_name, snapshot.owner); snapshot.journal = text(fm.journal_title, snapshot.journal); }
      if (fm.kind === 'content' && text(fm.id)) snapshot.works.push({ id: text(fm.id), title: text(fm.title, file.basename), path: file.path, status: text(fm.status, 'idea'), summary: text(fm.summary), nextAction: text(fm.next_action), cover: text(fm.cover), featured: fm.featured === true, column: text(fm.column), format: text(fm.format), order: number(fm.order, 1000), metadata: fm, materials: strings(fm.materials), experienceIds: strings(fm.experience_ids) });
      if (fm.kind === 'publication' && text(fm.id)) {
        const metrics = readMetrics(fm.metrics); const review = object(fm.review);
        snapshot.publications.push({ id: text(fm.id), path: file.path, content_id: text(fm.content_id), platform: text(fm.platform), planned_at: text(fm.planned_at), published_at: text(fm.published_at), postUrl: text(fm.post_url), metrics, metricIssues: Array.isArray(fm.metrics) ? fm.metrics.length - metrics.length : fm.metrics === undefined ? 0 : 1, review: { facts: text(review.facts), hypothesis: text(review.hypothesis), next_test: text(review.next_test) }, reviewedAt: text(fm.reviewed_at), metadata: fm });
      }
      if (fm.kind === 'material') snapshot.materials.push({ title: text(fm.title, file.basename), path: file.path, summary: text(fm.summary), source: text(fm.source), status: text(fm.status, 'inbox'), contentIds: strings(fm.content_ids), metadata: fm });
      if (fm.kind === 'experience') snapshot.knowledge.push({ id: text(fm.id, file.path), title: text(fm.title, file.basename), path: file.path, summary: text(fm.summary), scope: text(fm.scope), evidence: text(fm.evidence), nextTest: text(fm.next_test), status: text(fm.status, 'hypothesis'), contentIds: strings(fm.content_ids), sourcePublicationId: text(fm.source_publication_id), metadata: fm });
    }));
    const seen = new Set<string>();
    for (const work of snapshot.works) { if (seen.has(work.id)) throw new Error('作品 id 重复：' + work.id + '。请在笔记属性中为作品分配唯一 id。'); seen.add(work.id); }
    const publicationIds = new Set<string>();
    for (const record of snapshot.publications) { if (publicationIds.has(record.id)) throw new Error('发布记录 id 重复：' + record.id); publicationIds.add(record.id); }
    for (const experience of snapshot.knowledge) {
      const sourceWork = wikiTarget(experience.metadata.source_work);
      const work = snapshot.works.find(w => w.path.replace(/\.md$/, '') === sourceWork);
      if (work && !experience.contentIds.includes(work.id)) experience.contentIds.push(work.id);
    }
    snapshot.works.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'zh-CN'));
    snapshot.materials.sort((a, b) => a.path.localeCompare(b.path));
    snapshot.knowledge.sort((a, b) => a.path.localeCompare(b.path));
    return snapshot;
  }
  coverPath(cover: string) { const file = this.app.vault.getAbstractFileByPath(normalizePath(cover)); return file instanceof TFile && /^(svg|png|jpe?g|webp|gif|avif)$/i.test(file.extension) ? this.app.vault.getResourcePath(file) : ''; }
  async folder(folder: string) { if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder); }
  async createWork(title: string, summary: string, material?: Material): Promise<{ file: TFile; materialLinked: boolean }> {
    await this.folder(FOLDERS.works);
    const id = uid('C');
    const patch = workPatch({ title, summary, status: 'idea', next_action: '明确受众、内容价值和已有依据', column: '', format: '', cover: '', featured: false });
    const link = material ? `[[${material.path.replace(/\.md$/, '')}]]` : '';
    const file = await this.app.vault.create(`${FOLDERS.works}/${id}_${safeTitle(title)}.md`, noteWithFrontmatter({ kind: 'content', id, ...patch, materials: link ? [link] : [], cssclasses: ['creator-note'], created: localToday() }, `# ${title}\n\n## 定位与大纲\n\n- 给谁看：\n- 内容价值：${summary}\n- 已有依据：\n- 还缺什么：\n\n## 脚本\n\n确定开工后，再填写这一部分。\n\n## 素材\n\n${link || '关联参考笔记、图片、录屏与成品。'}\n\n## 发布与复盘\n\n在首页日历中创建发布计划；每个平台独立建立发布记录。`));
    let linked = !material;
    if (material) {
      const source = this.app.vault.getAbstractFileByPath(material.path);
      if (source instanceof TFile) {
        try { await this.app.fileManager.processFrontMatter(source, fm => {
          if (fm.kind !== 'material') throw new Error('素材类型已变化');
          fm.content_ids = [...new Set([...strings(fm.content_ids), id])];
          if (!fm.status || fm.status === 'inbox') fm.status = 'linked';
        }); linked = true; } catch { /* 作品内的来源链接仍保留；交给调用方提示补关联。 */ }
      }
    }
    return { file, materialLinked: linked };
  }
  async saveWork(work: Work, data: WorkInput) {
    const patch = workPatch(data);
    if (data.cover && !this.coverPath(data.cover.trim())) throw new Error('封面不存在或不是支持的图片，请填写库内图片路径');
    const file = this.app.vault.getAbstractFileByPath(work.path);
    if (!(file instanceof TFile)) throw new Error('作品已移动或删除，请重新打开');
    await this.app.fileManager.processFrontMatter(file, fm => {
      if (fm.kind !== 'content' || fm.id !== work.id) throw new Error('作品标识已变化，请重新打开');
      assertUnchanged(fm, work.metadata, WORK_FIELDS);
      Object.assign(fm, patch);
    });
  }
  async saveMaterial(material: Material, data: { title: string; summary: string; source: string; status: string }) {
    if (!data.title.trim()) throw new Error('请填写素材标题');
    if (!['inbox', 'linked', 'archived'].includes(data.status)) throw new Error('请选择有效的素材状态');
    const file = this.app.vault.getAbstractFileByPath(material.path);
    if (!(file instanceof TFile)) throw new Error('素材已移动或删除，请重新打开');
    await this.app.fileManager.processFrontMatter(file, fm => {
      if (fm.kind !== 'material') throw new Error('素材类型已变化，请重新打开');
      assertUnchanged(fm, material.metadata, ['title', 'summary', 'source', 'status']);
      Object.assign(fm, { title: data.title.trim(), summary: data.summary.trim(), source: data.source.trim(), status: data.status });
    });
  }
  async capture(title: string, detail: string) { await this.folder(FOLDERS.materials); return this.app.vault.create(`${FOLDERS.materials}/${uid('M')}_${safeTitle(title)}.md`, noteWithFrontmatter({ kind: 'material', title, summary: detail, status: 'inbox', created: localToday(), source: '' }, `# ${title}\n\n${detail}\n\n## 自己的观察\n\n\n## 可以关联的作品\n`)); }
  private publicationFile(record: Publication) {
    const file = this.app.vault.getAbstractFileByPath(record.path);
    if (!(file instanceof TFile)) throw new Error('发布记录已移动或删除，请重新打开');
    return file;
  }
  async saveActual(record: Publication, data: { published_at: string; post_url: string }) {
    const patch = actualPublicationPatch(data);
    await this.app.fileManager.processFrontMatter(this.publicationFile(record), fm => {
      assertPublication(fm, record); assertUnchanged(fm, record.metadata, ['planned_at', 'post_url']);
      if (readMetrics(fm.metrics).some(metric => metric.captured_at.slice(0, 16) < data.published_at.slice(0, 16))) throw new Error('实际发布时间不能晚于已有数据的采集时间');
      Object.assign(fm, patch);
    });
  }
  async appendMetric(record: Publication, data: MetricInput) {
    const id = uid('S');
    await this.app.fileManager.processFrontMatter(this.publicationFile(record), fm => {
      assertPublication(fm, record);
      const patch = metricPatch(data, fm.published_at);
      if (fm.metrics !== undefined && !Array.isArray(fm.metrics)) throw new Error('metrics 字段不是列表，请先在原笔记中修正，避免覆盖已有数据');
      fm.metrics = [...(Array.isArray(fm.metrics) ? fm.metrics : []), { id, ...patch }];
    });
  }
  async saveReview(record: Publication, data: ReviewInput) {
    const patch = reviewPatch(data);
    await this.app.fileManager.processFrontMatter(this.publicationFile(record), fm => {
      assertPublication(fm, record); if (!published(fm)) throw new Error('请先记录实际发布');
      assertUnchanged(fm, record.metadata, ['review', 'reviewed_at']);
      if (fm.review !== undefined && (typeof fm.review !== 'object' || fm.review === null || Array.isArray(fm.review))) throw new Error('review 字段不是对象，请先在原笔记中修正');
      fm.review = { ...object(fm.review), ...patch }; fm.reviewed_at = localNow();
    });
  }
  async createExperience(record: Publication, data: ExperienceInput) {
    const patch = experiencePatch(data);
    const current = frontmatter(await this.app.vault.read(this.publicationFile(record)));
    assertPublication(current, record); if (!hasReview(current)) throw new Error('请先保存这次发布的复盘，再沉淀经验');
    const snapshot = await this.read(); const work = snapshot.works.find(w => w.id === record.content_id);
    if (!work) throw new Error('关联作品不存在，请先修复发布记录的 content_id');
    const id = uid('E'); await this.folder(FOLDERS.knowledge);
    return this.app.vault.create(`${FOLDERS.knowledge}/${id}_${safeTitle(data.title)}.md`, noteWithFrontmatter({ kind: 'experience', id, ...patch, content_ids: [work.id], source_work: `[[${work.path.replace(/\.md$/, '')}]]`, source_publication_id: record.id, source_publication: `[[${record.path.replace(/\.md$/, '')}]]`, created: localToday(), cssclasses: ['creator-note'] }, `# ${data.title}\n\n## 来源\n\n作品：[[${work.path.replace(/\.md$/, '')}]]\n发布与复盘：[[${record.path.replace(/\.md$/, '')}]]\n\n## 补充记录\n\n经验内容、适用条件、证据与下一次验证保存在属性中；可在这里继续追加观察，不覆盖原始发布记录。`));
  }
  async saveExperience(experience: Experience, data: ExperienceInput) {
    const patch = experiencePatch(data); const file = this.app.vault.getAbstractFileByPath(experience.path);
    if (!(file instanceof TFile)) throw new Error('经验已移动或删除，请重新打开');
    await this.app.fileManager.processFrontMatter(file, fm => {
      if (fm.kind !== 'experience' || text(fm.id, file.path) !== experience.id) throw new Error('经验标识已变化，请重新打开');
      assertUnchanged(fm, experience.metadata, ['title', 'summary', 'scope', 'evidence', 'next_test', 'status']); Object.assign(fm, patch);
    });
  }
  async savePlan(snapshot: Snapshot, record: Publication | null, data: { content_id: string; platform: string; date: string; time: string }) {
    validatePlan(data, snapshot.works.map(work => work.id));
    const work = snapshot.works.find(work => work.id === data.content_id)!;
    if (record) {
      const file = this.app.vault.getAbstractFileByPath(record.path);
      if (!(file instanceof TFile)) throw new Error('发布记录已移动或删除，请关闭窗口后重新打开');
      await this.app.fileManager.processFrontMatter(file, fm => {
        assertPublication(fm, record); assertUnchanged(fm, record.metadata, ['planned_at']);
        if (fm.content_id !== data.content_id) throw new Error('不能把已有发布记录改到另一条作品');
        const patch = publicationPatch(fm, data);
        Object.assign(fm, patch);
      });
      return file;
    }
    await this.folder(FOLDERS.publications);
    const id = uid('P');
    const patch = publicationPatch({}, data);
    return this.app.vault.create(`${FOLDERS.publications}/${id}_${safeTitle(work.title)}_${safeTitle(data.platform)}.md`, noteWithFrontmatter({ kind: 'publication', id, ...patch, published_at: '', post_url: '', work: `[[${work.path.replace(/\.md$/, '')}]]`, example: false }, `# ${work.title} / ${data.platform}\n\n## 发布准备\n\n- [ ] 标题、正文、封面和视频为同一版本\n- [ ] 演示入口与交付资源可以正常打开\n\n## 发布记录\n\n真正发布后填写 published_at 和 post_url，保留 planned_at 作为原计划。\n\n## 数据快照\n\n| 采集时间 | 距离发布 | 观看 / 阅读 | 点赞 | 收藏 | 评论 | 原始证据 |\n| --- | --- | --- | --- | --- | --- | --- |\n\n每次追加一行，不覆盖历史快照。\n\n## 反馈与复盘\n\n- 观察到的事实：\n- 可能的解释：\n- 下一次验证：`));
  }
}

