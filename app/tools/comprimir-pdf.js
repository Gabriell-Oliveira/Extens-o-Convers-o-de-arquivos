import { h, field, radioGroup, baseName, resultPanel, progress, formatBytes, toast, yieldToUI } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob, onProgress } from '../js/job.js';
import { pdfPicker } from '../js/pdf-pick.js';
import { renderPage, canvasToBlob, freeCanvas } from '../js/pdfjs.js';

// nível -> [DPI, qualidade JPEG]
const LEVELS = { media: [150, 0.7], forte: [110, 0.55], extrema: [80, 0.4] };

export function render(root) {
  const mode = radioGroup('mode', [['basic', 'Básica (mantém o texto)'], ['max', 'Máxima (páginas viram imagem)']], 'basic');
  const level = radioGroup('level', [['media', 'Média'], ['forte', 'Forte'], ['extrema', 'Extrema']], 'forte');
  const levelField = field('Intensidade', level.el, 'Quanto mais forte, menor o arquivo e menor a nitidez.');
  const warn = h('p', { class: 'notice' },
    '⚠️ Na compressão máxima cada página é transformada em imagem: o texto deixa de ser selecionável/pesquisável e links são perdidos. Ideal para PDFs escaneados ou cheios de fotos.');
  const basicInfo = h('p', { class: 'muted', style: 'font-size:13.5px;margin:0' },
    'Reorganiza a estrutura interna e remove metadados. Ganho pequeno (0–15%), sem perda de qualidade.');
  const sync = (v) => { levelField.hidden = warn.hidden = v !== 'max'; basicInfo.hidden = v === 'max'; };
  mode.onChange(sync);
  sync('basic');

  const btn = h('button', { class: 'btn btn-big', onclick: run }, 'Comprimir PDF');
  const opts = h('div', { class: 'panel', hidden: true, style: 'margin-top:16px' },
    h('div', { class: 'options' }, field('Tipo de compressão', mode.el), levelField),
    h('div', { style: 'margin-top:12px' }, basicInfo, warn),
    h('div', { class: 'actions' }, btn));

  const picker = pdfPicker(root, () => { opts.hidden = false; }, () => { opts.hidden = true; });
  root.append(opts);

  function run() {
    const { file, bytes, pdf, pageCount } = picker.current;
    runJob('Comprimindo PDF', async () => {
      let out;
      if (mode.value === 'basic') {
        out = await runTask('compressBasic', { bytes: bytes.slice(0) }, { onProgress });
      } else {
        const [dpi, q] = LEVELS[level.value];
        const bid = await runTask('builderNew');
        const canvas = document.createElement('canvas');
        for (let i = 1; i <= pageCount; i++) {
          progress.check();
          progress.set(i - 1, pageCount, `Página ${i} de ${pageCount}`);
          const page = await pdf.getPage(i);
          const vp = page.getViewport({ scale: 1 }); // tamanho em pontos (já com a rotação da página)
          await renderPage(page, dpi / 72, canvas);
          const jpg = await (await canvasToBlob(canvas, 'image/jpeg', q)).arrayBuffer();
          page.cleanup();
          await runTask('builderAddJpeg', { bid, bytes: jpg, width: vp.width, height: vp.height }, { transfer: [jpg] });
          await yieldToUI();
        }
        freeCanvas(canvas);
        progress.set(pageCount, pageCount, 'Salvando o PDF…');
        out = await runTask('builderSave', { bid });
      }

      const before = file.size, after = out.byteLength;
      if (after >= before) {
        toast(`Não foi possível reduzir: o resultado ficou com ${formatBytes(after)} (original: ${formatBytes(before)}). ` +
          (mode.value === 'basic' ? 'Tente a compressão máxima.' : 'Este PDF já está bem otimizado.'), 'error', 8000);
        return;
      }
      const pct = Math.round((1 - after / before) * 100);
      resultPanel(root, {
        blob: new Blob([out], { type: 'application/pdf' }),
        filename: `${baseName(file.name)}-comprimido.pdf`,
        extra: `${formatBytes(before)} → ${formatBytes(after)} (−${pct}%)`,
      });
    });
  }
}
