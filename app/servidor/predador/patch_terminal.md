# Predador P1 (D499) · patch proposto para o terminal embutido

Data: 12/11/2026. **Não aplicado.** `servidor/onda2/terminal.mjs` não foi editado (sha256 começa em `c37df697830d96b9` na leitura de 12/11, 16:10). Quem aplica é quem cuida do terminal.

## O que falta hoje

`abrir` cria a sessão com `/usr/bin/env <binário>` e nada mais: o lançador nasce sem saber do caso. O Predador precisa que a sessão comece lendo o `BRIEFING.md` da pasta.

## O acréscimo (3 trechos, 8 linhas)

1. Uma tabela **fechada** `FRASES` no servidor, com uma entrada: `predador`. O texto é constante.
2. `abrir` aceita `corpo.frase` como **id** dessa tabela. Id fora da lista, ou que não seja texto: 400. O texto da frase nunca vem do pedido.
3. A frase vira **um argumento a mais** depois do binário (`/usr/bin/env <bin> "<frase>"`), sem shell, como hoje.

Travas que entram junto: só lançador cujo id começa com `claude`; exige `BRIEFING.md` como arquivo de verdade na pasta (não link); o resumo confirmado na tela passa a mostrar a frase inteira. Sem `frase`, o resumo e os argumentos ficam **idênticos** aos de hoje (testado).

```diff
--- servidor/onda2/terminal.mjs	2026-11-12 11:59:07.619136420 -0300
+++ servidor/onda2/terminal.mjs (com o patch)	2026-11-12 16:10:45.143520501 -0300
@@ -21,6 +21,10 @@
     ['codex', 'Codex'], ['codex-p', 'Codex · codex-p'], ['opencode', 'opencode'], ['opencode-p', 'opencode · opencode-p'], ['hermes', 'Hermes'], ['hermes-agent', 'Hermes · agent'],
     ['gemini', 'Gemini'], ['dsh', 'DeepSeek harness']].map(([id, nome]) => ({ id, nome, bin: path.join(BIN, id) })),
 ];
+// Frase inicial: lista FECHADA do servidor. O cliente manda só o id; o texto nunca vem do pedido. Vira UM argumento do lançador (sem shell).
+export const FRASES = Object.freeze({
+  predador: Object.freeze({ texto: 'Leia o arquivo BRIEFING.md desta pasta e siga-o com a skill koema-predador.', lancadores: /^claude(-|$)/, exige: 'BRIEFING.md' }),
+});
 const instalado = (bin) => tenta(() => { fs.accessSync(bin, fs.constants.X_OK); return fs.statSync(bin).isFile(); }, false);
 const raizesPadrao = () => (process.env.KOEMA_UI_RAIZES_TERMINAL || HOME).split(':').filter(Boolean).map((r) => tenta(() => fs.realpathSync(r), null)).filter(Boolean);
 const tmuxReal = async (args) => { const r = await roda('tmux', args, { timeout: 5000 }); return r.ok ? r.saida : null; };
@@ -73,11 +77,14 @@
       if (!pasta || !tenta(() => fs.statSync(pasta).isDirectory(), false)) recusa(400, 'pasta inválida ou inexistente');
       if (!raizes.some((r) => pasta === r || pasta.startsWith(r + path.sep))) recusa(403, 'pasta fora das raízes liberadas para o terminal');
       if ((await sessoes()).filter((s) => s.do_app).length >= maxSessoes) recusa(409, `limite de ${maxSessoes} terminais do app; encerre um antes`);
-      const resumo = `Abrir um terminal com ${l.nome} (${l.bin}) na pasta ${pasta}. Ele roda com os seus poderes nesta máquina.`;
+      const f = corpo.frase == null ? null : (typeof corpo.frase === 'string' && Object.hasOwn(FRASES, corpo.frase) ? FRASES[corpo.frase] : recusa(400, 'frase inicial fora da lista do servidor'));
+      if (f && !f.lancadores.test(l.id)) recusa(400, 'essa frase inicial só vale para lançador Claude Code');
+      if (f && !tenta(() => fs.lstatSync(path.join(pasta, f.exige)).isFile(), false)) recusa(409, `falta o ${f.exige} nesta pasta: gere o briefing antes de abrir`);
+      const resumo = `Abrir um terminal com ${l.nome} (${l.bin}) na pasta ${pasta}${f ? `, já com a frase inicial fixa: "${f.texto}"` : ''}. Ele roda com os seus poderes nesta máquina.`;
       exigeConfirmacao(corpo, resumo);
       const nome = prefixo + crypto.randomBytes(4).toString('hex');
       // dois argumentos (env + binário): o tmux executa direto, sem passar por `sh -c`
-      if (await tmux(['new-session', '-d', '-s', nome, '-x', '120', '-y', '32', '-c', pasta, '--', '/usr/bin/env', l.bin]) === null) recusa(502, 'o tmux não criou a sessão');
+      if (await tmux(['new-session', '-d', '-s', nome, '-x', '120', '-y', '32', '-c', pasta, '--', '/usr/bin/env', l.bin, ...(f ? [f.texto] : [])]) === null) recusa(502, 'o tmux não criou a sessão');
       await tmux(['set-option', '-t', `=${nome}:`, '@kapp_lancador', l.id]);
       await tmux(['set-option', '-t', `=${nome}:`, '@kapp_pasta', pasta]);
       return { feito: resumo, sessao: nome, desfazer: { rota: '/api/k/o2/terminal/encerrar', corpo: { sessao: nome } } };
```

