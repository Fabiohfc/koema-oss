// Automações F1 (D493) · motor dentro do processo da ponte. Relógio próprio (injetável), fila única em série, uma execução
// por fluxo por vez, tetos fixos, histórico por execução e teste com dado fixado. NÃO cria timer do systemd, serviço nem
// processo; não fala com rede; não troca o modelo do motor local (só pergunta se há um pronto, por função injetada).
// Tudo o que escreve fica dentro de `dir`. Só existem três portas para uma execução nascer: o tique do relógio,
// "rodar agora" e "testar" (as duas últimas, rotas da tela). Passo nenhum alcança essas portas.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { limpa, sha, tenta, recusa } from '../onda2/comum.mjs';
import { criarAcervo, validar, ajustesDe, resolver, valorDe, gravaAtomico, LIMITES, TIPOS, CATALOGO, OPERADORES, EVENTOS, PASSO_FIM, destinoSeguinte, ID } from './modelo.mjs';
import { EXECUTORES } from './passos.mjs';

const MIN = 60_000, DIA = 86_400_000, TOLERANCIA = 2 * MIN, ESPERAS = [5 * MIN, 15 * MIN, 30 * MIN];
const p2 = (n) => String(n).padStart(2, '0');
export const diaDe = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
// Instante nominal em hora civil local: é a chave da ocorrência (hora repetida na virada de horário dá a mesma chave e roda uma vez).
export const nominalDe = (t) => { const d = new Date(t); return `${diaDe(t)}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };

// Ocorrências de um gatilho de horário em (de, ate], em ordem. Hora que não existe na virada de horário é pulada.
function* horarios(def, g, de, ate) {
  const [h, m] = g.hora.split(':').map(Number), dias = g.dias ?? [1, 2, 3, 4, 5], feriados = new Set(g.dia_util ? def.ajustes?.feriados || [] : []);
  const ini = new Date(Math.max(de, ate - 400 * DIA));
  for (let i = 0; i < 402; i++) {
    const t = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + i, h, m), ms = t.getTime();
    if (ms > ate) return;
    if (ms <= de || t.getHours() !== h || t.getMinutes() !== m || (g.dias_mes ? !g.dias_mes.includes(t.getDate()) : !dias.includes(t.getDay())) || feriados.has(diaDe(ms))) continue;
    yield ms;
  }
}
// Quantas ocorrências venceram em (de, ate] e qual a última. Intervalo conta por aritmética a partir da ativação (âncora).
export function ocorrencias(def, de, ate, ancora) {
  let n = 0, ultima = null, gatilho = null;
  const conta = (t, g, k = 1) => { n += k; if (ultima === null || t > ultima) { ultima = t; gatilho = g; } };
  for (const g of def.gatilhos) {
    if (g.tipo === 'intervalo') {
      const passo = g.minutos * MIN, k1 = Math.max(0, Math.floor((de - ancora) / passo)), k2 = Math.floor((ate - ancora) / passo);
      if (k2 > k1) conta(ancora + k2 * passo, g, k2 - k1);
    } else if (g.tipo === 'horario') for (const t of horarios(def, g, de, ate)) conta(t, g);
  }
  return { n, ultima, gatilho };
}
export function proxima(def, t, ancora) {
  let melhor = null;
  for (const g of def.gatilhos) {
    const c = g.tipo === 'intervalo' ? ancora + (Math.max(0, Math.floor((t - ancora) / (g.minutos * MIN))) + 1) * g.minutos * MIN
      : g.tipo === 'horario' ? horarios(def, g, t, t + 370 * DIA).next().value ?? null : null;
    if (c !== null && (melhor === null || c < melhor)) melhor = c;
  }
  return melhor;
}
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const FRASE_EVENTO = { decisao_nova: 'chegar decisão nova', pendencia_nova: 'entrar pendência nova no quadro', arquivo_novo: 'aparecer arquivo novo', automacao_terminou: 'outra automação terminar', webhook: 'chegar um aviso pelo webhook' };
export const frase = (def) => def.gatilhos.map((g) => (g.tipo === 'intervalo' ? `a cada ${g.minutos} min`
  : g.tipo === 'evento' ? `quando ${FRASE_EVENTO[g.evento] ?? g.evento}${g.evento === 'arquivo_novo' ? ` em ${g.pasta}` : g.fluxo ? ` (${g.fluxo})` : ''}, até ${g.max_por_hora ?? LIMITES.eventosPadrao} por hora`
  : g.tipo === 'horario' ? g.dias_mes ? `dia ${[...g.dias_mes].sort((a, b) => a - b).join(', ')} de cada mês às ${g.hora}` : `${g.dias ? [...g.dias].sort().map((d) => SEMANA[d]).join(', ') : 'dias úteis'}${g.dias && g.dia_util ? ' (fora feriados)' : ''} às ${g.hora}` : 'manual')).join(' · ');

// ---- o que vai para o histórico: ESTRUTURA + sha + prévia filtrada (S10). Nunca o conteúdo inteiro. ---------------------
// shortcut: máscara de CPF/CNPJ por régua local, não a do kernel; igualar quando a do kernel virar módulo importável.
const mascara = (s) => s.replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '•••');
const forma = (v, n = 0) => (v === null || v === undefined ? 'nulo' : Array.isArray(v) ? `lista[${v.length}]${v.length && n < 3 ? ` de ${JSON.stringify(forma(v[0], n + 1))}` : ''}`
  : typeof v === 'object' ? (n < 3 ? Object.fromEntries(Object.keys(v).slice(0, 30).map((k) => [limpa(k).slice(0, 60), forma(v[k], n + 1)])) : `objeto{${Object.keys(v).length}}`)
  : typeof v === 'string' ? `texto(${v.length})` : typeof v === 'number' ? 'numero' : typeof v === 'boolean' ? 'logico' : typeof v);
export function resumo(v) {
  const txt = JSON.stringify(v) ?? 'null';
  // sem as aspas do JSON, "token":"…" volta a casar com a régua de segredo da ponte
  return { estrutura: forma(v), bytes: Buffer.byteLength(txt), sha: sha(txt), previa: mascara(limpa(txt.replaceAll('"', ''))).slice(0, LIMITES.previa) };
}
const limpaFundo = (v) => (typeof v === 'string' ? limpa(v) : Array.isArray(v) ? v.map(limpaFundo) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limpaFundo(x)])) : v);

const PRAZO = Symbol('prazo'), CANCELADA = Symbol('cancelada');
const comPrazo = (fn, ms, ctl) => new Promise((ok, falha) => {
  const t = setTimeout(() => { ctl.abort(); falha(PRAZO); }, Math.max(1, ms));
  Promise.resolve().then(fn).then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); falha(e); });
});

export function criarMotor({ dir, agora = Date.now, leituras = {}, pedir = null, modeloPronto = async () => false, conversaOcupada = async () => false,
  // Onda 29c (defeito 2) · `resolverSemLocal`/`pedirSemLocal`: só para `gerarFluxo` (a pessoa está na tela, pedindo agora). Sem modelo
  // local, usam a MESMA regra do servidor que a Conversa usa (servidor/modelos/automatico.mjs) em vez de recusar na hora.
  // Execução agendada (o `tique`, mais abaixo) NUNCA usa isto: ela continua adiando por padrão, sem a pessoa decidir antes.
  resolverSemLocal = null, pedirSemLocal = null,
  fontesPrivadas = null, soLeitura = false, conferir = () => [], limites = {}, intervaloMs = 30_000, aoTique = null, eventos = null } = {}) {
  // `eventos(gatilho)` (onda ação, item 4): quem sabe o que existe AGORA para aquele gatilho de evento devolve a lista de chaves (decisões,
  // pendências, arquivos de uma pasta permitida) ou null se a fonte não está disponível. O motor só compara com o que já tinha visto.
  // `aoTique` (onda servidor 3): quem mais precisa do relógio deste motor (os bots da Sala) entra aqui, em vez de ter um relógio próprio.
  // É chamado depois da varredura de cada tique, só quando o motor roda (não em só leitura); o que ele lançar não derruba o tique.
  if (!dir) throw new Error('fluxos: falta `dir`');
  const L = Object.freeze({ ...LIMITES, ...limites }), acervo = criarAcervo({ dir, agora, soLeitura }), terminadas = [];
  // Partida: instância só leitura não roda nada; pasta que cruza com sincronização (conferência injetada) também não.
  const motivos = soLeitura ? ['instância em modo só leitura (KOEMA_UI_SO_LEITURA=1)'] : tenta(() => [...conferir(dir)], ['a conferência da pasta de fluxos falhou']);
  const partida = Object.freeze({ ok: motivos.length === 0, motivos });
  const exigeLigado = () => { if (!partida.ok) recusa(403, `os fluxos não rodam nesta instância: ${partida.motivos.join('; ')}`); };

  // Estado do motor: um dono (este processo), gravado a cada mudança. Reiniciar a ponte relê daqui (chaves já usadas, contagens).
  const arqMotor = path.join(dir, 'motor.json');
  const st = { fluxos: {}, modelo: { dia: null, pedidos: 0, tokens: 0, avisou: null }, adiadas: [], ...tenta(() => JSON.parse(fs.readFileSync(arqMotor, 'utf8')), {}) };
  const salva = () => gravaAtomico(arqMotor, JSON.stringify(st));
  const doFluxo = (id) => (st.fluxos[id] ||= { visto_ate: null, chaves: [], dia: null, n_dia: 0, avisou_teto: null, falhas: 0 });
  const diaFluxo = (f, t) => { if (f.dia !== diaDe(t)) Object.assign(f, { dia: diaDe(t), n_dia: 0 }); return f; };
  const diaModelo = (m, t) => { if (m.dia !== diaDe(t)) Object.assign(m, { dia: diaDe(t), pedidos: 0, tokens: 0 }); return m; };

  // ---- arquivos de acréscimo, com rotação (um anterior é mantido) ------------------------------------------------------
  function acrescenta(arq, linha) {
    fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 });
    if (tenta(() => fs.statSync(arq).size, 0) > L.rotacao) fs.renameSync(arq, `${arq}.1`);
    fs.appendFileSync(arq, JSON.stringify(linha) + '\n', { mode: 0o600 });
  }
  const linhasDe = (arq) => [`${arq}.1`, arq].flatMap((a) => tenta(() => fs.readFileSync(a, 'utf8'), '').split('\n')).map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean);
  const arqHist = (id) => path.join(dir, 'execucoes', `${id}.jsonl`), arqAvisos = path.join(dir, 'avisos.jsonl'), pastaTestes = path.join(dir, 'testes');
  const novoId = (p) => `${p}_${crypto.randomBytes(6).toString('hex')}`;
  const anota = (id, dado) => acrescenta(arqHist(id), { tipo: 'nota', exec: novoId('n'), fluxo: id, em: agora(), ...dado });
  function avisar({ fluxo, execucao = null, origem, titulo, texto }) {
    const a = { id: novoId('a'), em: agora(), fluxo, execucao, origem, titulo: limpa(titulo).slice(0, 120), texto: limpa(texto).slice(0, 4000) };
    acrescenta(arqAvisos, a);
    return a;
  }
  function limpaTestes() {
    for (const n of tenta(() => fs.readdirSync(pastaTestes), [])) if (Number(/^(\d+)_/.exec(n)?.[1] ?? 0) < agora()) tenta(() => fs.rmSync(path.join(pastaTestes, n), { force: true }));
  }

  // ---- fila única em série; um fluxo nunca se sobrepõe a si mesmo -------------------------------------------------------
  const fila = [], emCurso = new Set();
  let ativa = false, ocioso = Promise.resolve(), rodando = null, rodandoFluxo = null, para = null, cancelar = null; // onda uso diário: `para` interrompe o passo em curso; `cancelar` = exec a cancelar
  function enfileira(item) {
    if (!['relogio', 'tela'].includes(item.origem) && !(item.origem === 'cartao' && item.local)) recusa(403, 'execução só nasce do relógio ou da tela'); // evento causado por fluxo não dispara fluxo
    if (emCurso.has(item.id)) {
      if (item.modo !== 'teste') anota(item.id, { resultado: 'pulada', motivo: 'a execução anterior deste fluxo ainda não terminou', gatilho: item.gatilho });
      return Promise.resolve({ resultado: 'pulada', motivo: 'a execução anterior deste fluxo ainda não terminou' });
    }
    emCurso.add(item.id);
    const p = new Promise((res) => fila.push({ ...item, res }));
    if (!ativa) { ativa = true; ocioso = drena(); }
    return p;
  }
  async function drena() {
    await null; // quem enfileirou termina o que estava fazendo antes de a fila andar
    try {
      while (fila.length) {
        const it = fila.shift();
        let r;
        try { r = await executa(it); } catch (e) { console.error(e); r = { resultado: 'falhou', erro: 'falha interna do motor de fluxos' }; }
        finally { emCurso.delete(it.id); rodando = null; rodandoFluxo = null; cancelar = null; }
        it.res(r);
      }
    } finally { ativa = false; } // na mesma passada em que a fila esvazia: quem enfileirar depois abre outra
  }

  function pausa(id, motivo, texto) {
    acervo.pausar(id, motivo);
    anota(id, { resultado: 'pausado', motivo });
    avisar({ fluxo: id, origem: 'motor', titulo: `Fluxo pausado: ${id}`, texto });
  }
  // Sem modelo pronto ou com a Conversa usando o motor: a execução espera a vez. Até 3 novas tentativas, com espera crescente.
  function adia(it, motivo) {
    const tentativa = (it.tentativa || 0) + 1;
    if (it.modo === 'teste') return { resultado: 'adiada', motivo };
    if (tentativa > L.adiamentos) { anota(it.id, { resultado: 'pulada', motivo: `${motivo}; desistiu depois de ${L.adiamentos} novas tentativas`, gatilho: it.gatilho }); return { resultado: 'pulada', motivo }; }
    st.adiadas.push({ id: it.id, sha: it.sha, modo: it.modo, gatilho: it.gatilho, atrasada: it.atrasada || false, tentativa, quando: agora() + ESPERAS[Math.min(tentativa, ESPERAS.length) - 1] });
    salva();
    anota(it.id, { resultado: 'adiada', motivo, tentativa, gatilho: it.gatilho });
    return { resultado: 'adiada', motivo, tentativa };
  }

  // P0d: capacidade entregue só pela ponte portátil. Lista fechada, sem inferir
  // que pedir_koema ou uma fonte arbitrária é local pelo nome/endereço.
  function prepararLocal(id, esperado = null) {
    exigeLigado();
    if (!Array.isArray(fontesPrivadas)) recusa(403, 'rotinas privadas desligadas nesta instância');
    if (typeof id !== 'string' || !id.trim() || id.length > 256) recusa(400, 'informe ID ou título exato da rotina em Automações');
    if (esperado && esperado.id !== id) recusa(409, 'ID da rotina mudou desde o cartão');
    let v = ID.test(id) ? acervo.ativa(id) : null;
    if (!v && !esperado) {
      const chave = s => s.trim().normalize('NFC').toLocaleLowerCase('pt-BR');
      const titulo = chave(id);
      let unica = null;
      for (const candidato of acervo.ids()) {
        const a = acervo.ativa(candidato);
        if (!a?.integra || a.pausado || a.divergiu || typeof a.definicao?.nome !== 'string' || chave(a.definicao.nome) !== titulo) continue;
        if (unica) recusa(409, 'título de rotina ambíguo; confira o ID em Automações');
        unica = { id: candidato, versao: a };
      }
      if (unica) { id = unica.id; v = unica.versao; }
    }
    if (!v || v.pausado || v.divergiu || !v.integra || !validar(v.definicao).ok) recusa(409, 'fluxo local deve estar ativo e íntegro');
    if (esperado && (v.versao !== esperado.versao || v.sha !== esperado.sha)) recusa(409, 'versão/SHA da rotina mudou desde o cartão');
    for (const p of v.definicao.passos) {
      if (!['ler_fonte', 'condicao', 'aviso_app', 'esperar_ate'].includes(p.tipo)) recusa(403, 'rotina contém passo não local permitido');
      if (p.tipo === 'ler_fonte' && (!['quadro'].includes(p.params.fonte) || !fontesPrivadas.includes(p.params.fonte) || typeof leituras[p.params.fonte] !== 'function')) recusa(403, 'fonte fora da lista privada local');
    }
    return { id, versao: v.versao, sha: v.sha, nome: v.definicao.nome };
  }
  async function executa(it) {
    const { id, modo } = it, teste = modo === 'teste', t0 = agora(), f = doFluxo(id);
    if (it.local) {
      try {
        if (it.local.sinal?.aborted) throw Error('rotina cancelada antes de começar');
        await it.local.validar();
        prepararLocal(id, it.local);
      } catch (e) {
        const motivo = limpa(String(e.message));
        anota(id, { resultado: 'recusada', motivo, autorizacao: { sessao: it.local.sessao, aprovacao: it.local.aprovacao } });
        return { resultado: 'recusada', motivo };
      }
    }
    let v;
    if (teste) { v = acervo.ler(id, it.versao); if (!v.integra || v.sha !== it.sha) return { resultado: 'recusada', motivo: 'a versão mudou desde que o teste foi pedido' }; }
    else {
      v = acervo.ativa(id);
      if (!v || v.pausado) return { resultado: 'pulada', motivo: 'o fluxo não está ativo' };
      // S9: a definição ativa tem de ser, byte a byte, a que o Fábio ativou.
      if (v.divergiu) { pausa(id, 'a definição ativa mudou sem aprovação', `A definição do fluxo "${id}" no disco não é mais a que foi ativada. Ele foi pausado e não roda até você abrir, conferir e ativar de novo.`); return { resultado: 'pausado', motivo: 'a definição ativa mudou sem aprovação' }; }
      if (it.sha && it.sha !== v.sha) return { resultado: 'pulada', motivo: 'a versão ativa mudou enquanto a execução esperava' };
    }
    const def = v.definicao, aj = ajustesDe(def), gatilho = it.gatilho;
    const fixados = teste ? it.fixados || {} : {}; // dado fixado só existe em teste: fora dele esta variável é sempre vazia
    const comModelo = def.passos.some((p) => TIPOS[p.tipo].modelo && !Object.hasOwn(fixados, p.id));
    if (!teste) {
      // Idempotência: fluxo + sha + instante nominal. A chave é gravada ANTES de rodar: nem reinício roda a mesma ocorrência duas vezes.
      if (modo === 'agendada' && !it.tentativa) {
        // D1024: evento usa o instante exato; no minuto, o 2º evento do mesmo minuto virava "repetida" e sumia calado (nem rodava nem batia no teto)
        const chave = `${id}|${v.sha}|${gatilho.tipo === 'evento' ? gatilho.nominal : nominalDe(gatilho.nominal)}`;
        if (f.chaves.includes(chave)) return { resultado: 'repetida' };
        f.chaves = [...f.chaves, chave].slice(-50); salva();
      }
      if (diaFluxo(f, t0).n_dia >= aj.max_por_dia) {
        anota(id, { resultado: 'pulada', motivo: `teto diário do fluxo (${aj.max_por_dia} execuções)`, gatilho });
        if (f.avisou_teto !== f.dia) { f.avisou_teto = f.dia; salva(); avisar({ fluxo: id, origem: 'motor', titulo: `Teto diário: ${id}`, texto: `O fluxo "${id}" chegou a ${aj.max_por_dia} execuções hoje e para até amanhã.` }); }
        return { resultado: 'pulada', motivo: 'teto diário do fluxo' };
      }
    }
    if (comModelo) {
      const m = diaModelo(st.modelo, t0);
      if (m.pedidos >= L.pedidosDiaTotal || m.tokens >= L.tokensDiaTotal) {
        const motivo = `teto diário somado de uso do modelo por fluxos (${m.pedidos} de ${L.pedidosDiaTotal} pedidos, ${m.tokens} de ${L.tokensDiaTotal} tokens)`;
        if (teste) return { resultado: 'pulada', motivo };
        anota(id, { resultado: 'pulada', motivo, gatilho });
        if (m.avisou !== m.dia) { m.avisou = m.dia; salva(); avisar({ fluxo: id, origem: 'motor', titulo: 'Teto diário de modelo', texto: `Os fluxos chegaram ao ${motivo}. Passos de modelo param até amanhã.` }); }
        return { resultado: 'pulada', motivo: 'teto diário somado' };
      }
      // Só usa modelo que JÁ está pronto, e a Conversa passa na frente. Aqui só se pergunta; nada é carregado.
      const pronto = await Promise.resolve().then(modeloPronto).catch(() => false), ocupada = await Promise.resolve().then(conversaOcupada).catch(() => true);
      if (!pronto || ocupada) return adia({ ...it, sha: v.sha }, pronto ? 'a Conversa está usando o motor local' : 'nenhum modelo pronto no motor local');
    }

    const exec = novoId('e'), base = { exec, fluxo: id, versao: v.versao, sha: v.sha, modo, gatilho: { ...gatilho, nominal_local: nominalDe(gatilho.nominal) }, ...(it.atrasada ? { atrasada_de: nominalDe(gatilho.nominal) } : {}), inicio: t0, ...(it.local ? { autorizacao: { sessao: it.local.sessao, aprovacao: it.local.aprovacao, origem: 'cartao' } } : {}) };
    rodando = exec; rodandoFluxo = id;
    acrescenta(arqHist(id), { tipo: 'inicio', ...base });
    const refs = { passos: {}, gatilho: { tipo: gatilho.tipo, id: gatilho.id ?? '', nominal: nominalDe(gatilho.nominal) }, execucao: { id: exec, instante: new Date(t0).toISOString() } };
    const reg = [], inteiro = {}, sessoes = [], fimReal = performance.now() + aj.prazo_ms;
    let resultado = 'certo', erro = null, contaminada = false, tokens = 0, executados = 0, adiada = null;
    // Onda servidor 2 · andamento POR PASSO: uma linha quando o passo começa e outra quando termina, para a tela acender o caminho
    // enquanto roda. Só estado e horas (entrada e saída continuam indo uma vez só, na linha `fim`). Falha ao gravar não derruba a execução.
    const anda = (l) => tenta(() => acrescenta(arqHist(id), { tipo: 'passo', exec, passo: { id: l.id, tipo: l.tipo, estado: l.estado, ok: l.ok ?? null, ...(l.ramo ? { ramo: l.ramo } : {}), ...(l.inicio != null ? { inicio: l.inicio } : {}), ...(l.fim != null ? { fim: l.fim } : {}), ...(l.erro ? { erro: l.erro } : {}) } }));
    const nota = (l) => { reg[reg.length] = l; anda(l); };
    const ramoDe = (p, saida) => p.tipo === 'condicao' ? saida?.resultado === false ? 'falso' : 'verdadeiro' : 'segue';
    const proximoDe = (p, i, ramo) => {
      const destino = ramo === 'falso' ? p.params.se_falso === 'pular' ? p.params.pular_ate : PASSO_FIM : destinoSeguinte(def.passos, i);
      if (destino === PASSO_FIM) {
        if (ramo === 'falso') resultado = 'encerrada';
        return def.passos.length;
      }
      const indice = def.passos.findIndex(x => x.id === destino);
      if (indice <= i) {
        resultado = 'falhou'; erro = `passo "${p.id}": destino inválido`; return def.passos.length;
      }
      for (let k = i + 1; k < indice; k++) nota({ id: def.passos[k].id, tipo: def.passos[k].tipo, estado: 'pulado', ok: null });
      return indice;
    };
    for (let i = 0; i < def.passos.length; i++) {
      const p = def.passos[i], T = TIPOS[p.tipo], linha = { id: p.id, tipo: p.tipo, inicio: agora() };
      if (it.local?.sinal?.aborted) cancelar = exec;
      if (cancelar === exec) { resultado = 'cancelada'; erro = 'cancelada por você'; break; }
      if (++executados > L.passosPorExecucao) { resultado = 'falhou'; erro = `teto de ${L.passosPorExecucao} passos por execução`; break; }
      if (performance.now() > fimReal) { resultado = 'falhou'; erro = 'tempo limite da execução'; break; }
      if (Object.hasOwn(fixados, p.id)) { // teste: o passo fixado não roda
        refs.passos[p.id] = { saida: fixados[p.id] }; inteiro[p.id] = { fixado: true, saida: fixados[p.id] };
        const ramo = ramoDe(p, fixados[p.id]);
        nota({ ...linha, fim: agora(), estado: 'fixado', ok: true, saida: resumo(fixados[p.id]), ramo });
        i = proximoDe(p, i, ramo) - 1; continue;
      }
      let r, params = p.params;
      anda({ ...linha, estado: 'rodando' });
      const ctl = new AbortController();
      // Conselho 3 (8): passo que pede ao modelo RESERVA o pedido no teto diário somado antes de começar. Cancelado, com prazo vencido ou com erro, o
      // pedido continua contado (o modelo pode ter trabalhado); só é devolvido se o passo terminar dizendo que não pediu.
      const reservado = T.modelo === true; let cru = null;
      if (reservado) { diaModelo(st.modelo, agora()).pedidos++; salva(); }
      const abortarLocal = () => { cancelar = exec; para?.(); };
      try {
        if (it.local) {
          await it.local.validar(); prepararLocal(id, it.local);
          it.local.sinal?.addEventListener('abort', abortarLocal, { once: true });
          if (it.local.sinal?.aborted) { cancelar = exec; throw CANCELADA; }
        }
        const bruto = Object.fromEntries(T.refs.filter((k) => k in p.params).map((k) => [k, valorDe(p.params[k], refs)]));
        params = { ...p.params, ...Object.fromEntries(T.refs.filter((k) => typeof p.params[k] === 'string').map((k) => [k, resolver(p.params[k], refs)])) };
        const ctx = Object.freeze({ leituras, pedir, sinal: ctl.signal, bruto, avisar: teste ? null : (a) => avisar({ ...a, fluxo: id, execucao: exec, origem: 'fluxo' }) });
        cru = Promise.resolve().then(() => EXECUTORES[p.tipo](params, ctx));
        r = await Promise.race([comPrazo(() => cru, Math.min(p.ajustes?.prazo_ms ?? T.prazo, Math.max(1, fimReal - performance.now())), ctl),
          new Promise((_, falha) => { para = () => { ctl.abort(); falha(CANCELADA); }; if (cancelar === exec) para(); })]);
      } catch (e) {
        // Conselho 4 (R5): cancelado ou com prazo vencido, a execução não espera o passo; quando ele de fato parar, o que o modelo JÁ consumiu
        // entra no teto diário somado (consumo parcial). Sem isso, cancelar servia para gastar tokens sem contar.
        if ((e === CANCELADA || e === PRAZO) && cru) cru.then((tardio) => { const n = Number(tardio?.tokens) || 0; if (n > 0) { diaModelo(st.modelo, agora()).tokens += n; salva(); } }, () => {});
        r = { ok: false, pediu: T.modelo, erro: e === CANCELADA ? 'cancelada por você' : e === PRAZO ? 'tempo limite do passo' : limpa(String(e?.message || 'o passo falhou')).slice(0, 200) }; }
      finally { para = null; it.local?.sinal?.removeEventListener('abort', abortarLocal); }
      if (reservado && !r?.pediu) { const m = diaModelo(st.modelo, agora()); m.pedidos = Math.max(0, m.pedidos - 1); salva(); }
      if (cancelar === exec) { nota({ ...linha, fim: agora(), estado: 'cancelado', ok: null, entrada: resumo(params) }); resultado = 'cancelada'; erro = 'cancelada por você'; break; }
      if (r?.pediu) { const m = diaModelo(st.modelo, agora()); if (!reservado) m.pedidos++; m.tokens += r.tokens || 0; tokens += r.tokens || 0; salva(); if (r.saida?.sessao) sessoes.push(r.saida.sessao); }
      if (r?.adiar) { adiada = r.adiar; nota({ ...linha, fim: agora(), estado: 'adiado', ok: null, entrada: resumo(params), erro: limpa(r.adiar).slice(0, 200) }); break; }
      const ok = r?.ok === true; // falha vem do resultado do passo, nunca do texto do modelo
      if (r?.externo) contaminada = true;
      inteiro[p.id] = { entrada: params, saida: r?.saida ?? null };
      const ramo = ok ? ramoDe(p, r.saida) : undefined;
      nota({ ...linha, fim: agora(), estado: ok ? 'certo' : 'falhou', ok, entrada: resumo(params), saida: resumo(r?.saida ?? null), ...(ok ? { ramo } : { erro: limpa(String(r?.erro || 'o passo falhou')).slice(0, 200) }) });
      if (!ok) { resultado = 'falhou'; erro = `passo "${p.id}": ${reg.at(-1).erro}`; break; }
      refs.passos[p.id] = { saida: r.saida };
      i = proximoDe(p, i, ramo) - 1;
    }
    let desfecho;
    if (adiada) { desfecho = adia({ ...it, sha: v.sha }, adiada); resultado = desfecho.resultado; erro = adiada; }
    if (!teste) { terminadas.push({ fluxo: id, exec }); if (terminadas.length > 200) terminadas.shift(); } // item 4: evento "automação terminou" (só execução de verdade; some ao reiniciar)
    const fim = { tipo: 'fim', ...base, fim: agora(), resultado, ...(erro ? { erro } : {}), contaminada, tokens, sessoes_harness: sessoes, passos: reg };
    acrescenta(arqHist(id), fim);
    if (teste) { // conteúdo inteiro só em teste, com prazo (7 dias), já sem segredo
      const expira = agora() + L.guardaTesteMs;
      gravaAtomico(path.join(pastaTestes, `${expira}_${exec}.json`), JSON.stringify({ exec, fluxo: id, expira, passos: limpaFundo(inteiro) }));
    } else if (!adiada) {
      f.n_dia++;
      f.falhas = resultado === 'falhou' ? f.falhas + 1 : 0;
      salva();
      if (resultado === 'falhou') {
        avisar({ fluxo: id, execucao: exec, origem: 'motor', titulo: `Falhou: ${id}`, texto: `O fluxo "${id}" falhou: ${erro}` });
        if (f.falhas >= L.falhasSeguidas) { f.falhas = 0; salva(); pausa(id, `${L.falhasSeguidas} falhas seguidas`, `O fluxo "${id}" falhou ${L.falhasSeguidas} vezes seguidas e foi pausado. Abra o histórico, corrija e ative de novo.`); }
      }
    }
    return { exec, resultado, ...(erro ? { erro } : {}), ...(desfecho?.motivo ? { motivo: desfecho.motivo } : {}), contaminada, passos: reg };
  }

  // ---- relógio ----------------------------------------------------------------------------------------------------------
  // Um tique lê o que venceu desde o tique anterior. Depois de máquina parada ou em repouso (a última ocorrência ficou para
  // trás mais que a tolerância): NO MÁXIMO UMA recuperação por fluxo, só dentro da validade; o resto é anotado como "perdida".
  // A varredura é síncrona; a espera no fim é só de quem chamou (teste): outro tique pode varrer enquanto a fila anda.
  let intervalo = null;
  async function tique() {
    if (!partida.ok) return { rodou: 0, motivo: partida.motivos.join('; ') };
    {
      const t = agora(), esperas = [];
      limpaTestes();
      for (const id of acervo.ids()) {
        const s = acervo.situacao(id);
        if (s.estado !== 'ativo') continue;
        const v = acervo.ativa(id), f = doFluxo(id);
        if (!v || v.divergiu) { if (v) pausa(id, 'a definição ativa mudou sem aprovação', `A definição do fluxo "${id}" no disco não é mais a que foi ativada. Ele foi pausado e não roda até você abrir, conferir e ativar de novo.`); continue; }
        const de = Math.max(f.visto_ate ?? 0, v.desde), { n, ultima, gatilho } = ocorrencias(v.definicao, de, t, v.desde);
        f.visto_ate = t;
        // Onda ação (item 4) · gatilho por evento: a 1ª olhada de cada versão é só a LINHA DE BASE (o que já existia não dispara); depois, chave
        // nova = um disparo por tique (os eventos novos vão juntos), até `max_por_hora`; acima do teto fica anotado como pulada, com o motivo.
        for (const g of v.definicao.gatilhos.filter((x) => x.tipo === 'evento')) {
          const atuais = g.evento === 'automacao_terminou' ? terminadas.filter((x) => x.fluxo !== id && (!g.fluxo || x.fluxo === g.fluxo)).map((x) => x.exec) : tenta(() => eventos?.(g), null);
          const vistos = (f.eventos ??= {}), e0 = vistos[g.id];
          // fonte indisponível (sem dado, pasta fora das permitidas): não dispara e fica dito UMA vez no histórico; quando voltar, a 1ª leitura é linha de base de novo
          if (!Array.isArray(atuais)) { if (!e0 || e0.versao !== v.versao || !e0.sem_fonte) { vistos[g.id] = { versao: v.versao, chaves: [], disparos: [], sem_fonte: true }; anota(id, { resultado: 'pulada', motivo: `o gatilho de evento "${g.evento}" não tem fonte disponível agora${g.evento === 'arquivo_novo' ? ' (a pasta não existe ou está fora das pastas permitidas)' : ''}: não dispara`, gatilho: { tipo: 'evento', id: g.id, nominal: t } }); } continue; }
          const chaves = atuais.filter((c) => typeof c === 'string').slice(-L.eventosVistos);
          if (!e0 || e0.versao !== v.versao || e0.sem_fonte) { vistos[g.id] = { versao: v.versao, chaves, disparos: [] }; continue; }
          const novos = chaves.filter((c) => !e0.chaves.includes(c));
          e0.chaves = [...new Set([...e0.chaves, ...chaves])].slice(-L.eventosVistos);
          if (!novos.length) continue;
          e0.disparos = e0.disparos.filter((d) => d > t - 60 * MIN);
          const teto = g.max_por_hora ?? L.eventosPadrao, ref = { tipo: 'evento', id: g.id, nominal: t };
          if (e0.disparos.length >= teto) { anota(id, { resultado: 'pulada', motivo: `teto de ${teto} disparo(s) por hora do gatilho de evento "${g.evento}" (${novos.length} evento(s) novo(s) não dispararam)`, gatilho: ref }); continue; }
          e0.disparos.push(t);
          esperas.push(enfileira({ id, modo: 'agendada', origem: 'relogio', gatilho: ref, atrasada: false })); // quem percebe o evento é o relógio do motor: a guarda "só nasce do relógio ou da tela" fica como está
        }
        if (!n) continue;
        const aj = ajustesDe(v.definicao), atraso = t - ultima, tardia = atraso > TOLERANCIA, roda = !tardia || (aj.atraso === 'uma' && atraso <= aj.validade_atraso_ms);
        const perdidas = n - (roda ? 1 : 0);
        if (perdidas) anota(id, { resultado: 'perdida', quantas: perdidas, ate: nominalDe(ultima), motivo: roda ? 'máquina parada ou em repouso: só a última ocorrência é recuperada' : aj.atraso === 'nenhuma' ? 'máquina parada ou em repouso: este fluxo não recupera atraso' : 'máquina parada ou em repouso: a última ocorrência passou da validade' });
        if (!roda) continue;
        if (st.adiadas.some((a) => a.id === id)) { anota(id, { resultado: 'pulada', motivo: 'há uma execução deste fluxo adiada, à espera do modelo', gatilho: { tipo: gatilho.tipo, id: gatilho.id, nominal: ultima } }); continue; }
        esperas.push(enfileira({ id, modo: 'agendada', origem: 'relogio', gatilho: { tipo: gatilho.tipo, id: gatilho.id, nominal: ultima }, atrasada: tardia }));
      }
      const vencidas = st.adiadas.filter((a) => a.quando <= t);
      st.adiadas = st.adiadas.filter((a) => a.quando > t);
      salva();
      for (const a of vencidas) esperas.push(enfileira({ ...a, origem: 'relogio' }));
      const feitas = await Promise.all(esperas);
      if (aoTique) await Promise.resolve().then(() => aoTique(t)).catch((e) => console.error('fluxos: aoTique falhou:', e?.message || e));
      return { rodou: feitas.length, resultados: feitas.map((r) => r.resultado) };
    }
  }

  const ultimaDe = (id) => historico(id, { limite: 1, testes: false })[0] || null;
  function historico(id, { limite = 50, testes = true } = {}) {
    acervo.situacao(id); // confere o id
    const por = new Map();
    // linha `passo` (andamento) não se mistura aos campos da execução: junta em `andamento`, o último estado de cada passo
    linhasDe(arqHist(id)).forEach((l, ordem) => { const a = por.get(l.exec) || {};
      por.set(l.exec, l.tipo === 'passo' ? { ...a, andamento: [...(a.andamento || []).filter((x) => x.id !== l.passo?.id), l.passo] } : { ...a, ...l, ordem }); });
    // `andamento` só sai enquanto não há a linha `fim` (em curso ou interrompida): depois dela, `passos` é a verdade
    return [...por.values()].filter((x) => x.tipo && (testes || x.modo !== 'teste'))
      .map(({ ordem, tipo, andamento, ...x }) => ({ ...x, quando: x.inicio ?? x.em, ordem, ...(tipo === 'inicio' ? { resultado: x.exec === rodando ? 'rodando' : 'interrompida', andamento: andamento || [] } : {}) }))
      .sort((a, b) => b.quando - a.quando || b.ordem - a.ordem).slice(0, Math.min(500, Math.max(1, Math.trunc(Number(limite)) || 50))).map(({ ordem, ...x }) => x);
  }

  return {
    acervo, partida, limites: L, tique, prepararLocal,
    // Onda 16: conversa monta JSON pelo mesmo harness em leitura. Não passa pelo relógio,
    // não grava definição, não executa passo nem ativa fluxo. O clique dispara só o turno.
    gerarFluxo: typeof pedir === 'function' ? async (pedido, contexto, tentativa) => {
      if (soLeitura) throw new Error('instância em só leitura');
      if (await conversaOcupada()) throw new Error('a Conversa está ocupada; tente depois');
      const textoPedido = `Monte uma automação como JSON, sem executar nenhuma ação. Use apenas o catálogo fornecido.\n${JSON.stringify({ pedido, contexto, tentativa })}`;
      const ctl = new AbortController(), tempo = setTimeout(() => ctl.abort(), 120_000);
      try {
        // Onda 29c (defeito 2): sem modelo local, cai na mesma regra única (fonte ligada → assinatura conectada) em vez de recusar
        // na hora; a pessoa está na tela pedindo isto agora, é a mesma decisão de uma mensagem comum na Conversa.
        if (!(await modeloPronto())) {
          if (!resolverSemLocal || !pedirSemLocal) throw new Error('nenhum modelo pronto no motor local');
          const d = await resolverSemLocal();
          if (d.tipo === 'erro') throw new Error(d.motivo);
          return await pedirSemLocal(d, textoPedido, ctl.signal, pedido); // `pedido` (as palavras da pessoa) é a busca de memória, não o texto montado com catálogo
        }
        const r = await pedir({ pedido: textoPedido, sinal: ctl.signal });
        if (!r?.ok) throw new Error(r?.adiar || r?.erro || 'o harness não concluiu a proposta');
        return r.texto;
      } finally { clearTimeout(tempo); }
    } : undefined,
    ocioso: () => ocioso,
    // Chamado pela ponte ao subir e ao descer. É um intervalo do próprio processo, sem `ref`: não segura a ponte no ar.
    iniciar() { if (partida.ok && !intervalo) { intervalo = setInterval(() => tique().catch((e) => console.error(e)), intervaloMs); intervalo.unref(); } return partida; },
    parar() { clearInterval(intervalo); intervalo = null; },
    estado: () => ({ ligado: Boolean(intervalo), roda: partida.ok, motivos: partida.motivos, fila: fila.length, rodando, limites: L,
      modelo_hoje: diaModelo({ ...st.modelo }, agora()), adiadas: st.adiadas.map((a) => ({ fluxo: a.id, tentativa: a.tentativa, quando: a.quando })) }),
    tipos: () => ({ tipos: Object.fromEntries(Object.entries(TIPOS).map(([k, T]) => [k, { classe: T.classe, modelo: T.modelo, params: T.params, aceita_referencia: T.refs, saida: T.saida, prazo_ms: T.prazo, prazo_max_ms: T.prazoMax, frase: T.frase }])),
      fontes: Object.fromEntries(Object.entries(CATALOGO).map(([k, F]) => [k, { ...F, ligada: typeof leituras[k] === 'function' }])), operadores: OPERADORES, gatilhos: ['horario', 'intervalo', 'manual', 'evento'], eventos: EVENTOS, limites: L, pedir_koema_ligado: typeof pedir === 'function' }),
    lista() {
      const t = agora();
      return acervo.ids().map((id) => {
        const s = acervo.situacao(id), ativa = s.ativa && tenta(() => acervo.ativa(id), null), v = ativa && !ativa.divergiu ? ativa : tenta(() => acervo.ler(id, s.ultima), null), def = v?.definicao;
        const f = diaFluxo({ ...doFluxo(id) }, t);
        return { id, nome: def?.nome ?? id, estado: s.estado, pausado: s.pausado, versao_ativa: s.ativa?.versao ?? null, sha_ativa: s.ativa?.sha ?? null, ultima_versao: s.ultima, tem_rascunho: s.ultima > (s.ativa?.versao ?? 0), incompleto: s.ultima != null && !validar(tenta(() => acervo.ler(id, s.ultima).definicao, null)).ok,
          gatilho: def ? frase(def) : null, usa_modelo: Boolean(def?.passos.some((p) => TIPOS[p.tipo]?.modelo)), passos: def?.passos.length ?? 0,
          proxima: s.estado === 'ativo' && def && partida.ok ? proxima(def, t, s.ativa.desde) : null, hoje: { execucoes: f.n_dia, teto: def ? ajustesDe(def).max_por_dia : null }, ultima: ultimaDe(id) };
      });
    },
    detalhe(id, versao) {
      const s = acervo.situacao(id), v = acervo.ler(id, versao ?? s.ultima ?? recusa(404, 'fluxo não existe'));
      return { ...s, versao: v.versao, sha: v.sha, integra: v.integra, criada: v.criada, definicao: v.definicao, erros: validar(v.definicao).erros, gatilho: v.definicao ? frase(v.definicao) : null, e_a_ativa: s.ativa?.versao === v.versao && s.ativa?.sha === v.sha };
    },
    historico,
    // Uma execução; o conteúdo inteiro só vem se foi teste e ainda está no prazo.
    execucao(id, exec) {
      const x = historico(id, { limite: 500 }).find((e) => e.exec === exec) ?? recusa(404, 'execução não encontrada');
      limpaTestes();
      const arq = /^e_[a-f0-9]{12}$/.test(String(exec)) && tenta(() => fs.readdirSync(pastaTestes), []).find((n) => n.endsWith(`_${exec}.json`));
      return { ...x, conteudo: arq ? tenta(() => JSON.parse(fs.readFileSync(path.join(pastaTestes, arq), 'utf8')), null) : null };
    },
    avisos: ({ limite = 100 } = {}) => linhasDe(arqAvisos).slice(-Math.min(500, Math.max(1, Math.trunc(Number(limite)) || 100))).reverse(),
    // Onda uso diário · cancelar a execução EM CURSO deste fluxo (a que já está na fila continua na fila). O passo que roda é interrompido
    // (sinal de aborto + a execução não espera por ele); o histórico fecha com resultado "cancelada". Não conta como falha.
    cancelar(id) {
      if (!rodando || rodandoFluxo !== id) recusa(409, 'esta automação não está rodando agora');
      const exec = rodando; cancelar = exec; para?.();
      return { exec, cancelando: true };
    },
    // "Rodar agora": gatilho manual sobre a versão ATIVA. Conta no teto diário do fluxo.
    async rodarAgora(id, { local = null } = {}) {
      exigeLigado();
      if (acervo.situacao(id).estado !== 'ativo') recusa(409, 'só fluxo ativo roda agora; rascunho usa Testar');
      const fixada = local ? prepararLocal(id, local) : null;
      return enfileira({ id, modo: 'manual', origem: local ? 'cartao' : 'tela', ...(local ? { local: { ...local, ...fixada }, versao: fixada.versao, sha: fixada.sha } : {}), gatilho: { tipo: 'manual', id: null, nominal: agora() } });
    },
    // Teste com dado fixado: roda AGORA a versão pedida (rascunho ou ativa), com as saídas congeladas que a tela mandou.
    // Não conta como execução agendada, não grava aviso e não mexe em chave de ocorrência.
    async testar({ id, versao, sha: shaPedido, fixados = {} } = {}) {
      exigeLigado();
      const v = acervo.ler(id, versao);
      if (!v.integra || v.sha !== shaPedido) recusa(409, 'o sha pedido não é o desta versão; abra o fluxo de novo e confira');
      if (!validar(v.definicao).ok) recusa(422, 'rascunho incompleto: complete os campos antes de testar', { erros: validar(v.definicao).erros });
      if (fixados === null || typeof fixados !== 'object' || Array.isArray(fixados)) recusa(400, 'dados fixados inválidos');
      for (const [k, x] of Object.entries(fixados)) {
        const p = v.definicao.passos.find((y) => y.id === k);
        if (!p || TIPOS[p.tipo].classe !== 'leitura' || p.tipo === 'aviso_app') recusa(400, `só saída de passo de leitura pode ser fixada ("${limpa(k).slice(0, 40)}")`);
        if (x === undefined || tenta(() => JSON.stringify(x).length, Infinity) > L.fixado) recusa(400, `dado fixado de "${k}" acima de ${L.fixado} bytes`);
      }
      return enfileira({ id, modo: 'teste', origem: 'tela', versao, sha: shaPedido, fixados: JSON.parse(JSON.stringify(fixados)), gatilho: { tipo: 'teste', id: null, nominal: agora() } });
    },
  };
}
