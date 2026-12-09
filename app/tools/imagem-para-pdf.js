import { h, dropzone, fileList, field, radioGroup, isImage, baseName, resultPanel, progress } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob } from '../js/job.js';

export function render(root) {
  const list = fileList({ thumbs: true, onChange: (f) => { btn.disabled = !f.length; } });
  const size = radioGroup('size', [['a4', 'A4 (orientação automática)'], ['a4p', 'A4 retrato'], ['a4l', 'A4 paisagem'], ['fit', 'Tamanho da imagem']], 'a4');
  const margin = radioGroup('margin', [['0', 'Sem margem'], ['20', 'Pequena'], ['40', 'Grande']], '20');
  const btn = h('button', { class: 'btn btn-big', disabled: true, onclick: run }, 'Gerar PDF');

  root.append(
    dropzone({ accept: 'image/*', multiple: true, hint: 'Cada imagem vira uma página, na ordem da lista', filter: isImage, onFiles: (f) => list.add(f) }),
    list.el,
    h('div', { class: 'panel', style: 'margin-top:16px' },
      h('div', { class: 'options' }, field('Tamanho da página', size.el), field('Margem', margin.el)),
      h('div', { class: 'actions' }, btn)),
  );

  function run() {
    runJob('Criando PDF', async () => {
      const files = list.files;
      const bid = await runTask('builderNew');
      // uma imagem por vez: memória baixa e progresso real
      for (let i = 0; i < files.length; i++) {
        progress.check();
        progress.set(i, files.length, `Imagem ${i + 1} de ${files.length}: ${files[i].name}`);
        const bytes = await files[i].arrayBuffer();
        await runTask('builderAddImage', {
          bid, bytes, type: files[i].type || 'image/jpeg', pageSize: size.value, margin: +margin.value,
        }, { transfer: [bytes] });
      }
      progress.set(files.length, files.length, 'Salvando o PDF…');
      const pdf = await runTask('builderSave', { bid });
      const name = files.length === 1 ? `${baseName(files[0].name)}.pdf` : 'imagens.pdf';
      resultPanel(root, { blob: new Blob([pdf], { type: 'application/pdf' }), filename: name });
    });
  }
}
