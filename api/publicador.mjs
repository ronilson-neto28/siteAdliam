/* =========================================================
   Publicador de artigos — API usada pela página /admin

   Público:
     GET  /api/saude
     POST /api/login        { senha }  → cria a sessão (cookie)
     POST /api/logout
   Exigem sessão:
     GET  /api/sessao                    dados para a página /admin
     GET  /api/artigos                   lista os artigos
     GET  /api/artigos/:slug             lê um artigo
     POST /api/artigos/validar           confere sem gravar
     POST /api/artigos/previa            devolve a página do artigo (HTML)
     POST /api/artigos                   publica, salva rascunho ou substitui
     POST /api/artigos/:slug/despublicar tira do ar (vira rascunho)
     POST /api/artigos/:slug/republicar  volta a publicar

   Modos:
     local   grava em conteudo/artigos/ no disco (testes)
     github  grava no repositório via API do GitHub (produção);
             o Railway publica sozinho a cada commit
   ========================================================= */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import {
  CATEGORIAS, NOME_SLUG, IMG_MAX_KB,
  parseArquivo, validar, serializar, gerarSlug, hoje, ehRascunho, categoriaCanonica,
} from '../scripts/artigos-lib.mjs';
import { previaArtigo } from '../scripts/build.mjs';

const PASTA = 'conteudo/artigos';
const PASTA_IMG = 'conteudo/artigos/imagens';
const LIMITE_JSON = 12 * 1024 * 1024;    // 12 MB (texto + imagem em base64)
const LIMITE_LOGIN = 4 * 1024;
const LIMITE_IMG = 10 * 1024 * 1024;     // 10 MB depois de decodificar
const LIMITE_TEXTO = 40000;
const SESSAO_HORAS = 8;
const COOKIE = 'af_sessao';

/* ---------------------------------------------------------
   Armazenamento: disco local ou GitHub
   --------------------------------------------------------- */
function armazenamentoLocal(root) {
  const abs = (rel) => join(root, ...rel.split('/'));
  return {
    async ler(rel) { const f = abs(rel); return existsSync(f) ? readFileSync(f, 'utf8') : null; },
    async existe(rel) { return existsSync(abs(rel)); },
    async listar() {
      const d = abs(PASTA);
      return existsSync(d) ? readdirSync(d).filter((n) => n.endsWith('.md') && !n.startsWith('_')) : [];
    },
    async gravar(arquivos) {
      for (const a of arquivos) {
        mkdirSync(dirname(abs(a.rel)), { recursive: true });
        writeFileSync(abs(a.rel), a.conteudo);
      }
    },
  };
}

