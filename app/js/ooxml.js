// Gera arquivos .docx (Word) e .xlsx (Excel) sem biblioteca.
// Um .docx/.xlsx é só um ZIP com alguns arquivos XML dentro (padrão Office Open XML).
import { makeZip } from './zip.js';

/** Escapa texto para XML e remove caracteres de controle proibidos (PDFs às vezes os contêm). */
export function xml(text) {
  return String(text)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '') // surrogates soltos
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const file = (name, text) => ({ name, internal: true, blob: new Blob([HEAD + text], { type: 'application/xml' }) });
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'http://schemas.openxmlformats.org/package/2006/content-types';

/* ======================================================================
   WORD (.docx)
   blocks: [
     { type:'p', runs:[{text, bold, italic, size}], align:'left'|'center', heading:0|1|2, pageBreak:bool }
     { type:'table', rows:[[cell...]], widths:[frações], pageBreak:bool }   cell = runs[]
   ]
   ====================================================================== */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function runXml(r) {
  const props = (r.bold ? '<w:b/>' : '') + (r.italic ? '<w:i/>' : '') +
    (r.color ? `<w:color w:val="${r.color}"/>` : '') +
    (r.size ? `<w:sz w:val="${Math.max(12, Math.min(144, Math.round(r.size * 2)))}"/>` : '');
  const parts = String(r.text).split('\t');
  return parts.map((t, i) =>
    (i ? '<w:r><w:tab/></w:r>' : '') +
    (t ? `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(t)}</w:t></w:r>` : '')).join('');
}

function paraXml(b) {
  const ppr = (b.heading ? `<w:pStyle w:val="Heading${b.heading}"/>` : '') +
    (b.align === 'center' ? '<w:jc w:val="center"/>' : '');
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}` +
    (b.pageBreak ? '<w:r><w:br w:type="page"/></w:r>' : '') +
    b.runs.map(runXml).join('') + '</w:p>';
}

function tableXml(b, textWidth) {
  const cols = b.widths.map((f) => Math.max(400, Math.round(f * textWidth)));
  const border = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="A0A0A0"/>`;
  const rows = b.rows.map((row) => '<w:tr>' + cols.map((w, i) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>` +
    `<w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${(row[i] || []).map(runXml).join('')}</w:p></w:tc>`).join('') + '</w:tr>').join('');
  return (b.pageBreak ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : '') +
    `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${cols.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>` +
    '<w:p/>'; // o Word exige um parágrafo depois de uma tabela
}

/**
 * @param {object[]} blocks
 * @param {{width:number, height:number}} page tamanho da página em pontos
 * @returns {Promise<Blob>}
 */
export async function makeDocx(blocks, page = { width: 595.28, height: 841.89 }) {
  const pw = Math.round(page.width * 20), ph = Math.round(page.height * 20); // pontos -> twips
  const margin = 1134; // 2 cm
  const textWidth = pw - margin * 2;
  const body = blocks.map((b) => (b.type === 'table' ? tableXml(b, textWidth) : paraXml(b))).join('');

  const document = `<w:document xmlns:w="${W}"><w:body>${body}` +
    `<w:sectPr><w:pgSz w:w="${pw}" w:h="${ph}"${pw > ph ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>` +
    '</w:body></w:document>';

  const heading = (n, size) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/>` +
    `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/>` +
    `<w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const styles = `<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr>` +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/>' +
    '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    heading(1, 32) + heading(2, 26) + '</w:styles>';

  return makeZip([
    file('[Content_Types].xml', `<Types xmlns="${CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    file('_rels/.rels', `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
    file('word/_rels/document.xml.rels', `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
    file('word/document.xml', document),
    file('word/styles.xml', styles),
  ]).then((b) => new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
}

/* ======================================================================
   EXCEL (.xlsx)
   sheets: [{ name, rows: [[cell|null ...]] }]   cell = { text, bold }
   Números no formato brasileiro viram números de verdade.
   ====================================================================== */
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
// índices de estilo (cellXfs abaixo)
const ST = { normal: 0, currency: 1, percent: 2, decimal: 3, bold: 4 };

/** Interpreta "1.234,56", "R$ 45,00", "(12,5)", "15%"... Retorna null se for texto. */
export function parseNumber(raw) {
  let t = raw.trim().replace(/ /g, ' ');
  if (!t || t.length > 30) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1).trim(); }
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1).trim(); }
  let style = ST.normal;
  if (/^R\$\s*/.test(t)) { style = ST.currency; t = t.replace(/^R\$\s*/, ''); if (t.startsWith('-')) { neg = !neg; t = t.slice(1); } }
  let pct = false;
  if (/%$/.test(t)) { pct = true; t = t.slice(0, -1).trim(); }
  if (!/^\d/.test(t)) return null;
  // zeros à esquerda (CEP, códigos, matrícula) e números enormes (CPF sem pontuação) ficam como texto
  if (/^0\d/.test(t) || t.replace(/\D/g, '').length > 15) return null;
  let v;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^\d+,\d+$/.test(t)) v = +t.replace(/\./g, '').replace(',', '.');   // 1.234,56 / 12,5
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) v = +t.replace(/,/g, '');                                         // 1,234.56 (inglês)
  else if (/^\d+(\.\d+)?$/.test(t)) v = +t;                                                                      // 1234 / 1.5
  else return null;
  if (!Number.isFinite(v)) return null;
  if (neg) v = -v;
  if (pct) return { v: v / 100, s: ST.percent };
  if (style === ST.normal && /,\d+$/.test(t)) style = ST.decimal;
  return { v, s: style };
}

function colName(i) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function sheetXml(rows) {
  const widths = [];
  const data = rows.map((row, r) => {
    const cells = row.map((c, i) => {
      if (!c || !c.text) return '';
      const ref = colName(i) + (r + 1);
      widths[i] = Math.max(widths[i] || 0, Math.min(60, c.text.length));
      const num = parseNumber(c.text);
      if (num) return `<c r="${ref}" s="${num.s}"><v>${num.v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${c.bold ? ` s="${ST.bold}"` : ''}><is><t xml:space="preserve">${xml(c.text)}</t></is></c>`;
    }).join('');
    return `<row r="${r + 1}">${cells}</row>`;
  }).join('');
  const cols = widths.length
    ? '<cols>' + [...widths].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(8, (w || 0) * 1.1 + 2).toFixed(1)}" customWidth="1"/>`).join('') + '</cols>'
    : '';
  return `<worksheet xmlns="${S}">${cols}<sheetData>${data}</sheetData></worksheet>`;
}

/** Nome de aba válido: até 31 caracteres, sem []:*?/\ e sem repetir. */
function sheetName(name, used) {
  let n = (name || 'Planilha').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Planilha';
  for (let k = 2; used.has(n.toLowerCase()); k++) n = `${n.slice(0, 27)} (${k})`;
  used.add(n.toLowerCase());
  return n;
}

export async function makeXlsx(sheets) {
  const used = new Set();
  const named = sheets.map((s) => ({ ...s, name: sheetName(s.name, used) }));
  const styles = `<styleSheet xmlns="${S}">` +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  return makeZip([
    file('[Content_Types].xml', `<Types xmlns="${CT}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      named.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '</Types>'),
    file('_rels/.rels', `<Relationships xmlns="${PKG_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    file('xl/workbook.xml', `<workbook xmlns="${S}" xmlns:r="${REL}"><sheets>` +
      named.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'),
    file('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${PKG_REL}">` +
      named.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${named.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
    file('xl/styles.xml', styles),
    ...named.map((s, i) => file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows))),
  ]).then((b) => new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
