// Onda servidor (item F) · Personalizar: a listagem única para a tela (Suas × Descobrir, por tipo, com busca, filtro e paginação), a
// procedência de cada item e "verificar atualização". Só junta o que os outros módulos sabem; as cargas em massa moram em
// `mcp_massa.mjs` e `habilidades_massa.mjs`, e o registro em `procedencia.mjs`.
//   Suas       o que já é seu: o que o índice da máquina marca como instalado (escopo que casa com `escoposSeus`), as conexões MCP
//              (ligadas na configuração do Claude Code e desligadas no app) e as habilidades carregadas pelo app (desligadas).
//   Descobrir  FONTE LOCAL: o resto do índice desta máquina (acervo em disco que ainda não é seu). Nada vem da internet.
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { linhasDe } from '../onda1/skills.mjs';
import { limpa as limpaPadrao, recusa as recusaPadrao, tenta } from '../onda2/comum.mjs';
import { SEM_ORIGEM } from './procedencia.mjs';

export const ABAS = Object.freeze(['suas', 'descobrir']);
export const FILTROS = Object.freeze(['ligadas', 'desligadas', 'nao_confiaveis', 'com_origem', 'sem_origem']);
// Convenção do índice desta máquina: escopos que significam "instalado para quem usa". Em outra máquina, injetar `escoposSeus`.
export const ESCOPOS_SEUS = /^(local-|user$|project$)/;

