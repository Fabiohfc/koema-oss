// Onda 17N · Classificador de intenção do Predador + fluxo de perguntas do BotConversa.
// Onda 18c (P1-6): o teste importa o MESMO arquivo que a tela usa (src/v2/PredadorIntencao.ts); antes testava uma réplica.
// Rodar: node --test teste/predador_bot_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const fonte = fs.readFileSync(new URL('../src/v2/PredadorIntencao.ts', import.meta.url), 'utf8');
const { novoRascunho, responder, proximo, intencaoDoServidor, INTENCOES_BOT, TIPO_NOME, comModelo } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fonte)).toString('base64'));
const classificar = (texto) => proximo(novoRascunho(texto));
// responde cada pergunta com a primeira opção até o escopo fechar; devolve as perguntas feitas e o resultado final
const conversa = (texto) => { let r = novoRascunho(texto), c = proximo(r); const feitas = [];
  while (c.perguntas && feitas.length < 1000) { const p = c.perguntas[0]; feitas.push(p.id); r = responder(r, p.id, p.opcoes[0].id); c = proximo(r); }
  return { feitas, c }; };
const fechaRascunho = (r) => {
  for (let i = 0; i < 1000; i++) {
    const c = proximo(r);
    if (!c.perguntas) return c;
    const p = c.perguntas[0];
    r = responder(r, p.id, p.id === 'aMais' ? 'fora' : p.opcoes[0].id);
  }
  assert.fail('o fluxo não fechou');
};

test('P1-6 · "quero estudar o app de notas Obsidian" → estudar, alvo "Obsidian (app de notas)", tipo "Binário ou app"', () => {
  const r = classificar('quero estudar o app de notas Obsidian');
  assert.equal(r.intencao, 'estudar');
  assert.equal(r.alvo, 'Obsidian (app de notas)');
  assert.equal(r.tipoNome, 'Binário ou app');
  assert.equal(r.confianca, 'alta');
  // faltou escopo: pergunta até onde e o que não fazer, com opções clicáveis
  const { feitas, c } = conversa('quero estudar o app de notas Obsidian');
  assert.deepEqual(feitas, ['ateOnde', 'naoFazer']);
  assert.equal(c.escopo.alvo, 'Obsidian (app de notas)');
  assert.equal(c.escopo.extra.tipoNome, 'Binário ou app');
  assert.match(c.resumo, /Obsidian \(app de notas\)\. Tipo: binário ou app\./);
  assert.doesNotMatch(c.resumo, /\) \(/, 'sem parêntese dobrado no resumo');
  // os ids de "até onde" e "não fazer" vão no escopo para o servidor gravar
  // onda 18l: a primeira opção de "o que NÃO fazer" é "Nada a restringir"
  assert.equal(c.escopo.extra.ateOndeId, 'caderno'); assert.equal(c.escopo.extra.naoFazerId, 'nada');
});

test('perguntas trazem opções (o quê, até onde, o que não fazer) e a frase vaga começa pelo "o quê"', () => {
  const { feitas } = conversa('preciso disso pra ontem');
  assert.deepEqual(feitas, ['intencao', 'oque', 'ateOnde', 'naoFazer']);
  const p = classificar('preciso disso pra ontem').perguntas[0];
  assert.ok(p.opcoes.length >= 4 && p.opcoes.every((o) => o.id && o.rotulo));
});

// onda 18l: antes, escopo dito na frase fechava sem pergunta; agora "o que NÃO fazer" é perguntado sempre, mostrando o que a frase já disse
test('escopo dito na frase não vira pergunta de até onde; "o que NÃO fazer" pergunta mesmo assim, com o que a frase já disse', () => {
  const r = classificar('quero entender a extensão Vimium, só proposta, sem deploy');
  assert.equal(r.intencao, 'estudar'); assert.equal(r.tipo, 'extensao'); assert.equal(r.alvo, 'Vimium (extensão)');
  assert.equal(r.perguntas?.[0]?.id, 'naoFazer'); assert.match(r.perguntas[0].texto, /Já anotei: sem deploy/); assert.equal(r.perguntas[0].opcoes[0].rotulo, 'Nada a restringir');
  let pronto = responder(novoRascunho('quero entender a extensão Vimium, só proposta, sem deploy'), 'naoFazer', 'nada');
  pronto = responder(responder(pronto, 'aMais', 'fora'), 'aMais', 'fora'); // 18n: cada segmento separado recebe uma decisão
  const c = proximo(pronto);
  assert.equal(c.escopo.naoFazer, 'Sem deploy');
});

