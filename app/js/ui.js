// Utilitários de interface compartilhados por todas as ferramentas.

/**
 * Cria um elemento: h('div', {class:'x', onclick: fn}, 'texto', outroEl)
 * SEGURANÇA: textos sempre entram como nós de texto (nunca innerHTML), então um nome de arquivo
 * como "<img onerror=...>.pdf" aparece como texto e não vira HTML. Atributos "on*" só aceitam funções.
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) { if (typeof v === 'function') el.addEventListener(k.slice(2), v); }
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;   // via CSSOM: permitido pelo CSP sem 'unsafe-inline'
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return `${n.toFixed(n < 10 ? 1 : 0).replace('.', ',')} ${u[i]}`;
}

export function baseName(name) {
  return name.replace(/\.[^.]+$/, '');
}

/** Devolve o controle ao navegador para a interface não congelar. */
export function yieldToUI() {
  return new Promise((r) => setTimeout(r, 0));
}

export class CancelledError extends Error {
  constructor() { super('Operação cancelada'); this.name = 'CancelledError'; }
}

/* ---------- Avisos ---------- */
export function toast(msg, type = 'info', ms = 4500) {
  const el = h('div', { class: `toast ${type}` }, msg);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

/** Mostra erro amigável (ignora cancelamentos). */
export function showError(err) {
  if (err instanceof CancelledError || err?.name === 'CancelledError') {
    toast('Operação cancelada.');
    return;
  }
  console.error(err);
  toast(err?.message || String(err), 'error', 7000);
}

/* ---------- Download ---------- */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: safeName(filename) });
  document.body.append(a);
  a.click();
  a.remove();
  // libera a memória depois que o download começou
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ---------- Progresso ---------- */
const $p = (id) => document.getElementById(id);
let cancelHandler = null;
let cancelled = false;

export const progress = {
  /** Abre o modal. onCancel é chamado ao clicar em Cancelar. */
  open(title, onCancel) {
    cancelled = false;
    cancelHandler = onCancel || null;
    $p('progress-title').textContent = title;
    $p('progress-label').textContent = 'Preparando…';
    $p('progress-pct').textContent = '';
    $p('progress-fill').style.width = '0%';
    document.querySelector('#progress .bar').classList.add('indeterminate');
    $p('progress').hidden = false;
  },
  set(done, total, label = '') {
    const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
    document.querySelector('#progress .bar').classList.remove('indeterminate');
    $p('progress-fill').style.width = pct + '%';
    $p('progress-pct').textContent = pct + '%';
    if (label) $p('progress-label').textContent = label;
  },
  label(text) { $p('progress-label').textContent = text; },
  /** Barra animada, para etapas sem porcentagem conhecida (ex.: LibreOffice convertendo). */
  indeterminate(text) {
    document.querySelector('#progress .bar').classList.add('indeterminate');
    $p('progress-pct').textContent = '';
    if (text) $p('progress-label').textContent = text;
  },
  /** Lança CancelledError se o usuário cancelou (usar em laços). */
  check() { if (cancelled) throw new CancelledError(); },
  get cancelled() { return cancelled; },
  close() { $p('progress').hidden = true; cancelHandler = null; },
};

$p('progress-cancel').addEventListener('click', () => {
  cancelled = true;
  $p('progress-label').textContent = 'Cancelando…';
  cancelHandler?.();
});

/* ---------- Área de soltar arquivos ---------- */
/**
 * @param {{accept:string, multiple?:boolean, title?:string, hint?:string, onFiles:(files:File[])=>void, filter?:(f:File)=>boolean}} o
 */
export function dropzone(o) {
  const input = h('input', { type: 'file', accept: o.accept, multiple: !!o.multiple, hidden: true });
  const zone = h('div', { class: 'dropzone', tabindex: 0, role: 'button' },
    h('strong', {}, o.title || (o.multiple ? 'Selecione ou arraste os arquivos' : 'Selecione ou arraste o arquivo')),
    h('small', {}, o.hint || ''),
    input,
  );
  const emit = (list) => {
    let files = [...list];
    // SEGURANÇA/ESTABILIDADE: arquivos gigantes derrubariam a aba (falta de memória)
    const tooBig = files.filter((f) => f.size > maxSizeFor(f));
    if (tooBig.length) {
      toast(`Arquivo grande demais, ignorado: ${tooBig.map((f) => f.name).join(', ')} (limite: ${formatBytes(maxSizeFor(tooBig[0]))}).`, 'error', 7000);
      files = files.filter((f) => !tooBig.includes(f));
    }
    if (o.filter) {
      const ok = files.filter(o.filter);
      if (ok.length < files.length) toast(`${files.length - ok.length} arquivo(s) ignorado(s): formato não suportado.`, 'error');
      files = ok;
    }
    if (!o.multiple) files = files.slice(0, 1);
    if (files.length) o.onFiles(files);
  };
  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
  input.addEventListener('change', () => { emit(input.files); input.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('drag'); emit(e.dataTransfer.files); });
  return zone;
}

