import { h, dropzone, fileList, baseName, resultPanel, progress, toast } from '../js/ui.js';
import { runJob } from '../js/job.js';
import { bundle } from '../js/zip.js';
import { nativeSupported, ping, convertToPdf } from '../js/native.js';

const EXTS = ['doc', 'docx', 'odt', 'rtf', 'txt', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp'];
const ext = (f) => (f.name.split('.').pop() || '').toLowerCase();
const isOffice = (f) => EXTS.includes(ext(f));
const SOURCE = { portable: 'LibreOffice Portable (dentro da pasta)', instalado: 'LibreOffice instalado', personalizado: 'caminho personalizado' };

export function render(root) {
  /* ---------- painel de status ---------- */
  const status = h('div', { class: 'panel status' });
  let ready = false;

  function row(ok, title, detail) {
    return h('div', { class: 'status-row' },
      h('span', { class: 'status-ico' }, ok === null ? '⏳' : ok ? '✅' : '❌'),
      h('div', {}, h('b', {}, title), detail ? h('div', { class: 'muted small' }, detail) : null));
  }

  async function check() {
    ready = false;
    updateButton();
    status.replaceChildren(row(null, 'Verificando o auxiliar…'));
    if (!nativeSupported()) {
      status.replaceChildren(row(false, 'Abra esta página pela extensão',
        'A conversão de Office só funciona com a extensão instalada (clique no ícone do Conversor na barra do Chrome).'));
      return;
    }
    const again = h('button', { class: 'btn btn-ghost btn-small', onclick: check }, 'Verificar novamente');
    try {
      const r = await ping();
      ready = !!r.soffice;
      status.replaceChildren(
        row(true, `Auxiliar instalado (versão ${r.version})`),
        r.soffice
          ? row(true, `${SOURCE[r.source] || 'LibreOffice'} encontrado`, r.soffice)
          : row(false, 'LibreOffice não encontrado',
            'Instale pelo site oficial (libreoffice.org) OU extraia o LibreOffice Portable em native-host\\libreoffice. Depois clique em "Verificar novamente".'),
        h('div', { class: 'actions', style: 'margin-top:4px' }, again));
    } catch (e) {
      status.replaceChildren(
        row(false, 'Auxiliar não disponível', e.message),
        h('ol', { class: 'muted small', style: 'margin:6px 0 0 34px;padding:0' },
          h('li', {}, 'Abra a pasta da extensão no Explorador de Arquivos.'),
          h('li', {}, 'Entre em native-host e dê dois cliques em instalar.bat.'),
          h('li', {}, 'Feche e abra o Chrome (só na primeira vez) e clique em "Verificar novamente".')),
        h('div', { class: 'actions', style: 'margin-top:4px' }, again));
    }
    updateButton();
  }

  /* ---------- arquivos e opções ---------- */
  const list = fileList({ onChange: updateButton });
  const onePage = h('input', { type: 'checkbox' });
  const btn = h('button', { class: 'btn btn-big', disabled: true, onclick: run }, 'Converter para PDF');
  function updateButton() { btn.disabled = !ready || !list.files.length; }

  root.append(
    status,
    dropzone({
      accept: EXTS.map((e) => '.' + e).join(','), multiple: true, filter: isOffice,
      hint: 'Word (doc, docx, odt, rtf, txt) · Excel (xls, xlsx, ods, csv) · PowerPoint (ppt, pptx, odp)',
      onFiles: (f) => list.add(f),
    }),
    list.el,
    h('div', { class: 'panel', style: 'margin-top:16px' },
      h('label', { class: 'field', style: 'flex-direction:row;align-items:center;gap:8px' }, onePage,
        h('span', {}, 'Planilhas: cada aba em uma única página'),
      ),
      h('p', { class: 'muted small', style: 'margin:6px 0 0' },
        'Sem esta opção, planilhas largas são divididas em várias páginas (padrão do LibreOffice). Requer LibreOffice 7.4 ou mais novo.'),
      h('p', { class: 'muted small', style: 'margin:6px 0 0' },
        'A primeira conversão demora alguns segundos a mais: o LibreOffice está sendo iniciado.'),
      h('div', { class: 'actions' }, btn)),
  );
  check();

  /* ---------- conversão (um arquivo por vez) ---------- */
  let current = null;
  function run() {
    runJob('Convertendo para PDF', async () => {
      const files = list.files;
      const n = files.length;
      const entries = [];
      const errors = [];
      const used = new Set();
      for (let i = 0; i < n; i++) {
        progress.check();
        const f = files[i];
        const tag = n > 1 ? `Arquivo ${i + 1} de ${n} · ` : '';
        // fração global: envio 0–20%, conversão 20–85%, retorno 85–100% de cada arquivo
        const at = (frac) => progress.set(i + frac, n, '');
        progress.set(i, n, `${tag}Enviando ${f.name}…`);
        current = convertToPdf(f, { excelOnePage: onePage.checked }, {
          onUpload: (x) => { at(0.2 * x); progress.label(`${tag}Enviando ${f.name}… ${Math.round(x * 100)}%`); },
          onConverting: () => progress.indeterminate(`${tag}LibreOffice convertendo ${f.name}…`),
          onDownload: (x) => { at(0.85 + 0.15 * x); progress.label(`${tag}Recebendo o PDF… ${Math.round(x * 100)}%`); },
        });
        try {
          const blob = await current.promise;
          let name = `${baseName(f.name)}.pdf`;
          for (let k = 2; used.has(name); k++) name = `${baseName(f.name)} (${k}).pdf`;
          used.add(name);
          entries.push({ name, blob });
        } catch (e) {
          if (e.name === 'CancelledError') throw e;
          errors.push(`${f.name}: ${e.message}`);
          if (e.code === 'NOT_INSTALLED' || e.code === 'NO_SOFFICE' || e.code === 'HOST_CRASH') break; // não adianta tentar os outros
        } finally {
          current = null;
        }
      }
      if (errors.length) toast(`Não foi possível converter ${errors.length} arquivo(s):\n${errors.join('\n')}`, 'error', 12000);
      if (!entries.length) return;
      progress.set(n, n, 'Preparando o download…');
      resultPanel(root, await bundle(entries, 'documentos-pdf.zip'));
    }, { onCancel: () => current?.cancel() });
  }
}
