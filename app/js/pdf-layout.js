// Reconstrói a estrutura de um PDF a partir das posições do texto.
// Um PDF só guarda "escreva X na posição (x,y)"; aqui adivinhamos linhas, parágrafos e tabelas.
// Tudo em pontos, com origem no canto superior esquerdo da página (já considerando a rotação).
import { loadPdfjs } from './pdfjs.js';

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/* ---------------------------------------------------------------------
   1) Extração: itens de texto -> linhas -> segmentos
   linha = { y, size, x0, x1, segments:[{ x0, x1, size, spans:[{text,bold,italic,size}] }] }
   --------------------------------------------------------------------- */
export async function extractPage(page) {
  const { Util } = await loadPdfjs();
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();

  // carrega as fontes para saber o que é negrito/itálico
  try { await page.getOperatorList(); } catch { /* sem estilos, segue */ }
  const fontCache = new Map();
  const style = (name) => {
    if (fontCache.has(name)) return fontCache.get(name);
    let f = null;
    try { f = page.commonObjs.get(name); } catch { /* fonte não disponível */ }
    const id = `${f?.name || ''} ${f?.loadedName || ''}`;
    const st = {
      bold: !!(f && (f.bold || f.black || /bold|black|heavy|semibold|demi/i.test(id))),
      italic: !!(f && (f.italic || /italic|oblique/i.test(id))),
    };
    fontCache.set(name, st);
    return st;
  };

  const items = [];
  for (const it of tc.items) {
    if (typeof it.str !== 'string' || !it.str.trim()) continue;
    const t = Util.transform(vp.transform, it.transform);
    if (Math.abs(t[1]) > Math.abs(t[0])) continue; // texto vertical (carimbos na margem): ignora
    const size = Math.hypot(t[2], t[3]) || Math.abs(it.height) || 10;
    const scaleX = Math.hypot(t[0], t[1]) / (Math.hypot(it.transform[0], it.transform[1]) || 1);
    items.push({ text: it.str, x: t[4], y: t[5], w: it.width * scaleX, size, ...style(it.fontName) });
  }

  // agrupa em linhas (mesma linha de base, com tolerância para sobrescritos)
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const rawLines = [];
  for (const it of items) {
    const last = rawLines[rawLines.length - 1];
    if (last && Math.abs(it.y - last.y) <= Math.max(2, 0.45 * Math.min(it.size, last.size))) {
      last.items.push(it);
      last.size = Math.max(last.size, it.size);
    } else rawLines.push({ y: it.y, size: it.size, items: [it] });
  }

  const lines = rawLines.map((ln) => {
    ln.items.sort((a, b) => a.x - b.x);
    const segments = [];
    let seg = null, prevEnd = -Infinity;
    for (const it of ln.items) {
      const gap = it.x - prevEnd;
      if (!seg || gap > 1.0 * Math.max(it.size, 6)) {          // espaço grande = outra coluna
        seg = { x0: it.x, x1: it.x + it.w, size: it.size, spans: [] };
        segments.push(seg);
      } else if (gap > 0.12 * it.size) {                        // espaço normal entre palavras
        const lastSpan = seg.spans[seg.spans.length - 1];
        if (!/\s$/.test(lastSpan.text) && !/^\s/.test(it.text)) lastSpan.text += ' ';
      }
      const lastSpan = seg.spans[seg.spans.length - 1];
      if (lastSpan && lastSpan.bold === it.bold && lastSpan.italic === it.italic && Math.abs(lastSpan.size - it.size) < 0.6) {
        lastSpan.text += it.text;
      } else seg.spans.push({ text: it.text, bold: it.bold, italic: it.italic, size: it.size });
      seg.x1 = Math.max(seg.x1, it.x + it.w);
      seg.size = Math.max(seg.size, it.size);
      prevEnd = Math.max(prevEnd, it.x + it.w);
    }
    segments.forEach((s) => { s.text = s.spans.map((p) => p.text).join('').replace(/\s+/g, ' ').trim(); });
    return { y: ln.y, size: ln.size, x0: segments[0].x0, x1: segments[segments.length - 1].x1, segments };
  });

  return { width: vp.width, height: vp.height, lines, chars: items.reduce((n, i) => n + i.text.length, 0) };
}

