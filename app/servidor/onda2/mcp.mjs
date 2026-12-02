// Rodada 10 · adicionar um servidor MCP à configuração do Claude Code (chave `mcpServers` do arquivo dele), pela tela.
// Confirmação pelo texto exato (428 → `confirmacao`), cópia do arquivo ANTES de qualquer mudança e Desfazer.
// Segredo não passa por aqui: variável de ambiente entra só pelo NOME e fica gravada como referência `${NOME}` (o valor vem do ambiente de
// quem roda o Claude Code); argumento ou endereço com cara de segredo é recusado. Nada vira comando: o programa e os argumentos são
// validados e gravados como dado. Este módulo não lê nem devolve `env`, `headers` ou argumentos de servidor que já existia.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, recusa as recusaBase, exigeConfirmacao as exigeBase, tenta } from './comum.mjs';
const recusa = recusaBase; // `entrada` (abaixo) fala só de validação; o texto do alvo (Claude/Koema) é ajustado dentro de criarMcp
import { ehInterno } from '../comum_host.mjs';

const NOME = /^[A-Za-z0-9][\w.@-]{0,79}$/, VAR = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/, COPIA = /^claude\.json\.\d{8}T\d{9}Z\.bak$/;
const CONTROLE = /[\u0000-\u001f\u007f]/;
const texto = (v, nome, max) => (typeof v === 'string' && v.trim() && v.length <= max && !CONTROLE.test(v) ? v.trim() : recusa(400, `${nome}: texto de até ${max} caracteres, sem quebra de linha`));
const semSegredo = (v, nome) => (limpa(v) === v ? v : recusa(400, `${nome} parece conter chave ou token: segredo não entra por aqui; use uma variável de ambiente (só o nome)`));

// Valida o pedido e devolve a entrada que vai para o arquivo. Nada do pedido é interpretado por shell em lugar nenhum.
export function entrada(corpo) {
  const nome = typeof corpo.nome === 'string' && NOME.test(corpo.nome) ? corpo.nome : recusa(400, 'nome: letras, números, ponto, traço e sublinhado (até 80), começando por letra ou número');
  if (corpo.tipo === 'remoto') {
    const u = tenta(() => new URL(texto(corpo.url, 'endereço', 300)), null) || recusa(400, 'endereço inválido');
    const local = ['127.0.0.1', 'localhost'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) recusa(400, 'endereço: só https (http apenas para este computador)');
    if (u.username || u.password) recusa(400, 'endereço com usuário ou senha embutidos não entra');
    return { nome, linha: `na internet, em ${semSegredo(u.href, 'o endereço')}`, valor: { type: 'http', url: u.href } };
  }
  const comando = texto(corpo.comando, 'programa', 200);
  // Windows: caminho absoluto com unidade e barra invertida (C:\...\node.exe); espaço, aspas e opção seguem recusados igual
  const forma = process.platform === 'win32' ? /^(?:[A-Za-z]:)?[\w.@+\\/-]+$/ : /^[\w.@+/-]+$/;
  if (!forma.test(comando) || comando.startsWith('-')) recusa(400, 'programa: um nome ou caminho só (sem espaço, aspas ou opção); os argumentos vão no campo próprio');
  const args = corpo.args ?? [], vars = corpo.variaveis ?? [];
  if (!Array.isArray(args) || args.length > 24) recusa(400, 'argumentos: lista de até 24 itens');
  for (const a of args) semSegredo(texto(a, 'argumento', 300), 'um argumento');
  if (!Array.isArray(vars) || vars.length > 16 || !vars.every((v) => typeof v === 'string' && VAR.test(v))) recusa(400, 'variáveis de ambiente: só os nomes (letras, números e sublinhado), até 16');
  const limpos = args.map((a) => a.trim());
  return { nome, linha: `neste computador: programa ${comando}${limpos.length ? ` com os argumentos ${limpos.map((a) => JSON.stringify(a)).join(' ')}` : ', sem argumentos'}${vars.length ? `; variáveis de ambiente por referência (o valor não passa pelo app): ${vars.join(', ')}` : ''}`,
    valor: { type: 'stdio', command: comando, args: limpos, ...(vars.length ? { env: Object.fromEntries(vars.map((v) => [v, `\${${v}}`])) } : {}) } };
}

