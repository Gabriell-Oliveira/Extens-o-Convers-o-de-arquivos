// Seletor de UM PDF: mostra a área de soltar; depois de escolher, mostra nome, tamanho e páginas.
import { h, dropzone, isPdf, formatBytes, showError, progress } from './ui.js';
import { openPdf, closePdf } from './pdfjs.js';

/**
 * @param {HTMLElement} root
 * @param {(ctx:{file:File, bytes:ArrayBuffer, pdf:any, pageCount:number}) => void} onLoad
 * @param {() => void} [onReset]
 */
export function pdfPicker(root, onLoad, onReset) {
  const wrap = h('div');
  let current = null;

  function showZone() {
    closePdf(current?.pdf);
    current = null;
    try { onReset?.(); } catch (e) { console.error(e); } // a área de soltar SEMPRE volta
    document.querySelector('.result')?.remove();          // resultado anterior não vale mais
    wrap.replaceChildren(dropzone({ accept: 'application/pdf,.pdf', filter: isPdf, hint: 'Arquivo PDF', onFiles: ([f]) => load(f) }));
  }

  async function load(file) {
    progress.open('Abrindo PDF');
    try {
      const bytes = await file.arrayBuffer();
      const pdf = await openPdf(bytes);
      current = { file, bytes, pdf, pageCount: pdf.numPages };
      wrap.replaceChildren(h('div', { class: 'file-item' },
        h('span', {}, '📕'),
        h('span', { class: 'name', title: file.name }, file.name),
        h('span', { class: 'size' }, `${pdf.numPages} página${pdf.numPages > 1 ? 's' : ''} · ${formatBytes(file.size)}`),
        h('button', { class: 'btn btn-ghost btn-small', onclick: showZone }, 'Trocar arquivo'),
      ));
      progress.close();
      onLoad(current);
    } catch (e) {
      progress.close();
      showError(e);
      showZone();
    }
  }

  showZone();
  root.append(wrap);
  return { get current() { return current; } };
}
