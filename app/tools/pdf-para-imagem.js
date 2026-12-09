import { h, field, radioGroup, baseName, resultPanel, progress, yieldToUI } from '../js/ui.js';
import { runJob } from '../js/job.js';
import { pdfPicker } from '../js/pdf-pick.js';
import { renderPage, canvasToBlob, freeCanvas } from '../js/pdfjs.js';
import { parseRanges } from '../js/ranges.js';
import { bundle } from '../js/zip.js';

export function render(root) {
  const fmt = radioGroup('fmt', [['image/jpeg', 'JPG'], ['image/png', 'PNG']], 'image/jpeg');
  const dpi = radioGroup('dpi', [['72', 'Baixa (72 DPI)'], ['150', 'Média (150 DPI)'], ['300', 'Alta (300 DPI)']], '150');
  const pages = h('input', { type: 'text', placeholder: 'Todas (ou ex.: 1-3, 5)' });
  const btn = h('button', { class: 'btn btn-big', onclick: run }, 'Converter em imagens');
  const opts = h('div', { class: 'panel', hidden: true, style: 'margin-top:16px' },
    h('div', { class: 'options' },
      field('Formato', fmt.el),
      field('Resolução', dpi.el, '300 DPI gera arquivos grandes; ideal para impressão.'),
      field('Páginas', pages, 'Deixe vazio para converter todas.')),
    h('div', { class: 'actions' }, btn));

  const picker = pdfPicker(root, () => { opts.hidden = false; }, () => { opts.hidden = true; });
  root.append(opts);

  function run() {
    const { file, pdf, pageCount } = picker.current;
    runJob('Convertendo páginas em imagens', async () => {
      const list = pages.value.trim() ? parseRanges(pages.value, pageCount).flat() : [...Array(pageCount).keys()];
      const type = fmt.value;
      const ext = type === 'image/png' ? 'png' : 'jpg';
      const scale = +dpi.value / 72;
      const pad = String(pageCount).length;
      const entries = [];
      const canvas = document.createElement('canvas');
      for (let i = 0; i < list.length; i++) {
        progress.check();
        progress.set(i, list.length, `Página ${list[i] + 1} (${i + 1} de ${list.length})`);
        const page = await pdf.getPage(list[i] + 1);
        await renderPage(page, scale, canvas);
        const blob = await canvasToBlob(canvas, type, 0.9);
        page.cleanup();
        entries.push({ name: `${baseName(file.name)}-pagina-${String(list[i] + 1).padStart(pad, '0')}.${ext}`, blob });
        await yieldToUI(); // deixa a interface respirar entre páginas
      }
      freeCanvas(canvas);
      progress.set(list.length, list.length, 'Montando o ZIP…');
      const out = await bundle(entries, `${baseName(file.name)}-imagens.zip`);
      resultPanel(root, out);
    });
  }
}
