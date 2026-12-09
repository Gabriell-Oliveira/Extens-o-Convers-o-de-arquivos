// Web Worker: todo o processamento pesado (pdf-lib e conversão de imagens) roda aqui,
// fora da thread da página. Assim a interface continua respondendo com arquivos grandes.
/* global PDFLib */
importScripts('../../lib/pdf-lib/pdf-lib.min.js');
const { PDFDocument, degrees } = PDFLib;

const A4 = [595.28, 841.89]; // em pontos (1 pt = 1/72 polegada)

let currentId = 0;
const progress = (done, total, label = '') =>
  self.postMessage({ id: currentId, type: 'progress', done, total, label });

/* ---------------- utilidades ---------------- */

async function loadPdf(bytes) {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (e) {
    if (/encrypt/i.test(e.message)) {
      throw new Error('Este PDF é protegido por senha/criptografia. Remova a proteção antes de usar esta ferramenta.');
    }
    throw new Error('Não foi possível ler o PDF (arquivo corrompido ou inválido).');
  }
}

async function save(doc) {
  const out = await doc.save({ useObjectStreams: true });
  return out.buffer.byteLength === out.byteLength ? out.buffer : out.slice().buffer;
}

/** Lê a orientação EXIF de um JPEG (1 = normal). */
function jpegOrientation(bytes) {
  const v = new DataView(bytes);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1;
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off);
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) { // "Exif"
      const t = off + 10;
      const le = v.getUint16(t) === 0x4949;
      const ifd = t + v.getUint32(t + 4, le);
      const n = v.getUint16(ifd, le);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le);
      }
      return 1;
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    off += 2 + len;
  }
  return 1;
}

/*
  SEGURANÇA ("bomba de descompressão"): um PNG de poucos KB pode declarar 50.000 × 50.000 pixels;
  decodificá-lo exigiria ~10 GB de memória e derrubaria a aba. Lemos as dimensões no cabeçalho
  ANTES de decodificar e recusamos imagens acima do limite.
*/
const MAX_PIXELS = 80_000_000; // ~80 megapixels (ex.: 10.000 × 8.000)

function headerSize(buf) {
  const v = new DataView(buf);
  const n = v.byteLength;
  try {
    if (n > 24 && v.getUint32(0) === 0x89504e47) return [v.getUint32(16), v.getUint32(20)];               // PNG (IHDR)
    if (n > 10 && v.getUint32(0) === 0x47494638) return [v.getUint16(6, true), v.getUint16(8, true)];     // GIF
    if (n > 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {                      // WebP
      const kind = v.getUint32(12);
      if (kind === 0x56503858) return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(27, true) & 0xffffff)]; // VP8X
      if (kind === 0x5650384c) { const b = v.getUint32(21, true); return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)]; } // VP8L
      if (kind === 0x56503820) return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];   // VP8
    }
    if (n > 4 && v.getUint16(0) === 0xffd8) {                                                             // JPEG: procura o SOF
      let off = 2;
      while (off + 9 < n) {
        const marker = v.getUint16(off);
        if ((marker & 0xff00) !== 0xff00) break;
        if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
          return [v.getUint16(off + 7), v.getUint16(off + 5)];
        }
        off += 2 + v.getUint16(off + 2);
      }
    }
  } catch { /* cabeçalho truncado: o decodificador decide */ }
  return null;
}

function assertSize(w, h) {
  if (w * h > MAX_PIXELS) {
    throw new Error(`Imagem grande demais (${w} × ${h} pixels). O limite é de 80 megapixels.`);
  }
}

/** Decodifica qualquer imagem que o Chrome entende (já aplicando a rotação EXIF). */
async function decode(bytes, type) {
  const dims = headerSize(bytes);
  if (dims) assertSize(dims[0], dims[1]);
  let bmp;
  try {
    bmp = await createImageBitmap(new Blob([bytes], { type }));
  } catch {
    throw new Error('Imagem inválida ou formato não suportado pelo navegador.');
  }
  try { assertSize(bmp.width, bmp.height); } catch (e) { bmp.close(); throw e; } // formatos sem leitura de cabeçalho
  return bmp;
}

