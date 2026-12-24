# AF Advogados | Site Institucional

Site institucional one-page do escritório **AF Advogados — Advocacia Bancária** (Santarém — PA), com seção de artigos publicada a partir de arquivos de texto e um Publicador usado pelo GPT do escritório.

## Estrutura

```
index.html              página inicial (com marcadores layout:* e artigos:*)
css/ js/ img/ video/    estilos, scripts, imagens e vídeo do site
conteudo/artigos/       um arquivo .md por artigo (+ imagens/), ver _modelo.md
scripts/build.mjs       gera o site em dist/ (páginas dos artigos, lista, cards, sitemap)
scripts/artigos-lib.mjs regras dos artigos (usadas pelo build e pelo Publicador)
api/publicador.mjs      API /api/* usada pelo GPT para publicar artigos
server.js               serve dist/ e a API (Railway e uso local)
gpt/                    instruções do GPT e guia de configuração (CONFIGURAR.md)
```

## Comandos

```bash
npm install      # instala dependências (sharp)
npm run dev      # local: gera o site, serve em http://localhost:5500 e atualiza ao salvar
npm run build    # só gera dist/
npm start        # produção (Railway): serve dist/ e a API
```

## Variáveis de ambiente

Veja `.env.example`. Em produção (Railway): `SITE_URL`, `PUBLICADOR_MODO=github`, `PUBLICADOR_CHAVE`, `GITHUB_TOKEN`, `GITHUB_REPO`, `GITHUB_BRANCH`.
Sem `PUBLICADOR_CHAVE`, a API fica desativada e o site funciona normalmente.

## Artigos

- Cada artigo é `conteudo/artigos/<endereco>.md`, com bloco de dados (título, resumo, data, categoria, imagem…) e texto em Markdown.
- Artigo com erro não é publicado: o build falha e a versão anterior continua no ar.
- `rascunho: true` mantém o artigo salvo e fora do site.
- O GPT "AF Artigos" publica pelo Publicador; cada publicação é um commit neste repositório. Configuração em [gpt/CONFIGURAR.md](gpt/CONFIGURAR.md).

## Contato

- WhatsApp / telefone: (93) 99100-1910
- E-mail: figueiralaw@gmail.com
- Travessa Turiano Meira, 683, Altos — Prainha, Santarém — PA, CEP 68005-430