export function criarPersonalizar({ indice, procedencia, habilidades, cargaMcp = null, conexoes = () => [], casa = '', escoposSeus = ESCOPOS_SEUS, limpa = limpaPadrao, recusa = recusaPadrao } = {}) {
  let memo = null; // os itens do índice, já classificados; refeito só quando o arquivo do índice muda
  function doIndice() {
    const linhas = linhasDe(indice);
    if (!linhas) return [];
    if (memo?.de !== linhas) memo = { de: linhas, itens: linhas.map((r) => ({ tipo: r.tipo, nome: r.nome, escopo: r.escopo || null, categoria: r.categoria || null, desc: r.desc, caminho: r.caminho, baixo: r.baixo, aba: escoposSeus.test(r.escopo) ? 'suas' : 'descobrir', estado: 'no índice', fonte: 'índice desta máquina' })) };
    return memo.itens;
  }
  // O que não está no índice: conexões MCP e habilidades carregadas pelo app. Sempre "suas".
  function doApp() {
    const con = tenta(() => conexoes(), []).map((c) => ({ tipo: 'mcp', nome: c.nome, escopo: c.ligada ? 'Claude Code' : 'app (desligada)', categoria: null, desc: c.linha ?? '', caminho: '', baixo: `${c.nome} ${c.linha ?? ''}`.toLowerCase(), aba: 'suas', estado: c.ligada ? 'ligada' : 'desligada', fonte: 'conexões MCP' }));
    const hab = tenta(() => habilidades.carregadas(), []).map((h) => ({ tipo: 'skill', nome: h.nome, escopo: 'app (carregada)', categoria: null, desc: h.descricao ?? '', caminho: path.join(habilidades.dirDe?.(h.nome) ?? path.join(habilidades.pasta, h.nome), 'SKILL.md'), baixo: `${h.nome} ${h.descricao ?? ''}`.toLowerCase(), aba: 'suas',
      estado: h.ligada ? 'ligada' : 'desligada', confiavel: h.confiavel === true, fonte: 'carregada pelo app' }));
    return [...con, ...hab];
  }
  const inteiro = (v, padrao, min, max) => { const n = Number.parseInt(v ?? '', 10); return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : padrao; };

  return {
    // { aba, tipo, q, filtro, pagina, por } → uma página, os totais e o tempo que a consulta levou no servidor (`ms`).
    lista({ aba = 'suas', tipo, q = '', filtro, pagina, por } = {}) {
      const t0 = performance.now();
      if (!ABAS.includes(aba)) recusa(400, `aba: ${ABAS.join(' ou ')}`);
      if (tipo != null && !/^[\w-]{1,30}$/.test(tipo)) recusa(400, 'tipo inválido');
      if (typeof q !== 'string' || q.length > 100) recusa(400, 'busca acima de 100 caracteres');
      if (filtro != null && !FILTROS.includes(filtro)) recusa(400, `filtro: ${FILTROS.join(', ')}`);
      const termos = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), todos = [...doApp(), ...doIndice()], daAba = todos.filter((i) => i.aba === aba);
      const porTipo = {}; for (const i of daAba) porTipo[i.tipo] = (porTipo[i.tipo] || 0) + 1;
      const reg = filtro === 'com_origem' || filtro === 'sem_origem' ? procedencia.todos() : null;
      const passa = (i) => (!tipo || i.tipo === tipo) && termos.every((t) => i.baixo.includes(t))
        && (!filtro || (filtro === 'ligadas' ? i.estado === 'ligada' : filtro === 'desligadas' ? i.estado === 'desligada' : filtro === 'nao_confiaveis' ? i.confiavel === false
          : (Boolean(reg[`${i.tipo === 'skill' ? 'habilidade' : i.tipo}:${i.nome}`]?.origem) === (filtro === 'com_origem'))));
      const achados = daAba.filter(passa), tam = inteiro(por, 50, 1, 200), paginas = Math.max(1, Math.ceil(achados.length / tam)), pg = inteiro(pagina, 1, 1, paginas);
      const itens = achados.slice((pg - 1) * tam, pg * tam).map(({ baixo: _b, ...i }) => ({ ...i, desc: limpa(String(i.desc).slice(0, 300)), caminho: casa && i.caminho.startsWith(casa) ? `~${i.caminho.slice(casa.length)}` : i.caminho,
        procedencia: procedencia.resumo(i.tipo === 'skill' ? 'habilidade' : i.tipo, i.nome) }));
      return { aba, total: daAba.length, total_geral: { suas: todos.filter((i) => i.aba === 'suas').length, descobrir: todos.filter((i) => i.aba === 'descobrir').length }, por_tipo: porTipo, achados: achados.length,
        pagina: pg, paginas, por: tam, itens, fonte: { indice, descobrir: 'fonte local: o índice desta máquina; nada é buscado na internet' }, ms: Math.round((performance.now() - t0) * 100) / 100 };
    },
    // A ficha de procedência de UM item: o registro do app, ou o que dá para ler do disco, ou "origem não registrada".
    procedenciaDe({ tipo, nome } = {}) {
      const t = tipo === 'skill' ? 'habilidade' : tipo, reg = procedencia.de(t, nome), item = [...doApp(), ...doIndice()].find((i) => (i.tipo === 'skill' ? 'habilidade' : i.tipo) === t && i.nome === nome);
      if (!reg && !item) recusa(404, 'item não encontrado');
      const disco = item?.caminho ? procedencia.derivar(item.caminho) : null;
      if (reg) return { tipo: t, nome, registrada: true, ...reg, origem_texto: reg.origem?.valor ?? SEM_ORIGEM, do_disco: disco, editavel: true };
      return { tipo: t, nome, registrada: false, ...(disco ?? { origem: null, origem_texto: SEM_ORIGEM, sha256: null, entrada: null, versao: null, commit: null, por: null, historico: [] }), editavel: true };
    },
    editarOrigem(c = {}) { const r = procedencia.editarOrigem({ tipo: c.tipo === 'skill' ? 'habilidade' : c.tipo, nome: c.nome, origem: c.origem }); return { feito: `Personalizar: origem de ${r.tipo} "${r.nome}" ${r.origem ? `registrada (${r.origem.tipo})` : 'apagada'}`, procedencia: r }; },
    // Origem local: compara direto e devolve a diferença. Origem na internet: NÃO acessa a rede; grava o pedido e devolve "pede decisão".
    verificar(c = {}) {
      const t = c.tipo === 'skill' ? 'habilidade' : c.tipo, reg = procedencia.de(t, c.nome);
      if (!reg?.origem) recusa(409, 'origem não registrada: registre de onde este item veio antes de verificar atualização');
      if (reg.origem.tipo === 'colado') return { feito: `Personalizar: "${c.nome}" foi colado à mão; não há origem para comparar`, verificado: false, motivo: 'colado à mão: não há de onde comparar' };
      if (reg.origem.tipo === 'endereco') { const p = habilidades.pedir(`atualizar ${t}`, reg.origem.valor, `verificar atualização de ${c.nome}`); return { ...p, feito: `Personalizar: a origem de "${c.nome}" é na internet; a rede NÃO foi acessada e o pedido ${p.pedido.id} foi gravado para decisão`, verificado: false }; }
      if (t === 'habilidade') {
        const atual = [...doApp(), ...doIndice()].find((i) => i.tipo === 'skill' && i.nome === c.nome)?.caminho;
        if (!atual) recusa(404, 'a habilidade não está mais nesta máquina');
        const r = habilidades.comparar(c.nome, path.dirname(atual), reg.origem, reg.extra ?? {});
        return { feito: `Personalizar: "${c.nome}" comparada com a origem local (${!r.verificado ? r.motivo : r.igual ? 'igual' : 'há diferença'})`, ...r };
      }
      if (t === 'mcp' && cargaMcp) {
        const la = tenta(() => cargaMcp.doArquivo(reg.origem.valor, c.nome), undefined), aqui = tenta(() => conexoes(), []).find((x) => x.nome === c.nome);
        if (la === undefined) return { feito: `Personalizar: a origem local de "${c.nome}" não pôde ser lida`, verificado: false, motivo: `a origem local não pôde ser lida (${reg.origem.valor})` };
        if (!la) return { feito: `Personalizar: "${c.nome}" não está mais no arquivo de origem`, verificado: true, igual: false, tem_atualizacao: true, na_origem: null, aqui: aqui?.linha ?? null, motivo: 'a conexão saiu do arquivo de origem' };
        if (la.estado === 'invalida') return { feito: `Personalizar: "${c.nome}" está inválida no arquivo de origem`, verificado: true, igual: false, tem_atualizacao: false, na_origem: null, aqui: aqui?.linha ? limpa(aqui.linha) : null, motivo: `no arquivo de origem a conexão agora é inválida: ${la.motivo}` };
        if (!aqui?.pedido) return { feito: `Personalizar: "${c.nome}" não tem como ser comparada`, verificado: false, motivo: aqui ? 'conexão já ligada: o app não lê os argumentos da configuração do Claude Code (é lá que mora chave), então não compara' : 'a conexão não está mais guardada neste app' };
        const igual = JSON.stringify(la.pedido) === JSON.stringify(aqui.pedido);
        return { feito: `Personalizar: conexão "${c.nome}" comparada com a origem local (${igual ? 'igual' : 'há diferença'})`, verificado: true, igual, tem_atualizacao: !igual, na_origem: la.linha, aqui: aqui?.linha ? limpa(aqui.linha) : null };
      }
      return recusa(400, 'verificar atualização: só para habilidade e conexão MCP');
    },
  };
}

