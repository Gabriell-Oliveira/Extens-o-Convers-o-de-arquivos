import { h, field, baseName, resultPanel, toast, showError, isImage } from '../js/ui.js';
import { runTask } from '../js/worker-client.js';
import { runJob, onProgress } from '../js/job.js';
import { pdfPicker } from '../js/pdf-pick.js';
import { renderPage, canvasToBlob, freeCanvas } from '../js/pdfjs.js';

const FONTS = ['Segoe Script', 'Lucida Handwriting', 'Ink Free', 'Brush Script MT', 'Gabriola'];
const COLORS = [['#111827', 'Preto'], ['#1d4ed8', 'Azul'], ['#b91c1c', 'Vermelho']];

/* ---------- utilidades de imagem ---------- */

/** Recorta as bordas transparentes de um canvas. Retorna um novo canvas (ou null se vazio). */
function trim(src) {
  const ctx = src.getContext('2d', { willReadFrequently: true });
  const { width: w, height: hgt } = src;
  const d = ctx.getImageData(0, 0, w, hgt).data;
  let x0 = w, y0 = hgt, x1 = -1, y1 = -1;
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(hgt - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(src, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/* ---------- abas de criação da assinatura ---------- */

function drawTab(onChange) {
  const pad = h('canvas', { class: 'draw-pad' });
  let color = COLORS[0][0], width = 3, drawing = false, pts = [], dirty = false;
  const ctx = pad.getContext('2d');

  function resize() {
    const r = pad.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.max(2, devicePixelRatio); // alta resolução: a assinatura fica nítida no PDF
    pad.width = r.width * dpr; pad.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = ctx.lineJoin = 'round';
    dirty = false;
    onChange(null);
  }
  new ResizeObserver(resize).observe(pad);

  const pos = (e) => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  pad.addEventListener('pointerdown', (e) => { drawing = true; pad.setPointerCapture(e.pointerId); pts = [pos(e)]; });
  pad.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    pts.push(pos(e));
    if (pts.length < 3) return;
    // curva suave entre os pontos médios
    const [a, b, c] = pts.slice(-3);
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    ctx.quadraticCurveTo(b[0], b[1], (b[0] + c[0]) / 2, (b[1] + c[1]) / 2);
    ctx.stroke();
    dirty = true;
  });
  const end = () => {
    if (!drawing) return;
    drawing = false;
    if (pts.length < 3 && pts.length) { // um toque = ponto
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], width / 2, 0, 7); ctx.fill(); dirty = true;
    }
    onChange(dirty ? trim(pad) : null);
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);

  const colorSel = h('select', { onchange: (e) => { color = e.target.value; } }, COLORS.map(([v, l]) => h('option', { value: v }, l)));
  const widthSel = h('select', { onchange: (e) => { width = +e.target.value; } },
    h('option', { value: 2 }, 'Fina'), h('option', { value: 3, selected: true }, 'Média'), h('option', { value: 5 }, 'Grossa'));
  return h('div', {}, pad,
    h('div', { class: 'actions', style: 'justify-content:space-between;margin-top:8px' },
      h('div', { class: 'radio-row' }, colorSel, widthSel),
      h('button', { class: 'btn btn-ghost btn-small', onclick: resize }, 'Limpar')));
}

function typeTab(onChange) {
  const text = h('input', { type: 'text', placeholder: 'Digite seu nome', maxlength: 60 });
  const font = h('select', {}, FONTS.map((f) => h('option', { value: f, style: `font-family:'${f}'` }, f)));
  const color = h('select', {}, COLORS.map(([v, l]) => h('option', { value: v }, l)));
  function make() {
    const t = text.value.trim();
    if (!t) return onChange(null);
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const css = `120px '${font.value}', cursive`;
    ctx.font = css;
    c.width = Math.ceil(ctx.measureText(t).width + 80);
    c.height = 220;
    ctx.font = css; // redefinir após mudar o tamanho do canvas
    ctx.fillStyle = color.value;
    ctx.textBaseline = 'middle';
    ctx.fillText(t, 40, 110);
    onChange(trim(c));
  }
  [text, font, color].forEach((el) => el.addEventListener('input', make));
  return h('div', { class: 'options', style: 'grid-template-columns:1fr' },
    field('Nome', text), field('Estilo', font), field('Cor', color));
}

function imageTab(onChange) {
  let bmp = null;
  const removeBg = h('input', { type: 'checkbox', checked: true });
  const input = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
  async function make() {
    if (!bmp) return onChange(null);
    const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    if (removeBg.checked) {
      // torna transparente o fundo claro (papel branco fotografado/escaneado)
      const img = ctx.getImageData(0, 0, c.width, c.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum > 200) d[i + 3] = 0;
        else if (lum > 150) d[i + 3] = Math.min(d[i + 3], Math.round(((200 - lum) / 50) * 255));
      }
      ctx.putImageData(img, 0, 0);
    }
    onChange(trim(c));
  }
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    if (!isImage(f)) return toast('Escolha um arquivo de imagem.', 'error');
    if (f.size > 20 * 1024 * 1024) return toast('Imagem grande demais para assinatura (limite: 20 MB).', 'error');
    try {
      bmp?.close();
      bmp = await createImageBitmap(f);
      if (bmp.width * bmp.height > 80_000_000) { bmp.close(); bmp = null; return toast('Imagem com resolução grande demais.', 'error'); }
      make();
    } catch { toast('Não foi possível abrir a imagem.', 'error'); }
  });
  removeBg.addEventListener('change', make);
  return h('div', { class: 'options', style: 'grid-template-columns:1fr' },
    field('Imagem da assinatura', input, 'Dica: assine num papel branco e fotografe bem de perto.'),
    h('label', { class: 'field', style: 'flex-direction:row;align-items:center' }, removeBg, 'Remover fundo branco'));
}

