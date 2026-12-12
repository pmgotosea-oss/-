import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { noteWithFrontmatter } from '../src/model.mjs';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const blank = process.argv.includes('--blank');
const outIndex = process.argv.indexOf('--out');
if (outIndex >= 0 && !process.argv[outIndex + 1]) throw new Error('--out 需要目录路径');
const vault = path.resolve(root, outIndex >= 0 ? process.argv[outIndex + 1] : blank ? '空白库' : '示例库');
const files = new Map();
function add(name, body) { files.set(name, body); }
function note(name, data, body) { add(name, noteWithFrontmatter(data, body)); }
add('LICENSE', await fs.readFile(path.join(root, 'LICENSE'), 'utf8'));
add('08_说明/使用指南.md', await fs.readFile(path.join(root, '使用指南.md'), 'utf8'));
add('08_说明/字段与数据.md', await fs.readFile(path.join(root, '字段说明.md'), 'utf8'));
add('08_说明/更新说明.md', await fs.readFile(path.join(root, '更新说明.md'), 'utf8'));
add('08_说明/资源说明.md', await fs.readFile(path.join(root, '资源说明.md'), 'utf8'));
add('.obsidian/app.json', JSON.stringify({ alwaysUpdateLinks: true, attachmentFolderPath: '99_资源/附件', defaultViewMode: 'preview', newFileLocation: 'current', showInlineTitle: true }, null, 2));
add('.obsidian/appearance.json', JSON.stringify({ cssTheme: '', enabledCssSnippets: ['creator-reading'] }, null, 2));
add('.obsidian/community-plugins.json', '["creator-editorial-workspace"]\n');
add('.obsidian/core-plugins.json', JSON.stringify({ 'file-explorer': true, 'global-search': true, switcher: true, graph: true, backlinks: true, canvas: true, 'outgoing-link': true, 'tag-pane': true, 'properties': true, 'page-preview': true, templates: true, 'command-palette': true, 'file-recovery': true, bookmarks: true, bases: true }, null, 2));
add('.obsidian/templates.json', JSON.stringify({ folder: '07_模板', dateFormat: 'YYYY-MM-DD', timeFormat: 'HH:mm' }, null, 2));
add('.obsidian/bookmarks.json', JSON.stringify({ items: [{ type: 'file', path: '00_首页.md', title: '创作手记 · 首页' }, { type: 'file', path: '00_开始使用.md', title: '开始使用' }, { type: 'file', path: '03_作品/选题池.md', title: '选题池' }, { type: 'file', path: '04_发布/发布与复盘.md', title: '发布与复盘' }] }, null, 2));
add('.obsidian/snippets/creator-reading.css', `.creator-home .metadata-container,.creator-home .inline-title{display:none}.creator-home .markdown-preview-sizer{max-width:1240px!important}.creator-home .markdown-preview-section>div:has(>.block-language-creator-home){margin:0}.creator-home .markdown-preview-view{padding:12px}.creator-home .block-language-creator-home{margin:0}.creator-note .markdown-preview-sizer{max-width:760px}.creator-note h1,.creator-note h2{font-family:"Noto Serif SC","Songti SC","SimSun",serif;font-weight:400}.creator-note h2{padding-top:1.1em;border-top:1px solid var(--background-modifier-border)}\n`);
note('00_首页.md', { cssclasses: ['creator-home'] }, '# 创作手记\n\n```creator-home\n```\n\n---\n\n[[00_开始使用|开始使用]] · [[03_作品/选题池|选题池]] · [[04_发布/发布与复盘|发布与复盘]]\n\n首页交互由本库附带的「创作手记」插件提供。未启用时，可以通过上面的链接浏览原始笔记。');
note('01_账号档案/账号档案.md', { kind: 'account', display_name: '吴同学', journal_title: '创作手记', cssclasses: ['creator-note'] }, '# 账号档案\n\n## 内容方向\n\n分享亲手实测的 AI 工具、作品和创作方法。\n\n## 给谁看\n\n希望用 AI 完成具体成果，但不想反复摸索的人。\n\n## 常用栏目\n\n工具实测 / 效率工作流 / 模板分享 / 创作方法。\n\n## 表达习惯\n\n先展示结果，交代条件，用真实过程支持结论。\n\n修改属性中的 display_name 与 journal_title 后，首页会自动更新。');
note('02_素材/M001_下载后怎样开始.md', { kind: 'material', title: '下载模板以后，第一步做什么？', summary: '一条观众提问，也可以成为新内容的起点。', status: 'inbox', source: '示例问题', example: true, created: '2026-12-12' }, '# 下载模板以后，第一步做什么？\n\n## 自己的观察\n\n需要一条从打开库到建立第一条选题的完整示例路径。\n\n## 关联作品\n\n[[03_作品/C001_把工作流做成创作空间]]');
add('02_素材/素材收件箱.md', '# 素材收件箱\n\n[[00_首页|返回首页]]\n\n先收集链接、观众问题和自己的观察，再关联到作品。\n\n![[06_视图/素材总览.base]]\n');
const works = [
  ['C001', '把工作流做成创作空间', '把自媒体工作流，做成自己的创作空间。', 'producing', '模板分享', '录屏视频', '让收集的素材、正在写的脚本和发布后的反馈，都在下一次创作时派上用场。', '确认页面结构，准备完整创作示例', 'studio', true],
  ['C002', 'AI个人网站', '用 AI 做一个有自己风格的个人网站。', 'producing', '工具实测', '录屏视频', '用一个自己的项目，展示从介绍内容到成品页面的过程。', '补齐手机端操作与演示', 'web', false],
  ['C003', '工作汇报的表达', '让一份工作汇报，拥有更好的表达。', 'ready', '效率工作流', '录屏视频', '用清楚的结构和合适的演示方式呈现一份工作汇报。', '整理真实案例与讲解顺序', 'slides', false],
  ['C004', '素材变成选题', '收藏了很多素材，怎样变成下一条选题？', 'idea', '创作方法', '图文', '演示从零散收藏中找出一个具体内容问题的方法。', '准备素材整理前后的对照', 'notes', false],
  ['C005', '录屏讲解顺序', '一条录屏怎样讲清楚？', 'drafting', '创作方法', '录屏视频', '把口播、画面与关键操作排成一条可跟随的路径。', '整理开头与演示顺序', 'slides', false],
  ['C006', 'AI工具实测示例', 'AI 工具实测：从想法到成品', 'published', '工具实测', '录屏视频', '用于演示多平台发布和原始数据快照。', '补录七天反馈与原始数据', 'web', false]
];
for (const [index, w] of works.entries()) {
  const [id, slug, title, status, column, format, summary, next, cover, featured] = w;
  note(`03_作品/${id}_${slug}.md`, { kind: 'content', id, title, status, column, format, summary, next_action: next, cover: `99_资源/封面/${cover}.svg`, featured, order: index, example: true, created: '2026-12-12', cssclasses: ['creator-note'] }, `# ${title}\n\n![[99_资源/封面/${cover}.svg|640]]\n\n## 定位与大纲\n\n- 给谁看：希望把 AI 用于具体成果的个人创作者。\n- 内容价值：${summary}\n- 已有依据：自己的使用经验与关联素材。\n- 还缺什么：真实成品与首次使用验证。\n\n## 内容结构\n\n1. 先展示成果与使用场景。\n2. 跟着一个真实案例走完关键步骤。\n3. 交代适用条件和可复用材料。\n\n## 脚本\n\n| 口播 | 画面 / 演示 | 素材位置 |\n| --- | --- | --- |\n| 交代本篇可以完成什么 | 展示最终成果 | 待补 |\n| 演示关键步骤 | 保留关键操作和反馈 | 待补 |\n\n## 素材\n\n${id === 'C001' ? '- [[02_素材/M001_下载后怎样开始]]' : '- 在这里关联参考资料、录屏与成品。'}\n\n## 发布包装\n\n- 最终标题：\n- 封面与正文：\n- 发布版本：\n\n## 发布与复盘\n\n在 [[04_发布/发布与复盘|发布与复盘]] 中查看各平台记录。\n\n- 观察到的事实：\n- 下一次只改进的一件事：\n\n[[00_首页|返回首页]]`);
}
add('03_作品/选题池.md', '# 选题池\n\n[[00_首页|返回首页]]\n\n先写清楚给谁看、有什么价值、已有依据和还缺什么。\n\n![[06_视图/作品总览.base]]\n');
add('03_作品/制作中.md', '# 制作中\n\n[[00_首页|返回首页]]\n\n每条内容沿用自己的作品卡，通过 status 和 next_action 表达阶段与下一步。\n\n![[06_视图/制作中.base]]\n');
const workFile = id => works.find(w => w[0] === id).slice(0, 2).join('_');
for (const p of [
  { id: 'P001', content_id: 'C006', platform: '小红书', planned_at: '2026-12-08T20:00', published_at: '2026-12-08T20:12' },
  { id: 'P002', content_id: 'C006', platform: '抖音', planned_at: '2026-12-10T20:00', published_at: '2026-12-10T20:30' },
  { id: 'P003', content_id: 'C001', platform: '小红书', planned_at: '2026-12-12T20:00', published_at: '' },
  { id: 'P004', content_id: 'C001', platform: '抖音', planned_at: '2026-12-13T19:30', published_at: '' },
  { id: 'P005', content_id: 'C004', platform: '小红书', planned_at: '2026-12-15T20:00', published_at: '' }
]) note(`04_发布/${p.id}_${p.content_id}_${p.platform}.md`, { kind: 'publication', ...p, ...(p.id === 'P001' ? { metrics: [{ id: 'S-DEMO', captured_at: '2026-12-09T20:12', window: '演示 / 发布后 24 小时', views: 1200, likes: 86, saves: 40, comments: 8, evidence: '演示用合成数据，不代表真实表现' }], review: { facts: '这是演示用的合成数据，只用于展示复盘结构。', hypothesis: '演示假设：提前交代安装条件，可能减少使用障碍。', next_test: '下一次先展示使用条件，再记录实际评论与反馈。' }, reviewed_at: '2026-12-09T21:00' } : {}), post_url: '', work: `[[03_作品/${workFile(p.content_id)}]]`, example: true, cssclasses: ['creator-note'] }, `# ${p.content_id} / ${p.platform}\n\n作品：[[03_作品/${workFile(p.content_id)}]]\n\n> 示例记录，日期、发布状态与数据不代表真实发布。\n\n## 发布准备\n\n- [ ] 标题、正文、封面与视频为同一版本\n- [ ] 演示入口与资源包可以正常打开\n\n## 数据快照\n\n| 采集时间 | 距离发布 | 观看 / 阅读 | 点赞 | 收藏 | 评论 | 原始证据 |\n| --- | --- | --- | --- | --- | --- | --- |\n\n也可以通过复盘页追加结构化快照，保存在 metrics 属性中；正文手写表格保留。\n\n## 反馈与复盘\n\n- 事实：\n- 假设：\n- 下一次验证：\n\n[[00_首页|返回首页]]`);
add('04_发布/发布与复盘.md', '# 发布与复盘\n\n[[00_首页|返回首页]]\n\n同一作品可以在多个平台发布，每个平台独立保留时间、链接和历史快照。\n\n![[06_视图/发布总览.base]]\n\n## 填写规则\n\n- planned_at：原计划时间，可在首页日历调整。\n- published_at：实际发布后手动填写，格式 YYYY-MM-DDTHH:mm。\n- post_url：平台作品链接。\n- 数据快照：追加到对应发布笔记的表格中。\n\n已发布记录在日历中优先显示实际时间，原计划仍保留。\n');
note('05_经验/E001_先交代使用条件.md', { kind: 'experience', id: 'E001', title: '教程开始前，先交代使用条件。', summary: '演示假设：提前交代使用条件，适用效果待真实验证。', scope: '有额外安装或配置要求的教程', evidence: '演示记录，没有真实验证证据', next_test: '记录实际评论与使用反馈，再检验这一假设。', status: 'hypothesis', example: true, content_ids: ['C006'], source_work: '[[03_作品/C006_AI工具实测示例]]', source_publication_id: 'P001', source_publication: '[[04_发布/P001_C006_小红书]]' }, '# 教程开始前，先交代使用条件。\n\n## 适用场景\n\n需要安装额外工具、配置账号或使用付费服务的演示。\n\n## 依据\n\n这是经验记录的示例，尚未录入真实评论和验证数据。\n\n## 下一次验证\n\n在演示前交代使用条件，再观察同平台、相近时间窗口的反馈。');
function base(name, kind, columns, extra = '') {
  const scope = kind === 'content' ? '03_作品' : kind === 'publication' ? '04_发布' : '02_素材';
  add(`06_视图/${name}.base`, `filters:\n  and:\n    - 'kind == "${kind}"'\n    - 'file.inFolder("${scope}")'\n${extra}properties:\n  file.name:\n    displayName: 笔记\n  title:\n    displayName: 标题\n  status:\n    displayName: 阶段\n  column:\n    displayName: 栏目\n  next_action:\n    displayName: 下一步\n  platform:\n    displayName: 发布平台\n  planned_at:\n    displayName: 计划时间\n  published_at:\n    displayName: 实际时间\nviews:\n  - type: table\n    name: ${name}\n    order:\n${columns.map(c => `      - ${c}`).join('\n')}\n`);
}
base('作品总览', 'content', ['file.name', 'status', 'column', 'next_action']);
base('制作中', 'content', ['file.name', 'status', 'next_action'], '    - \'status != "published" && status != "reviewed"\'\n');
base('发布总览', 'publication', ['file.name', 'platform', 'planned_at', 'published_at']);
base('素材总览', 'material', ['file.name', 'status', 'summary']);
note('07_模板/作品卡.md', { kind: 'content', id: '', title: '{{title}}', status: 'idea', summary: '', next_action: '', featured: false, cover: '', cssclasses: ['creator-note'] }, '# {{title}}\n\n## 定位与大纲\n\n- 给谁看：\n- 内容价值：\n- 已有依据：\n- 还缺什么：\n\n## 脚本\n\n## 素材\n\n## 发布与复盘\n\n建议使用首页的「新建作品」自动分配 id；手动使用本模板时，需要给 id 填入库内唯一值。');
const studio = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><defs><filter id="shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="20" dy="24" stdDeviation="18" flood-color="#494536" flood-opacity=".24"/></filter></defs><rect width="1200" height="800" fill="#ddd7ca"/><path d="M0 0H760L0 500Z" fill="#ece7dd"/><g transform="translate(740 420) rotate(13)" filter="url(#shadow)"><rect x="-135" y="-240" width="340" height="540" fill="#5a6453"/><text x="-95" y="-175" fill="#f3f1df" font-family="Georgia,serif" font-size="32" letter-spacing="3">NOTES<tspan x="-95" dy="48">TO SELF.</tspan></text><text x="-95" y="160" fill="#f3f1df" font-family="Georgia,serif" font-size="70" font-style="italic">Make<tspan x="-95" dy="77">room.</tspan></text></g><g transform="translate(450 400) rotate(-11)" filter="url(#shadow)"><rect x="-255" y="-305" width="500" height="645" fill="#f5f2e8"/><path d="M-206-188H197" stroke="#b4b6a6"/><text x="-205" y="-251" fill="#333a31" font-family="Georgia,serif" font-size="23" letter-spacing="2">THE CREATOR'S JOURNAL<tspan x="-205" dy="39" font-size="19">VOL. 01 — A PERSONAL SYSTEM</tspan></text><text x="-205" y="-25" fill="#333a31" font-family="SimSun,serif" font-size="75" letter-spacing="10">创作<tspan x="-205" dy="100">有迹。</tspan></text><g fill="none" stroke="#a3543f" stroke-width="2"><circle cx="170" cy="60" r="130"/><circle cx="115" cy="65" r="85"/></g><text x="-205" y="255" fill="#333a31" font-family="Georgia,serif" font-size="17" letter-spacing="1">COLLECT. MAKE. REFLECT.<tspan x="-205" dy="29" font-family="SimSun,serif">属于自己的内容工作台</tspan></text></g><text x="1160" y="772" text-anchor="end" fill="#333a31" font-family="Georgia,serif" font-size="18" letter-spacing="2">A SPACE TO CREATE / 2026</text></svg>`;
add('99_资源/封面/studio.svg', studio);
for (const [name, word, bg, ink] of [['web', 'Hello, me.', '#5d6b5b', '#f2f0e7'], ['slides', 'Show, tell.', '#ecd2bb', '#5c4335'], ['notes', 'Small notes.', '#d9dfda', '#34453b']]) add(`99_资源/封面/${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="650" viewBox="0 0 1200 650"><rect width="1200" height="650" fill="${bg}"/><g fill="none" stroke="${ink}" opacity=".4" stroke-width="2" transform="translate(830 420) rotate(20)"><rect x="-160" y="-180" width="360" height="460"/><rect x="-127" y="-147" width="294" height="394"/></g><text x="90" y="350" fill="${ink}" font-family="Georgia,serif" font-size="150" font-style="italic" letter-spacing="-5">${word}</text><text x="94" y="560" fill="${ink}" font-family="Georgia,serif" font-size="18" letter-spacing="6">THE CREATOR'S JOURNAL / PERSONAL PROJECT</text></svg>`);

