# AF Advogados | Site Institucional

Site institucional one-page do escritório **AF Advogados — Advocacia Bancária** (Santarém — PA), com seção de artigos e uma área de publicação (`/admin`) protegida por senha.

## Estrutura

```
index.html              página inicial (com marcadores layout:* e artigos:*)
css/ js/ img/ video/    estilos, scripts, imagens e vídeo do site
conteudo/artigos/       um arquivo .md por artigo (+ imagens/), ver _modelo.md
scripts/build.mjs       gera o site em dist/ (páginas dos artigos, lista, cards, sitemap)
scripts/artigos-lib.mjs regras dos artigos (usadas pelo build e pelo Publicador)
admin/                  página /admin (login, colar o bloco do ChatGPT, prévia, publicar) e prompt-chatgpt.md
api/publicador.mjs      API /api/* usada pela página /admin
server.js               serve dist/, a página /admin e a API (Railway e uso local)
```

## Comandos

```bash
npm install      # instala dependências (sharp)
npm run dev      # local: gera o site, serve em http://localhost:5500 e atualiza ao salvar
npm run build    # só gera dist/
npm start        # produção (Railway): serve dist/ e a API
```

## Variáveis de ambiente

Veja `.env.example`. Em produção (Railway): `SITE_URL`, `PUBLICADOR_MODO=github`, `ADMIN_SENHA`, `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH`.
Sem `ADMIN_SENHA`, a área de publicação fica desativada e o site funciona normalmente.

## Artigos

- Cada artigo é `conteudo/artigos/<endereco>.md`, com bloco de dados (título, resumo, data, categoria, imagem…) e texto em Markdown.
- Artigo com erro não é publicado: o build falha e a versão anterior continua no ar.
- `rascunho: true` mantém o artigo salvo e fora do site.
- Publicação pelo `/admin`: o advogado escreve no ChatGPT com o prompt de `admin/prompt-chatgpt.md` (também disponível na aba "Prompt do ChatGPT"), cola o bloco, confere a prévia e publica. Cada publicação é um commit neste repositório.

## Contato

- WhatsApp / telefone: (93) 99100-1910
- E-mail: figueiralaw@gmail.com
- Travessa Turiano Meira, 683, Altos — Prainha, Santarém — PA, CEP 68005-430