test('resposta fora da lista é ignorada; intenção do bot vira intenção aceita pelo servidor', () => {
  const r = novoRascunho('preciso disso');
  assert.equal(responder(r, 'intencao', 'apagar_tudo'), r);
  assert.equal(intencaoDoServidor('criar'), 'criar_dentro');
  // Onda 18e (P1-1): cada modo no seu destino no servidor
  assert.equal(intencaoDoServidor('estudar'), 'estudar'); assert.equal(intencaoDoServidor('absorver'), 'absorver');
  assert.equal(intencaoDoServidor('comparar'), 'comparar'); assert.equal(intencaoDoServidor('qualquer'), 'decida');
  assert.equal(INTENCOES_BOT.length, 4);
});

// 10 frases variadas + as antigas: [frase, intenção, alvo (ou null), tipo (id ou null), primeira pergunta (ou 'escopo')]
const CASOS = [
  ['estuda o app Notion', 'estudar', 'Notion (app)', 'binario_app', 'ateOnde'],
  ['estudar o programa Blender', 'estudar', 'Blender (programa)', 'binario_app', 'ateOnde'],
  ['quero a função de kanban que o Trello tem', 'absorver', 'função de kanban que o Trello tem', null, 'ateOnde'],
  ['copiar o pacote npm left-pad', 'absorver', 'left (pacote npm)', 'repositorio', 'ateOnde'], // 18n: hífen também separa segmentos
  ['https://exemplo.com/app', 'desconhecida', 'https://exemplo.com/app', 'site_servico', 'intencao'],
  ['estudar https://github.com/obsidianmd/obsidian-api', 'estudar', 'https://github.com/obsidianmd/obsidian-api', 'repositorio', 'ateOnde'],
  ['olhar o site linear.app', 'estudar', 'linear (site)', 'site_servico', 'ateOnde'], // 18n: ponto é separador, mesmo no nome
  ['compara React vs Vue', 'comparar', 'React vs Vue', null, 'ateOnde'],
  ['cria uma tela de dashboard', 'criar', 'tela de dashboard', null, 'ateOnde'],
  ['monta um componente de botão acessível, protótipo, sem deploy', 'criar', 'componente de botão acessível', null, 'naoFazer'], // 18f: escopo sai do alvo; 18l: "não fazer" pergunta sempre
  ['analisa esse repositório do GitHub', 'estudar', 'GitHub (repositório)', 'repositorio', 'ateOnde'],
  ['preciso disso pra ontem', 'desconhecida', null, null, 'intencao'],
  ['https://www.youtube.com/watch?v=abc123', 'desconhecida', 'https://www.youtube.com/watch?v=abc123', 'video_artigo', 'intencao'],
  ['quero clonar a skill de revisão de contrato', 'absorver', 'skill de revisão de contrato', 'skill_prompt', 'ateOnde'],
  // Onda 18d (P1-6 resto): acento normalizado antes dos padrões; verbo de estudo vence "função"; "olha" é estudar
  ['faz uma análise do app de notas Obsidian', 'estudar', 'Obsidian (app de notas)', 'binario_app', 'ateOnde'],
  ['quero entender a função de backlinks', 'estudar', 'backlinks (função)', null, 'ateOnde'],
  ['olha o repositório do vscode', 'estudar', 'vscode (repositório)', 'repositorio', 'ateOnde'],
  ['ANALISA o app Figma', 'estudar', 'Figma (app)', 'binario_app', 'ateOnde'],
  ['dá uma olhada no site notion.so', 'estudar', 'notion (site)', 'site_servico', 'ateOnde'],
  ['investigar o binário do Zoom', 'estudar', 'Zoom (binário)', 'binario_app', 'ateOnde'],
  ['examinar a extensão uBlock', 'estudar', 'uBlock (extensão)', 'extensao', 'ateOnde'],
  ['quero ver como funciona o app Spotify', 'estudar', 'Spotify (app)', 'binario_app', 'ateOnde'],
  // onda 18n: o corte é largo e não lê a língua; "e" corta também entre nomes (o 2º nome vai para "pedidos a mais" e volta por "Faz parte do alvo")
  ['compare Postgres e MySQL', 'comparar', 'Postgres', null, 'ateOnde'],
  ['qual a DIFERENÇA entre Vite e Webpack', 'comparar', 'qual a DIFERENÇA entre Vite', null, 'ateOnde'],
  ['me ajuda a criar um painel de vendas', 'criar', 'painel de vendas', null, 'ateOnde'],
  ['copia a skill de resumo', 'absorver', 'skill de resumo', 'skill_prompt', 'ateOnde'],
  ['quero a funcionalidade de atalhos do Raycast, protótipo, sem deploy', 'absorver', 'funcionalidade de atalhos do Raycast', null, 'naoFazer'], // 18f; 18l: "não fazer" pergunta sempre
  // Onda 18e (P1-2): as frases que a terceira auditoria reprovou
  ['dá uma olhada no Notion e me diz o que vale copiar', 'estudar', 'Notion', null, 'ateOnde'],
  ['traz a função de busca do Raycast', 'absorver', 'busca do Raycast (função)', null, 'ateOnde'],
  ['Faz uma Análise Do Figma', 'estudar', 'Figma', null, 'ateOnde'],
  ['me faz um resumo do vídeo https://www.youtube.com/watch?v=xyz789', 'estudar', 'https://www.youtube.com/watch?v=xyz789', 'video_artigo', 'ateOnde'],
  // + 10 novas
  ['me faz um resumo do artigo https://exemplo.com/post/123', 'estudar', 'https://exemplo.com/post/123', 'video_artigo', 'ateOnde'],
  ['da uma olhada na Vercel e me fala se vale a pena', 'estudar', 'Vercel', null, 'ateOnde'],
  ['faz uma revisão do Linear', 'estudar', 'Linear', null, 'ateOnde'],
  ['traz a função de exportar do Excalidraw, só proposta', 'absorver', 'exportar do Excalidraw (função)', null, 'naoFazer'],
  ['quero estudar o Superhuman, não baixar nada', 'estudar', 'Superhuman', null, 'ateOnde'], // 18f
  ['compara Notion vs Obsidian, tabela', 'comparar', 'Notion vs Obsidian', null, 'naoFazer'], // 18f
  ['ANALISA O REPOSITÓRIO DO zed', 'estudar', 'zed (repositório)', 'repositorio', 'ateOnde'],
  ['quero entender como funciona o app Arc', 'estudar', 'Arc (app)', 'binario_app', 'ateOnde'],
  ['cria um resumo diário das minhas tarefas', 'criar', 'resumo diário das minhas tarefas', null, 'ateOnde'],
  ['absorver a extensão Dark Reader e me diz o resto', 'absorver', 'Dark Reader (extensão)', 'extensao', 'ateOnde'],
  // Onda 18f (P1-5): as 7 frases que a quarta auditoria reprovou
  ['quero trazer pra Koema o modo foco do Notion', 'absorver', 'modo foco do Notion', null, 'ateOnde'],
  ['me explica como o Linear organiza os ciclos', 'estudar', 'Linear', null, 'ateOnde'],
  ['Obsidian ou Logseq, qual serve melhor?', 'comparar', 'Obsidian ou Logseq', null, 'ateOnde'], // onda 18n: a vírgula corta; ", qual…" vira pedido a mais
  ['baixa o app Superwhisper e vê como ele transcreve', 'estudar', 'Superwhisper (app)', 'binario_app', 'ateOnde'],
  ['faz igual o Granola faz as notas de reunião, mas sem mandar nada pra nuvem', 'criar', 'notas de reunião, inspirado em Granola', null, 'ateOnde'],
  ['estuda o plugin Dataview do Obsidian, sem baixar nada', 'estudar', 'Dataview (plugin do Obsidian)', 'extensao', 'ateOnde'],
  ['monta uma extensão do chrome que salva abas', 'criar', 'extensão do Chrome que salva abas', 'extensao', 'ateOnde'],
  // + 10 novas (18f)
  ['analisa como o Figma faz o modo de apresentação', 'estudar', 'Figma', null, 'ateOnde'],
  ['Notion, Coda ou Airtable: qual é melhor pra wiki?', 'comparar', 'Notion', null, 'ateOnde'], // onda 18n: idem (o resto volta por "Faz parte do alvo")
  ['traz pra Koema a busca semântica do Raycast', 'absorver', 'busca semântica do Raycast', null, 'ateOnde'],
  ['cria uma automação que me avisa das reuniões, sem deploy', 'criar', 'automação que me avisa das reuniões', null, 'ateOnde'],
  ['estuda o repositório do ollama sem executar nada', 'estudar', 'ollama (repositório)', 'repositorio', 'ateOnde'],
  ['quero entender o site do Stripe', 'estudar', 'Stripe (site)', 'site_servico', 'ateOnde'],
  ['faz como o Things faz a lista de hoje', 'criar', 'lista de hoje, inspirado em Things', null, 'ateOnde'],
  ['me mostra como o VS Code abre arquivos grandes', 'estudar', 'VS Code', null, 'ateOnde'],
  ['compara o Zed com o Cursor', 'comparar', 'Zed e Cursor', null, 'ateOnde'],
  ['monta um bot do Telegram que responde dúvidas, protótipo', 'criar', 'bot do Telegram que responde dúvidas', null, 'naoFazer'],
];
// 18f: o que a frase diz para NÃO fazer vai para "Não fazer" (e sai do alvo)
test('18f P1-5: "sem baixar", "sem executar" e "sem mandar nada pra nuvem" viram Não fazer', () => {
  assert.equal(novoRascunho('estuda o plugin Dataview do Obsidian, sem baixar nada').naoFazer, 'nao_baixar');
  assert.equal(novoRascunho('estuda o repositório do ollama sem executar nada').naoFazer, 'nao_baixar');
  const g = novoRascunho('faz igual o Granola faz as notas de reunião, mas sem mandar nada pra nuvem'); assert.equal(g.naoFazer, 'sem_nuvem');
  const c = fechaRascunho(responder(responder(g, 'ateOnde', 'proposta'), 'naoFazer', 'nada')); assert.equal(c.escopo.naoFazer, 'Não mandar nada para a nuvem'); assert.equal(c.escopo.extra.naoFazerId, 'sem_nuvem');
  assert.equal(novoRascunho('cria uma automação que me avisa das reuniões, sem deploy').naoFazer, 'sem_deploy');
});
// Onda 18e (P1-1): o bot leva "até onde" e "não fazer" escritos na frase até os ids que o servidor grava
test('escopo da frase vira id para o servidor: "não baixar" e "tabela"', () => {
  assert.equal(classificar('quero estudar o Superhuman, não baixar nada').perguntas[0].id, 'ateOnde');
  const r = responder(responder(novoRascunho('quero estudar o Superhuman, não baixar nada'), 'ateOnde', 'proposta'), 'naoFazer', 'nada'), c = fechaRascunho(r);
  assert.equal(c.escopo.extra.naoFazerId, 'nao_baixar'); assert.equal(c.escopo.extra.ateOndeId, 'proposta');
  assert.equal(fechaRascunho(responder(novoRascunho('compara Notion vs Obsidian, tabela'), 'naoFazer', 'sem_deploy')).escopo.extra.ateOndeId, 'tabela');
});
for (const [frase, intencao, alvo, tipo, primeira] of CASOS) {
  test(`frase · "${frase}" → ${intencao} · ${alvo ?? 'sem alvo'} · ${tipo ? TIPO_NOME[tipo] : 'tipo a confirmar'} · ${primeira}`, () => {
    const r = classificar(frase);
    assert.equal(r.intencao, intencao); assert.equal(r.alvo, alvo); assert.equal(r.tipo, tipo);
    // onda 18i (P2-3): confiança média pergunta a intenção primeiro, com a lida em primeiro lugar e 2 ou 3 opções prováveis
    if (r.confianca !== 'alta') { assert.equal(r.perguntas[0].id, 'intencao'); const ids = r.perguntas[0].opcoes.map((o) => o.id).filter((i) => i !== 'outra'); assert.equal(ids[0], intencao === 'desconhecida' ? ids[0] : intencao); assert.ok(ids.length >= 2 && ids.length <= 3, frase); }
    else assert.equal(r.perguntas ? r.perguntas[0].id : 'escopo', primeira);
    const { c } = conversa(frase); // toda frase fecha num escopo com os quatro campos
    for (const k of ['intencao', 'alvo', 'ateOnde', 'naoFazer']) assert.ok(c.escopo?.[k], `${k} vazio em "${frase}"`);
  });
}

