/**
 * Interpreta intervalos de páginas digitados pelo usuário.
 * "1-3, 5, 8-" com 10 páginas => [[0,1,2],[4],[7,8,9]]  (índices começando em 0)
 * Lança Error com mensagem em português se algo estiver errado.
 */
export function parseRanges(text, pageCount) {
  const groups = [];
  const parts = String(text).split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Informe pelo menos uma página ou intervalo (ex.: 1-3, 5).');
  for (const part of parts) {
    const m = part.match(/^(\d*)\s*-\s*(\d*)$|^(\d+)$/);
    if (!m) throw new Error(`Intervalo inválido: "${part}". Use algo como 1-3, 5, 8-.`);
    let a, b;
    if (m[3]) a = b = +m[3];
    else { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : pageCount; }
    if (a < 1 || b > pageCount || a > b) {
      throw new Error(`Intervalo "${part}" fora do documento (que tem ${pageCount} página${pageCount > 1 ? 's' : ''}).`);
    }
    const g = [];
    for (let p = a; p <= b; p++) g.push(p - 1);
    groups.push(g);
  }
  return groups;
}

/** Descreve um grupo de índices como texto curto: [0,1,2] => "1-3" */
export function describeGroup(g) {
  return g.length === 1 ? `${g[0] + 1}` : `${g[0] + 1}-${g[g.length - 1] + 1}`;
}
