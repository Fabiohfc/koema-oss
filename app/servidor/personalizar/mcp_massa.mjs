// Onda servidor (item F) · carga em massa de conexões MCP a partir de um bloco `mcpServers` (JSON colado) ou de um arquivo de configuração.
// Três passos: `previa` (analisa e não grava nada), `carregar` (grava SÓ os escolhidos, TODOS DESLIGADOS, com cópia de antes) e
// `desfazer` (devolve o arquivo byte a byte). "Desligada" é o mesmo lugar da rodada 10: o arquivo de conexões desligadas do app; a
// configuração do Claude Code não muda aqui (ligar continua sendo outro clique, com a confirmação e a cópia de `onda2/mcp.mjs`).
// Segredo: o VALOR de `env` e de `headers` nunca é guardado nem devolvido (variável entra só pelo nome, por referência); endereço ou
// argumento com cara de chave torna o item inválido, e o que aparece na prévia e no registro já vem mascarado.
import fs from 'node:fs';
import path from 'node:path';
import { entrada } from '../onda2/mcp.mjs';
import { auditarConexao } from './auditoria.mjs';
import { limpa, sha, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta } from '../onda2/comum.mjs';
import { mapaConfiguracao } from '../conexoes/importar.mjs';
import { analisar } from '../conexoes/verificacao.mjs';
const conexoes = (n) => `${n} ${n === 1 ? 'conexão' : 'conexões'}`; // onda 18e (P2-12): plural de verdade, sem "(ões)"

export const LIMITES = Object.freeze({ itens: 200, blocoBytes: 400e3, arquivoBytes: 1 << 20 });
const CARGA = /^c\d{8}T\d{9}Z[a-f0-9]{4}$/;

