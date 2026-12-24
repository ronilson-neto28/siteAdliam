/* =========================================================
   Gera o site em dist/:
   - copia index.html, css, js, img e video
   - transforma conteudo/artigos/*.md em páginas
   - monta a lista de artigos, os cards da home e o sitemap

   Uso:  node scripts/build.mjs
   Var.: SITE_URL=https://seudominio.com.br  (canonical, sitemap, Open Graph)
   ========================================================= */
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORIAS, NOME_SLUG, IMG_MAX_KB, parseArquivo, validar, ehRascunho, categoriaCanonica, hoje } from './artigos-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const POSTS_DIR = join(ROOT, 'conteudo', 'artigos');
const IMGS_DIR = join(POSTS_DIR, 'imagens');
const OUT = join(ROOT, 'dist');
const SITE_URL = (process.env.SITE_URL || '').replace(/\/+$/, '');
const SITE_NAME = 'AF Advocacia';
const WA = 'https://wa.me/5593991001910?text=Ol%C3%A1!%20Gostaria%20de%20falar%20com%20um%20advogado%20da%20AF%20Advogados.';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_ABR = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];

/* ---------------------------------------------------------
   Utilitários
   --------------------------------------------------------- */
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function dataLonga(d) { const [y, m, dd] = d.split('-').map(Number); return `${dd} de ${MESES[m - 1]} de ${y}`; }
function dataCurta(d) { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MESES_ABR[m - 1]} ${y}`; }
function abs(path) { return SITE_URL ? SITE_URL + path : ''; }
function between(html, name) {
  const re = new RegExp(`<!-- layout:${name} -->([\\s\\S]*?)<!-- /layout:${name} -->`);
  const m = html.match(re);
  if (!m) throw new Error(`Marcador layout:${name} não encontrado no index.html`);
  return m[1];
}

/* ---------------------------------------------------------
   Markdown simples e seguro (todo HTML do texto é escapado)
   Suporta: ## títulos, parágrafos, listas, citações, ---,
   **negrito**, *itálico* e [links](https://...)
   --------------------------------------------------------- */
function inline(s) {
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, url) => {
    const u = url.replace(/&amp;/g, '&');
    if (!/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(u)) return txt;
    const ext = /^https?:\/\//i.test(u);
    return `<a href="${esc(u)}"${ext ? ' target="_blank" rel="noopener nofollow"' : ''}>${txt}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>');
  return s;
}

