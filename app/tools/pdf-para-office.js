import { h, field, radioGroup, baseName, resultPanel, progress, yieldToUI } from '../js/ui.js';
import { runJob } from '../js/job.js';
import { pdfPicker } from '../js/pdf-pick.js';
import { extractPage, bodySize, pagesToDocxBlocks, pageToRows } from '../js/pdf-layout.js';
import { makeDocx, makeXlsx } from '../js/ooxml.js';
import { nativeSupported, ping, convertWithHelper, versionAtLeast } from '../js/native.js';

const HELPER_MIN = '1.1.0';

export function render(root) {
  const mode = radioGroup('mode', [
    ['word', 'Word editável'],
    ['word-visual', 'Word visual (LibreOffice)'],
    ['excel', 'Excel'],
  ], 'word');
  const sheets = radioGroup('sheets', [['per-page', 'Uma aba por página'], ['single', 'Tudo em uma aba']], 'per-page');
  const sheetsField = field('Abas da planilha', sheets.el);

  const info = {
    word: 'Texto corrido e editável, com títulos, negrito e tabelas simples. Imagens, cores e colunas do layout original não são mantidas.',
    'word-visual': 'Mantém a aparência (posição do texto e imagens), mas cada bloco vira uma caixa de texto, o que é ruim para editar. Requer o auxiliar da Fase 2.',
    excel: 'Cada linha do PDF vira uma linha da planilha e as colunas alinhadas viram colunas. Valores como "1.234,56" e "R$ 45,00" viram números.',
  };
  const infoEl = h('p', { class: 'muted small', style: 'margin:10px 0 0' });
  const helperStatus = h('p', { class: 'small', style: 'margin:8px 0 0', hidden: true });
  const warn = h('p', { class: 'notice', style: 'margin-top:12px' },
    '⚠️ O resultado é aproximado: o PDF não guarda parágrafos nem tabelas, só a posição de cada texto. ',
    'PDFs escaneados (foto do papel) não têm texto e não podem ser convertidos sem OCR.');

  let helperOk = false;
  async function checkHelper() {
    helperOk = false;
    btn.disabled = true;
    helperStatus.hidden = false;
    helperStatus.textContent = '⏳ Verificando o auxiliar…';
    if (!nativeSupported()) { helperStatus.textContent = '❌ Abra esta página pela extensão para usar o modo visual.'; return; }
    try {
      const r = await ping();
      if (!versionAtLeast(r.version, HELPER_MIN)) {
        helperStatus.textContent = `❌ O auxiliar instalado (versão ${r.version}) é antigo. Rode native-host\\instalar.bat de novo.`;
      } else if (!r.soffice) {
        helperStatus.textContent = '❌ LibreOffice não encontrado. Veja a ferramenta "Word/Excel/PowerPoint para PDF" para instruções.';
      } else {
        helperOk = true;
        helperStatus.textContent = '✅ Auxiliar e LibreOffice prontos.';
      }
    } catch (e) {
      helperStatus.textContent = `❌ ${e.message}`;
    }
    if (mode.value === 'word-visual') btn.disabled = !helperOk; // o usuário pode ter trocado de modo durante a verificação
  }

  function sync(v) {
    infoEl.textContent = info[v];
    sheetsField.hidden = v !== 'excel';
    btn.textContent = v === 'excel' ? 'Converter para Excel' : 'Converter para Word';
    if (v === 'word-visual') checkHelper();
    else { helperStatus.hidden = true; btn.disabled = false; }
  }

  const btn = h('button', { class: 'btn btn-big', onclick: run }, 'Converter para Word');
  mode.onChange(sync);
  const opts = h('div', { class: 'panel', hidden: true, style: 'margin-top:16px' },
    h('div', { class: 'options' }, field('Converter para', mode.el), sheetsField),
    infoEl, helperStatus, warn,
    h('div', { class: 'actions' }, btn));
  sync('word');

  const picker = pdfPicker(root, () => { opts.hidden = false; }, () => { opts.hidden = true; });
  root.append(opts);

  /* ---------- conversão no navegador (Word editável e Excel) ---------- */
  async function extractAll(pdf, pageCount) {
    const pages = [];
    for (let i = 1; i <= pageCount; i++) {
      progress.check();
      progress.set(i - 1, pageCount, `Lendo o texto da página ${i} de ${pageCount}`);
      const page = await pdf.getPage(i);
      pages.push(await extractPage(page));
      page.cleanup();
      await yieldToUI();
    }
    if (!pages.some((p) => p.chars > 0)) {
      throw new Error('Este PDF não tem texto selecionável: é uma imagem ou digitalização. Para convertê-lo seria preciso OCR, que esta versão não faz.');
    }
    return pages;
  }

  let current = null;
  function run() {
    const { file, pdf, pageCount } = picker.current;
    const name = baseName(file.name);
    const m = mode.value;

    if (m === 'word-visual') {
      runJob('Convertendo para Word (LibreOffice)', async () => {
        current = convertWithHelper(file, { target: 'docx' }, {
          onUpload: (x) => progress.set(0.15 * x, 1, `Enviando o PDF… ${Math.round(x * 100)}%`),
          onConverting: () => progress.indeterminate('LibreOffice convertendo… (PDFs grandes podem levar alguns minutos)'),
          onDownload: (x) => progress.set(0.85 + 0.15 * x, 1, `Recebendo o documento… ${Math.round(x * 100)}%`),
        });
        try {
          const blob = await current.promise;
          resultPanel(root, { blob, filename: `${name}.docx` });
        } finally { current = null; }
      }, { onCancel: () => current?.cancel() });
      return;
    }

    runJob(m === 'excel' ? 'Convertendo para Excel' : 'Convertendo para Word', async () => {
      const pages = await extractAll(pdf, pageCount);
      progress.indeterminate('Montando o arquivo…');
      await yieldToUI();
      let blob, filename;
      if (m === 'excel') {
        const list = sheets.value === 'single'
          ? [{
            name,
            rows: pages.flatMap((p, i) => [
              ...(i ? [[], [{ text: `Página ${i + 1}`, bold: true }]] : []),
              ...pageToRows(p)]),
          }]
          : pages.map((p, i) => ({ name: `Página ${i + 1}`, rows: pageToRows(p) }));
        blob = await makeXlsx(list);
        filename = `${name}.xlsx`;
      } else {
        const blocks = pagesToDocxBlocks(pages, bodySize(pages));
        blob = await makeDocx(blocks, { width: pages[0].width, height: pages[0].height });
        filename = `${name}.docx`;
      }
      const empty = pages.filter((p) => !p.chars).length;
      resultPanel(root, {
        blob, filename,
        extra: empty ? `${empty} página(s) sem texto (imagem) foram marcadas no arquivo.` : '',
      });
    });
  }
}