/** Tamanho de fonte "do corpo do texto" (o mais comum, ponderado pela quantidade de texto). */
export function bodySize(pages) {
  const count = new Map();
  for (const p of pages) for (const l of p.lines) for (const s of l.segments) {
    const k = Math.round(s.size * 2) / 2;
    count.set(k, (count.get(k) || 0) + s.text.length);
  }
  let best = 11, n = -1;
  for (const [k, v] of count) if (v > n) { best = k; n = v; }
  return best;
}

/* ---------------------------------------------------------------------
   2) Colunas: junta os intervalos [x0,x1] dos segmentos que se sobrepõem.
   Funciona para colunas alinhadas à esquerda E números alinhados à direita.
   --------------------------------------------------------------------- */
function columnIntervals(segments) {
  const iv = segments.map((s) => [s.x0, s.x1]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of iv) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}
function columnOf(seg, cols) {
  const c = (seg.x0 + seg.x1) / 2;
  let best = 0, dist = Infinity;
  cols.forEach(([a, b], i) => {
    const d = c < a ? a - c : c > b ? c - b : 0;
    if (d < dist) { dist = d; best = i; }
  });
  return best;
}

/* ---------------------------------------------------------------------
   3) Word: linhas -> blocos (parágrafos, títulos e tabelas)
   --------------------------------------------------------------------- */
const spansOf = (seg) => seg.spans.map((s) => ({ ...s }));