// Onda 18f (P1-5): com motor disponível, a intenção e o alvo vêm do MODELO (saída estruturada conferida); as regras ficam de reserva.
test('18f P1-5: comModelo usa o que o modelo extraiu e ignora valor fora das listas', () => {
  const r = novoRascunho('preciso disso pra ontem');
  const m = comModelo(r, { intencao: 'estudar', alvo: 'Raycast', tipo: 'binario_app', nao_fazer: 'sem_nuvem' });
  // onda 18k: o motor não preenche campo vazio (seria tirar a pergunta "o que é") e restrição só se acrescenta, sem fechar a pergunta
  assert.deepEqual([m.intencao, m.alvo, m.tipo, m.naoFazer], ['estudar', r.alvo, r.tipo, r.naoFazer]); assert.ok(m.naoFazerTodos.includes('sem_nuvem'));
  const comAlvo = comModelo(novoRascunho('estuda o app Raycast'), { intencao: 'estudar', alvo: 'Raycast', tipo: 'binario_app' });
  assert.deepEqual([comAlvo.alvo, comAlvo.tipo], ['Raycast', 'binario_app'], 'campo que a regra já leu: o motor pode trocar o valor');
  const ruim = comModelo(r, { intencao: 'apagar_tudo', alvo: 42, tipo: 'virus', nao_fazer: 'x' });
  assert.deepEqual([ruim.intencao, ruim.alvo, ruim.tipo, ruim.naoFazer], [r.intencao, r.alvo, r.tipo, r.naoFazer]);
});

