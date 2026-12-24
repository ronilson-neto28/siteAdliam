/* =========================================================
   Publicador de artigos — API usada pelo GPT do escritório

   Rotas (JSON, exigem "Authorization: Bearer <PUBLICADOR_CHAVE>",
   exceto /api/saude e /api/openapi.json):
     GET  /api/artigos                    lista os artigos
     GET  /api/artigos/:slug              lê um artigo
     POST /api/artigos/validar            confere sem gravar
     POST /api/artigos                    publica (ou substitui)
     POST /api/artigos/:slug/despublicar  tira do ar (vira rascunho)
     POST /api/artigos/:slug/republicar   volta a publicar

   Modos:
     local   grava em conteudo/artigos/ no disco (testes)
     github  grava no repositório via API do GitHub (produção);
             o Railway publica sozinho a cada commit
   ========================================================= */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import {
  CATEGORIAS, NOME_SLUG, IMG_MAX_KB,
  parseArquivo, validar, serializar, gerarSlug, hoje, ehRascunho, categoriaCanonica,
} from '../scripts/artigos-lib.mjs';

const PASTA = 'conteudo/artigos';
const PASTA_IMG = 'conteudo/artigos/imagens';
const LIMITE_JSON = 1024 * 1024;         // 1 MB
const LIMITE_IMG = 15 * 1024 * 1024;     // 15 MB (antes de reduzir)
const LIMITE_TEXTO = 40000;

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
    const r = await fetch(base + caminho, {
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
    return r;
  }
  async function json(caminho, opts) {
    const r = await gh(caminho, opts);
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      throw Object.assign(new Error(`GitHub respondeu ${r.status} em ${caminho}: ${t.slice(0, 200)}`), { status: r.status });
    }
    return r.json();
  }
  const enc = (rel) => rel.split('/').map(encodeURIComponent).join('/');

  return {
    async ler(rel) {
      const r = await gh(`/contents/${enc(rel)}?ref=${encodeURIComponent(branch)}`, { accept: 'application/vnd.github.raw+json' });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`GitHub respondeu ${r.status} ao ler ${rel}`);
      return r.text();
    },
    async existe(rel) {
      const r = await gh(`/contents/${enc(rel)}?ref=${encodeURIComponent(branch)}`);
      if (r.status === 404) return false;
      if (!r.ok) throw new Error(`GitHub respondeu ${r.status} ao consultar ${rel}`);
      return true;
    },
    async listar() {
      const r = await gh(`/contents/${enc(PASTA)}?ref=${encodeURIComponent(branch)}`);
      if (r.status === 404) return [];
      if (!r.ok) throw new Error(`GitHub respondeu ${r.status} ao listar artigos`);
      return (await r.json()).filter((i) => i.type === 'file' && i.name.endsWith('.md') && !i.name.startsWith('_')).map((i) => i.name);
    },
    // Um único commit com todos os arquivos (texto + imagem)
    async gravar(arquivos, mensagem) {
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        const ref = await json(`/git/ref/heads/${encodeURIComponent(branch)}`);
        const pai = ref.object.sha;
        const commitPai = await json(`/git/commits/${pai}`);
        const itens = [];
        for (const a of arquivos) {
          const blob = await json('/git/blobs', { method: 'POST', body: { content: Buffer.from(a.conteudo).toString('base64'), encoding: 'base64' } });
          itens.push({ path: a.rel, mode: '100644', type: 'blob', sha: blob.sha });
        }
        const arvore = await json('/git/trees', { method: 'POST', body: { base_tree: commitPai.tree.sha, tree: itens } });
        const commit = await json('/git/commits', { method: 'POST', body: { message: mensagem, tree: arvore.sha, parents: [pai] } });
        try {
          await json(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha: commit.sha } });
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
function responder(res, status, dados) {
  const corpo = JSON.stringify(dados, null, 2);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(corpo);
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const partes = [];
    req.on('data', (c) => {
      tam += c.length;
      if (tam > LIMITE_JSON) { reject(Object.assign(new Error('Corpo da requisição grande demais (máx. 1 MB).'), { status: 413 })); req.destroy(); return; }
      partes.push(c);
    });
    req.on('end', () => {
      if (!partes.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(partes).toString('utf8'))); }
      catch { reject(Object.assign(new Error('JSON inválido.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const hash = (s) => createHash('sha256').update(String(s)).digest();

/* ---------------------------------------------------------
   Publicador
   --------------------------------------------------------- */
export function criarPublicador({ root, siteUrl, chave, modo, github, aoGravar }) {
  const armaz = modo === 'github' ? armazenamentoGitHub(github) : armazenamentoLocal(root);
  const urlArtigo = (slug) => `${siteUrl}/artigos/${slug}/`;
  const acessos = new Map();

  function autorizado(req) {
    const h = req.headers.authorization || '';
    const m = h.match(/^Bearer\s+(.+)$/i);
    return !!m && timingSafeEqual(hash(m[1].trim()), hash(chave));
  }

  // Limite simples: 60 requisições a cada 10 minutos por IP
  function limitar(req) {
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const agora = Date.now();
    const lista = (acessos.get(ip) || []).filter((t) => agora - t < 600000);
    lista.push(agora);
    acessos.set(ip, lista);
    return lista.length > 60;
  }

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
    if (p.erro) throw Object.assign(new Error(`O arquivo do artigo "${slug}" está com problema: ${p.erro}`), { status: 500 });
    return p;
  }

  async function baixarImagem(ref) {
    const link = typeof ref === 'string' ? ref : ref && ref.download_link;
    if (!link) throw Object.assign(new Error('A imagem enviada não tem link para download.'), { status: 400 });
    let u;
    try { u = new URL(link); } catch { throw Object.assign(new Error('Link da imagem inválido.'), { status: 400 }); }
    if (u.protocol !== 'https:' && !(modo === 'local' && u.protocol === 'http:')) throw Object.assign(new Error('A imagem precisa vir de um link https.'), { status: 400 });

    const r = await fetch(u, { signal: AbortSignal.timeout(20000), redirect: 'follow' });
    if (!r.ok) throw Object.assign(new Error(`Não foi possível baixar a imagem (HTTP ${r.status}). Peça para enviar a imagem de novo.`), { status: 400 });
    const tam = Number(r.headers.get('content-length') || 0);
    if (tam > LIMITE_IMG) throw Object.assign(new Error('A imagem é grande demais (máx. 15 MB).'), { status: 400 });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > LIMITE_IMG) throw Object.assign(new Error('A imagem é grande demais (máx. 15 MB).'), { status: 400 });

    // Reduz, corrige rotação e converte para WebP
    try {
      const pipe = (q) => sharp(buf, { limitInputPixels: 60e6 }).rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: q }).toBuffer();
      let out = await pipe(80);
      if (out.length > IMG_MAX_KB * 1024) out = await pipe(62);
      return out;
    } catch {
      throw Object.assign(new Error('O arquivo enviado não é uma imagem válida (use JPG, PNG ou WebP).'), { status: 400 });
    }
  }

  /* Monta o artigo a partir do pedido; com gravar=false só valida */
  async function preparar(b, gravar) {
    const titulo = String(b.titulo || '').trim();
    const slug = String(b.slug || gerarSlug(titulo)).trim();
    if (!NOME_SLUG.test(slug)) return { status: 422, erros: ['"slug" inválido: use só letras minúsculas sem acento, números e hífens.'] };

    const existente = await lerArtigo(slug);
    if (existente && !b.substituir) {
      return { status: 409, erros: [`Já existe um artigo com o endereço "${slug}" ("${existente.meta.titulo}"). Para atualizá-lo, envie "substituir": true; para criar outro, mude o título ou informe outro "slug".`], slug };
    }

    const texto = limparTexto(b.texto, titulo);
    const meta = {
      titulo,
      resumo: String(b.resumo || '').trim(),
      data: String(b.data || (existente && existente.meta.data) || hoje()).trim(),
      categoria: categoriaCanonica(b.categoria) || String(b.categoria || '').trim(),
      autor: String(b.autor || (existente && existente.meta.autor) || 'AF Advogados').trim(),
    };

    const refs = Array.isArray(b.openaiFileIdRefs) ? b.openaiFileIdRefs : [];
    const novaImagem = refs.length > 0 || !!b.imagem_url;
    const arquivos = [];

    if (novaImagem) {
      meta.imagem = `${slug}-capa.webp`;
      meta.imagem_alt = String(b.imagem_alt || '').trim();
      meta.imagem_credito = String(b.imagem_credito || '').trim();
    } else if (existente && existente.meta.imagem && !b.remover_imagem) {
      meta.imagem = existente.meta.imagem;
      meta.imagem_alt = String(b.imagem_alt || existente.meta.imagem_alt || '').trim();
      meta.imagem_credito = String(b.imagem_credito ?? existente.meta.imagem_credito ?? '').trim();
    }

    const v = validar(meta, texto);
    const erros = [...v.erros];
    for (const arq of v.imagens) {
      if (novaImagem && arq === meta.imagem) continue;
      if (!(await armaz.existe(`${PASTA_IMG}/${arq}`))) erros.push(`a imagem "${arq}" não existe no site.`);
    }
    if (erros.length) return { status: 422, erros, slug };
    meta.categoria = v.categoria;

    if (gravar && novaImagem) {
      const img = await baixarImagem(refs[0] || b.imagem_url);
      arquivos.push({ rel: `${PASTA_IMG}/${meta.imagem}`, conteudo: img });
    }
    arquivos.unshift({ rel: `${PASTA}/${slug}.md`, conteudo: serializar(meta, texto) });
    return { status: 200, slug, meta, arquivos, atualizacao: !!existente };
  }

  async function gravar(arquivos, mensagem) {
    const sha = await armaz.gravar(arquivos, mensagem);
    if (aoGravar) aoGravar();
    return sha;
  }

  const avisoPublicacao = modo === 'github'
    ? 'O site atualiza em 1 a 3 minutos.'
    : 'Modo local: gravado em conteudo/artigos/ (nada foi enviado ao GitHub).';

  /* ---- Rotas ---- */
  async function rotear(req, res, url) {
    const p = url.pathname.replace(/\/+$/, '');
    const m = req.method;

    if (p === '/api/saude' && m === 'GET') return responder(res, 200, { ok: true, modo, ativo: !!chave });
    if (p === '/api/openapi.json' && m === 'GET') return responder(res, 200, esquemaOpenAPI(siteUrl));

    if (!chave) return responder(res, 503, { erro: 'Publicador desativado: defina a variável PUBLICADOR_CHAVE.' });
    if (limitar(req)) return responder(res, 429, { erro: 'Muitas requisições. Aguarde alguns minutos.' });
    if (!autorizado(req)) return responder(res, 401, { erro: 'Chave de acesso inválida.' });

    if (p === '/api/artigos' && m === 'GET') {
      const nomes = await armaz.listar();
      const artigos = [];
      for (const n of nomes) {
        const slug = n.slice(0, -3);
        const a = await lerArtigo(slug).catch(() => null);
        if (!a) continue;
        artigos.push({ slug, titulo: a.meta.titulo, data: a.meta.data, categoria: a.meta.categoria, publicado: !ehRascunho(a.meta), url: urlArtigo(slug) });
      }
      artigos.sort((x, y) => (x.data < y.data ? 1 : -1));
      return responder(res, 200, { total: artigos.length, artigos });
    }

    if (p === '/api/artigos/validar' && m === 'POST') {
      const b = await lerCorpo(req);
      const r = await preparar(b, false);
      if (r.status !== 200) return responder(res, r.status, { valido: false, erros: r.erros, slug: r.slug });
      return responder(res, 200, { valido: true, slug: r.slug, url_prevista: urlArtigo(r.slug), atualizacao: r.atualizacao, categoria: r.meta.categoria, data: r.meta.data });
    }

    if (p === '/api/artigos' && m === 'POST') {
      const b = await lerCorpo(req);
      const r = await preparar(b, true);
      if (r.status !== 200) return responder(res, r.status, { publicado: false, erros: r.erros, slug: r.slug });
      const msg = `artigo: ${r.atualizacao ? 'atualiza' : 'publica'} "${r.meta.titulo}"`;
      await gravar(r.arquivos, msg);
      return responder(res, r.atualizacao ? 200 : 201, {
        publicado: true, atualizacao: r.atualizacao, slug: r.slug, url: urlArtigo(r.slug),
        imagem: r.meta.imagem || null, mensagem: avisoPublicacao,
      });
    }

    let mm;
    if ((mm = p.match(/^\/api\/artigos\/([a-z0-9-]+)$/)) && m === 'GET') {
      const a = await lerArtigo(mm[1]);
      if (!a) return responder(res, 404, { erro: `Artigo "${mm[1]}" não encontrado.` });
      return responder(res, 200, {
        slug: mm[1], publicado: !ehRascunho(a.meta), url: urlArtigo(mm[1]),
        titulo: a.meta.titulo, resumo: a.meta.resumo, data: a.meta.data, categoria: a.meta.categoria, autor: a.meta.autor || 'AF Advogados',
        imagem: a.meta.imagem || null, imagem_alt: a.meta.imagem_alt || null, imagem_credito: a.meta.imagem_credito || null,
        texto: a.corpo,
      });
    }

    if ((mm = p.match(/^\/api\/artigos\/([a-z0-9-]+)\/(despublicar|republicar)$/)) && m === 'POST') {
      const [, slug, acao] = mm;
      const a = await lerArtigo(slug);
      if (!a) return responder(res, 404, { erro: `Artigo "${slug}" não encontrado.` });
      const meta = { ...a.meta };
      if (acao === 'despublicar') meta.rascunho = 'true'; else delete meta.rascunho;
      await gravar([{ rel: `${PASTA}/${slug}.md`, conteudo: serializar(meta, a.corpo) }], `artigo: ${acao === 'despublicar' ? 'tira do ar' : 'publica de novo'} "${meta.titulo}"`);
      return responder(res, 200, { ok: true, slug, publicado: acao === 'republicar', url: urlArtigo(slug), mensagem: avisoPublicacao });
    }

    return responder(res, 404, { erro: 'Rota não encontrada.' });
  }

  return {
    async tratar(req, res, url) {
      try {
        await rotear(req, res, url);
      } catch (e) {
        console.error('[publicador]', e.message);
        if (!res.headersSent) responder(res, e.status && e.status < 500 ? e.status : 502, { erro: e.status && e.status < 500 ? e.message : 'Falha ao gravar o artigo. Tente de novo em instantes.', detalhe: e.status && e.status < 500 ? undefined : e.message });
      }
    },
  };
}

/* ---------------------------------------------------------
   Esquema OpenAPI (importado pelo GPT em "Ações")
   --------------------------------------------------------- */
export function esquemaOpenAPI(siteUrl) {
  const campos = {
    titulo: { type: 'string', description: 'Título do artigo (10 a 140 caracteres).' },
    resumo: { type: 'string', description: 'Resumo de 1 ou 2 frases (30 a 300 caracteres). Aparece no Google e nos cards.' },
    categoria: { type: 'string', enum: Object.keys(CATEGORIAS), description: 'Categoria do artigo.' },
    texto: { type: 'string', description: 'Texto em Markdown, sem o título. Use ## para subtítulos, listas com "-", **negrito**. Sem HTML. Mínimo de 200 caracteres.' },
    data: { type: 'string', description: 'Data AAAA-MM-DD. Se omitida, usa a data de hoje.' },
    autor: { type: 'string', description: 'Autor exibido. Padrão: AF Advogados.' },
    slug: { type: 'string', description: 'Endereço do artigo (letras minúsculas, números e hífens). Se omitido, é gerado a partir do título.' },
    substituir: { type: 'boolean', description: 'true para atualizar um artigo que já existe com o mesmo endereço.' },
    imagem_alt: { type: 'string', description: 'Obrigatório se houver imagem: descrição do que aparece na imagem.' },
    imagem_credito: { type: 'string', description: 'Opcional: crédito da imagem (ex.: "Foto: arquivo do escritório").' },
    remover_imagem: { type: 'boolean', description: 'true para retirar a imagem de capa ao atualizar.' },
    openaiFileIdRefs: { type: 'array', items: { type: 'string' }, description: 'Imagem de capa enviada pelo usuário ou gerada na conversa (apenas 1).' },
  };
  const erro = { description: 'Erro', content: { 'application/json': { schema: { type: 'object', properties: { erro: { type: 'string' }, erros: { type: 'array', items: { type: 'string' } } } } } } };
  const ok = { description: 'OK', content: { 'application/json': { schema: { type: 'object' } } } };
  const slugParam = [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' }, description: 'Endereço do artigo.' }];
  return {
    openapi: '3.1.0',
    info: { title: 'Publicador de artigos — AF Advogados', version: '1.0.0', description: 'Publica e gerencia os artigos do site da AF Advogados.' },
    servers: [{ url: siteUrl }],
    paths: {
      '/api/artigos': {
        get: { operationId: 'listarArtigos', summary: 'Lista os artigos do site', responses: { 200: ok, 401: erro } },
        post: {
          operationId: 'publicarArtigo',
          summary: 'Publica um artigo no site (só depois da aprovação explícita do usuário)',
          'x-openai-isConsequential': true,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['titulo', 'resumo', 'categoria', 'texto'], properties: campos } } } },
          responses: { 200: ok, 201: ok, 409: erro, 422: erro },
        },
      },
      '/api/artigos/validar': {
        post: {
          operationId: 'validarArtigo',
          summary: 'Confere se o artigo está no formato certo, sem publicar',
          'x-openai-isConsequential': false,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['titulo', 'resumo', 'categoria', 'texto'], properties: campos } } } },
          responses: { 200: ok, 409: erro, 422: erro },
        },
      },
      '/api/artigos/{slug}': {
        get: { operationId: 'lerArtigo', summary: 'Lê um artigo (para revisar ou editar)', parameters: slugParam, responses: { 200: ok, 404: erro } },
      },
      '/api/artigos/{slug}/despublicar': {
        post: { operationId: 'despublicarArtigo', summary: 'Tira um artigo do ar (ele continua salvo)', 'x-openai-isConsequential': true, parameters: slugParam, responses: { 200: ok, 404: erro } },
      },
      '/api/artigos/{slug}/republicar': {
        post: { operationId: 'republicarArtigo', summary: 'Publica de novo um artigo que foi tirado do ar', 'x-openai-isConsequential': true, parameters: slugParam, responses: { 200: ok, 404: erro } },
      },
    },
    components: { securitySchemes: { chave: { type: 'http', scheme: 'bearer' } }, schemas: {} },
    security: [{ chave: [] }],
  };
}
