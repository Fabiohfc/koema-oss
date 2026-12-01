// Automações F1 (D493) · modelo do fluxo: registro FECHADO de tipos, validação da definição inteira, referência nomeada
// por substituição simples (sem expressão, sem código) e o acervo em disco (um arquivo por versão, com sha256).
// Nada aqui roda fluxo. Só `node:` e o que a onda 2 já tem (limpa, sha, recusa).
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, tenta, recusa } from '../onda2/comum.mjs';
import { destinoSeguinte } from './topologia.mjs';
export { PASSO_FIM, destinoSeguinte } from './topologia.mjs';

const MIN = 60_000;
// Tetos fixos no código (DESENHO seção 4). Valores de partida do desenho: estimativa, a medir.
export const EVENTOS = Object.freeze(['decisao_nova', 'pendencia_nova', 'arquivo_novo', 'automacao_terminou', 'webhook']); // onda ação (item 4); webhook: onda 18f (C7)
export const LIMITES = Object.freeze({
  passos: 50, passosPorExecucao: 200, definicao: 64 * 1024, gatilhos: 5,
  intervaloMin: 5, intervaloMinModelo: 15, eventosPorHora: 12, eventosPorHoraModelo: 4, eventosPadrao: 4, eventosVistos: 2000,
  prazoPassoMs: 60_000, prazoModeloMs: 10 * MIN, prazoExecucaoMs: 15 * MIN,
  validadeAtrasoMs: 6 * 60 * MIN, maxPorDia: 24, maxPorDiaTeto: 96,
  pedidosDiaTotal: 48, tokensDiaTotal: 400_000, // teto diário somado de todos os fluxos (pedidos ao modelo e tokens)
  adiamentos: 3, falhasSeguidas: 3, valorRef: 3000, pedido: 7500, saida: 512 * 1024, fixado: 256 * 1024,
  rotacao: 1024 * 1024, guardaTesteMs: 7 * 24 * 60 * MIN, previa: 200,
});

// Catálogo fechado do passo "ler fonte viva". `externo`: a saída é conteúdo que não nasceu na casa (marca a execução).
// A implementação de cada fonte chega por parâmetro no motor (ver catalogo.mjs); fonte sem implementação falha o passo.
export const CATALOGO = Object.freeze({
  quadro: { args: [], externo: false, descricao: 'frentes e pendências do quadro' },
  decisoes: { args: [], externo: false, descricao: 'decisões pendentes' },
  servicos: { args: [], externo: false, descricao: 'serviços koema* do usuário' },
  timers: { args: [], externo: false, descricao: 'timers do systemd do usuário' },
  motor: { args: [], externo: false, descricao: 'modelos do motor local e qual está carregado' },
  recall: { args: ['q', 'limite'], obrig: ['q'], externo: true, descricao: 'busca no hub de memória' },
  arquivo: { args: ['raiz', 'caminho'], obrig: ['raiz', 'caminho'], externo: true, descricao: 'arquivo de texto em raiz nomeada de leitura' },
  logs: { args: ['servico', 'linhas'], obrig: ['servico'], externo: true, descricao: 'fim do log de um serviço koema*' },
});
export const OPERADORES = Object.freeze(['igual', 'diferente', 'contem', 'maior', 'menor', 'vazio', 'nao_vazio']);
export const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

