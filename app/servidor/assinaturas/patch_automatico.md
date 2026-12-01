# Patch proposto: o Automático passa a poder escolher assinatura (D503)

**Não aplicado.** Arquivo: `servidor/assinaturas/patch_automatico.diff` (mexe em `servidor/modelos/escolher.mjs` e `servidor/modelos/loja.mjs`).
Feito contra `escolher.mjs` sha256 `23486bec8de51528…` e `loja.mjs` sha256 `a2fbcdb9db65f2c6…` (12/11/2026).

Aplicar, a partir da raiz da cópia, depois de backup:

```sh
patch -p1 --dry-run < servidor/assinaturas/patch_automatico.diff && patch -p1 < servidor/assinaturas/patch_automatico.diff
node --test teste/modelos_auto_teste.mjs teste/assinaturas_teste.mjs
```

## O que muda

`escolher.mjs`:
1. Importa `proporAssinatura` de `../assinaturas/automatico.mjs` (função pura).
2. **R0 passa a decidir.** Antes do motor local ser consultado, a escolha pergunta à função: há assinatura fixada (`modo: "assinatura:<id>"`) ou apontada pela tabela `politica.assinaturas` para a classe do pedido?
   - assinatura fixada e conversa confidencial: recusa explicada, regra `R0`, nada é enviado;
   - tabela aponta assinatura e conversa confidencial: fica no modelo local, com aviso;
   - assinatura sem login, não instalada ou classe fixa (visão, leitura longa, compactação, juiz): fica no local, com aviso;
   - caso contrário: responde a assinatura, regra `RA`, `motor: "assinatura"`.
3. A linha sob a resposta deixa de dizer sempre "local": diz "assinatura" quando for.
4. Conserto da marca: "Business Plan" e "Plano de Negócios" passam a marcar com qualquer caixa (hoje só em minúsculas).

`loja.mjs`:
1. `criarModelos` ganha o parâmetro `assinaturas` (função que devolve a lista do catálogo); o `estado()` leva essa lista para a escolha.
2. `definirModo` aceita `assinatura:<id>` além de `auto` e de modelo do catálogo.
3. O texto fixo de R0 na tela Política deixa de dizer "não há motor de nuvem".

Sem tabela `politica.assinaturas` e sem modo fixado em assinatura, **nada muda**: o Automático segue só local.

## Para ligar (além do patch)

```js
// koema-ui.mjs, na criação da loja
const MODELOS_LOJA = criarModelos({ ..., assinaturas: () => ASSINATURAS.catalogo().then((c) => c.assinaturas) });
```

E a tabela, por enquanto, é uma chave escrita à mão no arquivo de política (o `router.py` ignora chave que não conhece, como já faz com `tabela`):

```json
"assinaturas": { "codigo": "claude" }
```

## O que foi conferido

- O patch aplica limpo numa cópia da árvore (`patch -p1`), e os 16 testes de `teste/modelos_auto_teste.mjs` seguem passando com ele.
- Ensaio de 9 verificações na cópia: tabela leva código para a assinatura; BP no texto ou marca da sessão seguram no local; assinatura fixada + confidencial dá recusa `R0`; `claude-local` fixado atende confidencial; sem tabela, mesma decisão de antes.
- A função `proporAssinatura` tem teste próprio em `teste/assinaturas_teste.mjs`.

## O que falta decidir ou fazer

- **Quem enche a tabela.** Não há rota para editar `politica.assinaturas`, nem régua de evidência como a da tabela de modelos locais (avaliação medida). Hoje qualquer classe pode apontar para qualquer assinatura instalada.
- `fecharTurno` grava o modelo que o motor devolveu; com assinatura não há esse nome (o programa não informa em modo texto). A linha mostraria "o motor não informou o modelo".
- A ponte ainda precisa chamar o executor quando a decisão for `motor: "assinatura"` (INTEGRACAO.md, seção 3).
- Nunca rodou numa ponte de verdade.
