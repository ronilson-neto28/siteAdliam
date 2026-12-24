/* =========================================================
   Servidor do site (Railway e uso local)
   - Serve a pasta dist/ gerada por scripts/build.mjs
   - Se dist/ não existir, gera antes de iniciar
   - Com --watch, gera de novo a cada alteração (uso local)
   ========================================================= */
import http from 'node:http';
import { createReadStream, existsSync, statSync, watch } from 'node:fs';
import { join, extname, normalize, sep, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarPublicador } from './api/publicador.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 5500;
const WATCH = process.argv.includes('--watch');
const SITE_URL = (process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const MODO = process.env.PUBLICADOR_MODO || (process.env.GITHUB_TOKEN ? 'github' : 'local');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
};

function build() {
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build.mjs')], { stdio: 'inherit', env: process.env });
  return r.status === 0;
}

if (WATCH || !existsSync(join(DIST, 'index.html'))) {
  if (!build() && !existsSync(join(DIST, 'index.html'))) process.exit(1);
}

if (MODO === 'github' && !process.env.GITHUB_TOKEN) {
  console.error('  PUBLICADOR_MODO=github exige a variável GITHUB_TOKEN.');
  process.exit(1);
}
const publicador = criarPublicador({
  root: ROOT,
  siteUrl: SITE_URL,
  senha: process.env.ADMIN_SENHA || '',
  modo: MODO,
  github: {
    token: process.env.GITHUB_TOKEN,
    repo: process.env.GITHUB_REPO || 'ronilson-neto28/siteAdliam',
    branch: process.env.GITHUB_BRANCH || 'main',
  },
  // No modo local sem --watch, gera o site de novo após gravar
  aoGravar: MODO === 'local' && !WATCH ? build : null,
});

function enviar(req, res, arquivo, status = 200) {
  const st = statSync(arquivo);
  const ext = extname(arquivo).toLowerCase();
  const headers = {
    'Content-Type': TIPOS[ext] || 'application/octet-stream',
    'Cache-Control': WATCH ? 'no-store' : ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Accept-Ranges': 'bytes',
  };

  // Range (necessário para vídeo no Safari/iOS)
  const range = req.headers.range && status === 200 ? req.headers.range.match(/^bytes=(\d*)-(\d*)$/) : null;
  if (range) {
    let ini = range[1] === '' ? st.size - Number(range[2]) : Number(range[1]);
    let fim = range[1] !== '' && range[2] !== '' ? Number(range[2]) : st.size - 1;
    if (isNaN(ini) || ini < 0 || ini >= st.size || fim < ini) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      return res.end();
    }
    fim = Math.min(fim, st.size - 1);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${ini}-${fim}/${st.size}`, 'Content-Length': fim - ini + 1 });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(arquivo, { start: ini, end: fim }).pipe(res);
  }

  res.writeHead(status, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(arquivo).pipe(res);
}

function naoEncontrado(req, res) {
  const p404 = join(DIST, '404.html');
  if (existsSync(p404)) return enviar(req, res, p404, 404);
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404 - Página não encontrada');
}

const servidor = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return publicador.tratar(req, res, url);
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      return res.end();
    }
    const caminho = decodeURIComponent(url.pathname);
    const arquivo = normalize(join(DIST, caminho));
    if (arquivo !== DIST && !arquivo.startsWith(DIST + sep)) {
      res.writeHead(403);
      return res.end();
    }

    if (existsSync(arquivo) && statSync(arquivo).isDirectory()) {
      if (!caminho.endsWith('/')) {
        res.writeHead(301, { Location: caminho + '/' + url.search });
        return res.end();
      }
      const idx = join(arquivo, 'index.html');
      return existsSync(idx) ? enviar(req, res, idx) : naoEncontrado(req, res);
    }
    if (existsSync(arquivo) && statSync(arquivo).isFile()) return enviar(req, res, arquivo);
    return naoEncontrado(req, res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Erro interno');
  }
});

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\n  A porta ${PORT} já está em uso. O site provavelmente já está rodando em http://localhost:${PORT}\n  (para usar outra porta: set PORT=3000 && npm run dev)\n`);
    process.exit(1);
  }
  throw e;
});

servidor.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Site rodando em http://localhost:${PORT}${WATCH ? '  (atualiza sozinho ao salvar arquivos)' : ''}`);
  console.log(`  Área de publicação: ${process.env.ADMIN_SENHA ? `http://localhost:${PORT}/admin/ (modo ${MODO})` : 'DESATIVADA (defina ADMIN_SENHA)'}\n`);
});

// Uso local: gera o site de novo quando algo muda
if (WATCH) {
  let t;
  const ignorar = /^(dist|\.git|node_modules)([\\/]|$)/;
  watch(ROOT, { recursive: true }, (_ev, nome) => {
    if (!nome || ignorar.test(nome)) return;
    clearTimeout(t);
    t = setTimeout(() => { console.log(`  Alteração em ${nome}, gerando de novo…`); build(); }, 250);
  });
}