function armazenamentoGitHub({ token, repo, branch }) {
  const base = `https://api.github.com/repos/${repo}`;
  async function gh(caminho, { method = 'GET', body, accept = 'application/vnd.github+json' } = {}) {
    return fetch(base + caminho, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'af-publicador',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  }
  async function json(caminho, opts) {
    const r = await gh(caminho, opts);
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      throw Object.assign(new Error(`GitHub respondeu ${r.status} em ${caminho}: ${t.slice(0, 200)}`), { status: r.status, github: true });
    }
    return r.json();
  }
  const enc = (rel) => rel.split('/').map(encodeURIComponent).join('/');
  const ref = encodeURIComponent(branch);

  return {
    async ler(rel) {
      const r = await gh(`/contents/${enc(rel)}?ref=${ref}`, { accept: 'application/vnd.github.raw+json' });
      if (r.status === 404) return null;
      if (!r.ok) throw Object.assign(new Error(`GitHub respondeu ${r.status} ao ler ${rel}`), { github: true });
      return r.text();
    },
    async existe(rel) {
      const r = await gh(`/contents/${enc(rel)}?ref=${ref}`);
      if (r.status === 404) return false;
      if (!r.ok) throw Object.assign(new Error(`GitHub respondeu ${r.status} ao consultar ${rel}`), { github: true });
      return true;
    },
    async listar() {
      const r = await gh(`/contents/${enc(PASTA)}?ref=${ref}`);
      if (r.status === 404) return [];
      if (!r.ok) throw Object.assign(new Error(`GitHub respondeu ${r.status} ao listar artigos`), { github: true });
      return (await r.json()).filter((i) => i.type === 'file' && i.name.endsWith('.md') && !i.name.startsWith('_')).map((i) => i.name);
    },
    // Um único commit com todos os arquivos (texto + imagem)
    async gravar(arquivos, mensagem) {
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        const r0 = await json(`/git/ref/heads/${ref}`);
        const pai = r0.object.sha;
        const commitPai = await json(`/git/commits/${pai}`);
        const itens = [];
        for (const a of arquivos) {
          const blob = await json('/git/blobs', { method: 'POST', body: { content: Buffer.from(a.conteudo).toString('base64'), encoding: 'base64' } });
          itens.push({ path: a.rel, mode: '100644', type: 'blob', sha: blob.sha });
        }
        const arvore = await json('/git/trees', { method: 'POST', body: { base_tree: commitPai.tree.sha, tree: itens } });
        const commit = await json('/git/commits', { method: 'POST', body: { message: mensagem, tree: arvore.sha, parents: [pai] } });
        try {
          await json(`/git/refs/heads/${ref}`, { method: 'PATCH', body: { sha: commit.sha } });
          return commit.sha;
        } catch (e) {
          if (tentativa === 2 || e.status !== 422) throw e; // 422: outro commit entrou no meio; tenta de novo
        }
      }
    },
  };
}

/* ---------------------------------------------------------
   Utilitários HTTP
   --------------------------------------------------------- */
const erroHttp = (status, msg) => Object.assign(new Error(msg), { status });

function responder(res, status, dados, extra = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    ...extra,
  });
  res.end(JSON.stringify(dados));
}

function lerCorpo(req, limite) {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const partes = [];
    req.on('data', (c) => {
      tam += c.length;
      if (tam > limite) { reject(erroHttp(413, 'Envio grande demais. Use uma imagem menor.')); req.destroy(); return; }
      partes.push(c);
    });
    req.on('end', () => {
      if (!partes.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(partes).toString('utf8'))); }
      catch { reject(erroHttp(400, 'Dados inválidos.')); }
    });
    req.on('error', reject);
  });
}

