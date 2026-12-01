# Estúdio de design · espec do módulo de prova da Forja (menor versão)

Não é o produto do DESENHO 12.4 (gerar peça, guardar versão, comentar, exportar): aquilo escreve arquivo e conversa com o motor,
e por isso pede decisão própria. Esta é a menor versão que cabe em **só tela + leitura**, para provar o fluxo de ponta a ponta.

## Direção (protocolo `koema-design-pack`, passo 1)

1. Para quem e qual a única ação: o Fábio, escolhendo uma combinação de tokens da casa (tema, cor de destaque, raio, tamanho do texto).
2. A coisa em destaque: a **amostra** (um cartão com título, texto, dois botões e um selo) desenhada com a combinação escolhida.
3. Botões da casa para app interno: variação 2, movimento 0, densidade 5. Sem animação (nada a entender melhor com ela).

## Espec estruturada (o que `validaEspec` confere; é esta que o teste lê)

```json
{
  "nome": "estudio-design",
  "titulo": "Estúdio de design",
  "rotulo": "Estúdio",
  "descricao": "Mostra os tokens e a paleta da casa e deixa experimentar combinações na própria tela, sem salvar nada.",
  "mostra": [
    "uma amostra (cartão com título, texto, botões e selo) desenhada com a combinação escolhida",
    "controles de tema, cor de destaque, raio e tamanho do texto",
    "a combinação em uso por extenso e o contraste do botão principal, com o aviso quando fica abaixo de AA",
    "atrás de um clique: a lista de tokens da casa com o valor no tema em uso"
  ],
  "leituras": [],
  "nao_faz": [
    "não salva nem exporta a combinação: fechou a tela, volta ao padrão",
    "não lê nem altera a aparência do app: os tokens são uma cópia que viaja dentro do módulo",
    "não gera peça nova, não fala com o motor, não usa a rede"
  ]
}
```

## Plano de arquivos (o que o cartão de plano mostra)

```json
{ "arquivos": [
  { "caminho": "index.html", "proposito": "entrada da tela: cabeçalho, amostra, área dos controles e lista de tokens dobrada" },
  { "caminho": "tokens.css", "proposito": "cópia dos tokens da casa (claro e escuro); único arquivo com valor literal de cor" },
  { "caminho": "tela.css", "proposito": "layout e estilo, só por token" },
  { "caminho": "tela.js", "proposito": "monta os controles, aplica a combinação na amostra, calcula o contraste e lista os tokens" }
] }
```

## Sistema e tokens (passo 2)

- Sistema: o do app (`src/tokens.css`, prefixo `--k-*`). O quadro do módulo tem origem opaca e não enxerga o estilo do app, então
  `tokens.css` leva uma **cópia** dos valores. O teste da Forja compara a cópia com `src/tokens.css` e fica vermelho se divergirem.
- Critério: nenhuma cor literal fora de `tokens.css` (`grep -nE '#[0-9a-fA-F]{3,8}' modulo/` não acha nada; `rgb(` só aparece em volta de `var(--k-…)`).
- O tema inicial segue o do sistema (`prefers-color-scheme`), não o do app: o módulo não tem como ler o tema do app.

## Revisão (passos 4 e 5), feita no exemplo escrito à mão em `modulo/`

- Teclado: todo controle é `radio` nativo dentro de `fieldset` com `legend`; a lista de tokens é `details/summary`. Foco visível por `:focus-visible`.
- Rótulo em todo controle; a combinação em uso é anunciada (`aria-live="polite"`).
- Menor texto 12 px; alvo de clique na altura de linha da casa (32 px).
- Responsivo conferido por print em 390, 768 e 1280, claro e escuro: sem rolagem horizontal, nada cortado.
- Contraste: o texto da tela usa os tokens de texto da casa (AA medido no próprio `src/tokens.css`). O botão "Principal" da amostra pode ficar
  abaixo de AA conforme a combinação (azul no escuro dá 3,1:1): é o que a tela existe para mostrar, e ela avisa por extenso.
- Não rodou: auditor hostil independente com print (passo 5 do pacote). Roda na prova ao vivo, sobre o que o motor construir.

## O que a versão seguinte pediria (cada item é decisão própria)

- Ler o tema e os tokens vivos do app: leitura nova no catálogo (`aparencia.tokens`).
- Salvar ou exportar a combinação: módulo que escreve.
- Gerar a peça a partir de um pedido: módulo com ferramenta ou com servidor.

`modulo/` não traz `manifesto.json`: quem gera o manifesto, com o sha256 de cada arquivo, é a Forja (etapa 4).