export function criarCargaMcp({ arquivo, desligadas, cargas, procedencia = null, agora = Date.now, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, deQuem = 'do Claude Code' } = {}) { // deQuem: de quem é o `arquivo` conferido (D887-7: 'da Koema')
  const lerDesl = () => { const bruto = tenta(() => fs.readFileSync(desligadas, 'utf8'), null), d = bruto === null ? null : tenta(() => JSON.parse(bruto), null); return { bruto, d: d && typeof d === 'object' && !Array.isArray(d) ? d : {} }; };
  // Arquivo AUSENTE = nenhuma conexão. Arquivo que existe mas não lê/não é JSON = recusa (ler "vazio" aqui faria uma colisão de nome parecer inexistente).
  const doClaude = () => {
    let bruto; try { bruto = fs.readFileSync(arquivo, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; return recusa(409, `a configuração ${deQuem} não pôde ser lida (${e.code || 'erro'}): confira o arquivo antes de carregar`); }
    let j; try { j = JSON.parse(bruto); } catch { return recusa(409, `a configuração ${deQuem} não pôde ser lida (JSON inválido ou truncado): confira o arquivo antes de carregar`); }
    if (j?.mcpServers === undefined) return {};
    return j.mcpServers && typeof j.mcpServers === 'object' && !Array.isArray(j.mcpServers) ? j.mcpServers : recusa(409, `a configuração ${deQuem} está fora do formato (mcpServers não é um mapa de nome para conexão): confira o arquivo antes de carregar`);
  };
  const grava = (alvo, texto) => { fs.mkdirSync(path.dirname(alvo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${alvo}.tmp`, texto, { mode: 0o600 }); fs.renameSync(`${alvo}.tmp`, alvo); };

  // De onde vem o bloco: texto colado ou arquivo local (caminho absoluto, arquivo comum, com teto). Devolve o mapa de servidores e a origem.
  function fonte(c) {
    let texto, origem;
    if (typeof c.arquivo === 'string' && c.bloco == null) {
      if (!path.isAbsolute(c.arquivo) || c.arquivo.length > 500) recusa(400, 'arquivo de configuração: informe o caminho absoluto');
      const st = tenta(() => fs.lstatSync(c.arquivo), null);
      if (!st?.isFile()) recusa(400, 'arquivo de configuração: não existe, não é um arquivo comum ou é um link');
      if (st.size > LIMITES.arquivoBytes) recusa(413, `arquivo de configuração grande demais (${st.size} bytes; teto ${LIMITES.arquivoBytes})`);
      texto = fs.readFileSync(c.arquivo, 'utf8'); origem = { tipo: 'caminho', valor: path.normalize(c.arquivo) };
    } else if (typeof c.bloco === 'string' && c.arquivo == null) {
      if (c.bloco.length > LIMITES.blocoBytes) recusa(413, 'bloco grande demais');
      texto = c.bloco; origem = { tipo: 'colado', valor: 'colado à mão' };
    } else recusa(400, 'informe `bloco` (o JSON colado) ou `arquivo` (caminho de um arquivo de configuração), um dos dois');
    let mapa; try { mapa = mapaConfiguracao(texto); } catch (e) { recusa(400, e.message); }
    if (!mapa) recusa(400, 'não achei um bloco `mcpServers`: esperado { "mcpServers": { "nome": { … } } } ou só o mapa de dentro');
    if (Object.keys(mapa).length > LIMITES.itens) recusa(413, `conexões demais em uma carga (${Object.keys(mapa).length}; teto ${LIMITES.itens})`);
    return { mapa, origem };
  }

  // Um item do bloco → o pedido no formato da rodada 10 (nome, tipo, programa, argumentos, NOMES de variável). Valor de env e de
  // cabeçalho é descartado aqui mesmo e só vira aviso.
  function converte(nome, v) {
    const avisos = [];
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { erro: 'o item não é um objeto' };
    if (v.headers && typeof v.headers === 'object' && Object.keys(v.headers).length) avisos.push(`${Object.keys(v.headers).length === 1 ? '1 cabeçalho do bloco não foi guardado' : `${Object.keys(v.headers).length} cabeçalhos do bloco não foram guardados`} (o app não guarda chave: o login é feito pelo próprio programa)`);
    if (typeof v.url === 'string') return { pedido: { nome, tipo: 'remoto', url: v.url }, avisos };
    const cmd = Array.isArray(v.command) ? v.command[0] : v.command, args = [...(Array.isArray(v.command) ? v.command.slice(1) : []), ...(Array.isArray(v.args) ? v.args : [])];
    if (typeof cmd !== 'string') return { erro: 'o item não tem `command` nem `url`' };
    const env = v.env && typeof v.env === 'object' && !Array.isArray(v.env) ? Object.keys(v.env) : [];
    const comValor = env.filter((k) => typeof v.env[k] === 'string' && v.env[k] && !/^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(v.env[k]));
    if (comValor.length) avisos.push(`${comValor.length} variável(is) de ambiente vinham com valor (${comValor.map((k) => `${limpa(k).slice(0, 64)}=•••`).join(', ')}): o valor NÃO foi guardado; a conexão vai ler a variável do ambiente de quem roda o programa`);
    return { pedido: { nome, tipo: 'local', comando: cmd, args, variaveis: env }, avisos };
  }
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // O que já existe com esse nome, no formato do pedido, sem ler env nem cabeçalho de ninguém.
  const normaliza = (p) => { const e = entrada(p); return { e, pedido: { nome: e.nome, tipo: p.tipo, ...(p.tipo === 'remoto' ? { url: e.valor.url } : { comando: e.valor.command, args: e.valor.args, variaveis: p.variaveis }) } }; };
  const doClaudeComoPedido = (nome, v) => tenta(() => normaliza(converte(nome, v).pedido).pedido, null); // ilegível pela régua do app = conta como diferente

  function analisa(c) {
    const { mapa, origem } = fonte(c), desl = lerDesl().d, claude = doClaude();
    // o atalho "trazer do agente" só vale quando a ORIGEM do bloco é o próprio `arquivo` conferido (aí a conexão bateria com ela mesma); com outro arquivo conferido, a colisão continua sendo vista
    const origemEhArquivo = origem?.tipo === 'caminho' && path.normalize(String(origem.valor)) === path.normalize(arquivo);
    const itens = Object.entries(mapa).map(([nome, v]) => {
      const rotulo = limpa(String(nome)).slice(0, 80), conv = converte(nome, v);
      if (conv.erro) return { nome: rotulo, estado: 'invalida', motivo: conv.erro, linha: null, avisos: [] };
      let e, pedido;
      try { ({ e, pedido } = normaliza(conv.pedido)); } catch (x) { return { nome: rotulo, estado: 'invalida', motivo: limpa(x.message), linha: null, avisos: conv.avisos }; }
      // Token em endereço: além da régua do app (que `entrada` já aplica), parâmetro com nome de credencial invalida o item, e TODO valor de
      // parâmetro sai mascarado na prévia (o nome do parâmetro basta para o dono reconhecer a conexão).
      let linha = limpa(e.linha);
      if (pedido.tipo === 'remoto') {
        const u = new URL(pedido.url), nomes = [...u.searchParams.keys()], suspeito = nomes.find((k) => /key|token|secret|auth|sig|pass|senha|chave|access|credential/i.test(k));
        if (suspeito || u.hash) return { nome: e.nome, estado: 'invalida', motivo: suspeito ? `o endereço leva um parâmetro com cara de chave (${limpa(suspeito).slice(0, 40)}=•••): segredo não entra por aqui` : 'o endereço leva âncora (#…): não entra', linha: null, avisos: conv.avisos };
        linha = `na internet, em ${limpa(u.origin + u.pathname)}${nomes.length ? `?${nomes.map((k) => `${limpa(k).slice(0, 40)}=•••`).join('&')}` : ''}`;
        if (nomes.length) conv.avisos.push('o endereço leva parâmetros: o valor não aparece aqui, mas fica guardado no app junto com o endereço');
      }
      const base = { nome: e.nome, linha, avisos: conv.avisos, pedido };
      const noApp = Object.hasOwn(desl, e.nome) ? desl[e.nome].pedido : null, noClaude = Object.hasOwn(claude, e.nome) ? doClaudeComoPedido(e.nome, claude[e.nome]) : undefined;
      const mesmo = (outro) => outro && igual({ ...outro, variaveis: undefined }, { ...pedido, variaveis: undefined });
      if (noApp) return { ...base, estado: mesmo(noApp) ? 'ja_existe' : 'conflito', motivo: mesmo(noApp) ? 'já está guardada, desligada, neste app' : 'já existe uma conexão desligada com esse nome e outro conteúdo: remova ou renomeie antes' };
      // onda30e (item 5 da auditoria onda29d, "Trazer para a Koema"): quando a origem do bloco É o próprio arquivo do Claude Code
      // (`c.trazer_do_agente`), a conexão SEMPRE vai bater com ela mesma aqui — "já está na configuração do Claude Code" é verdade, mas não
      // é o conflito que esta checagem existe para pegar (ela é para a carga em massa feita por COLAR um bloco de outro lugar, para não
      // duplicar nome com o que o Claude Code já tem). Trazer para a Koema guarda na lista PRÓPRIA do app (`mcp_desligadas.json`), para o
      // cliente MCP do app (`mcpc/ligar`) usar — nunca escreve de volta na configuração do Claude Code. Só pula esta checagem quando a
      // origem é mesmo o arquivo do Claude Code; `noApp` (acima) continua valendo sempre.
      if (!(c.trazer_do_agente && origemEhArquivo) && noClaude !== undefined) return { ...base, estado: mesmo(noClaude) ? 'ja_existe' : 'conflito', motivo: mesmo(noClaude) ? `já está na configuração ${deQuem}` : `já existe uma conexão com esse nome na configuração ${deQuem}, com outro conteúdo` };
      return { ...base, estado: 'nova', motivo: null };
    });
    return { itens, origem };
  }
  const paraTela = (i) => ({ nome: i.nome, estado: i.estado, motivo: i.motivo, linha: i.linha, avisos: i.avisos, auditoria: i.pedido ? auditarConexao(i.pedido) : null, verificacao: i.pedido ? analisar({ pedido: i.pedido }).cartao : null });
  const conta = (itens) => itens.reduce((t, i) => ({ ...t, [i.estado]: (t[i.estado] || 0) + 1 }), {});

  return {
    limites: LIMITES,
    // onda ação (item 1): auditoria de uma conexão guardada (desligada) e a lista das cargas (as duas espécies moram na mesma pasta), para "desfazer" depois de recarregar a tela
    auditoria(nome) { const g = lerDesl().d[nome]; return g?.pedido ? { ...auditarConexao(g.pedido), linha: tenta(() => limpa(entrada(g.pedido).linha), null) } : recusa(404, 'não há conexão desligada com esse nome guardada neste app'); },
    cargas() { return tenta(() => fs.readdirSync(cargas), []).filter((n) => /^[chp]\d{8}T\d{9}Z[a-f0-9]{4}$/.test(n)).map((n) => tenta(() => JSON.parse(fs.readFileSync(path.join(cargas, n, 'meta.json'), 'utf8')), null)).filter(Boolean)
      .map((m) => ({ carga: m.carga, tipo: m.tipo, em: m.em, origem: m.origem ?? null, nomes: m.nomes ?? (m.itens ?? []).map((i) => i.nome), desfeita: m.desfeita ?? null })).sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 100); },
    previa(c = {}) { const { itens, origem } = analisa(c); return { feito: `MCP: prévia de carga (${itens.length} item(ns); nada foi gravado)`, origem, itens: itens.map(paraTela), totais: conta(itens) }; },
    carregar(c = {}) {
      const { itens, origem } = analisa(c), escolhidos = Array.isArray(c.escolhidos) ? [...new Set(c.escolhidos.filter((x) => typeof x === 'string'))] : [];
      if (!escolhidos.length) recusa(400, 'escolha ao menos uma conexão da prévia');
      const alvo = escolhidos.map((n) => itens.find((i) => i.nome === n) ?? recusa(400, `"${limpa(n).slice(0, 80)}" não está no bloco`));
      const fora = alvo.filter((i) => i.estado !== 'nova');
      if (fora.length) recusa(409, `só entra o que a prévia marcou como nova; fora disso: ${fora.map((i) => `${i.nome} (${i.estado.replace('_', ' ')})`).join(', ')}`, { itens: fora.map(paraTela) });
      const resumo = `Guardar ${conexoes(alvo.length)} MCP, TODAS DESLIGADAS, só neste app:\n${alvo.map((i) => `- ${i.nome}: ${/^na internet/.test(i.linha) ? 'conexão pela internet' : 'programa que roda neste computador'}`).join('\n')}\nNada muda na configuração do Claude Code agora. Uma cópia do arquivo de conexões desligadas fica guardada para "desfazer esta carga".\n${alvo.map((i) => `Detalhe técnico: ${i.nome}, ${i.linha}`).join('\n')}`; // onda 18e (P2-9): comando e argumentos atrás de "Detalhe técnico"
      exigeConfirmacao(c, resumo);
      const { bruto, d } = lerDesl(), t = agora(), id = `c${new Date(t).toISOString().replace(/[-:.]/g, '')}${sha(`${t}${alvo.map((i) => i.nome).join()}`).slice(0, 4)}`, pasta = path.join(cargas, id);
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      if (bruto !== null) fs.writeFileSync(path.join(pasta, 'antes.json'), bruto, { mode: 0o600, flag: 'wx' }); // os bytes de antes, como estavam
      const novo = `${JSON.stringify({ ...d, ...Object.fromEntries(alvo.map((i) => [i.nome, { pedido: i.pedido, em: t, carga: id }])) }, null, 2)}`;
      fs.writeFileSync(path.join(pasta, 'meta.json'), JSON.stringify({ carga: id, tipo: 'mcp', em: new Date(t).toISOString(), origem, nomes: alvo.map((i) => i.nome), existia: bruto !== null, sha_depois: sha(novo) }), { mode: 0o600 });
      grava(desligadas, novo);
      for (const i of alvo) tenta(() => procedencia?.registrar({ tipo: 'mcp', nome: i.nome, origem, sha256: sha(JSON.stringify(i.pedido)), acao: 'entrada (carga em massa, desligada)', extra: { carga: id } }));
      return { feito: `MCP: carga de ${conexoes(alvo.length)}, todas desligadas (carga ${id})`, carga: id, nomes: alvo.map((i) => i.nome), desligadas: true, desfazer: { carga: id } };
    },
    // Ninguém mexeu no arquivo desde a carga: ele volta byte a byte. Mexeram: saem só as conexões desta carga que continuam iguais.
    desfazer(c = {}) {
      if (typeof c.carga !== 'string' || !CARGA.test(c.carga)) recusa(400, 'carga inválida');
      const pasta = path.join(cargas, c.carga), meta = tenta(() => JSON.parse(fs.readFileSync(path.join(pasta, 'meta.json'), 'utf8')), null);
      if (!meta || meta.tipo !== 'mcp') recusa(404, 'não achei essa carga: nada a desfazer');
      if (meta.desfeita) recusa(409, 'essa carga já foi desfeita');
      const { bruto, d } = lerDesl(), intacto = bruto !== null && sha(bruto) === meta.sha_depois, ainda = meta.nomes.filter((n) => d[n]?.carga === meta.carga);
      if (!intacto && !ainda.length) recusa(409, 'nenhuma conexão desta carga continua guardada: nada a desfazer');
      const resumo = intacto ? `Desfazer a carga ${meta.carga}: o arquivo de conexões desligadas volta, byte a byte, ao que era antes (${conexoes(meta.nomes.length)} ${meta.nomes.length === 1 ? 'sai' : 'saem'}). Ele não mudou desde a carga.`
        : `Desfazer a carga ${meta.carga}: o arquivo mudou depois dela, então NÃO volta por cima. Saem só as conexões desta carga que continuam guardadas: ${ainda.join(', ')}.`;
      exigeConfirmacao(c, resumo);
      if (intacto && meta.existia) grava(desligadas, fs.readFileSync(path.join(pasta, 'antes.json'), 'utf8'));
      else if (intacto) fs.renameSync(desligadas, path.join(pasta, 'criado_pela_carga.json')); // antes da carga o arquivo não existia: volta a não existir (fica guardado na pasta da carga)
      else grava(desligadas, JSON.stringify(Object.fromEntries(Object.entries(d).filter(([n]) => !ainda.includes(n))), null, 2));
      fs.writeFileSync(path.join(pasta, 'meta.json'), JSON.stringify({ ...meta, desfeita: new Date(agora()).toISOString(), modo: intacto ? 'byte a byte' : 'só as desta carga' }), { mode: 0o600 });
      const sairam = intacto ? meta.nomes : ainda;
      for (const n of sairam) tenta(() => procedencia?.registrar({ tipo: 'mcp', nome: n, sha256: null, acao: 'saida' }));
      return { feito: `MCP: carga ${meta.carga} desfeita (${intacto ? 'arquivo restaurado byte a byte' : `${ainda.length === 1 ? 'saiu' : 'saíram'} ${conexoes(ainda.length)}`})`, carga: meta.carga, saiu: sairam, byte_a_byte: intacto };
    },
    // Para "verificar atualização" de uma conexão cuja origem é um arquivo local: o item de mesmo nome, como está no arquivo agora.
    doArquivo(caminho, nome) { const { itens } = analisa({ arquivo: caminho }); return itens.find((i) => i.nome === nome) ?? null; },
  };
}