// Registro fechado. O fluxo não declara a própria classe; nesta onda só existe leitura e controle (S1): não há tipo que
// escreva fora da pasta do módulo nem que saia da máquina. `refs` = campos de TEXTO que aceitam referência; os demais não.
// `saida` = campos fixos da saída (confere a referência na validação); null = saída é o dado da fonte.
export const TIPOS = Object.freeze({
  ler_fonte: { classe: 'leitura', modelo: false, params: ['fonte', 'args'], refs: [], saida: null, prazo: LIMITES.prazoPassoMs, prazoMax: LIMITES.prazoPassoMs,
    frase: 'lê uma fonte viva da casa' },
  pedir_koema: { classe: 'leitura', modelo: true, params: ['pedido'], refs: ['pedido'], saida: ['texto', 'tokens', 'sessao'], prazo: LIMITES.prazoModeloMs, prazoMax: LIMITES.prazoModeloMs,
    frase: 'pede à Koema local, em só leitura' },
  condicao: { classe: 'controle', modelo: false, params: ['esquerda', 'operador', 'direita', 'se_falso', 'pular_ate'], refs: ['esquerda', 'direita'], saida: ['resultado'], prazo: 1000, prazoMax: 1000,
    frase: 'compara e segue, encerra ou pula' },
  aviso_app: { classe: 'leitura', modelo: false, params: ['titulo', 'texto'], refs: ['titulo', 'texto'], saida: ['aviso', 'gravado', 'titulo', 'texto'], prazo: 5000, prazoMax: 5000,
    frase: 'grava um aviso para a tela; não sai da máquina' },
  esperar_ate: { classe: 'controle', modelo: false, params: ['ate'], refs: ['ate'], saida: ['resultado', 'ate', 'esperou_ms'], prazo: LIMITES.prazoExecucaoMs, prazoMax: LIMITES.prazoExecucaoMs,
    frase: 'espera até a data e hora escolhidas; as outras automações seguem' }, // onda 18g (P3-10): formato técnico (ISO 8601 ou ms epoch) só na validação
});

// ---- referência nomeada ---------------------------------------------------------------------------------------------------
const REF = /\{\{\s*([^{}]*?)\s*\}\}/g, SO_REF = /^\{\{\s*([^{}]*?)\s*\}\}$/;
const CAMINHO = /^(?:passos\.([a-z0-9][a-z0-9-]{0,39})\.saida((?:\.[\w-]{1,60}){0,6})|gatilho\.(?:tipo|id|nominal)|execucao\.(?:id|instante))$/;
// Busca de caminho, só em propriedade própria (nada de protótipo). Não avalia nada.
export function buscar(caminho, ctx) {
  let v = ctx;
  for (const s of caminho.split('.')) { if (v === null || typeof v !== 'object' || !Object.hasOwn(v, s)) return undefined; v = v[s]; }
  return v;
}
const acha = (caminho, ctx) => { const v = buscar(caminho, ctx); if (v === undefined) throw new Error(`referência não resolveu: ${caminho}`); return v; };
// Uma passada só: o valor que entra NÃO é lido de novo (texto de modelo ou de fonte com "{{…}}" fica literal).
export const resolver = (texto, ctx) => String(texto).replace(REF, (_m, c) => { const v = acha(c, ctx); return (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, LIMITES.valorRef); });
// Para a condição: se o campo é uma referência só, devolve o valor como está (número, lista); senão, o texto resolvido.
export const valorDe = (texto, ctx) => { const m = typeof texto === 'string' && SO_REF.exec(texto); return m ? acha(m[1], ctx) : typeof texto === 'string' ? resolver(texto, ctx) : texto; };
// Referências de um texto; devolve null se houver chave solta ou caminho fora da gramática.
function refsDe(texto) {
  const lista = [];
  const resto = texto.replace(REF, (_m, c) => { const m = CAMINHO.exec(c); lista.push(m ? { caminho: c, passo: m[1] || null, campo: (m[2] || '').split('.')[1] || null } : { caminho: c, ruim: true }); return ''; });
  return /\{\{|\}\}/.test(resto) || lista.some((r) => r.ruim) ? null : lista;
}

