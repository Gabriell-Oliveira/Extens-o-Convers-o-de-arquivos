// Grade de miniaturas de páginas. Só renderiza as que aparecem na tela (IntersectionObserver),
// então um PDF de 500 páginas abre instantaneamente e gasta pouca memória.
import { h } from './ui.js';
import { renderPage } from './pdfjs.js';

/**
 * @param {any} pdf documento do pdf.js
 * @param {(i:number) => HTMLElement[]} extras elementos extras abaixo de cada miniatura
 */
export function thumbGrid(pdf, extras = () => []) {
  const grid = h('div', { class: 'page-grid' });
  const cells = [];
  const queue = [];
  let rendering = false;

  async function pump() {
    if (rendering) return;
    rendering = true;
    while (queue.length) {
      const i = queue.shift();
      try {
        const page = await pdf.getPage(i + 1);
        const vp = page.getViewport({ scale: 1 });
        const { canvas } = await renderPage(page, 150 / Math.max(vp.width, vp.height) * 1.5);
        page.cleanup();
        cells[i].frame.replaceChildren(canvas);
      } catch {
        cells[i].frame.replaceChildren(h('span', { class: 'ph' }, 'Erro ao exibir'));
      }
    }
    rendering = false;
  }

  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      queue.push(+e.target.dataset.i);
    }
    pump();
  }, { rootMargin: '300px' });

  for (let i = 0; i < pdf.numPages; i++) {
    const frame = h('div', { class: 'frame' }, h('span', { class: 'ph' }, `Página ${i + 1}`));
    const cell = h('div', { class: 'page-thumb', 'data-i': i }, frame, ...extras(i));
    cells.push({ cell, frame });
    grid.append(cell);
    io.observe(cell);
  }
  return { el: grid, cells, destroy: () => io.disconnect() };
}
