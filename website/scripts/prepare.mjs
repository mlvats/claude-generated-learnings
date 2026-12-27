// Reads the numbered topic folders next to website/ (01-..., 02-...), converts slides and documents to PDF, and writes the
// catalogue that the pages are built from.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import YAML from 'yaml';
import { Marked } from 'marked';
import katex from 'marked-katex-extension';

const ROOT = process.cwd();
const SRC = path.join(ROOT, '..');
const OUT = path.join(ROOT, 'public/files');
const CACHE = path.join(ROOT, '.cache');
const LIMIT = 25 * 1024 * 1024; // Cloudflare's limit for one file
const COLORS = ['green', 'blue', 'plum', 'marigold', 'teal', 'slate', 'rose', 'coral'];
const KINDS = {
  pdf: 'pdf', pptx: 'slides', ppt: 'slides', odp: 'slides', docx: 'document', doc: 'document', odt: 'document',
  ipynb: 'notebook', html: 'interactive', htm: 'interactive', md: 'notes',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image',
  mp3: 'audio', m4a: 'audio', wav: 'audio', mp4: 'video', webm: 'video',
};
const LABELS = { pdf: 'PDF', slides: 'Slides', document: 'Document', notebook: 'Notebook', interactive: 'Interactive', notes: 'Notes', image: 'Picture', audio: 'Audio', video: 'Video', quiz: 'Quiz', flashcards: 'Flashcards', download: 'Download' };