/** Desenha num OffscreenCanvas e exporta. JPEG recebe fundo branco (não tem transparência). */
async function encode(bitmap, outType, quality, w = bitmap.width, h = bitmap.height) {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (outType === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob = await canvas.convertToBlob({ type: outType, quality });
  return blob.arrayBuffer();
}

/* ---------------- operações ---------------- */

const ops = {
  async info({ bytes }) {
    const doc = await loadPdf(bytes);
    return { pageCount: doc.getPageCount() };
  },

  async convertImage({ bytes, type, outType, quality, maxSide }) {
    const bmp = await decode(bytes, type);
    let { width: w, height: h } = bmp;
    if (maxSide && Math.max(w, h) > maxSide) {
      const k = maxSide / Math.max(w, h);
      w = Math.round(w * k); h = Math.round(h * k);
    }
    const out = await encode(bmp, outType, quality, w, h);
    bmp.close();
    return { bytes: out, width: w, height: h };
  },

  async merge({ files }) {
    const out = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      progress(i, files.length, `Lendo arquivo ${i + 1} de ${files.length}`);
      const src = await loadPdf(files[i]);
      const pages = await out.copyPages(src, src.getPageIndices());
      pages.forEach((p) => out.addPage(p));
      files[i] = null; // libera memória
    }
    progress(files.length, files.length, 'Salvando o PDF final…');
    return save(out);
  },

  async split({ bytes, groups }) {
    const src = await loadPdf(bytes);
    const results = [];
    for (let i = 0; i < groups.length; i++) {
      progress(i, groups.length, `Gerando arquivo ${i + 1} de ${groups.length}`);
      const out = await PDFDocument.create();
      const pages = await out.copyPages(src, groups[i]);
      pages.forEach((p) => out.addPage(p));
      results.push(await save(out));
    }
    progress(groups.length, groups.length, 'Concluído');
    return results;
  },

  async rotate({ bytes, rotations }) {
    const doc = await loadPdf(bytes);
    const pages = doc.getPages();
    pages.forEach((p, i) => {
      const delta = rotations[i] || 0;
      if (delta) p.setRotation(degrees((((p.getRotation().angle + delta) % 360) + 360) % 360));
      if (i % 50 === 0) progress(i, pages.length, `Girando página ${i + 1}`);
    });
    progress(pages.length, pages.length, 'Salvando…');
    return save(doc);
  },

  async compressBasic({ bytes }) {
    progress(0, 2, 'Lendo o PDF…');
    const doc = await loadPdf(bytes);
    // remove metadados XMP e miniaturas embutidas; regrava com object streams
    doc.catalog.delete(PDFLib.PDFName.of('Metadata'));
    doc.getPages().forEach((p) => p.node.delete(PDFLib.PDFName.of('Thumb')));
    progress(1, 2, 'Otimizando a estrutura…');
    return save(doc);
  },

  /* --- "Construtor" de PDF: recebe uma imagem por vez, para não carregar tudo na memória.
         Usado por "Imagem para PDF" e pela compressão máxima. --- */
  _builders: new Map(),

  /** pageSize: 'fit' | 'a4' (automático) | 'a4p' | 'a4l'   margin: pontos */
  async builderAddImage({ bid, bytes, type, pageSize, margin }) {
    const doc = ops._builders.get(bid);
    if (!doc) throw new Error('Sessão de criação do PDF expirou. Tente novamente.');
    const dims = headerSize(bytes);
    if (dims) assertSize(dims[0], dims[1]); // PNG/JPEG entram direto no PDF, sem passar por decode()
    let img;
    if (/jpe?g/.test(type) && jpegOrientation(bytes) === 1) img = await doc.embedJpg(bytes); // sem recompressão
    else if (type === 'image/png') img = await doc.embedPng(bytes);                         // mantém transparência
    else {
      // WebP, GIF, BMP, AVIF ou JPEG girado pelo EXIF: converte para JPEG de alta qualidade
      const bmp = await decode(bytes, type);
      img = await doc.embedJpg(await encode(bmp, 'image/jpeg', 0.92));
      bmp.close();
    }
    const iw = img.width * 0.75, ih = img.height * 0.75; // px (96 dpi) -> pt
    let pw, ph;
    if (pageSize === 'fit') { pw = iw + margin * 2; ph = ih + margin * 2; }
    else if (pageSize === 'a4l' || (pageSize === 'a4' && iw > ih)) [ph, pw] = A4;
    else [pw, ph] = A4;
    const k = Math.min((pw - margin * 2) / iw, (ph - margin * 2) / ih);
    const w = iw * k, h = ih * k;
    doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    return true;
  },

  async builderNew() {
    const id = Math.random().toString(36).slice(2);
    ops._builders.set(id, await PDFDocument.create());
    return id;
  },
  async builderAddJpeg({ bid, bytes, width, height }) {
    const doc = ops._builders.get(bid);
    const img = await doc.embedJpg(bytes);
    const page = doc.addPage([width, height]);
    page.drawImage(img, { x: 0, y: 0, width, height });
    return true;
  },
  async builderSave({ bid }) {
    const doc = ops._builders.get(bid);
    ops._builders.delete(bid);
    return save(doc);
  },

  /**
   * Carimba assinaturas.
   * signatures: [ArrayBuffer PNG]   placements: [{sig, pageIndex, x, y, width, height, rotate}]
   */
  async sign({ bytes, signatures, placements }) {
    const doc = await loadPdf(bytes);
    const embedded = [];
    for (const s of signatures) embedded.push(await doc.embedPng(s));
    const pages = doc.getPages();
    placements.forEach((pl, i) => {
      progress(i, placements.length, `Aplicando assinatura ${i + 1}`);
      pages[pl.pageIndex].drawImage(embedded[pl.sig], {
        x: pl.x, y: pl.y, width: pl.width, height: pl.height, rotate: degrees(pl.rotate || 0),
      });
    });
    progress(placements.length, placements.length, 'Salvando…');
    return save(doc);
  },
};

/* ---------------- roteador de mensagens ---------------- */
self.onmessage = async ({ data: { id, op, payload } }) => {
  currentId = id;
  try {
    const fn = ops[op];
    if (typeof fn !== 'function' || op.startsWith('_')) throw new Error('Operação desconhecida: ' + op);
    const result = await fn(payload);
    // devolve ArrayBuffers por transferência (sem cópia)
    const transfer = [];
    const collect = (v) => {
      if (v instanceof ArrayBuffer) transfer.push(v);
      else if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === 'object') Object.values(v).forEach(collect);
    };
    collect(result);
    self.postMessage({ id, type: 'done', result }, transfer);
  } catch (e) {
    self.postMessage({ id, type: 'error', message: e?.message || String(e) });
  }
};
