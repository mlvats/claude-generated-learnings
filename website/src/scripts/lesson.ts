import { load, save } from './progress';
const root = document.querySelector<HTMLElement>('#lesson')!;
const key = root.dataset.key!;
const $$ = <T extends Element = HTMLElement>(s: string, r: ParentNode = root) => [...r.querySelectorAll<T>(s)];

const p0 = load(); p0.last = { url: location.pathname, title: root.dataset.title! }; save(p0);
const buttons = $$<HTMLButtonElement>('.finish');
const paint = () => { const d = !!load().done[key]; buttons.forEach((b) => { b.textContent = d ? 'Finished (undo)' : 'Mark as finished'; b.classList.toggle('quiet', d); }); };
buttons.forEach((b) => b.addEventListener('click', () => { const p = load(); if (p.done[key]) delete p.done[key]; else { p.done[key] = Date.now(); if (p.last?.url === location.pathname) delete p.last; } save(p); paint(); }));
paint();

// PDFs and slides
const viewers = $$('.viewer');
if (viewers.length) {
  const seen = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { seen.unobserve(e.target); open(e.target as HTMLElement); } }), { rootMargin: '400px' });
  viewers.forEach((v) => seen.observe(v));
}
let engine: Promise<typeof import('pdfjs-dist')> | undefined;
const getEngine = () => (engine ??= (async () => {
  const [lib, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib as any;
})());
async function open(v: HTMLElement) {
  const box = v.querySelector<HTMLElement>('.pages')!;
  try {
    const lib = await getEngine();
    const doc = await lib.getDocument({ url: v.dataset.pdf!, cMapUrl: import.meta.env.BASE_URL + 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: import.meta.env.BASE_URL + 'pdfjs/standard_fonts/', wasmUrl: import.meta.env.BASE_URL + 'pdfjs/wasm/', iccUrl: import.meta.env.BASE_URL + 'pdfjs/iccs/' }).promise;
    const draw = async (n: number) => {
      const page = await doc.getPage(n), one = page.getViewport({ scale: 1 });
      const width = Math.min(box.clientWidth * Math.min(devicePixelRatio || 1, 2), 2000);
      const viewport = page.getViewport({ scale: width / one.width });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width; canvas.height = viewport.height;
      canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', `${v.dataset.name}, page ${n} of ${doc.numPages}`);
      await page.render({ canvas, viewport }).promise;
      return canvas;
    };
    if ('deck' in v.dataset) {
      let n = 1, turn = 0;
      const [back, fwd] = $$<HTMLButtonElement>('[data-go]', v), count = v.querySelector('.pager span')!;
      const go = async (to: number) => {
        n = Math.max(1, Math.min(doc.numPages, to)); const mine = ++turn;
        back.disabled = n === 1; fwd.disabled = n === doc.numPages; count.textContent = `Slide ${n} of ${doc.numPages}`;
        const c = await draw(n); if (mine === turn) box.replaceChildren(c);
      };
      back.onclick = () => go(n - 1); fwd.onclick = () => go(n + 1);
      box.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(n + 1); if (e.key === 'ArrowLeft') go(n - 1); });
      await go(1);
    } else {
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      const near = new IntersectionObserver((es) => es.forEach(async (e) => {
        const s = e.target as HTMLElement; s.dataset.near = e.isIntersecting ? '1' : '';
        // Pages far off screen are dropped so long PDFs stay light on phones.
        if (!e.isIntersecting) { s.style.aspectRatio = s.dataset.ratio!; s.replaceChildren(); return; }
        const c = await draw(+s.dataset.n!); if (!s.dataset.near) return;
        s.dataset.ratio = `${c.width}/${c.height}`; s.style.aspectRatio = s.dataset.ratio; s.replaceChildren(c);
      }), { root: box, rootMargin: '600px' });
      box.replaceChildren(...Array.from({ length: doc.numPages }, (_, i) => {
        const s = document.createElement('div'); s.className = 'sheet'; s.dataset.n = String(i + 1);
        s.dataset.ratio = `${first.width}/${first.height}`; s.style.aspectRatio = s.dataset.ratio; return s;
      }));
      $$('.sheet', box).forEach((s) => near.observe(s));
    }
  } catch (e) {
    console.error(e);
    box.innerHTML = '<p>This file couldn’t be shown here. Use “Open full screen” or the download link above.</p>';
    v.querySelector<HTMLElement>('.pager')?.setAttribute('hidden', '');
  }
}

// Interactive pages grow to fit their content
$$<HTMLIFrameElement>('.live').forEach((f) => {
  const fit = () => { try { const b = f.contentDocument!.body; if (!b || f.contentWindow!.location.href === 'about:blank') return; const size = () => { f.style.height = `${Math.max(200, Math.ceil(b.getBoundingClientRect().height + 2 * b.offsetTop + 8))}px`; }; new ResizeObserver(size).observe(b); size(); } catch {} };
  f.addEventListener('load', fit); if (f.contentDocument?.readyState === 'complete') fit();
});

// Quizzes
$$<HTMLFormElement>('.quiz').forEach((form) => {
  const id = form.dataset.id!, best = form.querySelector<HTMLElement>('.best')!, result = form.querySelector('.result')!;
  const [check, again] = $$<HTMLButtonElement>('button', form), sets = $$('fieldset', form);
  const showBest = () => { const s = load().quiz[id]; best.hidden = !s; best.textContent = s ? `Best score so far: ${s}` : ''; };
  showBest();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const open = sets.filter((s) => !s.querySelector(':checked'));
    if (open.length) { result.textContent = `Answer ${open.length === 1 ? 'the last question' : `the ${open.length} remaining questions`} first.`; open[0].querySelector('input')!.focus(); return; }
    let right = 0;
    sets.forEach((s) => {
      const picked = +s.querySelector<HTMLInputElement>(':checked')!.value, a = +s.dataset.answer!;
      if (picked === a) right++;
      $$('.opt', s).forEach((o, i) => { o.classList.toggle('right', i === a); o.classList.toggle('wrong', i === picked && i !== a); o.querySelector('input')!.disabled = true; });
      const why = s.querySelector<HTMLElement>('.why')!; why.dataset.why ??= why.textContent!;
      why.textContent = `${picked === a ? 'Correct.' : 'Not quite.'} ${why.dataset.why}`; why.hidden = false;
    });
    result.textContent = `You got ${right} of ${sets.length} right.`;
    const p = load(), old = parseInt(p.quiz[id] ?? '-1'); if (right > old) { p.quiz[id] = `${right} of ${sets.length}`; save(p); } showBest();
    check.hidden = true; again.hidden = false;
  });
  form.addEventListener('reset', () => { sets.forEach((s) => { $$('.opt', s).forEach((o) => { o.classList.remove('right', 'wrong'); o.querySelector('input')!.disabled = false; }); s.querySelector<HTMLElement>('.why')!.hidden = true; }); result.textContent = ''; check.hidden = false; again.hidden = true; });
});

// Flashcards
$$('.cards').forEach((box) => {
  const cards = JSON.parse(box.dataset.cards!), card = box.querySelector<HTMLElement>('.card')!, count = box.querySelector('.pager span')!;
  let i = 0, back = false;
  const show = () => { card.textContent = back ? cards[i].back : cards[i].front; card.classList.toggle('flip', back); count.textContent = `Card ${i + 1} of ${cards.length}`; };
  card.onclick = () => { back = !back; show(); };
  $$<HTMLElement>('[data-go]', box).forEach((b) => (b.onclick = () => { i = (i + +b.dataset.go! + cards.length) % cards.length; back = false; show(); }));
  show();
});