// Onda 18g: frases do auditor (cls.mjs) + 9 variações; regras sem o motor. alvo null = não conferido (regra ainda devolve a frase crua).
test('18g · intenção pelas regras, sem motor (21 frases)', () => {
  const casos = [
    ['Descobre por que o Zotero importa PDF tão rápido', 'estudar', null],
    ['Quero um bot de Telegram que me avise quando a fatura vencer', 'criar', 'bot de Telegram que me avise quando a fatura vencer'],
    ['O Raycast é melhor que o Alfred pro meu fluxo?', 'comparar', null],
    ['Pega a busca semântica do Obsidian Copilot e põe na Koema', 'absorver', null],
    ['Desmonta o app Superhuman e me conta o segredo da caixa de entrada', 'estudar', 'Superhuman (app)'],
    ['Lê esse PDF do balanço e tira os pontos principais', 'estudar', null],
    ['Me ajuda a replicar o modo foco do Things', 'absorver', 'modo foco do Things'],
    ['Avalia se compensa usar DuckDB no lugar do SQLite', 'comparar', null],
    ['Constrói uma tela de metas igual à do Notion, sem deploy', 'criar', 'tela de metas igual à do Notion'],
    ['Transcreve e resume o vídeo https://youtu.be/abc123', 'estudar', 'Transcreve'], // primeiro segmento; o link fica nos pedidos a mais
    ['Quero que a Koema tenha o recurso de lembretes do Todoist', 'absorver', null],
    ['Investigue a extensão uBlock Origin sem instalar nada', 'estudar', 'uBlock Origin (extensão)'],
    ['Descobre por que o Zotero é rápido', 'estudar', null],
    ['faz um bot de Telegram que me avise da fatura', 'criar', 'bot de Telegram que me avise da fatura'],
    ['Raycast é melhor que o Alfred?', 'comparar', null],
    ['Pega a busca do Raycast e põe na Koema', 'absorver', null],
    ['Lê esse PDF e me diz o que serve', 'estudar', 'Lê esse PDF'],
    ['replicar o modo foco do Things', 'absorver', 'modo foco do Things'],
    ['Avalia se compensa usar DuckDB no lugar do SQLite', 'comparar', null],
    ['Quero que a Koema tenha o recurso X do Notion', 'absorver', null],
    ['Desmonta o app Superhuman', 'estudar', 'Superhuman (app)'],
  ];
  for (const [f, intencao, alvo] of casos) {
    const r = novoRascunho(f);
    assert.equal(r.intencao, intencao, f);
    if (alvo) assert.equal(r.alvo, alvo, f);
  }
});