export const P = '/api/k/pz';
// Rotas sobre o `criarRoteador` (onda2/comum.mjs). As prévias são POST (o bloco pode ser grande) e não gravam nada no cadastro.
export function registrar(roteador, { personalizar, cargaMcp, habilidades }) {
  roteador.leitura(`${P}/lista`, (q) => personalizar.lista({ aba: q.get('aba') ?? undefined, tipo: q.get('tipo') ?? undefined, q: q.get('q') ?? '', filtro: q.get('filtro') ?? undefined, pagina: q.get('pagina'), por: q.get('por') }));
  roteador.leitura(`${P}/procedencia`, (q) => personalizar.procedenciaDe({ tipo: q.get('tipo'), nome: q.get('nome') }));
  // onda ação (item 1): auditoria antes de ligar (o que pede, marcas de risco) e as cargas feitas (para desfazer depois)
  roteador.leitura(`${P}/auditoria`, (q) => (q.get('tipo') === 'mcp' ? cargaMcp.auditoria(q.get('nome')) : habilidades.auditoria(q.get('nome'))));
  roteador.leitura(`${P}/cargas`, () => ({ cargas: cargaMcp.cargas() }));
  roteador.leitura(`${P}/pedidos`, () => ({ pedidos: habilidades.pedidos() }));
  roteador.leitura(`${P}/habilidades/carregadas`, () => ({ habilidades: habilidades.carregadas(), pasta: habilidades.pasta }));
  // onda servidor 3: o que está ligado (com a integridade conferida a cada leitura) e as duas trocas, com confirmação
  roteador.leitura(`${P}/habilidades/ligadas`, () => ({ habilidades: habilidades.ligadas(), nota: 'ligada = a conversa do app pode ler; o conteúdo continua não confiável e entra como dado de fora' }));
  for (const acao of ['ligar', 'desligar']) roteador.escrita(`${P}/habilidades/${acao}`, (c) => habilidades[acao](c));
  // onda modelos (item 9) · oficina: versão em vigor, versão anterior guardada e uso medido (leituras pela conversa); voltar à anterior pede o texto exato
  roteador.leitura(`${P}/habilidades/uso`, (q) => habilidades.uso({ dias: Math.min(365, Math.max(1, Number(q.get('dias')) || 30)) }));
  roteador.escrita(`${P}/habilidades/voltar`, (c) => habilidades.voltar(c));
  roteador.escrita(`${P}/procedencia/origem`, (c) => personalizar.editarOrigem(c));
  roteador.escrita(`${P}/verificar`, (c) => personalizar.verificar(c));
  for (const acao of ['previa', 'carregar', 'desfazer']) {
    roteador.escrita(`${P}/mcp/${acao}`, (c) => cargaMcp[acao](c));
    roteador.escrita(`${P}/habilidades/${acao}`, (c) => habilidades[acao](c));
  }
}
