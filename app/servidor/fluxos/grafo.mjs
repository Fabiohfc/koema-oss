// Onda servidor 2 · Automações: os DADOS do editor em grafo, sem tocar na definição do fluxo (a lista de passos continua sendo a verdade).
//   derivarGrafo(def)   as ligações saem da lista de passos, pela regra da especificação (nada é guardado: guardar o que se deriva criaria duas verdades);
//   pintar(grafo, exec) uma execução desenhada sobre a versão que rodou: estado de cada nó e quais ligações foram percorridas;
//   criarDesenho        arquivo de DESENHO por fluxo (posição dos nós e notas), FORA da definição e fora do sha: arrastar um nó não muda a
//                       versão ativa. O motor nunca lê esse arquivo.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, recusa, tenta } from '../onda2/comum.mjs';
import { gravaAtomico, ID, LIMITES, TIPOS, PASSO_FIM, destinoSeguinte } from './modelo.mjs';

export const FIM = PASSO_FIM;
export const noDoGatilho = (g, i) => `@gatilho:${typeof g?.id === 'string' && ID.test(g.id) ? g.id : i + 1}`;
const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

// Regra (lista → grafo), determinística:
//   1. cada gatilho liga ao primeiro passo;  2. segue/verdadeiro usa destino declarado ou segue a ordem legada;
//   3. para `condicao`, falso usa `pular_ate` (se_falso = pular) ou Fim (encerrar).
// Aceita rascunho incompleto: o que não dá para ligar fica sem ligação e entra em `avisos`.
export function derivarGrafo(def) {
  const passos = lista(def?.passos).filter((p) => typeof p.id === 'string'), gatilhos = lista(def?.gatilhos), avisos = [];
  const primeiro = passos[0]?.id ?? FIM;
  const nos = [
    ...gatilhos.map((g, i) => ({ id: noDoGatilho(g, i), classe: 'gatilho', tipo: g.tipo ?? null })),
    ...passos.map((p, i) => ({ id: p.id, classe: 'passo', tipo: p.tipo ?? null, ordem: i + 1, frase: TIPOS[p.tipo]?.frase ?? null, modelo: TIPOS[p.tipo]?.modelo === true, saidas: p.tipo === 'condicao' ? ['verdadeiro', 'falso'] : ['segue'] })),
    { id: FIM, classe: 'fim', tipo: 'fim' }];
  const ligacoes = gatilhos.map((g, i) => ({ de: noDoGatilho(g, i), saida: 'dispara', para: primeiro }));
  passos.forEach((p, i) => {
    const destino = destinoSeguinte(passos, i);
    if (destino === null) avisos.push(`passo "${p.id}": o destino deve ser um passo posterior ou Fim`);
    else ligacoes.push({ de: p.id, saida: p.tipo === 'condicao' ? 'verdadeiro' : 'segue', para: destino });
    if (p.tipo !== 'condicao') return;
    if (p.params?.se_falso !== 'pular') return void ligacoes.push({ de: p.id, saida: 'falso', para: FIM });
    const alvo = passos.findIndex((x) => x.id === p.params.pular_ate);
    if (alvo > i) ligacoes.push({ de: p.id, saida: 'falso', para: passos[alvo].id });
    else avisos.push(`passo "${p.id}": "pular até" não aponta para um passo posterior; a saída "falso" fica sem ligação`);
  });
  return { nos, ligacoes, avisos, regra: 'derivado de passos e destinos; o desenho não realiza ligações' };
}

