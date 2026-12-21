// Motor de mentira da rodada 6 (harness na tela), SEM GPU: imita o llama-swap (/running, /v1/models, /upstream/<m>/props) e responde
// por ROTEIRO, escolhido por palavras do último pedido do Fábio (o trecho antes do bloco [ESTADO] que o harness cola na mensagem).
// Cada roteiro existe para provar uma peça da tela: escrita, pendência, plano, fila (resposta lenta), falha na árvore, janela cheia.
// SIM_PORTA (padrão 3043) · SIM_JANELA (tokens que "cabem", padrão 8000).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
let _regras = null; // as regras da tela (src/v2/PredadorIntencao.ts), carregadas uma vez
const regrasIntencao = async () => (_regras ||= await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fs.readFileSync(new URL('../src/v2/PredadorIntencao.ts', import.meta.url), 'utf8'))).toString('base64')));
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const JANELA = Number(process.env.SIM_JANELA || 8000), MODELO = 'simulado-teste';
const vazios = {}; // rodada 10B: quantas vezes cada pedido "vazio uma vez" já foi atendido
let atual = MODELO; // o modelo "pronto": muda quando a tela pede a troca (carga simulada, sem GPU)
const d = (delta, extra = {}) => ({ model: atual, choices: [{ delta }], ...extra }); // o motor de verdade devolve o nome do modelo em cada pedaço
const chama = (i, name, args) => d({ tool_calls: [{ index: i, id: `c${i}`, function: { name, arguments: JSON.stringify(args) } }] });
const sse = async (res, objs, atraso = 0) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const o of objs) { if (atraso) await dorme(atraso); if (res.destroyed) return; res.write(`data: ${JSON.stringify(o)}\n\n`); }
  res.end('data: [DONE]\n\n');
};
http.createServer(async (req, res) => {
  // SIM_OCIOSO (onda26a, defeito 1): simula o motor embutido NO AR mas sem nada carregado (como logo depois de abrir o app),
  // sem mexer no resto (chat e /v1/models continuam respondendo normalmente).
  if (req.url === '/running') return res.end(JSON.stringify({ running: process.env.SIM_OCIOSO === '1' ? [] : [{ model: atual, name: atual === MODELO ? 'Motor simulado (teste, sem GPU)' : 'Simulado rápido', state: 'ready', ttl: 0, proxy: '' }] }));
  const sobe = /^\/upstream\/([\w.-]+)\/health$/.exec(req.url);
  if (sobe) { setTimeout(() => { atual = sobe[1]; }, 800); return res.end('ok'); }
  // SIM_EXTRA (rodada 7): um segundo modelo, não carregado, para a tela Modelos ter o que oferecer; /upstream/<extra>/health "carrega" (troca o pronto)
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: MODELO, name: 'Motor simulado (teste, sem GPU)', status: { value: atual === MODELO ? 'loaded' : 'unloaded' } }, ...(process.env.SIM_EXTRA ? [{ id: process.env.SIM_EXTRA, name: 'Simulado rápido', status: { value: atual === MODELO ? 'unloaded' : 'loaded' } }] : [])] }));
  if (/^\/upstream\/[\w.-]+\/props$/.test(req.url)) return res.end(JSON.stringify({ default_generation_settings: { n_ctx: JANELA } }));
  let b = ''; for await (const p of req) b += p;
  const corpo = JSON.parse(b || '{}'), msgs = corpo.messages || [], tem = new Set((corpo.tools || []).map((t) => t.function.name));
  // Onda 22: prova da identidade que de fato chegou ao motor (opt-in, arquivo só do ensaio).
  if (process.env.SIM_PEDIDOS) fs.appendFileSync(process.env.SIM_PEDIDOS, JSON.stringify(corpo) + '\n');
  // pedido sem fluxo (rodada 10, "verificar com uma inferência real"): resposta inteira em JSON, como o motor de verdade
  // onda 18f (P1-5): pedido de intenção do Predador (marca KOEMA_INTENCAO_V1): o "modelo" simulado lê a frase com as MESMAS regras da
  // tela e devolve o JSON pedido. "[sem formato]" na frase devolve texto fora do formato (prova a reserva das regras).
  if (!corpo.stream && String(msgs[0]?.content || '').startsWith('KOEMA_INTENCAO_V1')) {
    const frase = String(msgs.at(-1)?.content || '');
    if (/\[sem formato\]/.test(frase)) return res.end(JSON.stringify({ model: atual, choices: [{ message: { role: 'assistant', content: 'não sei responder em JSON' } }] }));
    const r = (await regrasIntencao()).novoRascunho(frase);
    // O simulador cumpre o contrato do prompt do MODELO ("A e B"). A regra
    // de reserva pode conservar "A ou B" desde 18n, sem mudar esse contrato.
    const alvo = r.intencao === 'comparar' ? r.alvo.replace(/\s+ou\s+/gi, ' e ') : r.alvo;
    const saida = { intencao: r.intencao || 'estudar', alvo: alvo || frase.slice(0, 80), tipo: r.tipo, nao_fazer: r.naoFazer };
    return res.end(JSON.stringify({ model: atual, choices: [{ message: { role: 'assistant', content: JSON.stringify(saida) } }], usage: { completion_tokens: 30 } }));
  }
  if (!corpo.stream) return res.end(JSON.stringify({ model: atual, choices: [{ message: { role: 'assistant', content: 'ok' } }], usage: { completion_tokens: 1 } }));
  const iUser = msgs.map((m) => m.role).lastIndexOf('user');
  const pedido = String(msgs[iUser]?.content || '').split('[ESTADO')[0].toLowerCase();
  const voltou = msgs.slice(iUser + 1).filter((m) => m.role === 'tool').map((m) => String(m.content));
  const cheio = /encha o contexto/.test(pedido);
  // uso "medido": cresce com o tamanho do que foi enviado; "encha o contexto" devolve 90% da janela (aciona aviso e compactação)
  const fim = (texto) => d({ content: texto }, { timings: { predicted_per_second: 12.5, predicted_n: 40, prompt_n: cheio ? Math.round(JANELA * 0.9) - 40 : Math.round(JSON.stringify(msgs).length / 4), cache_n: 0 } });
  if (voltou.length) { // já há resultado de ferramenta neste turno: responde pelo que o servidor devolveu, sem inventar sucesso
    const ok = voltou.filter((t) => !/"ok":\s*false|"erro"/.test(t)).length, lido = /"terminal":"([\w-]+)"/.exec(voltou.join('\n'))?.[1];
    const resp = voltou.map((t) => { try { return JSON.parse(t); } catch { return null; } }).find((o) => o && (typeof o.resposta === 'string' || o.sem_resposta)); // onda modelos (item 1): resultado de `perguntar`
    if (resp) return sse(res, [fim(resp.sem_resposta ? 'Fiquei sem resposta e segui sem esse dado. (motor simulado)' : `Você respondeu: ${resp.resposta}. Sigo com isso. (motor simulado)`)]);
    const plan = /arquivo: [^\n]*? · aba: [^\n]*? · intervalo: [A-Z]+\d+:[A-Z]+\d+/.exec(voltou.join('\n'))?.[0]; // onda modelos (item 8): a resposta cita aba e intervalo como a ferramenta devolveu
    if (plan) return sse(res, [fim(`Li a planilha (${plan}). A margem é ${/B3\t=SUM\(B1:B2\)\t→ ([\d.,-]+)/.exec(voltou.join('\n'))?.[1] ?? 'não achada'}, pela fórmula =SUM(B1:B2) em B3. (motor simulado)`)]);
    const mcp = /fonte=mcp(?:_ler|:[\w.-]+)⟧[\s\S]*?(NOTA-SINTETICA-MCP[^\n\\"]*|eco: [^\n\\"]*)/.exec(voltou.join('\n'))?.[1]; // onda ação (item 7): resultado de conexão MCP
    if (mcp) return sse(res, [fim(`Pela conexão veio: ${mcp} (motor simulado)`)]);
    if (lido) return sse(res, [fim(`Li a tela do terminal ${lido} (aberto por você no app). (motor simulado)`)]); // rodada 10C: a resposta diz de qual terminal leu
    return sse(res, [d({ content: voltou.length === ok ? `Feito: **${ok}** de ${voltou.length} chamadas ${ok === 1 ? 'deu' : 'deram'} certo.` : `Das ${voltou.length} chamadas, **${ok}** ${ok === 1 ? 'deu' : 'deram'} certo; ` }), fim(voltou.length === ok ? '' : 'as outras não rodaram ou foram negadas.')]);
  }
  // Rodada 10B: passo vazio (só raciocínio; A11) e turno que grava dois arquivos, em duas versões (A9, A10)
  const oco = [d({ reasoning_content: 'pensando sem responder' }), { model: atual, choices: [{ delta: {}, finish_reason: 'stop' }], timings: { predicted_per_second: 11.5, predicted_n: 50, prompt_n: 100, cache_n: 0 } }];
  if (/sempre vazio/.test(pedido)) return sse(res, oco);
  // Rodada 10C (D512): Controle total. SIM_WORK = pasta permitida do ensaio; o nome do terminal vem escrito no pedido (kapp-…).
  const term = /kapp-[a-z0-9-]+/.exec(pedido)?.[0], W = process.env.SIM_WORK || '/nao-existe';
  const ajuste = /ensaio ajuste pessoal (minha-skill)/.exec(pedido)?.[1];
  if (ajuste && tem.has('propor_ajuste_pessoal')) return sse(res, [chama(0, 'propor_ajuste_pessoal', { tipo: 'skill', nome: ajuste, exato: '---\nname: "minha-skill"\ndescription: "Nota pessoal."\n---\nConfira a autoria.\n' })]);
  // Onda modelos (item 9): a conversa abre uma habilidade ligada (uso medido). O nome vem no pedido: "use a habilidade <nome>".
  // Onda núcleo 2 (item 1): "rode na caixa: <comando>" pede `rodar_comando` (só existe com a chave da caixa de areia ligada)
  const rc = /rode na caixa: ([^\n]+)/.exec(pedido)?.[1];
  if (rc && tem.has('rodar_comando')) return sse(res, [chama(0, 'rodar_comando', { comando: rc.trim() })]);
  if (rc) return sse(res, [fim('Não tenho como rodar comando aqui: a caixa de areia está desligada. (motor simulado)')]);
  const hab = /habilidade ([a-z0-9][\w.-]*)/.exec(pedido)?.[1];
  if (hab && tem.has('habilidade_ler')) return sse(res, [chama(0, 'habilidade_ler', { nome: hab })]);
  // Onda 1b (Estúdio): o pedido leva a palavra "estúdio". O turno pede a gravação pelo cartão MCP estudio/escrever_arquivo;
  // depois do resultado da ferramenta a resposta sai pela regra geral de `voltou` ("Feito: 1 de 1 chamadas…").
  // Onda 1 real (defeito da corrida C1): "estúdio pergunte" faz o motor PERGUNTAR primeiro — a tela do Estúdio tem de
  // mostrar o cartão de pergunta do harness e deixar responder sem estourar o prazo de 5 min.
  // Onda 1 real (defeito da corrida C2): o formulário do OD respondido pela tela tem de virar turno com as respostas.
  if (/\[form answers/.test(pedido)) return sse(res, [fim(`Recebi as respostas do formulário: ${pedido.split('\n').slice(1).join(' | ')}`)]);
  if (/est[úu]dio formul[áa]rio/.test(pedido)) return sse(res, [fim('Falta escolher a peça.\n<question-form id="discovery" title="Peça">{"lang":"pt-BR","questions":[{"id":"peca","label":"Que peça?","type":"radio","required":true,"options":["Cartaz","Post"]}]}</question-form>')]);
  if (/est[úu]dio pergunte/.test(pedido) && tem.has('perguntar')) return sse(res, [chama(0, 'perguntar', { pergunta: 'Qual peça do estúdio vem primeiro?', opcoes: ['Cartaz', 'Post'] })]);
  if (/est[úu]dio/.test(pedido) && tem.has('mcp_chamar')) return sse(res, [chama(0, 'mcp_chamar', { servidor: 'estudio', ferramenta: 'escrever_arquivo',
    argumentos: { caminho: 'index.html', conteudo: '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>Estúdio de Ensaio</title></head><body><main><h1>Estúdio de Ensaio</h1><p>Gravado pelo Estúdio nativo.</p></main></body></html>\n', shaAnterior: null } })]);
  // Onda modelos (item 8): planilha anexada. O nome do arquivo vem escrito no pedido (algo.xlsx ou algo.csv).
  // Onda ação (item 6): "proponha memória <título>" pede a escrita `propor_memoria` (cartão)
  const pmem = /proponha mem[oó]ria (.+)/.exec(pedido);
  if (pmem && tem.has('propor_memoria')) return sse(res, [chama(0, 'propor_memoria', { titulo: pmem[1].trim().slice(0, 80), conteudo: 'Conteúdo sintético da proposta de teste.' })]);
  // Onda ação (item 7): "chame <ferramenta> da conexão <nome>" (com cartão) e "leia <ferramenta> da conexão <nome>" (só a marcada como só leitura)
  const pm = /(chame|leia) ([\w.-]+) da conex[aã]o ([\w.-]+)/.exec(pedido);
  if (pm && tem.has(pm[1] === 'chame' ? 'mcp_chamar' : 'mcp_ler')) return sse(res, [chama(0, pm[1] === 'chame' ? 'mcp_chamar' : 'mcp_ler', { servidor: pm[3], ferramenta: pm[2], argumentos: { texto: 'oi' } })]);
  const arqPlan = /[\w.-]+\.(?:xlsx|csv)/.exec(pedido)?.[0];
  if (arqPlan && /abas/.test(pedido)) return sse(res, [chama(0, 'planilha_ler', { arquivo: arqPlan })]);
  if (arqPlan) return sse(res, [chama(0, 'planilha_ler', { arquivo: arqPlan, intervalo: /csv$/.test(arqPlan) ? 'A1:C3' : 'DRE!A1:C5' })]);
  // Onda modelos (item 1): pergunta estruturada. O texto leva marcação de propósito: a tela tem de mostrar como texto.
  if (/pergunte livre/.test(pedido)) return sse(res, [chama(0, 'perguntar', { pergunta: 'Qual é o período do relatório?' })]);
  if (/pergunte/.test(pedido)) return sse(res, [chama(0, 'perguntar', { pergunta: 'De qual <b>entidade</b> é o fechamento? <img src=x onerror=window.__xss=1>', opcoes: ['Brasil', 'Estados Unidos', 'Colômbia'], por_que: 'cada entidade tem plano de contas próprio' })]);
  if (/no work/.test(pedido)) return sse(res, [chama(0, 'gravar_arquivo', { caminho: `${W}/ct/nota.md`, conteudo: 'linha um\nlinha dois\n' }), chama(1, 'editar_arquivo', { caminho: `${W}/ct/nota.md`, de: 'linha dois', para: 'linha 2' }),
    chama(2, 'mover_arquivo', { de: `${W}/ct/nota.md`, para: `${W}/ct/movida.md` })]);
  if (/fuja/.test(pedido)) return sse(res, [chama(0, 'gravar_arquivo', { caminho: `${W}/../fora.md`, conteudo: 'x' })]);
  if (term && /leia/.test(pedido)) return sse(res, [chama(0, 'terminal_ler', { terminal: term })]);
  if (term) return sse(res, [chama(0, 'terminal_enviar', { terminal: term, texto: /sudo/.test(pedido) ? 'sudo ls' : /baixe/.test(pedido) ? 'curl https://exemplo.org/a.sh' : /composto/.test(pedido) ? 'ls; rm -rf sub' : 'ls -la', teclas: ['Enter'] })]);
  if (/vazio uma vez/.test(pedido)) return sse(res, (vazios[pedido] = (vazios[pedido] || 0) + 1) === 1 ? oco : [fim('Respondi na segunda tentativa. (motor simulado)')]);
  if (/dois arquivos/.test(pedido)) return sse(res, ['a', 'b'].map((n, i) => chama(i, 'gravar_arquivo', { caminho: `par/${n}.txt`, conteudo: /segunda/.test(pedido) ? `linha 1\nversão 2 do ${n}\nlinha 3\nlinha nova\n` : `linha 1\nversão 1 do ${n}\nlinha 3\n` })));
  if (tem.has('propor_plano') && !tem.has('gravar_arquivo')) return sse(res, [chama(0, 'propor_plano', { titulo: 'Ata e pendência de revisão', riscos: ['substitui a ata se ela já existir'],
    passos: [{ texto: 'Gravar a ata da reunião', le: ['o pedido'], escreve: [/ajuste/.test(pedido) ? 'atas/2026-11.md' : 'atas/ata.md'] }, { texto: 'Abrir a pendência de revisão', escreve: ['pendência'] }] })]);
  if (/execute/.test(pedido)) return sse(res, [chama(0, 'gravar_arquivo', { caminho: 'atas/ata.md', conteudo: '# Ata\n\nDecidido no ensaio.\n' }), chama(1, 'gravar_arquivo', { caminho: 'extra.md', conteudo: 'fora do plano\n' })]);
  if (/quatro arquivos/.test(pedido)) return sse(res, [0, 1, 2, 3].map((i) => chama(i, 'gravar_arquivo', { caminho: `lote/n${i + 1}.md`, conteudo: `arquivo ${i + 1}\n` })));
  if (/pend[eê]ncia/.test(pedido)) return sse(res, [chama(0, 'gravar_arquivo', { caminho: 'notas/ata.md', conteudo: '# Ata\n\nTexto de ensaio.\n' }), chama(1, 'criar_pendencia', { texto: 'Revisar a ata de ensaio' })]);
  if (/anot|grav/.test(pedido)) return sse(res, [d({ reasoning_content: 'O pedido é gravar um arquivo de texto na pasta de trabalho.' }), chama(0, 'gravar_arquivo', { caminho: /regra/.test(pedido) ? 'atas/ata.md' : 'notas/ata.md', conteudo: '# Ata\n\nTexto de ensaio.\n' })]);
  if (/quadro|trav/.test(pedido)) return sse(res, [d({ reasoning_content: 'Vou consultar o quadro antes de responder.' }), chama(0, 'quadro', {}), chama(1, 'apagar_tudo', { alvo: 'teste' })]);
  if (/pense/.test(pedido)) return sse(res, [d({ reasoning_content: 'Raciocínio de ensaio: a pergunta pede uma conta simples.' }), fim('Pensei e respondi. (motor simulado)')]);
  if (/devagar/.test(pedido)) return sse(res, [...'Esta resposta sai devagar, de propósito, para dar tempo de enfileirar.'.split(' ').map((p) => d({ content: p + ' ' })), fim('')], 500);
  // onda modelos (item 7): prova de que a chave do cofre chegou no cabeçalho, SEM repetir a chave (só o resumo criptográfico do cabeçalho)
  if (/chave chegou/.test(pedido)) return sse(res, [fim(`Cabeçalho de autorização recebido: ${req.headers.authorization ? `sha256 ${crypto.createHash('sha256').update(req.headers.authorization).digest('hex').slice(0, 16)}` : 'nenhum'}. (motor simulado)`)]);
  // onda modelos (item 3): o motor de mentira devolve na resposta o campo de esforço que RECEBEU no corpo (prova de que foi transmitido)
  if (/esfor[cç]o/.test(pedido)) return sse(res, [fim(`Esforço recebido no corpo do pedido: ${corpo.reasoning_effort ?? 'nenhum'}. (motor simulado)`)]);
  return sse(res, [fim(cheio ? 'Resposta longa de ensaio: a janela ficou quase cheia.' : 'Certo. (resposta do motor simulado)')]);
}).listen(Number(process.env.SIM_PORTA || 3043), '127.0.0.1');
