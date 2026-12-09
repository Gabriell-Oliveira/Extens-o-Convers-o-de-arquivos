import { h, field, radioGroup, baseName, resultPanel, progress } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob, onProgress } from '../js/job.js';
import { pdfPicker } from '../js/pdf-pick.js';
import { parseRanges, describeGroup } from '../js/ranges.js';
import { bundle } from '../js/zip.js';

export function render(root) {
  const mode = radioGroup('mode', [
    ['each', 'Cada página em um arquivo'],
    ['ranges', 'Um arquivo por intervalo'],
    ['extract', 'Extrair páginas para um único PDF'],
  ], 'each');
  const ranges = h('input', { type: 'text', placeholder: 'ex.: 1-3, 4-6, 9' });
  const rangesField = field('Páginas / intervalos', ranges, 'Use vírgulas para separar. "8-" vai da página 8 até o fim.');
  rangesField.hidden = true;
  mode.onChange((v) => { rangesField.hidden = v === 'each'; });

  const btn = h('button', { class: 'btn btn-big', onclick: run }, 'Dividir PDF');
  const opts = h('div', { class: 'panel', hidden: true, style: 'margin-top:16px' },
    h('div', { class: 'options' }, field('Como dividir', mode.el), rangesField),
    h('div', { class: 'actions' }, btn));

  const picker = pdfPicker(root, () => { opts.hidden = false; }, () => { opts.hidden = true; });
  root.append(opts);

  function run() {
    const { file, bytes, pageCount } = picker.current;
    runJob('Dividindo PDF', async () => {
      let groups;
      if (mode.value === 'each') groups = [...Array(pageCount).keys()].map((i) => [i]);
      else {
        groups = parseRanges(ranges.value, pageCount);
        if (mode.value === 'extract') groups = [groups.flat()];
      }
      const name = baseName(file.name);
      const results = await runTask('split', { bytes: bytes.slice(0), groups }, { onProgress });
      progress.label('Preparando o download…');
      const entries = results.map((buf, i) => ({
        name: mode.value === 'extract' ? `${name}-extraido.pdf` : `${name}-paginas-${describeGroup(groups[i])}.pdf`,
        blob: new Blob([buf], { type: 'application/pdf' }),
      }));
      resultPanel(root, await bundle(entries, `${name}-dividido.zip`));
    });
  }
}