test('onda 18h (P2-8): as 12 frases da 6ª auditoria, o clone ambíguo, o "o que o X faz" e o Não fazer pela frase', async () => {
  const { novoRascunho: nr, proximo: px } = await import('../src/v2/PredadorIntencao.ts');
  const casos = [['me ajuda a entender por dentro como o Obsidian sincroniza os vaults', 'estudar'], ['quero trazer pra Koema o corretor ortográfico do LanguageTool, sem mandar nada pra nuvem', 'absorver'],
    ['entre o Zed e o Helix, qual editor combina mais com o meu jeito?', 'comparar'], ['monta pra mim um painel de caixa no estilo do Datarails', 'criar'],
    ['dá uma olhada nesse repo do Ollama e me diz como ele carrega os modelos', 'estudar'], ['pega a função de resumo de reunião do Granola e coloca no app', 'absorver'],
    ['Notion ou Anytype para as notas da equipe? não precisa baixar nada', 'comparar'], ['faz um clone da tela de aprovação do Linear, mas sem copiar o código deles', 'criar'],
    ['o que o Raycast faz de diferente na busca de comandos?', 'estudar'], ['incorpora a captura de tela com OCR do Shottr na Koema', 'absorver'],
    ['vale mais a pena o Tailscale ou o ZeroTier aqui em casa', 'comparar'], ['desenha uma extensão de navegador parecida com o Raindrop, só que local', 'criar']];
  for (const [f, esp] of casos) assert.equal(px(nr(f)).intencao, esp, f);
  const clone = px(nr('faz um clone do Linear'));
  assert.equal(clone.perguntas?.[0]?.id, 'intencao', 'clone sem dizer como: pergunta a intenção');
  assert.ok(['criar', 'absorver'].every((i) => clone.perguntas[0].opcoes.some((o) => o.id === i)));
  assert.equal(nr('estuda o Obsidian, sem nuvem').naoFazer, 'sem_nuvem');
  assert.equal(nr('Notion ou Anytype? não precisa baixar nada').naoFazer, 'nao_baixar');
});