function lerCookie(req, nome) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${nome}=([^;]+)`));
  return m ? m[1] : null;
}

function ipDe(req) {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
}

const sha = (s) => createHash('sha256').update(String(s)).digest();
const iguais = (a, b) => timingSafeEqual(sha(a), sha(b));

/* ---------------------------------------------------------
   Publicador
   --------------------------------------------------------- */
export function criarPublicador({ root, siteUrl, senha, modo, github, aoGravar }) {
  const armaz = modo === 'github' ? armazenamentoGitHub(github) : armazenamentoLocal(root);
  const urlArtigo = (slug) => `${siteUrl}/artigos/${slug}/`;
  const segredo = sha(`af-sessao:${senha}`); // trocar a senha encerra as sessões abertas
  const seguro = siteUrl.startsWith('https://');

  /* ---- Sessão (cookie assinado) ---- */
  function assinar(dados) {
    const p = Buffer.from(JSON.stringify(dados)).toString('base64url');
    return `${p}.${createHmac('sha256', segredo).update(p).digest('base64url')}`;
  }
  function sessaoValida(req) {
    const tok = lerCookie(req, COOKIE);
    if (!tok) return false;
    const [p, s] = tok.split('.');
    if (!p || !s) return false;
    const esperado = createHmac('sha256', segredo).update(p).digest('base64url');
    if (!iguais(s, esperado)) return false;
    try { return JSON.parse(Buffer.from(p, 'base64url').toString()).exp > Date.now(); } catch { return false; }
  }
  const cookie = (valor, maxAge) => `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${seguro ? '; Secure' : ''}`;

  /* ---- Proteções ---- */
  const tentativas = new Map(); // login: 8 erros a cada 15 min por IP
  function bloqueado(ip) {
    const agora = Date.now();
    const l = (tentativas.get(ip) || []).filter((t) => agora - t < 15 * 60000);
    tentativas.set(ip, l);
    return l.length >= 8;
  }
  // Pedidos que alteram dados precisam vir da própria página do site
  function mesmaOrigem(req) {
    const origem = req.headers.origin || req.headers.referer;
    if (!origem) return false;
    try { return new URL(origem).host === req.headers.host; } catch { return false; }
  }

  /* ---- Artigos ---- */
  function limparTexto(t, titulo) {
    let s = String(t || '').replace(/\r\n?/g, '\n').trim();
    s = s.replace(/^---\n[\s\S]*?\n---\n?/, '').trim();               // bloco de dados colado por engano
    const l1 = s.split('\n')[0];
    if (/^#\s+/.test(l1)) s = s.slice(l1.length).trim();                // título repetido como "# Título"
    else if (titulo && l1.trim().replace(/[*#]/g, '').trim() === titulo.trim()) s = s.slice(l1.length).trim();
    return s.slice(0, LIMITE_TEXTO);
  }

  async function lerArtigo(slug) {
    const raw = await armaz.ler(`${PASTA}/${slug}.md`);
    if (raw == null) return null;
    const p = parseArquivo(raw);
    if (p.erro) throw erroHttp(500, `O arquivo do artigo "${slug}" está com problema: ${p.erro}`);
    return p;
  }

  async function converterImagem(dataUrl) {
    const m = String(dataUrl).match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!m) throw erroHttp(400, 'Formato de imagem não aceito. Use JPG, PNG ou WebP.');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > LIMITE_IMG) throw erroHttp(400, 'A imagem é grande demais (máx. 10 MB).');
    try {
      const pipe = (q) => sharp(buf, { limitInputPixels: 60e6 }).rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: q }).toBuffer();
      let out = await pipe(80);
      if (out.length > IMG_MAX_KB * 1024) out = await pipe(62);
      return out;
    } catch {
      throw erroHttp(400, 'O arquivo enviado não é uma imagem válida (use JPG, PNG ou WebP).');
    }
  }

  /* Monta o artigo a partir do formulário; com gravar=false só valida */
  async function preparar(b, gravar) {
    const titulo = String(b.titulo || '').trim();
    const slug = String(b.slug || gerarSlug(titulo)).trim();
    if (!slug) return { status: 422, erros: ['Informe o título do artigo.'] };
    if (!NOME_SLUG.test(slug)) return { status: 422, erros: ['Endereço do artigo inválido.'] };

    const existente = await lerArtigo(slug);
    if (existente && !b.substituir) {
      return { status: 409, erros: [`Já existe um artigo com este endereço ("${existente.meta.titulo}"). Para alterá-lo, abra-o pela lista de artigos e use "Editar"; para criar outro, mude o título.`], slug };
    }

    const texto = limparTexto(b.texto, titulo);
    const meta = {
      titulo,
      resumo: String(b.resumo || '').trim(),
      data: String(b.data || (existente && existente.meta.data) || hoje()).trim(),
      categoria: categoriaCanonica(b.categoria) || String(b.categoria || '').trim(),
      autor: String(b.autor || (existente && existente.meta.autor) || 'AF Advogados').trim(),
    };

    const novaImagem = !!b.imagem_base64;
    if (novaImagem) {
      meta.imagem = `${slug}-capa.webp`;
      meta.imagem_alt = String(b.imagem_alt || '').trim();
      meta.imagem_credito = String(b.imagem_credito || '').trim();
    } else if (existente && existente.meta.imagem && !b.remover_imagem) {
      meta.imagem = existente.meta.imagem;
      meta.imagem_alt = String(b.imagem_alt || existente.meta.imagem_alt || '').trim();
      meta.imagem_credito = String(b.imagem_credito ?? existente.meta.imagem_credito ?? '').trim();
    }
    if (b.rascunho) meta.rascunho = 'true';

    const v = validar(meta, texto);
    const erros = [...v.erros];
    for (const arq of v.imagens) {
      if (novaImagem && arq === meta.imagem) continue;
      if (!(await armaz.existe(`${PASTA_IMG}/${arq}`))) erros.push(`a imagem "${arq}" não existe no site.`);
    }
    if (erros.length) return { status: 422, erros, slug };
    meta.categoria = v.categoria;

    const arquivos = [{ rel: `${PASTA}/${slug}.md`, conteudo: serializar(meta, texto) }];
    if (gravar && novaImagem) arquivos.push({ rel: `${PASTA_IMG}/${meta.imagem}`, conteudo: await converterImagem(b.imagem_base64) });
    return { status: 200, slug, meta, texto, arquivos, atualizacao: !!existente };
  }

  async function gravar(arquivos, mensagem) {
    await armaz.gravar(arquivos, mensagem);
    if (aoGravar) aoGravar();
  }

  const aviso = (publicado) => !publicado
    ? 'Salvo como rascunho: o artigo não aparece no site.'
    : modo === 'github' ? 'Publicado. O site atualiza em 1 a 3 minutos.' : 'Publicado (modo local: gravado no computador, nada foi enviado ao GitHub).';

  /* ---- Rotas ---- */
  async function rotear(req, res, url) {
    const p = url.pathname.replace(/\/+$/, '');
    const m = req.method;

    if (p === '/api/saude' && m === 'GET') return responder(res, 200, { ok: true, modo, ativo: !!senha });
    if (!senha) return responder(res, 503, { erro: 'Área de publicação desativada: defina a variável ADMIN_SENHA.' });
    if (m === 'POST' && !mesmaOrigem(req)) return responder(res, 403, { erro: 'Pedido recusado.' });

    if (p === '/api/login' && m === 'POST') {
      const ip = ipDe(req);
      if (bloqueado(ip)) return responder(res, 429, { erro: 'Muitas tentativas. Aguarde 15 minutos.' });
      const b = await lerCorpo(req, LIMITE_LOGIN);
      if (!iguais(String(b.senha || ''), senha)) {
        tentativas.get(ip).push(Date.now());
        await new Promise((r) => setTimeout(r, 700));
        return responder(res, 401, { erro: 'Senha incorreta.' });
      }
      tentativas.delete(ip);
      const tok = assinar({ exp: Date.now() + SESSAO_HORAS * 3600000 });
      return responder(res, 200, { ok: true }, { 'Set-Cookie': cookie(tok, SESSAO_HORAS * 3600) });
    }
    if (p === '/api/logout' && m === 'POST') return responder(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });

    if (!sessaoValida(req)) return responder(res, 401, { erro: 'Sessão expirada. Entre de novo.' });

    if (p === '/api/sessao' && m === 'GET') {
      return responder(res, 200, { ok: true, modo, site: siteUrl, categorias: Object.keys(CATEGORIAS), hoje: hoje() });
    }

    if (p === '/api/artigos' && m === 'GET') {
      const artigos = [];
      for (const n of await armaz.listar()) {
        const slug = n.slice(0, -3);
        const a = await lerArtigo(slug).catch(() => null);
        if (!a) continue;
        artigos.push({ slug, titulo: a.meta.titulo, data: a.meta.data, categoria: a.meta.categoria, publicado: !ehRascunho(a.meta), url: urlArtigo(slug) });
      }
      artigos.sort((x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : 0));
      return responder(res, 200, { total: artigos.length, artigos });
    }

    if (p === '/api/artigos/validar' && m === 'POST') {
      const r = await preparar(await lerCorpo(req, LIMITE_JSON), false);
      if (r.status !== 200) return responder(res, r.status, { valido: false, erros: r.erros });
      return responder(res, 200, { valido: true, slug: r.slug, url_prevista: urlArtigo(r.slug), atualizacao: r.atualizacao });
    }

    if (p === '/api/artigos/previa' && m === 'POST') {
      const b = await lerCorpo(req, LIMITE_JSON);
      const texto = limparTexto(b.texto, b.titulo);
      let img = null;
      if (b.imagem_nova) img = '__CAPA_PREVIA__';
      else if (b.imagem_atual && !b.remover_imagem && /^[a-z0-9][a-z0-9._-]*\.(jpe?g|png|webp)$/i.test(b.imagem_atual)) img = `/img/artigos/${b.imagem_atual}`;
      const html = previaArtigo({ ...b, titulo: String(b.titulo || ''), resumo: String(b.resumo || '') }, texto, img);
      return responder(res, 200, { html });
    }

    if (p === '/api/artigos' && m === 'POST') {
      const b = await lerCorpo(req, LIMITE_JSON);
      const r = await preparar(b, true);
      if (r.status !== 200) return responder(res, r.status, { ok: false, erros: r.erros });
      const publicado = !r.meta.rascunho;
      const acao = !publicado ? 'salva rascunho de' : r.atualizacao ? 'atualiza' : 'publica';
      await gravar(r.arquivos, `artigo: ${acao} "${r.meta.titulo}"`);
      return responder(res, r.atualizacao ? 200 : 201, {
        ok: true, publicado, atualizacao: r.atualizacao, slug: r.slug, url: urlArtigo(r.slug), mensagem: aviso(publicado),
      });
    }

    let mm;
    if ((mm = p.match(/^\/api\/artigos\/([a-z0-9-]+)$/)) && m === 'GET') {
      const a = await lerArtigo(mm[1]);
      if (!a) return responder(res, 404, { erro: 'Artigo não encontrado.' });
      return responder(res, 200, {
        slug: mm[1], publicado: !ehRascunho(a.meta), url: urlArtigo(mm[1]),
        titulo: a.meta.titulo || '', resumo: a.meta.resumo || '', data: a.meta.data || '', categoria: a.meta.categoria || '',
        autor: a.meta.autor || 'AF Advogados', imagem: a.meta.imagem || null, imagem_alt: a.meta.imagem_alt || '',
        imagem_credito: a.meta.imagem_credito || '', texto: a.corpo,
      });
    }

    if ((mm = p.match(/^\/api\/artigos\/([a-z0-9-]+)\/(despublicar|republicar)$/)) && m === 'POST') {
      const [, slug, acao] = mm;
      const a = await lerArtigo(slug);
      if (!a) return responder(res, 404, { erro: 'Artigo não encontrado.' });
      const meta = { ...a.meta };
      if (acao === 'despublicar') meta.rascunho = 'true';
      else {
        delete meta.rascunho;
        const v = validar(meta, a.corpo);
        if (v.erros.length) return responder(res, 422, { ok: false, erros: v.erros });
      }
      await gravar([{ rel: `${PASTA}/${slug}.md`, conteudo: serializar(meta, a.corpo) }], `artigo: ${acao === 'despublicar' ? 'tira do ar' : 'publica de novo'} "${meta.titulo}"`);
      const publicado = acao === 'republicar';
      return responder(res, 200, { ok: true, slug, publicado, url: urlArtigo(slug), mensagem: publicado ? aviso(true) : 'O artigo saiu do site e continua salvo como rascunho.' });
    }

    return responder(res, 404, { erro: 'Rota não encontrada.' });
  }

  return {
    async tratar(req, res, url) {
      try {
        await rotear(req, res, url);
      } catch (e) {
        console.error('[publicador]', e.message);
        if (res.headersSent) return;
        if (e.status && e.status < 500 && !e.github) return responder(res, e.status, { erro: e.message });
        responder(res, 502, { erro: 'Não foi possível gravar agora. Tente de novo em instantes; se continuar, avise o responsável pelo site.' });
      }
    },
  };
}
