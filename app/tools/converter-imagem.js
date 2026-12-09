import { h, dropzone, fileList, field, radioGroup, isImage, baseName, progress, resultPanel, formatBytes } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob } from '../js/job.js';
import { bundle } from '../js/zip.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function render(root) {
  const list = fileList({ thumbs: true, onChange: (f) => { btn.disabled = !f.length; } });

  const fmt = radioGroup('fmt', [['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']], 'image/webp');
  const quality = h('input', { type: 'range', min: 40, max: 100, value: 85 });
  const qLabel = h('small', {}, 'Qualidade: 85%');
  quality.addEventListener('input', () => { qLabel.textContent = `Qualidade: ${quality.value}%`; });
  const qField = field('Qualidade', quality); qField.append(qLabel);
  fmt.onChange((v) => { qField.style.visibility = v === 'image/png' ? 'hidden' : 'visible'; });

  const maxSide = h('select', {},
    h('option', { value: 0 }, 'Manter o tamanho original'),
    ...[3840, 2560, 1920, 1280, 800].map((n) => h('option', { value: n }, `Lado maior até ${n}px`)));

  const btn = h('button', { class: 'btn btn-big', disabled: true, onclick: convert }, 'Converter imagens');

  root.append(
    dropzone({ accept: 'image/*', multiple: true, hint: 'JPG, PNG, WebP (e também GIF, BMP, AVIF)', filter: isImage, onFiles: (f) => list.add(f) }),
    list.el,
    h('div', { class: 'panel', style: 'margin-top:16px' },
      h('div', { class: 'options' }, field('Converter para', fmt.el), qField, field('Redimensionar', maxSide)),
      h('div', { class: 'actions' }, btn)),
  );

  function convert() {
    runJob('Convertendo imagens', async () => {
      const files = list.files;
      const outType = fmt.value;
      const entries = [];
      const used = new Set();
      let before = 0;
      for (let i = 0; i < files.length; i++) {
        progress.check();
        progress.set(i, files.length, `Imagem ${i + 1} de ${files.length}: ${files[i].name}`);
        before += files[i].size;
        const bytes = await files[i].arrayBuffer();
        const r = await runTask('convertImage', {
          bytes, type: files[i].type, outType, quality: quality.value / 100, maxSide: +maxSide.value,
        }, { transfer: [bytes] });
        let name = `${baseName(files[i].name)}.${EXT[outType]}`;
        for (let n = 2; used.has(name); n++) name = `${baseName(files[i].name)} (${n}).${EXT[outType]}`;
        used.add(name);
        entries.push({ name, blob: new Blob([r.bytes], { type: outType }) });
      }
      progress.set(files.length, files.length, 'Preparando o download…');
      const out = await bundle(entries, 'imagens-convertidas.zip');
      const after = entries.reduce((s, e) => s + e.blob.size, 0);
      resultPanel(root, { ...out, extra: `Antes: ${formatBytes(before)} → depois: ${formatBytes(after)}` });
    });
  }
}