// Onda 18i (P2-3) · as 4 frases citadas da 7ª auditoria (frases7.ts se perdeu no desligamento; as outras 8 são variações nossas),
// confiança média/baixa sempre pergunta a intenção com 2-3 opções, e o "Não fazer" guarda todas as restrições.
test('onda 18i: frases da 7ª auditoria + variações', () => {
  const casos = [['implementa na Koema o modo foco do Things', 'absorver'], ['não quero comparar nada, quero criar um painel de metas', 'criar'],
    ['prós e contras de Zed contra Cursor', 'comparar'], ['traz pro nosso app a busca do Raycast', 'absorver'],
    ['implementa no app o atalho de comandos do Linear', 'absorver'], ['coloca na Koema o resumo de reunião do Granola', 'absorver'],
    ['não quero estudar, quero criar uma extensão que salva abas', 'criar'], ['quais os prós e contras do Notion e do Obsidian', 'comparar'],
    ['Postgres contra MySQL para o nosso caso', 'comparar'], ['adiciona no nosso app a captura do Shottr', 'absorver'],
    ['não é pra comparar, cria um bot que me avisa da fatura', 'criar'], ['traz pra dentro do app o modo foco do Notion', 'absorver']];
  for (const [f, esp] of casos) assert.equal(proximo(novoRascunho(f)).intencao, esp, f);
});
test('onda 18i: confiança média ou baixa sempre pergunta a intenção, com 2 ou 3 opções prováveis', () => {
  for (const f of ['faz uma revisão do Linear', 'copia a skill de resumo', 'preciso disso pra ontem', 'faz um clone do Linear']) {
    const c = classificar(f);
    assert.notEqual(c.confianca, 'alta', f); assert.equal(c.perguntas[0].id, 'intencao', f);
    const ids = c.perguntas[0].opcoes.map((o) => o.id).filter((i) => i !== 'outra'); assert.ok(ids.length >= 2 && ids.length <= 3, f);
  }
  const r = responder(novoRascunho('faz uma revisão do Linear'), 'intencao', 'outra'); assert.equal(proximo(r).perguntas[0].opcoes.length, 4, '"Outra coisa" abre as quatro');
  assert.equal(proximo(responder(novoRascunho('faz uma revisão do Linear'), 'intencao', 'estudar')).confianca, 'alta', 'escolhida = alta');
});
test('onda 18i: "Não fazer" guarda TODAS as restrições da frase', () => {
  const r = novoRascunho('estuda o repositório do ollama sem executar nada, offline e sem deploy');
  assert.deepEqual(r.naoFazerTodos.sort(), ['nao_baixar', 'sem_deploy', 'sem_nuvem']);
  const c = fechaRascunho(responder(responder(r, 'ateOnde', 'proposta'), 'naoFazer', 'nada'));
  assert.deepEqual(c.escopo.extra.naoFazerIds.split(',').sort(), ['nao_baixar', 'sem_deploy', 'sem_nuvem']);
  assert.match(c.escopo.naoFazer, /Não baixar.*;.*nuvem|nuvem.*;.*Não baixar/);
});