export function pagesToDocxBlocks(pages, body) {
  const blocks = [];
  pages.forEach((pg, pi) => {
    let first = true;
    const push = (b) => { if (first && pi > 0) b.pageBreak = true; first = false; blocks.push(b); };

    if (!pg.lines.length) {
      push({ type: 'p', runs: [{ text: `[Página ${pi + 1} sem texto: provavelmente é uma imagem ou digitalização]`, italic: true, color: '808080' }] });
      return;
    }
    const left = Math.min(...pg.lines.map((l) => l.x0));
    const right = Math.max(...pg.lines.map((l) => l.x1));
    const textW = Math.max(1, right - left);

    let i = 0;
    let para = null;
    const flush = () => { if (para) { push(para.block); para = null; } };

    while (i < pg.lines.length) {
      const ln = pg.lines[i];

      // --- sequência de linhas com várias colunas: tabela (ou texto em 2 colunas) ---
      if (ln.segments.length >= 2) {
        let j = i;
        while (j < pg.lines.length && pg.lines[j].segments.length >= 2) j++;
        const run = pg.lines.slice(i, j);
        if (run.length >= 2) {
          flush();
          const cols = columnIntervals(run.flatMap((l) => l.segments));
          const avgLen = median(run.flatMap((l) => l.segments.map((s) => s.text.length)));
          if (cols.length === 2 && run.length >= 6 && avgLen > 25) {
            // layout de jornal/artigo em 2 colunas: lê a coluna da esquerda inteira, depois a da direita
            for (let c = 0; c < 2; c++) {
              const text = run.map((l) => l.segments.filter((s) => columnOf(s, cols) === c).map((s) => s.text).join(' ')).join(' ');
              push({ type: 'p', runs: [{ text: text.replace(/(\p{L})- (\p{Ll})/gu, '$1$2') }] });
            }
          } else if (cols.length >= 2 && cols.length <= 20) {
            const rows = run.map((l) => {
              const row = cols.map(() => []);
              for (const s of l.segments) {
                const cell = row[columnOf(s, cols)];
                if (cell.length) cell.push({ text: ' ' });
                cell.push(...spansOf(s));
              }
              return row;
            });
            // largura de cada coluna = até o início da próxima; a última ganha uma folga
            const spans = cols.map(([a, b], k) => (k + 1 < cols.length ? cols[k + 1][0] : b + 30) - a);
            const total = spans.reduce((x, y) => x + y, 0) || 1;
            push({ type: 'table', rows, widths: spans.map((w) => w / total) });
          } else {
            run.forEach((l) => push({ type: 'p', runs: l.segments.flatMap((s, k) => [...(k ? [{ text: '\t' }] : []), ...spansOf(s)]) }));
          }
          i = j;
          continue;
        }
      }

      // --- linha de texto normal ---
      const size = ln.size;
      const heading = size >= body * 1.6 ? 1 : size >= body * 1.2 ? 2 : 0;
      const center = (ln.x1 - ln.x0) < textW * 0.7 && Math.abs((ln.x0 + ln.x1) / 2 - (left + right) / 2) < textW * 0.06;
      const runs = ln.segments.flatMap((s, k) => [...(k ? [{ text: '\t' }] : []), ...spansOf(s)]);
      const allBold = runs.every((r) => r.bold || !r.text.trim());

      const prev = i > 0 ? pg.lines[i - 1] : null;
      const canJoin = para && prev && !heading === !para.heading &&
        Math.abs(size - para.size) < 0.8 &&
        ln.y - prev.y <= size * 1.75 &&                 // não há espaço grande entre as linhas
        Math.abs(ln.x0 - para.x0) < size * 3 &&           // mesmo recuo (com folga para a 1ª linha)
        para.lastFull &&                                  // a linha anterior foi até a margem
        para.bold === allBold && !center && !para.center;

      if (canJoin) {
        const runsOut = para.block.runs;
        const last = runsOut[runsOut.length - 1];
        const firstText = runs[0]?.text || '';
        if (/\p{L}-$/u.test(last.text) && /^\p{Ll}/u.test(firstText)) last.text = last.text.slice(0, -1); // hifenização
        else last.text += ' ';
        runsOut.push(...runs);
      } else {
        flush();
        para = {
          heading, size, x0: ln.x0, bold: allBold, center,
          block: { type: 'p', runs, heading, align: center ? 'center' : 'left' },
        };
      }
      para.lastFull = ln.x1 > left + textW * 0.8;
      i++;
    }
    flush();
  });

  // limpa tamanhos: o corpo usa o padrão do documento; títulos usam o estilo
  for (const b of blocks) {
    const clean = (r) => {
      if (!r.size || Math.abs(r.size - body) < 1 || b.heading) delete r.size;
      if (b.heading) delete r.bold;
      return r;
    };
    if (b.type === 'p') b.runs.forEach(clean);
    else b.rows.forEach((row) => row.forEach((cell) => cell.forEach(clean)));
  }
  return blocks;
}

/* ---------------------------------------------------------------------
   4) Excel: cada linha do PDF vira uma linha da planilha; cada coluna detectada, uma coluna
   --------------------------------------------------------------------- */
export function pageToRows(pg) {
  if (!pg.lines.length) return [[{ text: '[Página sem texto: provavelmente é uma imagem ou digitalização]' }]];
  // colunas vêm só das linhas com vários segmentos (as de tabela); títulos e parágrafos vão para a coluna A
  const tableSegs = pg.lines.filter((l) => l.segments.length >= 2).flatMap((l) => l.segments);
  const cols = tableSegs.length ? columnIntervals(tableSegs) : [];
  const rows = [];
  let prevY = null;
  for (const ln of pg.lines) {
    if (prevY != null && ln.y - prevY > ln.size * 2.4) rows.push([]); // separa blocos com uma linha vazia
    prevY = ln.y;
    const row = [];
    for (const s of ln.segments) {
      const c = cols.length && ln.segments.length >= 2 ? columnOf(s, cols) : 0;
      const bold = s.spans.every((p) => p.bold || !p.text.trim());
      if (row[c]) row[c].text += ' ' + s.text;
      else row[c] = { text: s.text, bold };
    }
    rows.push(row);
  }
  return rows;
}