// ---- validação: qualquer tipo fora do registro ou chave desconhecida reprova a definição INTEIRA -----------------------
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export const validar = (d) => { const { ok, erros } = examina(d); return { ok, erros }; };
// Rodada 9: `so_falta` = todos os erros são CAMPO OBRIGATÓRIO VAZIO (o que um rascunho pela metade tem). Qualquer outro erro
// (tipo fora do registro, chave desconhecida, referência errada, segredo, número fora do teto) continua reprovando até o rascunho.
export function examina(d) {
  let duro = false;
  const erros = [], e = (m, falta = false) => { if (!falta) duro = true; if (erros.length < 20) erros.push(m); };
  const oco = (v) => v === undefined || (typeof v === 'string' && !v.trim());
  if (!obj(d)) return { ok: false, so_falta: false, erros: ['a definição não é um objeto'] };
  if (tenta(() => JSON.stringify(d).length, Infinity) > LIMITES.definicao) return { ok: false, so_falta: false, erros: [`definição acima de ${LIMITES.definicao} bytes`] };
  const so = (o, lista, onde) => { for (const k of Object.keys(o)) if (!lista.includes(k)) e(`${onde}: chave desconhecida "${limpa(k).slice(0, 40)}"`); };
  const txt = (v, max, onde, vazio = false) => (typeof v === 'string' && (vazio || v.trim()) && v.length <= max ? true : (e(`${onde}: texto${vazio ? '' : ' obrigatório'} de até ${max} caracteres`, !vazio && oco(v)), false));
  const num = (v, min, max, onde) => (Number.isInteger(v) && v >= min && v <= max ? true : (e(`${onde}: inteiro entre ${min} e ${max}`), false));

  so(d, ['id', 'nome', 'descricao', 'gatilhos', 'passos', 'ajustes'], 'fluxo');
  if (typeof d.id !== 'string' || !ID.test(d.id)) e('fluxo.id: minúsculas, números e hífen, até 40 caracteres');
  txt(d.nome, 80, 'fluxo.nome');
  if (d.descricao !== undefined) txt(d.descricao, 300, 'fluxo.descricao', true);
  // S6: fluxo não guarda segredo. O valor não é repetido na mensagem.
  (function anda(v, onde) {
    if (typeof v === 'string') { if (limpa(v) !== v) e(`${onde}: parece conter segredo; fluxo não guarda credencial`); }
    else if (Array.isArray(v)) v.forEach((x, i) => anda(x, `${onde}[${i}]`));
    else if (obj(v)) for (const [k, x] of Object.entries(v)) { anda(k, onde); anda(x, `${onde}.${limpa(k).slice(0, 40)}`); }
  })(d, 'fluxo');

  const passos = Array.isArray(d.passos) ? d.passos : [];
  if (!Array.isArray(d.passos) || !passos.length || passos.length > LIMITES.passos) e(`fluxo.passos: lista de 1 a ${LIMITES.passos} passos`, Array.isArray(d.passos) && !passos.length);
  const ids = passos.map((p) => (obj(p) && typeof p.id === 'string' ? p.id : null)), antes = new Map();
  passos.forEach((p, i) => {
    const onde = `passo ${i + 1}`;
    if (!obj(p)) return e(`${onde}: não é um objeto`);
    so(p, ['id', 'tipo', 'nome', 'params', 'ajustes', 'proximo'], onde);
    if (p.proximo !== undefined && destinoSeguinte(passos, i) === null) e(`${onde}.proximo: escolha um passo posterior ou Fim`);
    const idOk = typeof p.id === 'string' && ID.test(p.id) && !['saida', 'passos'].includes(p.id);
    if (!idOk) e(`${onde}.id: minúsculas, números e hífen, até 40 caracteres`); else if (antes.has(p.id)) e(`${onde}: id repetido "${p.id}"`);
    if (p.nome !== undefined) txt(p.nome, 80, `${onde}.nome`, true);
    const T = typeof p.tipo === 'string' && Object.hasOwn(TIPOS, p.tipo) ? TIPOS[p.tipo] : null;
    if (!T) e(`${onde}: tipo fora do registro desta onda ("${limpa(String(p.tipo)).slice(0, 40)}"); existem: ${Object.keys(TIPOS).join(', ')}`);
    const a = p.params;
    if (!obj(a)) e(`${onde}.params: objeto obrigatório`);
    else if (T) {
      so(a, T.params, `${onde}.params`);
      for (const [k, v] of Object.entries(a)) {
        if (!T.refs.includes(k)) { if (tenta(() => JSON.stringify(v), '').includes('{{')) e(`${onde}.params.${k}: este campo não aceita referência (só texto livre aceita)`); continue; }
        if (typeof v !== 'string') continue;
        const refs = refsDe(v);
        if (!refs) { e(`${onde}.params.${k}: referência fora do formato {{passos.<id>.saida.<campo>}}, {{gatilho.tipo|id|nominal}} ou {{execucao.id|instante}}`); continue; }
        for (const r of refs.filter((x) => x.passo)) {
          if (!antes.has(r.passo)) { e(`${onde}.params.${k}: referência a passo que não existe antes deste ("${r.passo}")`); continue; }
          const campos = TIPOS[antes.get(r.passo)]?.saida;
          if (campos && r.campo && !campos.includes(r.campo)) e(`${onde}.params.${k}: o passo "${r.passo}" não tem a saída "${r.campo}" (tem: ${campos.join(', ')})`);
        }
      }
      if (p.tipo === 'ler_fonte') {
        const F = typeof a.fonte === 'string' && Object.hasOwn(CATALOGO, a.fonte) ? CATALOGO[a.fonte] : null;
        if (!F) e(`${onde}.params.fonte: fora do catálogo (${Object.keys(CATALOGO).join(', ')})`);
        // rodada 9 (3ª auditoria): fonte que precisa de argumento (o que buscar, qual arquivo, qual serviço) não vale com ele vazio
        for (const k of F?.obrig ?? []) if (oco(obj(a.args) ? a.args[k] : undefined)) e(`${onde}.params.args.${k}: texto obrigatório de até 300 caracteres`, true);
        if (a.args !== undefined) {
          if (!obj(a.args)) e(`${onde}.params.args: objeto`);
          else for (const [k, v] of Object.entries(a.args)) {
            if (F && !F.args.includes(k)) e(`${onde}.params.args: a fonte "${a.fonte}" não aceita "${limpa(k).slice(0, 40)}"`);
            if (!(typeof v === 'string' && v.length <= 300) && !Number.isFinite(v)) e(`${onde}.params.args.${limpa(k).slice(0, 40)}: texto de até 300 caracteres ou número`);
          }
        }
      } else if (p.tipo === 'pedir_koema') txt(a.pedido, 6000, `${onde}.params.pedido`);
      else if (p.tipo === 'aviso_app') { txt(a.titulo, 120, `${onde}.params.titulo`); txt(a.texto, 4000, `${onde}.params.texto`); }
      else if (p.tipo === 'esperar_ate') {
        const v = a.ate;
        const okIso = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
        const okMs = typeof v === 'number' && Number.isFinite(v) && v >= 0;
        const okRef = typeof v === 'string' && /\{\{/.test(v); // referência será resolvida na execução
        if (!okIso && !okMs && !okRef) e(`${onde}.params.ate: ISO 8601 com fuso, ms epoch ≥ 0 ou referência {{…}}`, oco(v));
      }
      else if (p.tipo === 'condicao') {
        txt(a.esquerda, 2000, `${onde}.params.esquerda`);
        if (!OPERADORES.includes(a.operador)) e(`${onde}.params.operador: um de ${OPERADORES.join(', ')}`);
        const semDireita = ['vazio', 'nao_vazio'].includes(a.operador);
        if (!semDireita && !(typeof a.direita === 'string' && a.direita.length <= 2000) && !Number.isFinite(a.direita)) e(`${onde}.params.direita: texto ou número`, a.direita === undefined);
        if (semDireita && a.direita !== undefined) e(`${onde}.params.direita: não se usa com "${a.operador}"`);
        if (a.se_falso !== undefined && !['encerrar', 'pular'].includes(a.se_falso)) e(`${onde}.params.se_falso: "encerrar" ou "pular"`);
        // Pular só anda PARA A FRENTE: não existe volta, logo não existe laço (S3).
        if (a.se_falso === 'pular' ? !(typeof a.pular_ate === 'string' && ids.indexOf(a.pular_ate) > i) : a.pular_ate !== undefined) e(`${onde}.params.pular_ate: id de um passo POSTERIOR, e só com se_falso = "pular"`, a.se_falso === 'pular' && a.pular_ate === undefined);
      }
    }
    if (p.ajustes !== undefined) {
      if (!obj(p.ajustes)) e(`${onde}.ajustes: objeto`);
      else { so(p.ajustes, ['prazo_ms', 'nota'], `${onde}.ajustes`); if (p.ajustes.prazo_ms !== undefined) num(p.ajustes.prazo_ms, 1000, T?.prazoMax ?? LIMITES.prazoPassoMs, `${onde}.ajustes.prazo_ms`); if (p.ajustes.nota !== undefined) txt(p.ajustes.nota, 300, `${onde}.ajustes.nota`, true); }
    }
    if (idOk) antes.set(p.id, p.tipo);
  });

  const comModelo = passos.some((p) => obj(p) && TIPOS[p.tipo]?.modelo);
  const gat = Array.isArray(d.gatilhos) ? d.gatilhos : [], gids = new Set();
  if (!Array.isArray(d.gatilhos) || !gat.length || gat.length > LIMITES.gatilhos) e(`fluxo.gatilhos: lista de 1 a ${LIMITES.gatilhos}`);
  gat.forEach((g, i) => {
    const onde = `gatilho ${i + 1}`;
    if (!obj(g)) return e(`${onde}: não é um objeto`);
    if (typeof g.id !== 'string' || !ID.test(g.id) || gids.has(g.id)) e(`${onde}.id: inválido ou repetido`); else gids.add(g.id);
    if (g.tipo === 'horario') {
      so(g, ['id', 'tipo', 'dias', 'hora', 'dia_util', 'dias_mes'], onde);
      if (typeof g.hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(g.hora)) e(`${onde}.hora: HH:MM, hora local da máquina`, oco(g.hora));
      if (g.dia_util !== undefined && typeof g.dia_util !== 'boolean') e(`${onde}.dia_util: verdadeiro ou falso`);
      // Onda uso diário: `dias_mes` (1 a 31) no lugar de `dias`/`dia_util`; mês sem aquele dia (31 em abril) não roda nele.
      if (g.dias_mes !== undefined) {
        if (g.dias !== undefined || g.dia_util !== undefined) e(`${onde}.dias_mes: não se combina com dias da semana nem com dia útil`);
        else if (!(Array.isArray(g.dias_mes) && g.dias_mes.length && g.dias_mes.length <= 31 && new Set(g.dias_mes).size === g.dias_mes.length && g.dias_mes.every((x) => Number.isInteger(x) && x >= 1 && x <= 31)))
          e(`${onde}.dias_mes: lista de dias do mês, de 1 a 31, sem repetir`);
      } else if (g.dias === undefined ? g.dia_util !== true : !(Array.isArray(g.dias) && g.dias.length && g.dias.length <= 7 && new Set(g.dias).size === g.dias.length && g.dias.every((x) => Number.isInteger(x) && x >= 0 && x <= 6)))
        e(`${onde}.dias: lista de 0 (domingo) a 6 (sábado); pode faltar só com dia_util = true (segunda a sexta, fora os feriados dos ajustes)`);
    } else if (g.tipo === 'intervalo') {
      so(g, ['id', 'tipo', 'minutos'], onde);
      const min = comModelo ? LIMITES.intervaloMinModelo : LIMITES.intervaloMin;
      if (!Number.isInteger(g.minutos) || g.minutos < min || g.minutos > 1440) e(`${onde}.minutos: inteiro de ${min} a 1440${comModelo ? ' (mínimo de 15 quando há passo de modelo)' : ''}`);
    } else if (g.tipo === 'manual') so(g, ['id', 'tipo'], onde);
    // Onda ação e extensões (item 4) · "quando X, faça Y": gatilho por EVENTO, com teto de disparos por hora (o motor confere a cada tique).
    else if (g.tipo === 'evento') {
      so(g, ['id', 'tipo', 'evento', 'pasta', 'fluxo', 'max_por_hora'], onde);
      if (!EVENTOS.includes(g.evento)) e(`${onde}.evento: um de ${EVENTOS.join(', ')}`, oco(g.evento));
      if (g.evento === 'arquivo_novo' ? !(typeof g.pasta === 'string' && g.pasta.startsWith('/') && g.pasta.length <= 400 && !g.pasta.split('/').includes('..')) : g.pasta !== undefined) e(`${onde}.pasta: ${g.evento === 'arquivo_novo' ? 'o caminho completo de uma pasta permitida' : 'só existe para o evento arquivo_novo'}`, g.evento === 'arquivo_novo' && oco(g.pasta));
      if (g.fluxo !== undefined && (g.evento !== 'automacao_terminou' || typeof g.fluxo !== 'string' || !ID.test(g.fluxo))) e(`${onde}.fluxo: o identificador de uma automação (só para o evento automacao_terminou)`);
      const teto = comModelo ? LIMITES.eventosPorHoraModelo : LIMITES.eventosPorHora;
      if (g.max_por_hora !== undefined && (!Number.isInteger(g.max_por_hora) || g.max_por_hora < 1 || g.max_por_hora > teto)) e(`${onde}.max_por_hora: inteiro de 1 a ${teto}${comModelo ? ' (até 4 quando há passo de modelo)' : ''}`);
    } else e(`${onde}: tipo de gatilho fora desta onda ("${limpa(String(g.tipo)).slice(0, 40)}"); existem: horario, intervalo, manual, evento`);
  });

  if (d.ajustes !== undefined) {
    const a = d.ajustes;
    if (!obj(a)) e('fluxo.ajustes: objeto');
    else {
      so(a, ['prazo_ms', 'atraso', 'validade_atraso_ms', 'max_por_dia', 'feriados'], 'fluxo.ajustes');
      if (a.prazo_ms !== undefined) num(a.prazo_ms, 10_000, LIMITES.prazoExecucaoMs, 'fluxo.ajustes.prazo_ms');
      if (a.atraso !== undefined && !['uma', 'nenhuma'].includes(a.atraso)) e('fluxo.ajustes.atraso: "uma" ou "nenhuma" (não existe "rodar todas as perdidas")');
      if (a.validade_atraso_ms !== undefined) num(a.validade_atraso_ms, MIN, LIMITES.validadeAtrasoMs, 'fluxo.ajustes.validade_atraso_ms');
      if (a.max_por_dia !== undefined) num(a.max_por_dia, 1, LIMITES.maxPorDiaTeto, 'fluxo.ajustes.max_por_dia');
      if (a.feriados !== undefined && !(Array.isArray(a.feriados) && a.feriados.length <= 60 && a.feriados.every((f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f)))) e('fluxo.ajustes.feriados: até 60 datas AAAA-MM-DD');
    }
  }
  return { ok: erros.length === 0, so_falta: erros.length > 0 && !duro, erros };
}
export const ajustesDe = (d) => ({ prazo_ms: LIMITES.prazoExecucaoMs, atraso: 'uma', validade_atraso_ms: LIMITES.validadeAtrasoMs, max_por_dia: LIMITES.maxPorDia, feriados: [], ...(d.ajustes || {}) });

// ---- acervo em disco ------------------------------------------------------------------------------------------------------
// <dir>/definicoes/<id>/<versão>.json = { versao, sha, criada, definicao } · sha = sha256 do JSON canônico da definição.
// <dir>/estado.json = registro de qual versão/sha está ativa por fluxo (S9: conferido a cada execução). Nada em memória.
const canonico = (v) => (Array.isArray(v) ? `[${v.map(canonico).join(',')}]` : obj(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(',')}}` : JSON.stringify(v));
export const shaDe = (definicao) => sha(canonico(definicao));
export function gravaAtomico(arquivo, texto) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
  const tmp = `${arquivo}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, texto, { mode: 0o600 });
  fs.renameSync(tmp, arquivo);
}