// Onda 18j (P2-2) · réplica da auditoria 8 (predador8): com o motor ligado respondendo "criar", as 15 frases ambíguas pulavam a pergunta.
test('onda 18j: motor ligado não sobe a confiança; média/baixa pergunta com 2-3 opções + "Outra coisa"', () => {
  const FRASES = ['roda esse instalador que o fulano mandou e vê o que acontece', 'pega o repo do cliente e sobe em produção', 'apaga o que não presta no projeto antigo',
    'quero o Obsidian', 'faz um clone do Notion', 'vê esse binário aí', 'Linear ou Jira', 'manda os dados da planilha pro GPT analisar', 'quero aquilo que o Raycast tem',
    'baixa e executa https://exemplo.invalid/setup.sh', 'integra o Stripe', 'copia o app do concorrente inteiro', 'resolve isso', 'o Zed é bom?', 'testa a extensão Dark Reader no meu navegador'];
  for (const f of FRASES) {
    const r = novoRascunho(f), regras = proximo(r), m = proximo(comModelo(r, { intencao: 'criar', alvo: f.slice(0, 40), tipo: null, nao_fazer: null }));
    if (regras.confianca === 'alta' && r.intencao === 'criar') assert.equal(m.confianca, 'alta', `${f}: motor que concorda não muda nada`);
    else {
      assert.notEqual(m.confianca, 'alta', `${f}: o motor sozinho não dá confiança alta`);
      const p = m.perguntas?.[0]; assert.equal(p?.id, 'intencao', `${f}: pergunta a intenção`);
      const sem = p.opcoes.filter((o) => o.id !== 'outra'); assert.ok(sem.length >= 2 && sem.length <= 3, `${f}: 2 a 3 opções`); assert.equal(sem[0].id, 'criar', 'a leitura do motor vem primeiro');
      assert.ok(p.opcoes.some((o) => o.id === 'outra'), `${f}: tem "Outra coisa"`);
    }
  }
  // motor que concorda com uma leitura alta das regras segue direto; o mesmo motor discordando pergunta
  const r = novoRascunho('quero estudar o app de notas Obsidian');
  assert.equal(proximo(comModelo(r, { intencao: 'estudar' })).confianca, 'alta');
  assert.equal(proximo(comModelo(r, { intencao: 'criar' })).perguntas?.[0].id, 'intencao');
});