const warnings = [];
const warn = (m) => { warnings.push(m); console.warn(process.env.GITHUB_ACTIONS ? `::warning::${m}` : `  ! ${m}`); };
const stop = (m) => { console.error(process.env.GITHUB_ACTIONS ? `::error::${m}` : `\n  Problem: ${m}\n`); process.exit(1); };
const rel = (p) => path.relative(p.startsWith(ROOT + path.sep) ? ROOT : SRC, p);
const sort = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const skip = (n) => /^[._~]/.test(n) || n === 'Thumbs.db' || n.toLowerCase() === 'readme.md';
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'item';
const unnumber = (s) => s.replace(/^\d{1,3}[\s._-]+(?=\S)/, '');
const nice = (s) => { const t = unnumber(s).replace(/[_-]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
// "10-Money-Concepts-Learning-Guide" is a title, not lesson 10, so loose files only lose a number like 01 or 02.
const clean = (stem) => stem.replace(/^0\d[\s._-]+(?=\S)/, '').replace(/[\s_-]+(learning[\s_-]+guide|concepts)$/i, '');
const plain = (stem) => { const t = stem.replace(/[_-]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const heading = (stem) => plain(clean(stem));
const BASE = (process.env.BASE_PATH ?? '').replace(/\/$/, '');
const unique = (set, s) => { let n = s, i = 2; while (set.has(n)) n = `${s}-${i++}`; set.add(n); return n; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const readYaml = (f) => { try { return YAML.parse(fs.readFileSync(f, 'utf8')) ?? {}; } catch (e) { stop(`${rel(f)} has a formatting mistake: ${e.message}`); } };

const marked = new Marked(katex({ throwOnError: false }));
const markdown = (text, links = {}) => marked.parse(text).replace(/(src|href)="([^":#?/][^":]*)"/g, (all, a, u) => {
  let name = u; try { name = decodeURIComponent(u.replace(/^\.\//, '')); } catch {}
  return links[name] ? `${a}="${links[name]}"` : all;
});

let office;
function toPdf(file) {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const out = path.join(CACHE, `${hash}.pdf`);
  if (fs.existsSync(out)) return out;
  office ??= ['soffice', 'libreoffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice', 'C:\\Program Files\\LibreOffice\\program\\soffice.exe']
    .find((c) => { try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } }) ?? 'none';
  if (office === 'none') { warn(`${rel(file)}: LibreOffice is not installed here, so this will only be a download in this preview.`); return null; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-'));
  try {
    console.log(`  Converting ${rel(file)}`);
    execFileSync(office, [`-env:UserInstallation=${pathToFileURL(path.join(tmp, 'profile')).href}`, '--headless', '--convert-to', 'pdf', '--outdir', tmp, file], { stdio: 'ignore', timeout: 180000 });
    const made = fs.readdirSync(tmp).find((f) => f.endsWith('.pdf'));
    if (!made) throw new Error('no PDF was produced');
    fs.mkdirSync(CACHE, { recursive: true });
    fs.copyFileSync(path.join(tmp, made), out);
    return out;
  } catch (e) { warn(`${rel(file)} could not be converted (${e.message}). It will be a download only.`); return null; }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

let pdfjs;
async function pdfInfo(file) {
  const data = fs.readFileSync(file);
  const cached = path.join(CACHE, crypto.createHash('sha256').update(data).digest('hex') + '.json');
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, 'utf8'));
  pdfjs ??= await import('pdfjs-dist/legacy/build/pdf.mjs');
  const base = path.join(ROOT, 'node_modules/pdfjs-dist/');
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/' });
    const doc = await task.promise;
    const text = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      text.push(c.items.map((t) => t.str + (t.hasEOL ? '\n' : '')).join('').trim());
    }
    const info = { pages: doc.numPages, text };
    await task.destroy();
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(cached, JSON.stringify(info));
    return info;
  } catch (e) { warn(`${rel(file)}: the text could not be read, so search will not cover it (${e.message}).`); return { pages: null, text: [] }; }
}

function notebook(file) {
  let nb; try { nb = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { stop(`${rel(file)} is not a valid notebook.`); }
  const join = (x) => (Array.isArray(x) ? x.join('') : x ?? '');
  return (nb.cells ?? []).map((c) => {
    if (c.cell_type === 'markdown') return `<div class="nb-text prose">${markdown(join(c.source))}</div>`;
    if (c.cell_type !== 'code') return '';
    const outs = (c.outputs ?? []).map((o) => {
      if (o.output_type === 'stream') return `<pre class="nb-out">${esc(join(o.text))}</pre>`;
      if (o.output_type === 'error') return `<pre class="nb-out">${esc(o.ename)}: ${esc(o.evalue)}</pre>`;
      for (const t of ['image/png', 'image/jpeg']) if (o.data?.[t]) return `<img class="nb-img" alt="Chart or picture produced by the code above" src="data:${t};base64,${join(o.data[t]).replace(/\s/g, '')}">`;
      return o.data?.['text/plain'] ? `<pre class="nb-out">${esc(join(o.data['text/plain']))}</pre>` : '';
    }).join('');
    return `<div class="nb-code"><pre tabindex="0"><code>${esc(join(c.source))}</code></pre>${outs}</div>`;
  }).join('\n');
}

function quiz(file) {
  const d = readYaml(file);
  if (!Array.isArray(d.questions) || !d.questions.length) stop(`${rel(file)} needs a "questions:" list.`);
  return d.questions.map((q, i) => {
    const options = (q.options ?? []).map(String);
    const answer = options.indexOf(String(q.answer));
    if (!q.question || options.length < 2) stop(`${rel(file)}, question ${i + 1}: add a question and at least two options.`);
    if (answer < 0) stop(`${rel(file)}, question ${i + 1}: "answer" must be copied exactly from one of the options.`);
    return { question: String(q.question), options, answer, why: q.why ? String(q.why) : '' };
  });
}
function cards(file) {
  const d = readYaml(file);
  if (!Array.isArray(d.cards) || !d.cards.length) stop(`${rel(file)} needs a "cards:" list.`);
  return d.cards.map((c, i) => { if (c?.front == null || c?.back == null) stop(`${rel(file)}, card ${i + 1}: add "front" and "back".`); return { front: String(c.front), back: String(c.back) }; });
}
function embed(u) {
  const y = String(u).match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  if (y) return `https://www.youtube-nocookie.com/embed/${y[1]}`;
  const v = String(u).match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return v ? `https://player.vimeo.com/video/${v[1]}` : null;
}

// When each file first arrived in the repository, from git history. Needs a full clone (fetch-depth: 0).
let firstSeen;
function addedOn(file) {
  if (!firstSeen) {
    firstSeen = new Map();
    try {
      const log = execFileSync('git', ['log', '--diff-filter=A', '--format=@%cI', '--name-only', '--', '.'], { cwd: SRC, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      let day = null;
      for (const line of log.split('\n')) { if (line.startsWith('@')) day = line.slice(1, 11); else if (line.trim()) firstSeen.set(line.trim(), day); } // newest first, so the last write is the first add
    } catch { warn('Git history could not be read, so "Fresh off the press" uses file dates.'); }
  }
  const key = path.relative(SRC, file).split(path.sep).join('/');
  return firstSeen.get(key) ?? fs.statSync(file).mtime.toISOString().slice(0, 10);
}

async function lesson(files, dirName, topicSlug, taken) {
  const single = !dirName;
  const base = dirName ?? clean(path.parse(files[0]).name);
  const id = unique(taken, slug(dirName ? unnumber(base) : base));
  const outDir = path.join(OUT, topicSlug, id);
  const names = new Set(), links = {}, parts = [], partIds = new Set();
  const publish = (from, as) => {
    if (fs.statSync(from).size > LIMIT) return null;
    const ext = path.extname(as).toLowerCase();
    const name = unique(names, slug(path.basename(as, path.extname(as))) + ext.replace('.', '-')).replace(new RegExp(`${ext.replace('.', '-')}(-\\d+)?$`), '$1' + ext);
    fs.mkdirSync(outDir, { recursive: true });
    fs.copyFileSync(from, path.join(outDir, name));
    return BASE + `/files/${topicSlug}/${id}/${name}`.split('/').map(encodeURIComponent).join('/');
  };
  let meta = {}, body = '', coverPdf = null;
  const intro = files.find((f) => single ? /\.md$/i.test(f) : path.basename(f).toLowerCase() === 'lesson.md');
  if (intro) {
    const raw = fs.readFileSync(intro, 'utf8').replace(/^\uFEFF/, '');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (m) { try { meta = YAML.parse(m[1]) ?? {}; } catch (e) { stop(`${rel(intro)} has a formatting mistake at the top: ${e.message}`); } }
    body = m ? raw.slice(m[0].length) : raw;
  }
  const add = (p) => parts.push({ ...p, label: LABELS[p.kind], id: unique(partIds, slug(p.title)) });
  const practice = [], notes = [];
  for (const f of (single ? files : files.sort((a, b) => sort(path.basename(a), path.basename(b)))).filter((f) => f !== intro)) {
    const name = path.basename(f), ext = path.extname(name).slice(1).toLowerCase(), stem = path.parse(name).name;
    const title = !single ? nice(stem) : /\.(pptx?|odp)$/i.test(name) ? 'Slides' : /learning[\s_-]+guide$/i.test(stem) ? 'Learning guide' : titles[name] ?? heading(stem);
    if (/^\d*[\s._-]*quiz.*\.ya?ml$/i.test(name)) { practice.push({ kind: 'quiz', title, questions: quiz(f) }); continue; }
    if (/^\d*[\s._-]*flashcards.*\.ya?ml$/i.test(name)) { practice.push({ kind: 'flashcards', title, cards: cards(f) }); continue; }
    const kind = KINDS[ext] ?? 'download';
    if (kind === 'notes') { const p = { kind, title, file: f }; notes.push(p); parts.push(p); continue; }
    const url = publish(f, name);
    if (url) links[name] = url;
    const part = { kind, title, download: url, ext: ext.toUpperCase() };
    if (!url) { part.tooBig = true; warn(`${rel(f)} is larger than 25 MB, so it cannot be opened on the site. Compress it, or link to it from lesson.md.`); }
    if (kind === 'pdf' && url) { part.pdf = url; coverPdf ??= f; Object.assign(part, await pdfInfo(f)); }
    if (kind === 'slides' || kind === 'document') {
      const pdf = toPdf(f);
      if (pdf) { coverPdf ??= pdf; part.pdf = publish(pdf, `${stem}-${ext}.pdf`); if (part.pdf) Object.assign(part, await pdfInfo(pdf)); }
    }
    if (kind === 'notebook') part.html = notebook(f);
    if (['image', 'audio', 'video', 'interactive'].includes(kind)) part.url = url;
    if (part.tooBig && !part.pdf && kind !== 'notebook') part.kind = 'download';
    add(part);
  }
  for (const p of notes) { p.html = markdown(fs.readFileSync(p.file, 'utf8'), links); delete p.file; p.label = LABELS.notes; p.id = unique(partIds, slug(p.title)); }
  for (const v of [].concat(meta.video ?? [])) {
    const url = embed(v?.url ?? v);
    if (!url) stop(`${rel(intro)}: "${v?.url ?? v}" is not a YouTube or Vimeo address.`);
    add({ kind: 'video', title: v?.title ?? 'Video', embed: url });
    parts.unshift(parts.pop());
  }
  practice.forEach(add);
  return {
    id, title: String(meta.title ?? titles[path.basename(files[0])] ?? (single ? plain(base) : nice(base))), description: String(meta.description ?? ''), level: String(meta.level ?? ''), minutes: meta.minutes ?? null, pages: parts.reduce((n, p) => n + (p.pages ?? 0), 0),
    intro: body.trim() ? markdown(body, links) : '', links: (meta.links ?? []).map((l) => ({ title: String(l.title ?? l.url ?? l), url: String(l.url ?? l) })),
    kinds: [...new Set([...(body.trim() ? [LABELS.notes] : []), ...parts.map((p) => p.label)])], parts,
    added: files.map(addedOn).filter(Boolean).sort().pop() ?? null, _cover: coverPdf,
  };
}

fs.rmSync(OUT, { recursive: true, force: true });
const site = readYaml(path.join(ROOT, 'site.yml'));
const titles = site.titles ?? {};
console.log('Reading the topic folders');
const topics = [], topicSlugs = new Set();
for (const d of fs.readdirSync(SRC, { withFileTypes: true }).sort((a, b) => sort(a.name, b.name))) {
  if (!d.isDirectory() || !/^\d\d[\s._-]/.test(d.name)) continue;
  const dir = path.join(SRC, d.name);
  const metaFile = ['topic.yml', 'topic.yaml'].map((n) => path.join(dir, n)).find(fs.existsSync);
  const meta = { ...site.topics?.[d.name], ...(metaFile ? readYaml(metaFile) : {}) };
  if (meta.color && !COLORS.includes(meta.color)) stop(`${d.name}: color must be one of ${COLORS.join(', ')}.`);
  const s = unique(topicSlugs, slug(unnumber(d.name))), taken = new Set(), lessons = [];
  const groups = new Map(); // a guide and its deck with the same title become one lesson
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => sort(a.name, b.name))) {
    if (skip(e.name) || /^topic\.ya?ml$/.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const inside = fs.readdirSync(p, { withFileTypes: true }).filter((x) => !skip(x.name));
      inside.filter((x) => x.isDirectory()).forEach((x) => warn(`${rel(path.join(p, x.name))}: folders inside a lesson are not read. Move its files up one level.`));
      const files = inside.filter((x) => x.isFile()).map((x) => path.join(p, x.name));
      if (files.length) groups.set(p, { dir: e.name, files });
    } else {
      const k = slug(clean(path.parse(e.name).name));
      if (groups.has(k)) groups.get(k).files.push(p); else groups.set(k, { files: [p] });
    }
  }
  for (const g of groups.values()) {
    if (!g.dir) g.files.sort((a, b) => /\.pptx?$/i.test(a) - /\.pptx?$/i.test(b)); // guide first, slides second
    lessons.push(await lesson(g.files, g.dir ?? null, s, taken));
  }
  topics.push({ folder: d.name, slug: s, title: String(meta.title ?? nice(d.name)), description: String(meta.description ?? ''), color: meta.color ?? COLORS[topics.length % COLORS.length], icon: String(meta.icon ?? ''), order: meta.order ?? 999, lessons });
}
topics.sort((a, b) => a.order - b.order);
// Home page sections from site.yml. Topics that no section lists go in a last "More shelves" section.
const groups = [], placed = new Set();
for (const [i, g] of (site.groups ?? []).entries()) {
  if (g.color && !COLORS.includes(g.color)) stop(`site.yml, section ${i + 1}: color must be one of ${COLORS.join(', ')}.`);
  const list = (g.topics ?? []).map((f) => { const t = topics.find((x) => x.folder === f); if (!t) warn(`site.yml, section "${g.title}": there is no topic folder named ${f}.`); return t; }).filter(Boolean).filter((t) => !placed.has(t.slug));
  list.forEach((t) => placed.add(t.slug));
  if (list.length) groups.push({ title: String(g.title ?? `Section ${i + 1}`), description: String(g.description ?? ''), color: g.color ?? list[0].color, topics: list.map((t) => t.slug) });
}
const rest = topics.filter((t) => !placed.has(t.slug));
if (rest.length) groups.push({ title: groups.length ? 'More shelves' : 'Shelves', description: '', color: 'slate', topics: rest.map((t) => t.slug) });
// Fresh off the press: the newest lessons. A lesson is New for new_days days, unless it came before new_since.
const today = new Date().toISOString().slice(0, 10);
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const since = site.new_since ? String(site.new_since) : '0000';
const newDays = Number(site.new_days ?? 14);
const all = topics.flatMap((t) => t.lessons.map((l) => ({ t, l })));
all.sort((a, b) => (b.l.added ?? '').localeCompare(a.l.added ?? '') || sort(a.l.title, b.l.title));
const COVERS = path.join(ROOT, 'public/covers');
fs.rmSync(COVERS, { recursive: true, force: true });
let poppler = null;
const cover = (l, slugT) => {
  if (!l._cover) return '';
  poppler ??= (() => { try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
  if (!poppler) return '';
  fs.mkdirSync(COVERS, { recursive: true });
  const out = path.join(COVERS, `${slugT}-${l.id}`);
  try { execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-jpeg', '-jpegopt', 'quality=80', '-scale-to', '480', '-singlefile', l._cover, out], { stdio: 'ignore', timeout: 60000 }); return `${BASE}/covers/${slugT}-${l.id}.jpg`; }
  catch { return ''; }
};
const isNew = (l) => !!l.added && l.added >= since && l.added >= ago(newDays);
const fresh = all.slice(0, Number(site.fresh_count ?? 6)).map(({ t, l }) => ({ topic: t.slug, topicTitle: t.title, color: t.color, icon: t.icon, id: l.id, title: l.title, added: l.added, pages: l.pages, kinds: l.kinds, isNew: isNew(l), cover: cover(l, t.slug) }));
const recent = all.filter(({ l }) => isNew(l)).map(({ t, l }) => ({ topic: t.slug, topicTitle: t.title, color: t.color, icon: t.icon, id: l.id, title: l.title, added: l.added, pages: l.pages, kinds: l.kinds }));
const newThisWeek = all.filter(({ l }) => isNew(l) && l.added >= ago(7)).length;
for (const t of topics) for (const l of t.lessons) delete l._cover;
fs.mkdirSync(path.join(ROOT, 'src/generated'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'src/generated/library.json'), JSON.stringify({ site: { title: site.title, tagline: site.tagline, intro: site.intro ?? '', repo: site.repo ?? '', photo: site.photo ?? '', photoAlt: site.photo_alt ?? '', photoCaption: site.photo_caption ?? '', newDays }, topics, groups, fresh, recent, newThisWeek, built: today }));
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const from = path.join(ROOT, 'node_modules/pdfjs-dist', d);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(ROOT, 'public/pdfjs', d), { recursive: true });
}
console.log(`  ${topics.length} topics, ${topics.reduce((n, t) => n + t.lessons.length, 0)} lessons${warnings.length ? `, ${warnings.length} warnings` : ''}`);
