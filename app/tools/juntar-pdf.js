import { h, dropzone, fileList, isPdf, resultPanel, progress } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob, onProgress } from '../js/job.js';

export function render(root) {
  const list = fileList({ onChange: (f) => { btn.disabled = f.length < 2; } });
  const btn = h('button', { class: 'btn btn-big', disabled: true, onclick: run }, 'Juntar PDFs');

  root.append(
    dropzone({ accept: 'application/pdf,.pdf', multiple: true, filter: isPdf, hint: 'Selecione 2 ou mais PDFs. Arraste os itens da lista para mudar a ordem.', onFiles: (f) => list.add(f) }),
    list.el,
    h('div', { class: 'actions' }, btn),
  );

  function run() {
    runJob('Juntando PDFs', async () => {
      const files = [];
      for (const f of list.files) {
        progress.check();
        progress.label(`Lendo ${f.name}`);
        files.push(await f.arrayBuffer());
      }
      const pdf = await runTask('merge', { files }, { transfer: files, onProgress });
      resultPanel(root, { blob: new Blob([pdf], { type: 'application/pdf' }), filename: 'pdf-unido.pdf' });
    });
  }
}