// Uma execução (linha `fim` do histórico, ou o andamento de uma que ainda roda) sobre o grafo da versão que rodou.
// Estados de nó: os do histórico (certo, falhou, fixado, pulado, adiado, rodando) ou `nao_percorrido`.
export function pintar(grafo, exec = {}) {
  const feitos = lista(exec.passos ?? exec.andamento), por = new Map(feitos.map((p) => [p.id, p]));
  const andou = feitos.filter((p) => p.estado !== 'pulado'), passou = (p) => p?.estado === 'certo' || p?.estado === 'fixado';
  const percorridas = new Set();
  const marca = (de, para, saidas) => {
    const candidatas = grafo.ligacoes.flatMap((l, i) => l.de === de && l.para === para && (!saidas || saidas.includes(l.saida)) ? [i] : []);
    // Sem o ramo no histórico, só o destino inequívoco é evidência. Pular passos não distingue falso de verdadeiro explícito.
    if (candidatas.length === 1) percorridas.add(candidatas[0]);
  };
  // o gatilho que disparou: pelo id; "rodar agora" não tem id e acende o gatilho manual do fluxo, se houver; teste não acende nenhum
  const gatilhos = grafo.nos.filter((n) => n.classe === 'gatilho'), primeiro = andou[0]?.id;
  const disparou = gatilhos.find((n) => n.id === `@gatilho:${exec.gatilho?.id}`) ?? gatilhos.find((n) => exec.gatilho?.id == null && n.tipo === exec.gatilho?.tipo);
  if (disparou && primeiro) marca(disparou.id, primeiro, ['dispara']);
  andou.forEach((p, k) => {
    const seguinte = andou[k + 1];
    if (!passou(p) || !seguinte) return;
    marca(p.id, seguinte.id, p.ramo === undefined ? null : [p.ramo]);
  });
  const ultimo = andou.at(-1);
  if (passou(ultimo) && exec.resultado === 'certo') marca(ultimo.id, FIM, ultimo.ramo ? [ultimo.ramo] : ['segue', 'verdadeiro']);
  if (passou(ultimo) && exec.resultado === 'encerrada') marca(ultimo.id, FIM, ['falso']);
  return {
    nos: grafo.nos.map((n) => { const p = por.get(n.id);
      return { ...n, estado: n.classe === 'passo' ? p?.estado ?? 'nao_percorrido' : n.id === disparou?.id ? 'disparou' : n.classe === 'fim' && [...percorridas].some((i) => grafo.ligacoes[i].para === FIM) ? 'chegou' : null,
        ...(p ? { ok: p.ok ?? null, inicio: p.inicio ?? null, fim: p.fim ?? null, ms: p.inicio != null && p.fim != null ? p.fim - p.inicio : null, ...(p.erro ? { erro: p.erro } : {}) } : {}) }; }),
    ligacoes: grafo.ligacoes.map((l, i) => ({ ...l, percorrida: percorridas.has(i) })),
    avisos: grafo.avisos,
  };
}

const TETO = { nos: LIMITES.passos + LIMITES.gatilhos + 1, notas: 30, texto: 500, coord: 100_000, lado: 4000 };
const RE_NO = /^(?:[a-z0-9][a-z0-9-]{0,39}|@fim|@gatilho:[a-z0-9][a-z0-9-]{0,39})$/;
const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? Math.round(v) : null);