/* ---------- ferramenta ---------- */

export function render(root) {
  let doc = null;          // { file, bytes, pdf, pageCount }
  let pageIdx = 0;
  let current = null;      // assinatura atual { canvas, url, png:ArrayBuffer|null }
  const signatures = [];   // assinaturas usadas (para o worker)
  let placements = [];     // { sig, page, fx, fy, fw, fh }  (frações da página)
  let stageCanvas = null;
  let renderToken = 0;

  /* painel esquerdo: criar assinatura */
  const preview = h('div', { class: 'sig-preview' }, h('span', { class: 'muted' }, 'A prévia aparece aqui'));
  const placeBtn = h('button', { class: 'btn', disabled: true, style: 'width:100%;margin-top:10px', onclick: place }, '＋ Colocar na página');
  const setCurrent = (canvas) => {
    // libera a URL da prévia, a menos que ela já esteja em uso numa assinatura colocada
    if (current?.url && !signatures.some((s) => s.url === current.url)) URL.revokeObjectURL(current.url);
    current = null;
    placeBtn.disabled = true;
    if (!canvas) { preview.replaceChildren(h('span', { class: 'muted' }, 'A prévia aparece aqui')); return; }
    canvasToBlob(canvas, 'image/png').then((blob) => {
      current = { canvas, blob, url: URL.createObjectURL(blob) };
      preview.replaceChildren(h('img', { src: current.url, alt: 'Assinatura' }));
      placeBtn.disabled = !doc;
    });
  };
  const tabsDef = [['Desenhar', drawTab], ['Digitar', typeTab], ['Imagem', imageTab]];
  const tabBody = h('div');
  const tabBtns = tabsDef.map(([label, make], i) => h('button', {
    class: i === 0 ? 'active' : '',
    onclick: (e) => {
      tabBtns.forEach((b) => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      setCurrent(null);
      tabBody.replaceChildren(make(setCurrent));
    },
  }, label));
  tabBody.append(drawTab(setCurrent));

  const left = h('div', { class: 'panel' },
    h('h3', { style: 'margin-top:0' }, '1. Crie sua assinatura'),
    h('div', { class: 'tabs' }, tabBtns), tabBody, preview, placeBtn,
    h('p', { class: 'muted', style: 'font-size:13px' }, 'Depois de colocar, arraste para mover e use o canto azul para redimensionar.'));

  /* painel direito: página */
  const stage = h('div', { class: 'page-stage' });
  const stageWrap = h('div', { class: 'page-stage-wrap' }, stage);
  const pageLabel = h('span');
  const prevBtn = h('button', { class: 'btn btn-ghost btn-small', onclick: () => goto(pageIdx - 1) }, '‹ Anterior');
  const nextBtn = h('button', { class: 'btn btn-ghost btn-small', onclick: () => goto(pageIdx + 1) }, 'Próxima ›');
  const applyBtn = h('button', { class: 'btn btn-big', disabled: true, onclick: apply }, 'Aplicar e baixar PDF');
  const right = h('div', { class: 'panel' },
    h('h3', { style: 'margin-top:0' }, '2. Posicione na página'),
    h('div', { class: 'pager' }, prevBtn, pageLabel, nextBtn),
    stageWrap,
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-ghost', onclick: copyToAll, title: 'Útil para rubricar todas as páginas' }, 'Repetir as desta página em todas'),
      applyBtn));

  const layout = h('div', { class: 'sign-layout', style: 'margin-top:16px', hidden: true }, left, right);

  pdfPicker(root, (d) => {
    doc = d; pageIdx = 0; placements = []; signatures.length = 0;
    layout.hidden = false;
    placeBtn.disabled = !current;
    goto(0);
  }, () => { doc = null; layout.hidden = true; });
  root.append(layout);

  let resizeTimer;
  new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => doc && goto(pageIdx), 200); }).observe(stageWrap);

  async function goto(i) {
    if (!doc || i < 0 || i >= doc.pageCount) return;
    pageIdx = i;
    pageLabel.textContent = `Página ${i + 1} de ${doc.pageCount}`;
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === doc.pageCount - 1;
    const token = ++renderToken;
    try {
      const page = await doc.pdf.getPage(i + 1);
      const vp1 = page.getViewport({ scale: 1 });
      const avail = Math.min(900, (stageWrap.clientWidth || 700) - 32);
      const canvas = document.createElement('canvas');
      const dpr = devicePixelRatio || 1;
      await renderPage(page, (avail / vp1.width) * dpr, canvas);
      page.cleanup();
      if (token !== renderToken) return freeCanvas(canvas); // o usuário já mudou de página
      canvas.style.width = `${canvas.width / dpr}px`;
      canvas.style.height = `${canvas.height / dpr}px`;
      if (stageCanvas) freeCanvas(stageCanvas);
      stageCanvas = canvas;
      stage.replaceChildren(canvas);
      drawPlacements();
    } catch (e) { showError(e); }
  }

  function stageSize() { return { W: parseFloat(stageCanvas.style.width), H: parseFloat(stageCanvas.style.height) }; }

  function place() {
    if (!current || !stageCanvas) return;
    let sig = signatures.findIndex((s) => s.blob === current.blob);
    if (sig < 0) { signatures.push({ blob: current.blob, url: current.url }); sig = signatures.length - 1; }
    const { W, H } = stageSize();
    const ratio = current.canvas.height / current.canvas.width;
    const w = Math.min(W * 0.3, 220);
    const hh = w * ratio;
    placements.push({ sig, page: pageIdx, fx: (W - w) / 2 / W, fy: (H * 0.75 - hh / 2) / H, fw: w / W, fh: hh / H });
    drawPlacements();
    applyBtn.disabled = false;
  }

  function copyToAll() {
    const here = placements.filter((p) => p.page === pageIdx);
    if (!here.length) return toast('Coloque uma assinatura nesta página primeiro.');
    placements = placements.filter((p) => p.page === pageIdx);
    for (let pg = 0; pg < doc.pageCount; pg++) if (pg !== pageIdx) here.forEach((p) => placements.push({ ...p, page: pg }));
    toast(`Assinaturas repetidas em ${doc.pageCount} páginas. (Páginas de tamanhos diferentes usam a mesma posição relativa.)`, 'ok');
  }

  function drawPlacements() {
    stage.querySelectorAll('.placed').forEach((n) => n.remove());
    const { W, H } = stageSize();
    placements.forEach((p) => {
      if (p.page !== pageIdx) return;
      const box = h('div', { class: 'placed' },
        h('img', { src: signatures[p.sig].url, alt: '' }),
        h('button', { class: 'del', title: 'Remover', onclick: (e) => {
          e.stopPropagation();
          placements.splice(placements.indexOf(p), 1);
          applyBtn.disabled = !placements.length;
          drawPlacements();
        } }, '✕'),
        h('div', { class: 'rs', title: 'Redimensionar' }));
      const paint = () => Object.assign(box.style, {
        left: `${p.fx * W}px`, top: `${p.fy * H}px`, width: `${p.fw * W}px`, height: `${p.fh * H}px`,
      });
      paint();
      // arrastar / redimensionar (mantendo a proporção), sempre dentro da página
      box.addEventListener('pointerdown', (e) => {
        if (e.target.classList.contains('del')) return;
        e.preventDefault();
        box.setPointerCapture(e.pointerId);
        const resizing = e.target.classList.contains('rs');
        const sx = e.clientX, sy = e.clientY, start = { ...p };
        const ratio = start.fh * H / (start.fw * W);
        const move = (ev) => {
          const dx = (ev.clientX - sx) / W, dy = (ev.clientY - sy) / H;
          if (resizing) {
            let wpx = Math.max(20, (start.fw + dx) * W);
            wpx = Math.min(wpx, (1 - start.fx) * W, ((1 - start.fy) * H) / ratio);
            p.fw = wpx / W; p.fh = (wpx * ratio) / H;
          } else {
            p.fx = Math.min(Math.max(0, start.fx + dx), 1 - p.fw);
            p.fy = Math.min(Math.max(0, start.fy + dy), 1 - p.fh);
          }
          paint();
        };
        const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); };
        box.addEventListener('pointermove', move);
        box.addEventListener('pointerup', up);
      });
      stage.append(box);
    });
  }

  function apply() {
    if (!placements.length) return;
    runJob('Assinando PDF', async () => {
      const used = [...new Set(placements.map((p) => p.sig))];
      const pngs = await Promise.all(used.map((i) => signatures[i].blob.arrayBuffer()));
      const out = [];
      for (const p of placements) {
        const page = await doc.pdf.getPage(p.page + 1);
        const vp = page.getViewport({ scale: 1 }); // coordenadas "de tela" em pontos
        const left = p.fx * vp.width, top = p.fy * vp.height;
        const width = p.fw * vp.width, height = p.fh * vp.height;
        // canto inferior esquerdo da caixa (tela) -> coordenada real do PDF (considera CropBox e rotação)
        const [x, y] = vp.convertToPdfPoint(left, top + height);
        out.push({ sig: used.indexOf(p.sig), pageIndex: p.page, x, y, width, height, rotate: page.rotate });
      }
      const pdf = await runTask('sign', { bytes: doc.bytes.slice(0), signatures: pngs, placements: out },
        { transfer: pngs, onProgress });
      resultPanel(root, { blob: new Blob([pdf], { type: 'application/pdf' }), filename: `${baseName(doc.file.name)}-assinado.pdf` });
    });
  }
}
