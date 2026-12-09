import { h, baseName, resultPanel, toast } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob, onProgress } from '../js/job.js';
import { pdfPicker } from '../js/pdf-pick.js';
import { thumbGrid } from '../js/thumbs.js';

export function render(root) {
  const area = h('div', { style: 'margin-top:16px' });
  let grid = null;
  let rot = [];

  const picker = pdfPicker(root, ({ pdf, pageCount }) => {
    rot = new Array(pageCount).fill(0);
    grid?.destroy();
    grid = thumbGrid(pdf, (i) => [h('div', { class: 'row' },
      h('button', { class: 'icon-btn', title: 'Girar à esquerda', onclick: () => turn(i, -90) }, '⟲'),
      h('span', {}, `Pág. ${i + 1}`),
      h('button', { class: 'icon-btn', title: 'Girar à direita', onclick: () => turn(i, 90) }, '⟳'))]);
    area.replaceChildren(
      h('div', { class: 'panel actions', style: 'justify-content:space-between' },
        h('div', { class: 'radio-row' },
          h('button', { class: 'btn btn-ghost', onclick: () => all(-90) }, '⟲ Girar todas à esquerda'),
          h('button', { class: 'btn btn-ghost', onclick: () => all(90) }, '⟳ Girar todas à direita'),
          h('button', { class: 'btn btn-ghost', onclick: () => all(null) }, 'Desfazer')),
        h('button', { class: 'btn btn-big', onclick: run }, 'Aplicar e baixar')),
      grid.el);
  }, () => { grid?.destroy(); area.replaceChildren(); });
  root.append(area);

  function paint(i) {
    // gira a miniatura só visualmente (CSS); o PDF real é alterado ao aplicar
    // (em 90°/270° reduz um pouco para a página deitada caber no quadro)
    grid.cells[i].frame.style.transform = `rotate(${rot[i]}deg) scale(${rot[i] % 180 ? 0.72 : 1})`;
    grid.cells[i].frame.style.transition = 'transform .2s';
  }
  function turn(i, d) { rot[i] = (rot[i] + d) % 360; paint(i); }
  function all(d) { rot.forEach((_, i) => { rot[i] = d == null ? 0 : (rot[i] + d) % 360; paint(i); }); }

  function run() {
    if (rot.every((r) => r === 0)) { toast('Nenhuma página foi girada ainda.'); return; }
    const { file, bytes } = picker.current;
    runJob('Girando páginas', async () => {
      const pdf = await runTask('rotate', { bytes: bytes.slice(0), rotations: rot }, { onProgress });
      resultPanel(root, { blob: new Blob([pdf], { type: 'application/pdf' }), filename: `${baseName(file.name)}-girado.pdf` });
    });
  }
}