// <dir>/desenho/<id>.json = { versao_do_desenho, pos: { "<nó>": [x, y] }, notas: [{ id, x, y, l, a, texto }] }
export function criarDesenho({ dir, acervo, agora = Date.now }) {
  const arquivo = (id) => path.join(dir, 'desenho', `${id}.json`);
  const existe = (id) => { if (!acervo.situacao(id).versoes.length) recusa(404, 'fluxo não existe'); return id; }; // `situacao` já recusa id inválido
  const vazio = (id) => ({ id, versao_do_desenho: 0, pos: {}, notas: [], salvo_em: null });
  return {
    ler(id) { const arq = arquivo(existe(id)), d = tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')), null); return d && typeof d.pos === 'object' && Array.isArray(d.notas) ? d : vazio(id); },
    // corpo: { id, pos, notas? }. Substitui o desenho inteiro do fluxo. Não pede confirmação por resumo: não tem poder sobre a definição.
    gravar(c = {}) {
      const id = existe(c.id), entrada = c.pos && typeof c.pos === 'object' && !Array.isArray(c.pos) ? Object.entries(c.pos) : recusa(400, 'desenho: falta `pos` ({ "<nó>": [x, y] })');
      if (entrada.length > TETO.nos) recusa(400, `desenho: até ${TETO.nos} nós`);
      const pos = Object.fromEntries(entrada.map(([k, v]) => { const x = num(v?.[0], TETO.coord), y = num(v?.[1], TETO.coord);
        return RE_NO.test(k) && Array.isArray(v) && v.length === 2 && x !== null && y !== null ? [k, [x, y]] : recusa(400, `desenho: posição inválida para "${limpa(String(k)).slice(0, 50)}" (nó de nome válido e [x, y] em números)`); }));
      const brutas = c.notas === undefined ? [] : Array.isArray(c.notas) && c.notas.length <= TETO.notas ? c.notas : recusa(400, `desenho: notas é uma lista de até ${TETO.notas}`);
      const notas = brutas.map((n, i) => { const [x, y, l, a] = [num(n?.x, TETO.coord), num(n?.y, TETO.coord), num(n?.l, TETO.lado), num(n?.a, TETO.lado)];
        return typeof n?.id === 'string' && ID.test(n.id) && typeof n.texto === 'string' && n.texto.length <= TETO.texto && x !== null && y !== null && l > 0 && a > 0
          ? { id: n.id, x, y, l, a, texto: limpa(n.texto.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')) } : recusa(400, `desenho: nota ${i + 1} inválida ({ id, x, y, l, a, texto de até ${TETO.texto} caracteres })`); });
      const d = { id, versao_do_desenho: (this.ler(id).versao_do_desenho || 0) + 1, pos, notas, salvo_em: agora() };
      gravaAtomico(arquivo(id), JSON.stringify(d));
      return { feito: `fluxos: desenho de ${id} salvo (${entrada.length} nó(s), ${notas.length} nota(s)); a definição e a versão ativa não mudam`, desenho: d };
    },
  };
}

export const P = '/api/k/f';
export function registrar(roteador, motor, desenho) {
  const A = motor.acervo, falta = (o) => recusa(400, `falta ${o}`);
  const versaoDe = (id, versao) => { const s = A.situacao(id), v = A.ler(id, versao ?? s.ultima ?? recusa(404, 'fluxo não existe')); if (!v.definicao) recusa(409, 'esta versão do fluxo está ilegível no disco'); return { s, v }; };
  roteador.leitura(`${P}/desenho`, (q) => desenho.ler(q.get('id') ?? falta('o fluxo')));
  roteador.escrita(`${P}/desenho`, (c) => desenho.gravar(c));
  // O grafo de uma versão (a última, ou a pedida), com o desenho guardado junto: é tudo o que o canvas precisa para abrir.
  roteador.leitura(`${P}/grafo`, (q) => { const id = q.get('id') ?? falta('o fluxo'), { s, v } = versaoDe(id, q.get('versao') ? Number(q.get('versao')) : undefined);
    return { id, versao: v.versao, sha: v.sha, e_a_ativa: s.ativa?.versao === v.versao && s.ativa?.sha === v.sha, ...derivarGrafo(v.definicao), desenho: desenho.ler(id) }; });
  // Uma execução passada (ou em curso) sobre a versão QUE RODOU: a definição vem do disco pela versão do registro, conferida pelo sha.
  roteador.leitura(`${P}/execucao/grafo`, (q) => { const id = q.get('id') ?? falta('o fluxo'), x = motor.execucao(id, q.get('exec') ?? falta('a execução'));
    if (!Number.isInteger(x.versao)) recusa(409, 'este registro não é uma execução com versão (é uma nota do motor)');
    const { v } = versaoDe(id, x.versao), confere = v.integra && v.sha === x.sha;
    return { id, exec: x.exec, versao: x.versao, sha: x.sha, versao_confere: confere, ...(confere ? {} : { aviso: 'a definição desta versão no disco não é mais a que rodou: o grafo pode não corresponder' }),
      modo: x.modo, resultado: x.resultado, inicio: x.inicio ?? null, fim: x.fim ?? null, gatilho: x.gatilho ?? null, ...(x.erro ? { erro: x.erro } : {}), em_curso: x.resultado === 'rodando',
      ...pintar(derivarGrafo(v.definicao), x), desenho: desenho.ler(id) }; });
  return roteador;
}
