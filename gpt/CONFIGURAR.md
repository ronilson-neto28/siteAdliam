# Configurar o GPT "AF Artigos"

O GPT roda na conta do ChatGPT do advogado e publica no site pelo Publicador
(rotas `/api/...` do `server.js`). **Não é preciso chave de API da OpenAI.**

Os nomes dos menus do ChatGPT e do GitHub mudam com o tempo; se algum
não bater exatamente, procure a opção equivalente.

---

## Parte 1 — Programador (GitHub e Railway)

### 1.1 Criar a chave do GitHub (restrita ao repositório)
1. GitHub → foto do perfil → **Settings** → **Developer settings** →
   **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Token name:** `publicador-site-af` · **Expiration:** 1 ano (anote a data para renovar).
3. **Repository access:** *Only select repositories* → `siteAdliam`.
4. **Permissions → Repository permissions → Contents:** *Read and write*.
   (Metadata: read-only é marcado sozinho. Não marque mais nada.)
5. **Generate token** e copie o valor (`github_pat_...`). Ele só aparece uma vez.

### 1.2 Gerar a senha do Publicador
No terminal:
```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```
Guarde o resultado: ele vai no Railway e no GPT.

### 1.3 Variáveis no Railway
Serviço do site → **Variables** → adicione:

| Variável | Valor |
|---|---|
| `PUBLICADOR_MODO` | `github` |
| `PUBLICADOR_CHAVE` | a senha do passo 1.2 |
| `GITHUB_TOKEN` | o token do passo 1.1 |
| `GITHUB_REPO` | `ronilson-neto28/siteAdliam` |
| `GITHUB_BRANCH` | `main` |
| `SITE_URL` | o endereço público do site, com `https://` e sem barra no final |

Depois do deploy, abra `https://SEU-SITE/api/saude`. Deve aparecer
`"modo": "github"` e `"ativo": true`.

---

## Parte 2 — Na conta do ChatGPT do advogado
Faça junto com ele (presencialmente ou compartilhando a tela). Não é preciso
pedir a senha nem a chave de API dele.

1. Em chatgpt.com → **GPTs** → **Criar** → aba **Configurar**.
2. **Nome:** `AF Artigos`
   **Descrição:** `Escreve e publica artigos informativos no site da AF Advogados.`
3. **Instruções:** cole o conteúdo de `gpt/instrucoes.md`.
4. **Iniciadores de conversa** (sugestões):
   - `Escreva um artigo sobre negativação indevida`
   - `Quais artigos estão publicados?`
   - `Quero corrigir um artigo`
5. **Recursos:** deixe ligada a **Geração de imagens**. Pesquisa na web é
   opcional.
6. **Ações** → **Criar nova ação**:
   - **Importar do URL:** `https://SEU-SITE/api/openapi.json`
   - **Autenticação:** *Chave de API* → tipo **Bearer** → cole a senha do passo 1.2.
   - Política de privacidade: só é exigida para GPTs públicos.
7. **Criar/Salvar** → compartilhamento: **Somente eu**.
   **Nunca** deixe "Qualquer pessoa com o link": quem tiver o link poderia publicar.

---

## Parte 3 — Teste
1. No GPT: "Quais artigos estão publicados?" → deve listar os artigos.
2. Peça um artigo curto, aprove e confirme o botão de publicação.
3. Em 1 a 3 minutos o artigo aparece no site, e o commit aparece no GitHub.
4. Se quiser, tire do ar pelo GPT ("tire do ar o artigo ...").

---

## Manutenção
- **Trocar a senha do Publicador:** altere `PUBLICADOR_CHAVE` no Railway e atualize
  a autenticação da ação no GPT.
- **Token do GitHub vencido:** gere outro (passo 1.1) e atualize `GITHUB_TOKEN`.
- **Desfazer uma publicação:** cada artigo é um commit; use `git revert` ou peça
  ao GPT para tirar do ar.
- **Testar localmente:** `npm run dev` usa o `.env` em modo `local`
  (grava em `conteudo/artigos/` sem tocar no GitHub).
