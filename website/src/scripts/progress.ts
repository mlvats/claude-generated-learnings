// Progress is kept in this browser only.
const KEY = 'learning-library';
type P = { done: Record<string, number>; last?: { url: string; title: string }; quiz: Record<string, string> };
export function load(): P { try { return { done: {}, quiz: {}, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { done: {}, quiz: {} }; } }
export function save(p: P) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} }
export function paint() {
  const p = load();
  document.querySelectorAll<HTMLElement>('[data-lesson]').forEach((el) => {
    const d = !!p.done[el.dataset.lesson!];
    el.classList.toggle('done', d);
    const s = el.querySelector<HTMLElement>('.state'); if (s) s.hidden = !d;
  });
}
