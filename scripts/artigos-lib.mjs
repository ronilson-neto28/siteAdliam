/* =========================================================
   Regras dos artigos — usadas pelo gerador do site (build.mjs)
   e pelo Publicador (api/publicador.mjs). Mantê-las num só
   lugar garante que o que o Publicador aceita, o site publica.
   ========================================================= */

/* Categorias aceitas e a imagem padrão do card de cada uma */
export const CATEGORIAS = {
  'Direito bancário': 'escritorio.webp',
  'Empréstimos consignados': 'area-1.webp',
  'Financiamento de veículos': 'area-2.webp',
  'Golpes e fraudes': 'area-3.webp',
  'Cobranças indevidas': 'area-4.webp',
  'Passivo bancário': 'area-5.webp',
  'Execução bancária': 'area-6.webp',
  'Negativações indevidas': 'area-7.webp',
  'Seguros e previdência': 'area-8.webp',
};

export const NOME_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const NOME_IMG = /^[a-z0-9][a-z0-9._-]*\.(jpe?g|png|webp)$/i;
export const IMG_MAX_KB = 800;
export const RE_IMG_TEXTO = /^\s*!\[[^\]]*\]\(([^)\s]+)\)\s*$/gm;

/* Lê o arquivo .md: bloco de dados entre "---" + texto */
export function parseArquivo(raw) {
  const txt = String(raw).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = txt.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { erro: 'o arquivo precisa começar com o bloco de dados entre linhas "---"' };
  const meta = {};
  for (const linha of m[1].split('\n')) {
    if (!linha.trim() || linha.trim().startsWith('#')) continue;
    const mm = linha.match(/^([a-zA-Z_]+)\s*:\s*(.*)$/);
    if (!mm) return { erro: `linha inválida no bloco de dados: "${linha}"` };
    let v = mm[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    meta[mm[1].toLowerCase()] = v;
  }
  return { meta, corpo: m[2].trim() };
}

export function categoriaCanonica(c) {
  return Object.keys(CATEGORIAS).find((k) => k.toLowerCase() === String(c || '').trim().toLowerCase()) || null;
}

export function ehRascunho(meta) {
  return /^(true|sim)$/i.test(meta.rascunho || '');
}

/* Valida campos e texto. Não confere se as imagens existem:
   devolve a lista de imagens citadas para quem chamou conferir. */
export function validar(meta, corpo) {
  const erros = [];
  if (!meta.titulo || meta.titulo.length < 10 || meta.titulo.length > 140) erros.push('"titulo" é obrigatório (10 a 140 caracteres)');
  if (!meta.resumo || meta.resumo.length < 30 || meta.resumo.length > 300) erros.push('"resumo" é obrigatório (30 a 300 caracteres)');
  const dataOk = /^\d{4}-\d{2}-\d{2}$/.test(meta.data || '') && !isNaN(new Date(meta.data + 'T12:00:00Z'));
  if (!dataOk) erros.push('"data" é obrigatória no formato AAAA-MM-DD (ex.: 2026-12-18)');
  const categoria = categoriaCanonica(meta.categoria);
  if (!categoria) erros.push(`"categoria" deve ser uma destas: ${Object.keys(CATEGORIAS).join(', ')}`);
  if (!corpo || corpo.length < 200) erros.push('o texto do artigo está muito curto (mínimo de 200 caracteres)');

  const imagens = [];
  if (meta.imagem) {
    imagens.push(meta.imagem);
    if (!meta.imagem_alt || meta.imagem_alt.length < 5 || meta.imagem_alt.length > 200) erros.push('"imagem_alt" é obrigatório quando há imagem (descrição da imagem, 5 a 200 caracteres)');
  }
  for (const mm of String(corpo || '').matchAll(RE_IMG_TEXTO)) imagens.push(mm[1]);
  for (const arq of imagens) {
    if (!NOME_IMG.test(arq)) erros.push(`a imagem "${arq}" deve ser .jpg, .png ou .webp, com nome sem espaços nem acentos`);
  }
  return { erros, categoria, imagens };
}

/* Monta o conteúdo do arquivo .md */
const ORDEM = ['titulo', 'resumo', 'data', 'categoria', 'autor', 'imagem', 'imagem_alt', 'imagem_credito', 'rascunho'];
export function serializar(meta, corpo) {
  const linha = (v) => String(v).replace(/[\r\n]+/g, ' ').trim();
  const chaves = [...ORDEM.filter((k) => meta[k] != null && meta[k] !== ''), ...Object.keys(meta).filter((k) => !ORDEM.includes(k) && meta[k] != null && meta[k] !== '')];
  return `---\n${chaves.map((k) => `${k}: ${linha(meta[k])}`).join('\n')}\n---\n${String(corpo).trim()}\n`;
}

/* "Caí em um golpe do Pix!" -> "cai-em-um-golpe-do-pix" */
export function gerarSlug(titulo, max = 70) {
  let s = String(titulo || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length > max) s = s.slice(0, max).replace(/-[^-]*$/, '');
  return s;
}

/* Data de hoje no fuso de Santarém (AAAA-MM-DD) */
export function hoje() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santarem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