// "Testar" (rodada 10, esp. 1): uma sondagem que não executa nada e responde com UMA frase. Programa: existe e é executável? Endereço:
// um GET sem credencial, sem seguir redirecionamento, com teto de 4 s; o que voltar vira "aberto", "pede login ou chave" ou "não respondeu".
// shortcut: endereço interno é barrado só pelo nome/número literal (sem resolver DNS); resolver antes de sondar se isto for exposto além do dono. A classificação (faixas, IPv6 embutido, sufixos) vive em comum_host.mjs.
export async function sondar(e, { buscar = fetch, existe = (p) => tenta(() => { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); }, false) } = {}) {
  if (e.valor.type === 'stdio') {
    const c = e.valor.command, achado = c.includes('/') ? (existe(c) ? c : null) : (process.env.PATH || '').split(':').filter(Boolean).map((d) => path.join(d, c)).find(existe) || null;
    return achado ? { ok: true, frase: `O programa existe e pode ser executado (${achado}). Ele não foi executado no teste.` } : { ok: false, frase: `Não achei o programa ${c} neste computador, ou ele não pode ser executado.` };
  }
  const u = new URL(e.valor.url), local = ['127.0.0.1', 'localhost'].includes(u.hostname);
  if (!local && ehInterno(u.hostname)) return { ok: false, frase: 'Endereço de rede interna: o teste não sonda esse tipo de endereço.' };
  const r = await buscar(u.href, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(4000), headers: { accept: 'application/json, text/event-stream' } }).catch(() => null);
  if (!r) return { ok: false, frase: 'O endereço não respondeu em 4 segundos.' };
  if (r.status === 401 || r.status === 403) return { ok: true, frase: `O endereço respondeu e pede login ou chave (resposta ${r.status}). O app não guarda chave: a conexão só funciona se o próprio Claude Code fizer o login.` };
  if (r.status >= 300 && r.status < 400) return { ok: true, frase: `O endereço respondeu mandando para outro lugar (resposta ${r.status}): pode ser a tela de login do serviço.` };
  return r.status < 500 ? { ok: true, frase: `O endereço respondeu sem pedir login (resposta ${r.status}): parece aberto.` } : { ok: false, frase: `O endereço respondeu com erro (resposta ${r.status}).` };
}