function markdown(src) {
  const lines = src.split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    let m;
    if (!t) { flush(); i++; continue; }
    if ((m = t.match(/^(#{1,4})\s+(.+)$/))) {
      flush();
      const lvl = m[1].length <= 2 ? 2 : 3;
      out.push(`<h${lvl}>${inline(m[2])}</h${lvl}>`);
      i++; continue;
    }
    if ((m = t.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/))) {
      flush();
      out.push(`<figure class="post-fig"><img src="/img/artigos/${esc(m[2])}" alt="${esc(m[1])}" loading="lazy" decoding="async">${m[1] ? `<figcaption>${esc(m[1])}</figcaption>` : ''}</figure>`);
      i++; continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { flush(); out.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(t)) {
      flush();
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      out.push(`<blockquote><p>${inline(q.join(' '))}</p></blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(t)) {
      flush();
      const it = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) { it.push(`<li>${inline(lines[i].trim().replace(/^[-*]\s+/, ''))}</li>`); i++; }
      out.push(`<ul>${it.join('')}</ul>`);
      continue;
    }
    if (/^\d+[.)]\s+/.test(t)) {
      flush();
      const it = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) { it.push(`<li>${inline(lines[i].trim().replace(/^\d+[.)]\s+/, ''))}</li>`); i++; }
      out.push(`<ol>${it.join('')}</ol>`);
      continue;
    }
    para.push(t);
    i++;
  }
  flush();
  return out.join('\n');
}

/* ---------------------------------------------------------
   Leitura e validação dos artigos
   --------------------------------------------------------- */
function carregarArtigos() {
  if (!existsSync(POSTS_DIR)) return [];
  const erros = [];
  const avisos = [];
  const artigos = [];
  for (const nome of readdirSync(POSTS_DIR).sort()) {
    if (!nome.endsWith('.md') || nome.startsWith('_')) continue;
    const slug = nome.slice(0, -3);
    const err = (msg) => erros.push(`  • ${nome}: ${msg}`);
    if (!NOME_SLUG.test(slug)) { err('o nome do arquivo deve ter só letras minúsculas sem acento, números e hífens (ex.: golpe-do-pix.md)'); continue; }

    const p = parseArquivo(readFileSync(join(POSTS_DIR, nome), 'utf8'));
    if (p.erro) { err(p.erro); continue; }
    const { meta, corpo } = p;
    if (ehRascunho(meta)) continue;

    const v = validar(meta, corpo);
    v.erros.forEach(err);
    for (const arq of v.imagens) {
      const f = join(IMGS_DIR, arq);
      if (!existsSync(f)) { err(`a imagem "${arq}" não existe em conteudo/artigos/imagens/`); continue; }
      const kb = Math.round(statSync(f).size / 1024);
      if (kb > IMG_MAX_KB) avisos.push(`  • ${nome}: a imagem "${arq}" tem ${kb} KB; o ideal é até ${IMG_MAX_KB} KB (o site fica mais lento)`);
    }
    if (v.erros.length || erros.some((e) => e.includes(`  • ${nome}:`))) continue;
    const cat = v.categoria;

    const palavras = corpo.split(/\s+/).filter(Boolean).length;
    artigos.push({
      slug,
      titulo: meta.titulo,
      resumo: meta.resumo,
      data: meta.data,
      categoria: cat,
      autor: meta.autor || 'AF Advogados',
      imagem: meta.imagem ? `/img/artigos/${meta.imagem}` : `/img/${CATEGORIAS[cat]}`,
      capa: meta.imagem ? { alt: meta.imagem_alt, credito: meta.imagem_credito || '' } : null,
      leitura: Math.max(1, Math.round(palavras / 200)),
      html: markdown(corpo),
    });
  }
  if (avisos.length) console.warn('\n⚠ Avisos:\n' + avisos.join('\n') + '\n');
  if (erros.length) {
    console.error('\n✖ Artigos com problema (o site NÃO foi gerado):\n' + erros.join('\n') + '\n');
    process.exit(1);
  }
  return artigos.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : a.slug.localeCompare(b.slug)));
}

/* ---------------------------------------------------------
   Pedaços de HTML
   --------------------------------------------------------- */
const ARW = '<svg class="ico"><use href="#i-arrow"/></svg>';

function card(a) {
  return `<li data-r>
          <article class="art-card">
            <div class="art-img"><img src="${a.imagem}" width="560" height="420" alt="" loading="lazy" decoding="async"></div>
            <div class="art-b">
              <p class="art-cat">${esc(a.categoria)}</p>
              <h3>${esc(a.titulo)}</h3>
              <div class="art-meta"><time datetime="${a.data}">${dataCurta(a.data)}</time><span class="arw-c" aria-hidden="true">${ARW}</span></div>
            </div>
            <a class="art-link" href="/artigos/${a.slug}/"><span class="sr-only">Ler o artigo: ${esc(a.titulo)}</span></a>
          </article>
        </li>`;
}

function secaoHome(artigos) {
  if (!artigos.length) return '';
  return `<!-- =================== 7. ARTIGOS =================== -->
<section id="artigos" class="sec artigos light" aria-labelledby="h-art">
  <svg class="wm" aria-hidden="true" focusable="false"><use href="#wm"/></svg>
  <div class="wrap">
    <div class="art-hd" data-rs>
      <div>
        <p class="eyebrow" data-r>Conteúdo</p>
        <h2 id="h-art" class="ttl">
          <span class="ln"><span>Artigos</span></span>
          <span class="ln ln--mute"><span>informativos.</span></span>
        </h2>
      </div>
      <div>
        <p class="lead" data-r>Textos sobre direito bancário publicados pelo escritório, com caráter exclusivamente informativo.</p>
        <div class="acts" data-r>
          <a href="/artigos/" class="btn">Ver todos os artigos <span class="btn-arw">${ARW}</span></a>
        </div>
      </div>
    </div>
    <ul class="art-list" data-rs>
        ${artigos.slice(0, 4).map(card).join('\n        ')}
    </ul>
  </div>
</section>`;
}

function pagina({ titulo, descricao, caminho, corpo, layout, tipo = 'website', imagem, extraHead = '' }) {
  const canonical = abs(caminho);
  const og = [
    `<meta property="og:type" content="${tipo}">`,
    `<meta property="og:title" content="${esc(titulo)}">`,
    `<meta property="og:description" content="${esc(descricao)}">`,
    `<meta property="og:locale" content="pt_BR">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    canonical ? `<meta property="og:url" content="${canonical}">` : '',
    canonical && imagem ? `<meta property="og:image" content="${abs(imagem)}">` : '',
    canonical ? `<link rel="canonical" href="${canonical}">` : '',
  ].filter(Boolean).join('\n');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#0D0B08">
<meta name="format-detection" content="telephone=no">
<meta name="description" content="${esc(descricao)}">
<title>${esc(titulo)}</title>
${og}
${layout.favicon}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Red+Hat+Display:ital,wght@0,400;0,500;0,600;1,400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css">
${extraHead}
<script>
  document.documentElement.classList.add('js');
  setTimeout(function () { if (!window.__afReady) document.documentElement.classList.remove('js'); }, 3000);
</script>
</head>
<body class="pg-interna">

<a class="skip" href="#conteudo">Pular para o conteúdo</a>
${layout.sprite}
${layout.topo}
<main id="conteudo">
${corpo}
</main>
${layout.rodape}
<script src="/js/main.js" defer></script>
</body>
</html>
`;
}

/* Header/rodapé da home adaptados para páginas internas */
function layoutInterno(index, temArtigos) {
  const ajustar = (h) => {
    h = h.replace(/<!-- artigos:menu -->/g, temArtigos ? '<li><a href="/artigos/" aria-current="true">Artigos</a></li>' : '');
    h = h.replace(/(<a\b[^>]*?\bhref=")#(?!conteudo")/g, '$1/#');
    h = h.replace('href="/#inicio" class="top-btn"', 'href="#conteudo" class="top-btn"');
    return h;
  };
  const fav = index.match(/<link rel="icon"[^>]*>/);
  return {
    favicon: fav ? fav[0] : '',
    sprite: between(index, 'sprite'),
    topo: ajustar(between(index, 'topo')),
    rodape: ajustar(between(index, 'rodape')),
  };
}

function heroInterno(eyebrow, l1, l2, lead) {
  return `<section class="post-hero dark" aria-labelledby="h-pg">
  <svg class="wm" aria-hidden="true" focusable="false"><use href="#wm"/></svg>
  <div class="wrap" data-rs>
    <p class="eyebrow" data-r>${eyebrow}</p>
    <h1 id="h-pg" class="ttl ttl--xl">
      <span class="ln"><span>${l1}</span></span>
      <span class="ln ln--mute"><span>${l2}</span></span>
    </h1>
    <p class="lead" data-r>${lead}</p>
  </div>
</section>`;
}

const AVISO = 'Este conteúdo tem caráter exclusivamente informativo e não substitui a análise individual de cada caso por um advogado.';

function paginaArtigo(a, todos, layout) {
  const outros = todos.filter((x) => x.slug !== a.slug).slice(0, 3);
  const jsonld = SITE_URL ? `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: a.titulo,
    description: a.resumo,
    datePublished: a.data,
    author: { '@type': a.autor === 'AF Advogados' ? 'Organization' : 'Person', name: a.autor },
    publisher: { '@type': 'Organization', name: 'AF Advogados' },
    image: abs(a.imagem),
    mainEntityOfPage: abs(`/artigos/${a.slug}/`),
  }).replace(/</g, '\\u003c')}</script>` : '';

  const capa = a.capa ? `
<div class="post-capa-wrap">
  <div class="wrap" data-rs>
    <figure class="post-capa">
      <div class="media reveal"><img src="${a.imagem}" alt="${esc(a.capa.alt)}" decoding="async" fetchpriority="high"></div>
      ${a.capa.credito ? `<figcaption>${esc(a.capa.credito)}</figcaption>` : ''}
    </figure>
  </div>
</div>` : '';

  const corpo = `<article class="post">
<header class="post-hero dark${a.capa ? ' post-hero--capa' : ''}">
  <svg class="wm" aria-hidden="true" focusable="false"><use href="#wm"/></svg>
  <div class="wrap" data-rs>
    <nav class="crumbs" aria-label="Você está em" data-r><a href="/">Início</a><span aria-hidden="true">/</span><a href="/artigos/">Artigos</a></nav>
    <p class="eyebrow" data-r>${esc(a.categoria)} · <time datetime="${a.data}">${dataLonga(a.data)}</time> · ${a.leitura} min de leitura</p>
    <h1 class="post-ttl" data-r>${esc(a.titulo)}</h1>
    <p class="post-lead" data-r>${esc(a.resumo)}</p>
  </div>
</header>
${capa}
<div class="sec light post-wrap${a.capa ? ' post-wrap--capa' : ''}">
  <div class="wrap post-grid">
    <div class="post-body">
${a.html}
      <p class="post-aviso">${AVISO}</p>
    </div>
    <aside class="post-aside" aria-label="Sobre este artigo">
      <div class="post-box">
        <p class="eyebrow">Publicado por</p>
        <p class="post-autor">${esc(a.autor)}</p>
        <p class="post-box-t">Ficou com alguma dúvida sobre o assunto? Fale com o escritório.</p>
        <a href="${WA}" class="btn btn--sm" target="_blank" rel="noopener">Fale com um advogado <span class="btn-arw">${ARW}</span></a>
        <a href="/artigos/" class="link-u"><span class="link-ico"><svg class="ico" aria-hidden="true"><use href="#i-grid"/></svg></span><span>Todos os artigos</span></a>
      </div>
    </aside>
  </div>
</div>
</article>
${outros.length ? `
<section class="sec light post-mais" aria-labelledby="h-mais">
  <div class="wrap" data-rs>
    <p class="eyebrow" data-r>Continue lendo</p>
    <h2 id="h-mais" class="ttl ttl--sm"><span class="ln"><span>Outros</span></span><span class="ln ln--mute"><span>artigos.</span></span></h2>
    <ul class="art-list art-list--3">
        ${outros.map(card).join('\n        ')}
    </ul>
  </div>
</section>` : ''}`;

  return pagina({
    titulo: `${a.titulo} | ${SITE_NAME}`,
    descricao: a.resumo,
    caminho: `/artigos/${a.slug}/`,
    corpo,
    layout,
    tipo: 'article',
    imagem: a.imagem,
    extraHead: jsonld,
  });
}

function paginaLista(artigos, layout) {
  const corpo = `${heroInterno('Conteúdo', 'Artigos', 'informativos.', 'Textos sobre direito bancário publicados pelo escritório, com caráter exclusivamente informativo.')}
<section class="sec light art-page" aria-label="Lista de artigos">
  <div class="wrap">
    ${artigos.length ? `<ul class="art-list art-list--all" data-rs>
        ${artigos.map(card).join('\n        ')}
    </ul>` : '<p class="art-vazio">Nenhum artigo publicado ainda.</p>'}
  </div>
</section>`;
  return pagina({
    titulo: `Artigos | ${SITE_NAME}`,
    descricao: 'Artigos informativos sobre direito bancário publicados pela AF Advogados.',
    caminho: '/artigos/',
    corpo,
    layout,
  });
}

function pagina404(layout) {
  const corpo = `${heroInterno('Erro 404', 'Página não', 'encontrada.', 'O endereço acessado não existe ou foi alterado.')}
<section class="sec light art-page">
  <div class="wrap">
    <div class="acts" style="margin-top:0">
      <a href="/" class="btn">Voltar para o início <span class="btn-arw">${ARW}</span></a>
      <a href="/artigos/" class="link-u"><span class="link-ico"><svg class="ico" aria-hidden="true"><use href="#i-grid"/></svg></span><span>Ver artigos</span></a>
    </div>
  </div>
</section>`;
  return pagina({ titulo: `Página não encontrada | ${SITE_NAME}`, descricao: 'Página não encontrada.', caminho: '/404', corpo, layout });
}

/* ---------------------------------------------------------
   Build
   --------------------------------------------------------- */
function escrever(rel, conteudo) {
  const f = join(OUT, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, conteudo);
}

/* ---------------------------------------------------------
   Prévia (usada pela página /admin): mesma página do site
   --------------------------------------------------------- */
export function previaArtigo(meta, corpo, imagemSrc) {
  const index = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const cat = categoriaCanonica(meta.categoria) || String(meta.categoria || '');
  const data = /^\d{4}-\d{2}-\d{2}$/.test(meta.data || '') ? meta.data : hoje();
  const palavras = String(corpo || '').split(/\s+/).filter(Boolean).length;
  const a = {
    slug: 'previa',
    titulo: meta.titulo || '(sem título)',
    resumo: meta.resumo || '',
    data,
    categoria: cat,
    autor: meta.autor || 'AF Advogados',
    imagem: imagemSrc || `/img/${CATEGORIAS[cat] || 'escritorio.webp'}`,
    capa: imagemSrc ? { alt: meta.imagem_alt || '', credito: meta.imagem_credito || '' } : null,
    leitura: Math.max(1, Math.round(palavras / 200)),
    html: markdown(corpo || ''),
  };
  return paginaArtigo(a, [], layoutInterno(index, true));
}

export function gerarSite() {
const t0 = Date.now();
const artigos = carregarArtigos();
const index = readFileSync(join(ROOT, 'index.html'), 'utf8');

try { rmSync(OUT, { recursive: true, force: true }); } catch { /* arquivo em uso (Windows): sobrescreve */ }
mkdirSync(OUT, { recursive: true });
for (const dir of ['css', 'js', 'img', 'video', 'admin']) {
  if (existsSync(join(ROOT, dir))) cpSync(join(ROOT, dir), join(OUT, dir), { recursive: true });
}

if (existsSync(IMGS_DIR)) cpSync(IMGS_DIR, join(OUT, 'img', 'artigos'), { recursive: true });

// Home: seção de artigos e item no menu (só se houver artigos)
let home = index
  .replace('<!-- artigos:secao -->', secaoHome(artigos))
  .replace(/<!-- artigos:menu -->/g, artigos.length ? '<li><a href="#artigos">Artigos</a></li>' : '');
if (SITE_URL) home = home.replace('</title>', `</title>\n<link rel="canonical" href="${SITE_URL}/">`);
escrever('index.html', home);

const layout = layoutInterno(index, artigos.length > 0);
escrever('artigos/index.html', paginaLista(artigos, layout));
for (const a of artigos) escrever(`artigos/${a.slug}/index.html`, paginaArtigo(a, artigos, layout));
escrever('404.html', pagina404(layout));

// robots.txt e sitemap.xml (sitemap só com SITE_URL definido)
escrever('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/\n${SITE_URL ? `\nSitemap: ${SITE_URL}/sitemap.xml\n` : ''}`);
if (SITE_URL) {
  const urls = [
    { loc: '/', lastmod: artigos[0]?.data },
    { loc: '/artigos/', lastmod: artigos[0]?.data },
    ...artigos.map((a) => ({ loc: `/artigos/${a.slug}/`, lastmod: a.data })),
  ];
  escrever('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE_URL}${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);
}

console.log(`✔ Site gerado em dist/ — ${artigos.length} artigo(s) — ${Date.now() - t0} ms${SITE_URL ? '' : ' (sem SITE_URL: sitemap e canonical desativados)'}`);
}

// Executado direto (node scripts/build.mjs): gera o site
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) gerarSite();