// 调整本次生成的文件集合；写入仍只添加不存在的文件，绝不清空或覆盖已有笔记。
files.set('00_开始使用.md', await fs.readFile(path.join(root, '使用指南.md'), 'utf8'));
if (blank) {
  for (const [name, source] of files) {
    if (!name.endsWith('.md')) continue;
    const match = source.match(/^---\n([\s\S]*?)\n---/);
    if (match && parse(match[1])?.example === true) files.delete(name);
  }
  files.set('01_账号档案/账号档案.md', noteWithFrontmatter({ kind: 'account', display_name: '我的创作间', journal_title: '创作手记', cssclasses: ['creator-note'] }, '# 账号档案\n\n## 内容方向\n\n\n## 给谁看\n\n\n## 常用栏目\n\n\n## 表达习惯\n\n\n修改属性 display_name 与 journal_title，建立自己的创作空间。'));
}
for (const folder of ['02_素材', '03_作品', '04_发布', '05_经验', '99_资源/附件']) await fs.mkdir(path.join(vault, folder), { recursive: true });
let created = 0;
for (const [name, content] of files) {
  const target = path.join(vault, name);
  await fs.mkdir(path.dirname(target), { recursive: true });
  try { await fs.writeFile(target, content, { encoding: 'utf8', flag: 'wx' }); created++; }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}
console.log(`${blank ? '空白库' : '示例库'}已初始化：新增 ${created} 个文件，已有文件保持原样。`);