/** Limites por arquivo: imagens 100 MB (a imagem decodificada ocupa muito mais), demais 500 MB. */
export const maxSizeFor = (f) => (isImage(f) ? 100 : 500) * 1024 * 1024;

/** Nome de arquivo seguro: sem barras, caracteres de controle ou reservados do Windows. */
export function safeName(name, fallback = 'arquivo') {
  const n = String(name)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 180);
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) || !n ? `${fallback}${n ? '_' + n : ''}` : n;
}

export const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
export const isImage = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);

/**
 * Lista de arquivos reordenável (arrastar ou setas) com botão remover.
 * Retorna { el, get files(), add(files), clear() }.
 */
export function fileList({ onChange, thumbs = false } = {}) {
  let files = [];
  const ul = h('ul', { class: 'file-list' });
  let dragIdx = null;

  function render() {
    ul.replaceChildren(...files.map((f, i) => {
      const li = h('li', { class: 'file-item', draggable: true },
        h('span', { class: 'grip', title: 'Arraste para reordenar' }, '⋮⋮'),
        thumbs ? h('img', { class: 'thumb', src: f._thumb ||= URL.createObjectURL(f), alt: '' }) : null,
        h('span', { class: 'name', title: f.name }, `${i + 1}. ${f.name}`),
        h('span', { class: 'size' }, formatBytes(f.size)),
        h('button', { class: 'icon-btn', title: 'Subir', disabled: i === 0, onclick: () => move(i, i - 1) }, '↑'),
        h('button', { class: 'icon-btn', title: 'Descer', disabled: i === files.length - 1, onclick: () => move(i, i + 1) }, '↓'),
        h('button', { class: 'icon-btn', title: 'Remover', onclick: () => remove(i) }, '✕'),
      );
      li.addEventListener('dragstart', () => { dragIdx = i; li.classList.add('dragging'); });
      li.addEventListener('dragend', () => li.classList.remove('dragging'));
      li.addEventListener('dragover', (e) => e.preventDefault());
      li.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (dragIdx != null) move(dragIdx, i); dragIdx = null; });
      return li;
    }));
    onChange?.(files);
  }
  function move(a, b) {
    if (b < 0 || b >= files.length) return;
    const [x] = files.splice(a, 1);
    files.splice(b, 0, x);
    render();
  }
  function remove(i) {
    const [f] = files.splice(i, 1);
    if (f._thumb) URL.revokeObjectURL(f._thumb);
    render();
  }
  return {
    el: ul,
    get files() { return files; },
    add(list) { files.push(...list); render(); },
    clear() { files.forEach((f) => f._thumb && URL.revokeObjectURL(f._thumb)); files = []; render(); },
  };
}

/** Grupo de opções em "pílulas" (radio). Retorna { el, get value() } */
export function radioGroup(name, options, value) {
  const el = h('div', { class: 'radio-row' }, options.map(([v, label]) =>
    h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === value }), label)));
  return {
    el,
    get value() { return el.querySelector('input:checked')?.value; },
    onChange(fn) { el.addEventListener('change', () => fn(this.value)); },
  };
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
}

/** Painel de resultado com botão de download. */
export function resultPanel(container, { blob, filename, extra }) {
  const panel = h('div', { class: 'panel result' },
    h('span', { class: 'stat' }, '✅ Pronto! ', h('b', {}, filename), ` (${formatBytes(blob.size)})`),
    extra ? h('span', { class: 'stat muted' }, extra) : null,
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', onclick: () => downloadBlob(blob, filename) }, '⬇ Baixar novamente'),
  );
  container.querySelector('.result')?.remove();
  container.append(panel);
  downloadBlob(blob, filename);
  toast('Arquivo gerado e download iniciado.', 'ok');
  return panel;
}
