# AF Advogados | Site Institucional

Site institucional one-page do escritório **AF Advogados — Advocacia Bancária** (Santarém — PA).

Feito em HTML, CSS e JavaScript puros, sem frameworks nem etapa de build.

## Estrutura

```
index.html        página única
css/style.css     estilos (paleta preto quente / creme / dourado, Red Hat Display)
js/main.js        interações e animações
img/              imagens em WebP
video/logo-loop.mp4   animação da logo (seção Sobre)
```

## Seções

| Âncora | Seção |
|---|---|
| `#inicio` | Hero: troca das áreas de atuação (automática a cada 6 s, com pausa) |
| `#sobre` | Quem somos |
| `#areas` | 8 áreas de atuação em cards |
| `#diferenciais` | Área em destaque (Golpes e Fraudes Financeiras) e diferenciais |
| `#socios` | Sócio fundador |
| `#contato` | WhatsApp, telefone, e-mail, endereço com mapa e formulário (envia pelo WhatsApp) |

## Recursos

- Seções empilhadas em "folha" no desktop (hero → sobre → áreas → destaque), desligadas no celular e com `prefers-reduced-motion`.
- Revelação de títulos linha a linha, fotos com `clip-path`, contadores e cards de vidro.
- Menu com destaque deslizante; menu em tela cheia no celular; botão de WhatsApp fixo no celular.
- O conteúdo aparece mesmo se o JavaScript falhar.
- Navegação por teclado, textos alternativos e HTML semântico.

## Rodar localmente

Abra o `index.html` no navegador ou sirva a pasta com qualquer servidor estático, por exemplo:

```bash
npx serve .
```

## Contato

- WhatsApp / telefone: (93) 99100-1910
- E-mail: figueiralaw@gmail.com
- Travessa Turiano Meira, 683, Altos — Prainha, Santarém — PA, CEP 68005-430
