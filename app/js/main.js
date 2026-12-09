// Navegação: tela inicial com cartões e uma tela por ferramenta (via #hash, o botão Voltar funciona).
// Cada ferramenta fica em app/tools/<id>.js e só é carregada quando aberta.
import { h, showError } from './ui.js';

const TOOLS = [
  { id: 'converter-imagem', icon: '🖼️', color: '#0ea5e9', title: 'Converter imagem', desc: 'JPG, PNG e WebP entre si, com qualidade e redimensionamento.' },
  { id: 'imagem-para-pdf', icon: '📄', color: '#f59e0b', title: 'Imagem para PDF', desc: 'Junte fotos e imagens em um único PDF.' },
  { id: 'pdf-para-imagem', icon: '🌄', color: '#10b981', title: 'PDF para imagem', desc: 'Transforme cada página em JPG ou PNG.' },
  { id: 'juntar-pdf', icon: '🧩', color: '#ef4444', title: 'Juntar PDF', desc: 'Combine vários PDFs na ordem que quiser.' },
  { id: 'dividir-pdf', icon: '✂️', color: '#8b5cf6', title: 'Dividir PDF', desc: 'Separe páginas ou intervalos em arquivos novos.' },
  { id: 'girar-pdf', icon: '🔄', color: '#14b8a6', title: 'Girar PDF', desc: 'Gire páginas específicas ou o documento inteiro.' },
  { id: 'comprimir-pdf', icon: '🗜️', color: '#22c55e', title: 'Comprimir PDF', desc: 'Reduza o tamanho do arquivo.' },
  { id: 'assinar-pdf', icon: '✍️', color: '#4f46e5', title: 'Assinar PDF', desc: 'Desenhe, digite ou envie sua assinatura e posicione na página.' },
  { id: 'office-para-pdf', icon: '📝', color: '#2563eb', title: 'Word/Excel/PowerPoint para PDF', desc: 'Converte documentos do Office usando o LibreOffice (requer o auxiliar).' },
  { id: 'pdf-para-office', icon: '📊', color: '#0891b2', title: 'PDF para Word/Excel', desc: 'Extrai texto e tabelas para editar (resultado aproximado).' },
];

const home = document.getElementById('home');
const toolView = document.getElementById('tool');
const body = document.getElementById('tool-body');

document.getElementById('tool-grid').append(...TOOLS.map((t) =>
  h('a', { class: 'tool-card' + (t.soon ? ' soon' : ''), href: t.soon ? null : `#${t.id}` },
    h('div', { class: 'ico', style: `background:${t.color}` }, t.icon),
    h('h3', {}, t.title),
    h('p', {}, t.desc),
    t.soon ? h('span', { class: 'tag' }, 'Em breve') : null,
  )));

async function route() {
  const id = location.hash.slice(1);
  const tool = TOOLS.find((t) => t.id === id && !t.soon);
  if (!tool) {
    toolView.hidden = true;
    home.hidden = false;
    body.replaceChildren();
    document.title = 'Conversor de Arquivos';
    return;
  }
  home.hidden = true;
  toolView.hidden = false;
  document.getElementById('tool-title').textContent = tool.title;
  document.getElementById('tool-desc').textContent = tool.desc;
  document.title = `${tool.title} · Conversor de Arquivos`;
  body.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
  try {
    const mod = await import(`../tools/${tool.id}.js`);
    body.replaceChildren();
    mod.render(body);
  } catch (e) {
    body.replaceChildren();
    showError(e);
  }
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();