// `destino`: 'claude' (padrão, como sempre foi: o arquivo do Claude Code, que NÃO se cria do zero) ou 'koema' (D887: a configuração da Koema, criada se faltar,
// com os textos falando da Koema). O arquivo do Claude nunca é tocado quando o destino é 'koema'.
const CONFIG_VAZIA = `${JSON.stringify({ versao: 1, mcpServers: {} }, null, 2)}\n`;
export function criarMcp({ arquivo, copias, desligadas = path.join(path.dirname(copias), 'mcp_desligadas.json'), agora = Date.now, sonda = sondar, destino = 'claude' }) {
  const K = destino === 'koema';
  const tx = (x) => (K ? String(x).replaceAll('configuração do Claude Code', 'configuração da Koema').replaceAll('O Claude Code', 'A Koema').replaceAll('o Claude Code', 'a Koema').replaceAll('Claude Code', 'Koema') : x);
  const recusa = (st, msg, ex) => recusaBase(st, tx(msg), ex), exigeConfirmacao = (c, resumo) => exigeBase(c, tx(resumo));
  // Conexão nova ENTRA DESLIGADA (esp. 1): fica guardada só neste app, com o pedido já validado; "Ligar" é outro clique e é ele que
  // escreve na configuração do Claude Code (com a confirmação, a cópia e o Desfazer de `adicionar`).
  const leDesl = () => { const d = tenta(() => JSON.parse(fs.readFileSync(desligadas, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const gravaDesl = (d) => { fs.mkdirSync(path.dirname(desligadas), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${desligadas}.tmp`, JSON.stringify(d, null, 2), { mode: 0o600 }); fs.renameSync(`${desligadas}.tmp`, desligadas); };
  const pedido = (c) => (c.tipo === 'remoto' ? { nome: c.nome, tipo: 'remoto', url: c.url } : { nome: c.nome, tipo: 'local', comando: c.comando, args: c.args ?? [], variaveis: c.variaveis ?? [] });
  const le = () => {
    let bruto = null, ausente = false; try { bruto = fs.readFileSync(arquivo, 'utf8'); } catch (x) { ausente = x?.code === 'ENOENT'; }
    if (bruto === null && K && ausente) return { bruto: '', j: JSON.parse(CONFIG_VAZIA) }; // a configuração da Koema é nossa: só AUSENTE nasce vazia (ilegível/pasta = recusa, nunca vira "vazia")
    if (bruto === null) recusa(409, 'o arquivo de configuração do Claude Code não existe ou não pôde ser lido: não crio um do zero');
    const j = tenta(() => JSON.parse(bruto), null);
    if (!j || typeof j !== 'object' || Array.isArray(j) || (j.mcpServers != null && (typeof j.mcpServers !== 'object' || Array.isArray(j.mcpServers)))) recusa(409, 'o arquivo de configuração do Claude Code não está no formato esperado: não mexo nele');
    return { bruto, j };
  };
  // Troca atômica (arquivo novo ao lado + rename), com a permissão que o arquivo já tinha.
  // shortcut: o Claude Code regrava este arquivo quando quer; se ele gravar entre a leitura e a troca, a mudança dele se perde (janela de milissegundos). Trocar pelo `claude mcp add` se isso aparecer.
  const grava = (conteudo) => { if (K) fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); const modo = tenta(() => fs.statSync(arquivo).mode & 0o777, 0o600), tmp = `${arquivo}.koema-${process.pid}.tmp`; fs.writeFileSync(tmp, conteudo, { mode: modo }); fs.renameSync(tmp, arquivo); };
  const selo = (t) => new Date(t).toISOString().replace(/[-:.]/g, '');
  const api = {
    arquivo,
    async testar(corpo) { const e = entrada(corpo), r = await sonda(e); return { feito: tx(`MCP: teste de "${e.nome}": ${r.frase}`), nome: e.nome, ...r }; },
    desligadas: () => Object.entries(leDesl()).map(([nome, d]) => ({ nome, linha: tenta(() => entrada(d.pedido).linha, 'pedido guardado ilegível'), em: d.em ?? null })),
    guardar(corpo) {
      const e = entrada(corpo), d = leDesl();
      if (Object.hasOwn(d, e.nome)) recusa(409, `já existe uma conexão desligada chamada ${e.nome}: ligue ou remova essa antes`);
      if (Object.hasOwn(tenta(() => le().j.mcpServers, null) ?? {}, e.nome)) recusa(409, `já existe uma conexão chamada ${e.nome} na configuração do Claude Code`);
      const resumo = `Guardar a conexão "${e.nome}" DESLIGADA, só neste app, ${e.linha}.\nNada muda na configuração do Claude Code agora: ela só entra lá quando você clicar em Ligar, com outra confirmação.`;
      exigeConfirmacao(corpo, resumo);
      gravaDesl({ ...d, [e.nome]: { pedido: pedido(corpo), em: agora() } });
      return { feito: tx(`MCP: conexão "${e.nome}" guardada desligada (nada mudou no Claude Code)`), nome: e.nome, desligada: true };
    },
    remover(corpo) {
      const d = leDesl(), nome = typeof corpo.nome === 'string' && Object.hasOwn(d, corpo.nome) ? corpo.nome : recusa(404, 'não há conexão desligada com esse nome');
      const { [nome]: _fora, ...resto } = d; gravaDesl(resto);
      return { feito: tx(`MCP: conexão desligada "${nome}" removida do app (o Claude Code nunca a recebeu)`), nome };
    },
    // Ligar = a adição de sempre, com o pedido que ficou guardado; só depois de gravada ela sai da lista das desligadas.
    ligar(corpo) {
      const d = leDesl(), nome = typeof corpo.nome === 'string' && Object.hasOwn(d, corpo.nome) ? corpo.nome : recusa(404, 'não há conexão desligada com esse nome');
      const r = api.adicionar({ ...d[nome].pedido, confirmacao: corpo.confirmacao });
      const { [nome]: _fora, ...resto } = leDesl(); gravaDesl(resto);
      return r;
    },
    adicionar(corpo) {
      const e = entrada(corpo), { bruto, j } = le();
      if (Object.hasOwn(j.mcpServers ?? {}, e.nome)) recusa(409, `já existe uma conexão chamada ${e.nome} na configuração do Claude Code`);
      const resumo = `Adicionar a conexão MCP "${e.nome}" à configuração do Claude Code (${arquivo}), ${e.linha}.\nAntes de mudar, uma cópia do arquivo inteiro fica em ${copias}.\n${K ? 'A conexão fica disponível na Koema; ela só liga quando você mandar, com outra confirmação (nada liga sozinho).' : 'O Claude Code passa a iniciar esta conexão, com os seus poderes, nas próximas sessões dele.'}`;
      exigeConfirmacao(corpo, resumo);
      fs.mkdirSync(copias, { recursive: true, mode: 0o700 });
      let t = agora(); while (fs.existsSync(path.join(copias, `claude.json.${selo(t)}.bak`))) t++; // duas adições no mesmo milissegundo: cópia nunca é sobrescrita
      const copia = `claude.json.${selo(t)}.bak`, novo = JSON.stringify({ ...j, mcpServers: { ...(j.mcpServers ?? {}), [e.nome]: e.valor } }, null, 2) + '\n';
      fs.writeFileSync(path.join(copias, copia), bruto, { mode: 0o600, flag: 'wx' });
      fs.writeFileSync(path.join(copias, `${copia}.meta`), JSON.stringify({ nome: e.nome, sha_depois: sha(novo), ...(K ? { destino: 'koema', sha_valor: sha(JSON.stringify(e.valor)) } : {}) }), { mode: 0o600 });
      grava(novo);
      return { feito: tx(`MCP: conexão "${e.nome}" adicionada à configuração do Claude Code (cópia de antes: ${copia})`), nome: e.nome, copia, desfazer: { rota: '/api/k/o2/mcp/desfazer', corpo: { copia } } };
    },
    // Desfazer: se ninguém mexeu no arquivo desde a adição, a cópia volta inteira; se mexeram, sai só a conexão adicionada (o resto fica).
    desfazer(corpo) {
      if (typeof corpo.copia !== 'string' || !COPIA.test(corpo.copia)) recusa(400, 'cópia inválida');
      const meta = tenta(() => JSON.parse(fs.readFileSync(path.join(copias, `${corpo.copia}.meta`), 'utf8')), null), antes = tenta(() => fs.readFileSync(path.join(copias, corpo.copia), 'utf8'), null);
      if (!meta || antes === null || !NOME.test(meta.nome || '')) recusa(404, 'não achei essa cópia: nada a desfazer');
      if (K !== (meta.destino === 'koema')) recusa(404, 'essa cópia é de outra configuração (não desta): nada a desfazer'); // cópia de um destino nunca mexe no outro
      const { bruto, j } = le(), intacto = sha(bruto) === meta.sha_depois;
      if (!intacto && !Object.hasOwn(j.mcpServers ?? {}, meta.nome)) recusa(409, `a conexão ${meta.nome} já não está na configuração: nada a desfazer`);
      if (!intacto && meta.sha_valor && sha(JSON.stringify(j.mcpServers[meta.nome])) !== meta.sha_valor) recusa(409, `a conexão ${meta.nome} foi trocada por outra depois da adição: não apago a substituta`);
      const resumo = intacto ? `Desfazer: restaurar a configuração do Claude Code (${arquivo}) para a cópia ${corpo.copia}, de antes de adicionar "${meta.nome}". O arquivo não mudou desde então.`
        : `Desfazer: tirar só a conexão "${meta.nome}" da configuração do Claude Code (${arquivo}). O arquivo mudou depois da adição, então a cópia NÃO é restaurada por cima (o resto fica como está).`;
      exigeConfirmacao(corpo, resumo);
      if (intacto) grava(K && antes === '' ? CONFIG_VAZIA : antes); else { const { [meta.nome]: _fora, ...resto } = j.mcpServers; grava(JSON.stringify({ ...j, mcpServers: resto }, null, 2) + '\n'); }
      return { feito: tx(`MCP: adição de "${meta.nome}" desfeita (${intacto ? 'cópia restaurada' : 'só a conexão removida'})`), nome: meta.nome };
    },
  };
  return api;
}