## Como aplicar

A forma aplicável está em `servidor/predador/patch_terminal.mjs` (`aplicar(fonte)` devolve o texto novo; falha se uma âncora não bater ou se já foi aplicado). Antes: backup de `terminal.mjs` e `restaurar.sh`.

```bash
cd ~/work/koema_canvas_v2
cp servidor/onda2/terminal.mjs servidor/onda2/terminal.mjs.bak-d499-$(date +%Y%m%d)
node -e "import('./servidor/predador/patch_terminal.mjs').then(async (m) => { const fs = await import('node:fs'); const p = 'servidor/onda2/terminal.mjs'; fs.writeFileSync(p, m.aplicar(fs.readFileSync(p, 'utf8'))); })"
node --test teste/onda2_teste.mjs teste/predador_teste.mjs
```

A frase existe em dois lugares (`FRASES.predador.texto` no terminal e `FRASE_INICIAL` em `predador/predador.mjs`), de propósito: o terminal não importa o Predador. O teste do Predador confere que são iguais.

## O que foi provado e o que não foi

| Ponto | Estado |
|---|---|
| O patch aplica no `terminal.mjs` de hoje e aplicar duas vezes falha | testado (`teste/predador_teste.mjs`, teste 22, numa cópia temporária) |
| Com `frase: "predador"`: o argumento final é a frase constante; texto livre, lista ou id desconhecido: 400; lançador que não é Claude Code: 400; sem `BRIEFING.md`: 409 | testado com tmux de mentira |
| Sem `frase`: mesmo resumo e mesmos argumentos de hoje | testado |
| `claude "<frase>"` abre a sessão interativa já com a frase | **não verificado** (nenhuma sessão real foi aberta). É a forma documentada do Claude Code; fica para a prova ao vivo |
| Os atalhos repassam o argumento | lido, não executado: `claude` é link para o binário; `claude-local`, `claude-8` e `claude-astra` têm `"$@"`; em `claude-p` **não achei** `"$@"` |
| `teste/onda2_teste.mjs` continua verde com o patch | **não rodado** (o patch não foi aplicado) |
| Os ganchos da sessão (guarda de saída) carregam numa sessão aberta pelo app | **não verificado** (já era ponto aberto da revisão de segurança) |

## Enquanto o patch não entra

O despacho já devolve `frase` no resultado. A tela mostra o botão "copiar a frase", abre o terminal na pasta do caso pela rota de hoje (sem `frase` no corpo) e o Fábio cola.
