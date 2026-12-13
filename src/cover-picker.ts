import { FuzzySuggestModal, Setting, TFile } from 'obsidian';
import type { App } from 'obsidian';
import { CoverIndex, inspectCover, isImage } from './covers';
import type { Repository } from './repository';
import type { Work, WorkInput } from './types';

class ImagePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private choose: (file: TFile) => void) { super(app); this.setPlaceholder('搜索库内图片名称或路径'); }
  getItems() { return this.app.vault.getFiles().filter(file => isImage(file.path) && !file.path.split('/').includes('node_modules')); }
  getItemText(file: TFile) { return file.path; }
  onChooseItem(file: TFile) { this.choose(file); }
}

const labels = { manual: '手动指定', body: '从正文识别', folder: '从项目封面目录识别', broken: '封面链接需要修复', ambiguous: '有多张候选，请选择一次', empty: '未发现封面', none: '不显示图片' };
function add(parent: HTMLElement, tag: string, cls: string, text = '') { const element = document.createElement(tag); element.className = cls; element.textContent = text; parent.append(element); return element; }

export function renderCoverPicker(parent: HTMLElement, app: App, repository: Repository, work: Work, data: WorkInput) {
  const block = add(parent, 'section', 'creator-cover-editor');
  add(block, 'h3', '', '作品封面');
  const preview = add(block, 'div', 'creator-cover-editor-preview');
  const description = add(block, 'p', 'creator-cover-editor-description');
  const warnings = add(block, 'div', 'creator-cover-warnings'); warnings.setAttribute('role', 'status');
  const controls = new Setting(block).setName('展示方式');
  const candidates = add(block, 'div', 'creator-cover-candidates');
  add(block, 'p', 'creator-modal-note', '自动识别只用于展示。选择图片后，点击底部「保存属性」才会固定封面；原图片和正文保留。');
  const base = work.coverInfo;
  const candidateList = base?.candidates || [];
  function current() {
    if (data.cover_mode === 'none') return { path: '', source: 'none' as const, issues: [] as string[] };
    if (data.cover_mode === 'manual') {
      const result = new CoverIndex(app.vault.getFiles().map(f => f.path)).resolve(data.cover, work.path);
      return { path: result.path, source: result.path ? 'manual' as const : 'broken' as const, issues: result.issue ? [result.issue] : [] };
    }
    // The body and candidate list were read with this edit window's snapshot.
    return base?.mode === 'auto' ? base : { path: '', source: 'empty' as const, issues: [] };
  }
  // Preserve the auto result separately even when this work currently has a manual cover.
  let autoResult = base?.mode === 'auto' ? base : undefined;
  let autoLoading = false;
  async function loadAuto() {
    if (autoResult || autoLoading) return;
    const file = app.vault.getAbstractFileByPath(work.path); if (!(file instanceof TFile)) return;
    autoLoading = true;
    try {
      const body = await app.vault.read(file);
      // Ignore YAML so example paths in properties cannot become body candidates.
      const clean = body.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
      autoResult = inspectCover(work.path, clean, { cover_mode: 'auto' }, new CoverIndex(app.vault.getFiles().map(f => f.path)));
      render();
    } catch { if (block.isConnected) warnings.textContent = '自动识别读取未完成，请重新打开属性窗口。'; }
    finally { autoLoading = false; }
  }
  function render() {
    preview.replaceChildren(); candidates.replaceChildren(); warnings.replaceChildren();
    const info = data.cover_mode === 'auto' && autoResult ? autoResult : current();
    description.textContent = labels[info.source];
    if (info.path) {
      const image = document.createElement('img'); image.src = repository.coverPath(info.path); image.alt = '当前作品封面'; preview.append(image);
      add(preview, 'span', 'creator-cover-selected-path', info.path);
    } else add(preview, 'span', '', data.cover_mode === 'none' ? '使用文字封面' : '暂用文字封面');
    for (const issue of info.issues) add(warnings, 'p', '', issue);
    const choices = new Map([...candidateList, ...(autoResult?.candidates || [])].map(c => [c.path, c]));
    if (choices.size) {
      add(candidates, 'p', 'creator-cover-candidate-label', '候选封面 · 点击预览并选择');
      const grid = add(candidates, 'div', 'creator-cover-candidate-grid');
      for (const candidate of choices.values()) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'creator-cover-candidate';
        button.setAttribute('aria-pressed', String(data.cover_mode === 'manual' && info.path === candidate.path)); button.title = candidate.path;
        const image = document.createElement('img'); image.src = repository.coverPath(candidate.path); image.alt = candidate.path.split('/').pop() || '候选封面'; image.loading = 'lazy'; button.append(image);
        add(button, 'span', '', candidate.path.split('/').pop());
        button.addEventListener('click', () => { data.cover = candidate.path; data.cover_mode = 'manual'; render(); }); grid.append(button);
      }
    }
  }
  controls.addButton(b => b.setButtonText('选择库内图片').onClick(() => new ImagePicker(app, file => { data.cover = file.path; data.cover_mode = 'manual'; render(); }).open()));
  controls.addButton(b => b.setButtonText('自动识别').onClick(() => { data.cover = ''; data.cover_mode = 'auto'; render(); void loadAuto(); }));
  controls.addButton(b => b.setButtonText('不显示图片').onClick(() => { data.cover = ''; data.cover_mode = 'none'; render(); }));
  render(); void loadAuto();
}
