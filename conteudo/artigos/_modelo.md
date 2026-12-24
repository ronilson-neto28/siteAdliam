---
# MODELO DE ARTIGO — este arquivo NÃO é publicado (começa com "_").
#
# Para criar um artigo, crie um arquivo nesta pasta com o nome no formato:
#   palavras-do-titulo.md   (só letras minúsculas sem acento, números e hífens)
# O nome do arquivo vira o endereço: /artigos/palavras-do-titulo/
#
# Campos obrigatórios:
#   titulo     10 a 140 caracteres
#   resumo     30 a 300 caracteres (aparece no Google e nos cards)
#   data       AAAA-MM-DD
#   categoria  uma destas:
#              Direito bancário, Empréstimos consignados, Financiamento de veículos,
#              Golpes e fraudes, Cobranças indevidas, Passivo bancário,
#              Execução bancária, Negativações indevidas, Seguros e previdência
# Opcionais:
#   autor      padrão: AF Advogados
#   rascunho   true = não publica
#   imagem          capa do artigo: nome de um arquivo em conteudo/artigos/imagens/
#                   (.jpg, .png ou .webp; até 800 KB; horizontal, de preferência 1600x900)
#   imagem_alt      obrigatório se houver imagem: descrição do que aparece nela
#   imagem_credito  opcional: crédito ou fonte da imagem
#
# Texto (abaixo do segundo "---"), em Markdown:
#   ## Subtítulo        ### Subtítulo menor
#   - item de lista     1. item numerado
#   > citação           **negrito**   *itálico*   [link](https://...)
#   ![Legenda da imagem](arquivo.webp)   imagem no meio do texto (linha própria;
#                                        o arquivo fica em conteudo/artigos/imagens/)
#   Linha em branco separa parágrafos. HTML não é aceito.
titulo: Título do artigo
resumo: Uma ou duas frases que resumem o artigo.
data: 2026-01-01
categoria: Direito bancário
autor: AF Advogados
rascunho: true
---
Primeiro parágrafo do artigo.

## Um subtítulo

Mais um parágrafo.