export function criarAcervo({ dir, agora = Date.now, soLeitura = false }) {
  const pasta = (id) => path.join(dir, 'definicoes', id), arqEstado = path.join(dir, 'estado.json');
  const confere = (id) => (typeof id === 'string' && ID.test(id) ? id : recusa(400, 'id de fluxo inválido'));
  const escreve = () => { if (soLeitura) recusa(403, 'modo só leitura: nada se edita nesta instância'); };
  const lerEstado = () => { const s = tenta(() => JSON.parse(fs.readFileSync(arqEstado, 'utf8')), null); return obj(s) && obj(s.fluxos) ? s : { fluxos: {} }; };
  const mudaEstado = (id, fn) => { const s = lerEstado(); s.fluxos[id] = fn(s.fluxos[id] || { ativa: null, pausado: null, maior_ativada: 0, arquivado: false }); gravaAtomico(arqEstado, JSON.stringify(s, null, 1)); return s.fluxos[id]; };
  const versoes = (id) => tenta(() => fs.readdirSync(pasta(confere(id))), []).map((n) => /^(\d{1,6})\.json$/.exec(n)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
  // Lê uma versão e diz se está íntegra (o sha gravado bate com o conteúdo). Arquivo ilegível = não íntegra.
  function ler(id, versao) {
    if (!Number.isInteger(versao) || !versoes(id).includes(versao)) recusa(404, 'essa versão do fluxo não existe');
    const env = tenta(() => JSON.parse(fs.readFileSync(path.join(pasta(id), `${versao}.json`), 'utf8')), null);
    if (!obj(env) || !obj(env.definicao)) return { versao, sha: null, definicao: null, integra: false };
    return { versao, sha: env.sha, criada: env.criada, definicao: env.definicao, integra: env.definicao.id === id && shaDe(env.definicao) === env.sha };
  }
  // `incompleto` (só pedido explícito da tela): aceita o rascunho em que só falta preencher campo. Ele fica em disco como
  // rascunho e NUNCA liga nem testa: `ativar` e o motor validam de novo, por inteiro.
  const reprova = (definicao, incompleto = false) => { const v = examina(definicao); if (!v.ok && !(incompleto && v.so_falta)) recusa(422, 'definição reprovada', { erros: v.erros }); return v.erros; };
  // Versão ativa é imutável: salvar sobre ela (ou sobre uma que já foi ativa) cria a seguinte; rascunho nunca ativado é regravado.
  function previa(definicao, incompleto = false) {
    const faltas = reprova(definicao, incompleto);
    const vs = versoes(definicao.id), ultima = vs.at(-1) ?? 0, f = lerEstado().fluxos[definicao.id];
    return { id: definicao.id, versao: ultima > (f?.maior_ativada ?? 0) ? ultima : ultima + 1, sha: shaDe(definicao), ...(faltas.length ? { faltas } : {}) };
  }
  return {
    dir, versoes, ler, previa, lerEstado,
    ids: () => tenta(() => fs.readdirSync(path.join(dir, 'definicoes')), []).filter((n) => ID.test(n) && versoes(n).length).sort(),
    situacao(id) {
      const f = lerEstado().fluxos[confere(id)] || {}, vs = versoes(id);
      return { id, estado: f.arquivado ? 'arquivado' : f.ativa ? (f.pausado ? 'pausado' : 'ativo') : 'rascunho', ativa: f.ativa || null, pausado: f.pausado || null, versoes: vs, ultima: vs.at(-1) ?? null };
    },
    salvarRascunho(definicao, incompleto = false) {
      escreve();
      const p = previa(definicao, incompleto);
      gravaAtomico(path.join(pasta(p.id), `${p.versao}.json`), JSON.stringify({ versao: p.versao, sha: p.sha, criada: agora(), definicao }, null, 1));
      // salvar uma automação arquivada traz ela de volta à lista, como rascunho (não liga nada): é a volta do "Arquivar"
      if (lerEstado().fluxos[p.id]?.arquivado) mudaEstado(p.id, (f) => ({ ...f, arquivado: false }));
      return p;
    },
    // Ativar é sobre o sha EXATO que a tela mostrou. Conteúdo trocado no disco, sha diferente ou definição que não valida: recusa.
    ativar(id, versao, shaPedido) {
      escreve();
      const v = ler(confere(id), versao);
      if (!v.integra || typeof shaPedido !== 'string' || v.sha !== shaPedido) recusa(409, 'o sha pedido não é o desta versão; abra o fluxo de novo e confira');
      if (validar(v.definicao).erros.length) recusa(422, 'rascunho incompleto: complete os campos antes de ligar', { erros: validar(v.definicao).erros });
      return mudaEstado(id, (f) => ({ ...f, ativa: { versao, sha: v.sha, desde: agora() }, pausado: null, arquivado: false, maior_ativada: Math.max(f.maior_ativada || 0, versao) }));
    },
    desativar(id) { escreve(); return mudaEstado(confere(id), (f) => ({ ...f, ativa: null, pausado: null })); },
    arquivar(id) { escreve(); return mudaEstado(confere(id), (f) => ({ ...f, ativa: null, pausado: null, arquivado: true })); },
    // Pausa é do motor (S9, 3 falhas). Sai da pausa só por nova ativação na tela.
    pausar(id, motivo) { return mudaEstado(confere(id), (f) => ({ ...f, pausado: { motivo, em: agora() } })); },
    // A versão ativa, conferida contra o registro. `divergiu` = o arquivo não é mais o que foi ativado.
    ativa(id) {
      const f = lerEstado().fluxos[confere(id)];
      if (!f?.ativa || f.arquivado) return null;
      const v = tenta(() => ler(id, f.ativa.versao), { integra: false });
      return v.integra && v.sha === f.ativa.sha ? { ...v, desde: f.ativa.desde, pausado: f.pausado || null } : { divergiu: true, versao: f.ativa.versao, pausado: f.pausado || null };
    },
  };
}
