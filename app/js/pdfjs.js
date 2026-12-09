// Carrega o pdf.js só quando alguma ferramenta precisa renderizar páginas (lazy load).
let lib = null;
const base = new URL('../../lib/pdfjs/', import.meta.url).href;

export async function loadPdfjs() {
  if (lib) return lib;
  lib = await import('../../lib/pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  return lib;
}

/** Abre um PDF para renderização. `bytes` é copiado (o pdf.js transfere o buffer para o worker dele). */
export async function openPdf(bytes) {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes).slice(),
    wasmUrl: base + 'wasm/',
    standardFontDataUrl: base + 'standard_fonts/',
    iccUrl: base + 'iccs/',
    useSystemFonts: true,
    enableXfa: false,
  });
  try {
    return await task.promise;
  } catch (e) {
    task.destroy().catch(() => {});
    if (e?.name === 'PasswordException') throw new Error('Este PDF é protegido por senha e não pode ser aberto.');
    throw new Error('Não foi possível ler o PDF (arquivo corrompido ou inválido).');
  }
}

/**
 * Libera a memória de um PDF aberto. No pdf.js 6 isso é feito pela "loadingTask"
 * (o documento não tem mais destroy() próprio). Nunca lança erro: limpar não pode travar a tela.
 */
export function closePdf(pdf) {
  try {
    const p = pdf?.loadingTask?.destroy?.() ?? pdf?.destroy?.();
    p?.catch?.(() => {});
  } catch { /* já liberado */ }
}

// Limite de pixels por canvas: evita estourar a memória em páginas enormes ou DPI alto.
const MAX_PIXELS = 24_000_000;

/**
 * Renderiza uma página num canvas.
 * @param {*} page PDFPageProxy
 * @param {number} scale 1 = 72 DPI
 */
export async function renderPage(page, scale, canvas = document.createElement('canvas')) {
  let viewport = page.getViewport({ scale });
  const px = viewport.width * viewport.height;
  if (px > MAX_PIXELS) viewport = page.getViewport({ scale: scale * Math.sqrt(MAX_PIXELS / px) });
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  // fundo branco (PDFs sem fundo ficariam transparentes/pretos no JPG)
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise;
  return { canvas, viewport };
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('Falha ao gerar a imagem (memória insuficiente?)'))), type, quality));
}

/** Libera a memória do canvas imediatamente. */
export function freeCanvas(canvas) {
  canvas.width = canvas.height = 0;
}
