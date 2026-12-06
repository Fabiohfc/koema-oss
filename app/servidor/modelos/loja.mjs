// Modelos · Automático onda 1 (D494) · arquivos, estado vivo e ações com confirmação.
// Tudo que é de fora chega injetado: relógio, leitura do motor (`buscar`, só GET) e estado das filas de bake-off.
// Este módulo NÃO tem como carregar ou descarregar modelo: a troca é a rota da onda 2, disparada pelo clique.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { busca, tenta } from '../onda1/comum.mjs';
import { exigeConfirmacao, recusa, sha } from '../onda2/comum.mjs';
import { filasVivas } from '../onda2/modelo.mjs';
import { CLASSES, PISO_NUMERO_REA, escolher, evidencia, linha, placar } from './escolher.mjs';
import { modeloInelegivel } from './espera.mjs';
import { contratoEsforco } from '../harness/motor.mjs';
import { criarMedidor } from './medir.mjs'; // D688: medição real de tok/s alimenta R4

const HOME = os.homedir();
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const LOOPBACK = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d{2,5})$/;
const ESTADOS = ['residente', 'sob_demanda', 'candidato', 'rebaixado', 'descartado'];

// Lê o resultado.md de uma fila de bake-off (formato do veredito.py da D475/D477):
// | Modelo | REA x3 | Mediana | Tempo | t/s geracao (REA) | Tools | PT-BR | Veredito |   ·   ausente = "-"
export function lerResultado(md) {
  const num = (s) => (/^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null), de = (s, total) => num((new RegExp(`^(\\S+)/${total}$`).exec(s) || [])[1] ?? '');
  const linhas = String(md).split('\n').filter((l) => l.startsWith('|')), i = linhas.findIndex((l) => l.includes('REA x3'));
  return i < 0 ? [] : linhas.slice(i + 2).map((l) => l.split('|').slice(1, -1).map((c) => c.trim())).filter((c) => c.length === 8).map((c) => ({
    nome: c[0], notas: c[1].split('·').map((x) => num(x.trim())).filter((x) => x !== null), mediana: num(c[2]), tps: num(c[4]), ferramentas: de(c[5], 15), ptbr: de(c[6], 10), veredito: c[7] }));
}

export function criarModelos({
  dir = process.env.KOEMA_MODELOS_DIR || path.join(HOME, '.koema/modelos'),
  // UM arquivo de política: o do roteador da 8092. A tabela do app é a chave `tabela` dele, que o router.py ignora.
  politica: arqPolitica = process.env.KOEMA_MODELOS_POLITICA || path.join(HOME, 'Downloads/koema-local-models/routing-policy.json'),
  semente = path.join(AQUI, 'catalogo.semente.json'),
  llm = process.env.KOEMA_LLM_URL || 'http://127.0.0.1:8091',
  work = path.join(HOME, 'work'),
  buscar = fetch, filas = () => filasVivas(), agora = Date.now, limiteHistorico = 2 << 20, geracoes = 3,
} = {}) {
  const arq = (n) => path.join(dir, n), ARQ_CATALOGO = arq('catalogo.json'), ARQ_HIST = arq('historico.jsonl');
  const MEDIDOR = criarMedidor({ dir, agora }); // D688: medição real de tok/s
  const json = (p, alt) => tenta(() => JSON.parse(fs.readFileSync(p, 'utf8')), alt);
  const hoje = () => new Date(agora()).toISOString();
  // Escrita atômica, 0600, e o sha do que foi gravado vira selo: mudança por fora aparece em `integridade()` (N12).
  function grava(p, dado) {
    const texto = JSON.stringify(dado, null, 2) + '\n';
    fs.mkdirSync(path.dirname(p), { recursive: true }); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(p + '.tmp', texto, { mode: 0o600 }); fs.renameSync(p + '.tmp', p);
    if (p === ARQ_CATALOGO || p === arqPolitica) { const s = json(arq('selos.json'), {}); s[p] = sha(texto); fs.writeFileSync(arq('selos.json'), JSON.stringify(s), { mode: 0o600 }); }
  }
  const acrescenta = (p, obj) => { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.appendFileSync(p, JSON.stringify(obj) + '\n', { mode: 0o600 }); };

  const catalogo = () => json(ARQ_CATALOGO, null) ?? json(semente, { modelos: {} });
  function politica() { // mesmas conferências do `read_policy` do router.py
    const p = json(arqPolitica, null);
    if (!p || !p.models || !(p.default_model in p.models)) recusa(500, 'política de modelos ilegível ou sem modelo padrão');
    if (Object.keys(p.models).some((n) => !/^[A-Za-z0-9_.-]+$/.test(n))) recusa(500, 'nome de modelo inválido na política');
    return p;
  }
  // Como `measurements` do router.py: uma evidência quebrada invalida todas (fecha no padrão), com o motivo.
  function avaliacoes(p) {
    const raiz = path.dirname(path.resolve(arqPolitica)), lidas = [];
    try {
      if (!Array.isArray(p.evaluations ?? [])) throw new Error('lista de avaliações inválida');
      for (const e of p.evaluations ?? []) {
        if (typeof e?.path !== 'string' || typeof e?.sha256 !== 'string') throw new Error('registro de avaliação inválido');
        const alvo = path.resolve(raiz, e.path);
        if (!alvo.startsWith(raiz + path.sep)) throw new Error('a evidência deve ficar na pasta da política');
        const bruto = tenta(() => fs.readFileSync(alvo), null);
        if (!bruto) throw new Error('arquivo de avaliação indisponível');
        if (sha(bruto) !== e.sha256) throw new Error('evidência mudou: arquivo de avaliação alterado');
        const registro = tenta(() => JSON.parse(bruto), null);
        if (!registro || typeof registro !== 'object' || Array.isArray(registro)) throw new Error('registro de avaliação inválido');
        lidas.push({ registro, sha256: e.sha256 });
      }
      return { lidas };
    } catch (e) { return { lidas: [], erro: e.message }; }
  }

  // Estado vivo: três GET (lista, rodando, slots do modelo pronto). Motor mudo = ok:false; não há reserva para outro motor.
  async function vivo({ fixado, sinal } = {}) {
    const opcoes = { fetchFn: buscar, sinal };
    let observadoEm;
    const [lista, rod] = await Promise.all([busca(`${llm}/v1/models`, opcoes), busca(`${llm}/running`, opcoes).then(r => {
      observadoEm = performance.now();
      return r;
    })]);
    sinal?.throwIfAborted();
    if (!Array.isArray(lista?.data) || !Array.isArray(rod?.running)) return { ok: false, modelos: {}, carregado: null, ocupado: false, fonte: llm };
    const prontos = rod.running.filter(r => r.state === 'ready'), pronto = prontos[0];
    const portas = [...new Set((fixado ? prontos : prontos.slice(0, 1)).map(r => LOOPBACK.exec(r.proxy || '')?.[1]))];
    // D1023: o llama-swap não repassa `architecture`; o servidor do modelo carregado (mesma porta dos slots) declara as entradas
    const [slots, doMotor] = await Promise.all([Promise.all(portas.map(porta => porta ? busca(`http://127.0.0.1:${porta}/slots`, opcoes) : null)),
      Promise.all(portas.map(porta => porta ? busca(`http://127.0.0.1:${porta}/v1/models`, opcoes) : null))]);
    sinal?.throwIfAborted();
    const arquitetura = new Map(doMotor.flatMap(r => Array.isArray(r?.data) ? r.data : []).filter(m => m?.architecture).map(m => [String(m.id), m.architecture]));
    const modelos = Object.fromEntries(lista.data.map((m) => [String(m.id), {
      estado: rod.running.find((r) => r.model === m.id)?.state ?? m.status?.value ?? null,
      contexto: m.context_length ?? null, ferramentas: m.capabilities?.function_calling ?? null,
      visao: ((a) => Array.isArray(a?.input_modalities) ? a.input_modalities.includes('image') : null)(m.architecture ?? arquitetura.get(String(m.id))), esforco: contratoEsforco(m.capabilities?.reasoning_effort) }]));
    return { ok: true, modelos, carregado: pronto ? String(pronto.model) : null, ocupado: slots.some(lista => Array.isArray(lista) && lista.some(s => s?.is_processing === true)),
      ...(fixado && { estadoFixado: rod.running.find(r => r.model === fixado)?.state ?? null, observadoEm,
        slotsIncertos: slots.some(lista => !Array.isArray(lista) || !lista.length || lista.some(s => typeof s?.is_processing !== 'boolean')) }),
      fonte: `${llm} (/v1/models, /running, /slots)`, lido_em: hoje() };
  }
  const nomesFilas = () => filas().map((f) => path.basename(f.pasta ?? f));
  async function estado(opcoes) {
    const v = await vivo(opcoes), p = politica();
    return { catalogo: catalogo(), politica: p, avaliacoes: avaliacoes(p), vivo: v, filas: nomesFilas(), agora: agora() };
  }

  // Esforço de raciocínio para o modelo local (mesmos valores das fontes): baixo, medio, alto. '' ou ausente = padrão do modelo.
  const ESFORCOS_LOCAIS = new Set(['baixo', 'medio', 'alto']);
  // Modo por conversa e padrão global, e a marca de privacidade que gruda na conversa (só sobe).
  const sessoes = () => json(arq('sessoes.json'), { padrao: 'auto', conversas: {} });
  const modoDe = (s, conversa) => s.conversas[conversa]?.modo ?? s.padrao ?? 'auto';
  const esforcoDe = (s, conversa) => s.conversas[conversa]?.esforco ?? s.esforco_padrao ?? null;
  const preferenciaEsforco = conversa => sessoes().conversas[conversa]?.esforco ?? null;
  // FIX-ELEGIVEL: o seletor e a escolha usam a mesma fonte; catálogo sem descartados (a tela cruza com a lista viva do motor, como `escolher`).
  const elegiveis = () => Object.entries(catalogo().modelos).filter(([, f]) => f.estado !== 'descartado').map(([id]) => id);
  function modo(conversa) { const s = sessoes(); return { padrao: s.padrao ?? 'auto', conversa: conversa ?? null, modo: modoDe(s, conversa), esforco: esforcoDe(s, conversa), esforco_explicito: s.conversas[conversa]?.esforco ?? null, marca: s.conversas[conversa]?.marca ?? [], elegiveis: elegiveis() }; }
  function definirModo(corpo) {
    const m = corpo.modo === 'auto' || (ID.test(corpo.modo ?? '') && elegiveis().includes(corpo.modo)) ? corpo.modo : recusa(400, 'modo inválido: use "auto" ou um modelo do catálogo que não esteja descartado');
    if (corpo.conversa != null && !ID.test(corpo.conversa)) recusa(400, 'conversa inválida');
    if (corpo.esforco != null && corpo.esforco !== '' && !ESFORCOS_LOCAIS.has(corpo.esforco)) recusa(400, `esforço inválido (vale: baixo, medio, alto; sem o campo ou "" = padrão do modelo)`);
    const s = sessoes(), rotulo = m === 'auto' ? 'Automático' : m;
    const ef = corpo.esforco === '' ? null : (corpo.esforco || undefined);
    if (corpo.conversa) { const c = (s.conversas[corpo.conversa] ||= {}); c.modo = m; if (ef !== undefined) c.esforco = ef; if (corpo.esforco === '') delete c.esforco; }
    else { s.padrao = m; if (ef !== undefined) s.esforco_padrao = ef; if (corpo.esforco === '') delete s.esforco_padrao; }
    grava(arq('sessoes.json'), s);
    const parteEsforco = ef ? ` · esforço ${ef}` : corpo.esforco === '' ? ' · esforço padrão' : '';
    return { feito: corpo.conversa ? `Modelo desta conversa: ${rotulo}${parteEsforco} (vale a partir do próximo turno)` : `Modelo padrão: ${rotulo}${parteEsforco}`, modo: m, esforco: ef ?? null };
  }

  // Um turno: `iniciarTurno` fotografa o modo e decide; trocar o modo depois disso só vale no turno seguinte.
  // `fecharTurno` grava o evento `turn.model` com o modelo que o motor DEVOLVEU. Nenhum conteúdo entra no evento.
  async function decisaoDoTurno(conversa, pedido, modoTurno, sinal) {
    const configuracao = modo(conversa), m = modoTurno ?? configuracao.modo;
    const fixado = modoTurno && modoTurno !== 'auto' ? modoTurno : null;
    const e = await estado({ fixado, sinal });
    return escolher(pedido, { ...configuracao, marca: modo(conversa).marca, modo: m, fixado }, e);
  }
  async function iniciarTurno({ conversa = 'sem-conversa', pedido = {}, modoTurno, sinal } = {}) {
    if (!ID.test(conversa)) recusa(400, 'conversa inválida');
    const d = await decisaoDoTurno(conversa, pedido, modoTurno, sinal);
    sinal?.throwIfAborted();
    // O pin e as marcas podem mudar enquanto a leitura do motor está em curso.
    const s = sessoes(), c = (s.conversas[conversa] ||= {});
    c.turnos = (c.turnos || 0) + 1;
    c.marca = [...new Set([...(c.marca || []), ...d.privacidade.tipos])].sort();
    grava(arq('sessoes.json'), s);
    return { ...d, conversa, turno: c.turnos };
  }
  async function lerRunning(sinal, ms) {
    return (await busca(`${llm}/running`, { fetchFn: buscar, sinal, ms }))?.running;
  }
  async function revalidarFixado(conversa, pedido, modelo, sinal) {
    const d = await decisaoDoTurno(conversa, pedido, modelo, sinal);
    if (!d.ok) throw modeloInelegivel(d.motivo);
    // FIX-ELEGIVEL: a escolha agora segue no Automático em vez de recusar; na revalidação isso quer dizer que o fixado deixou de valer.
    if (d.fixado_ignorado || d.modelo !== modelo) throw modeloInelegivel(d.motivo);
    if (d.estadoFixado !== 'ready') throw modeloInelegivel('O modelo fixado deixou de estar pronto.');
  }
  function fecharTurno(d, { modeloDevolvido = null } = {}) {
    const real = typeof modeloDevolvido === 'string' && modeloDevolvido ? modeloDevolvido.slice(0, 80) : null;
    const ev = { tipo: 'turn.model', em: hoje(), conversa: d.conversa, turno: d.turno, ok: d.ok, modo: d.modo, classe: d.classe, regra: d.regra, motivo: d.motivo,
      modelo_pedido: d.modelo, modelo_real: real, divergente: Boolean(real && d.modelo && real !== d.modelo), sugestao: d.sugestao?.modelo ?? null,
      privacidade: d.privacidade, avisos: d.avisos };
    if (tenta(() => fs.statSync(ARQ_HIST).size, 0) > limiteHistorico) { // rotação: .1 é o mais novo dos antigos
      for (let i = geracoes - 1; i >= 1; i--) tenta(() => fs.renameSync(`${ARQ_HIST}.${i}`, `${ARQ_HIST}.${i + 1}`));
      fs.renameSync(ARQ_HIST, `${ARQ_HIST}.1`);
    }
    acrescenta(ARQ_HIST, ev);
    return { evento: ev, linha: linha(ev), sugestao: d.sugestao };
  }
  function historico({ n, classe, modelo, regra } = {}) {
    const todos = tenta(() => fs.readFileSync(ARQ_HIST, 'utf8'), '').split('\n').filter(Boolean).map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean);
    const filtrados = todos.filter((e) => (!classe || e.classe === classe) && (!regra || e.regra === regra) && (!modelo || (e.modelo_real ?? e.modelo_pedido) === modelo));
    const conta = (f) => todos.reduce((a, e) => { for (const k of [f(e)].flat()) if (k != null) a[k] = (a[k] || 0) + 1; return a; }, {});
    return { eventos: filtrados.slice(-Math.min(500, Math.max(1, Math.trunc(Number(n)) || 100))).reverse().map((e) => ({ ...e, linha: linha(e) })),
      // Contadores para medir o detector depois: quanto ele marca, e com que tipo. Valem para o arquivo atual (antes da rotação).
      contadores: { turnos: todos.length, recusas: todos.filter((e) => !e.ok).length, divergentes: todos.filter((e) => e.divergente).length,
        marcados: todos.filter((e) => e.privacidade?.confidencial).length, sairiam: todos.filter((e) => e.privacidade?.sairia).length,
        por_tipo_de_marca: conta((e) => e.privacidade?.tipos_turno ?? []), por_regra: conta((e) => e.regra), por_classe: conta((e) => e.classe) },
      fonte: ARQ_HIST };
  }

  // Tabela classe → modelo. Recusa apontar para modelo sem avaliação medida; confirma pelo resumo exato; guarda cópia antes.
  function editarPolitica(corpo) {
    const p = politica(), padrao = p.default_model, c = CLASSES[corpo.classe];
    if (!c?.tarefa) recusa(400, c ? `a classe ${c.nome} não é editável: ${c.fixo}` : 'classe desconhecida');
    if (!ID.test(corpo.modelo ?? '') || !(corpo.modelo in p.models)) recusa(404, 'modelo fora da política local');
    const antes = p.tabela?.[corpo.classe] ?? padrao;
    if (antes === corpo.modelo) recusa(409, `${c.nome} já aponta para ${corpo.modelo}`);
    let prova = 'volta ao padrão, sem exigir medida';
    if (corpo.modelo !== padrao) {
      const e = evidencia(corpo.classe, corpo.modelo, { catalogo: catalogo(), politica: p, avaliacoes: avaliacoes(p), agora: agora() });
      if (!e.ok) recusa(422, `recusado: ${e.motivo}. A tabela só sai do padrão com avaliação medida daquela classe.`);
      prova = e.resumo;
    }
    const resumo = `Política de modelos: a classe "${c.nome}" passa de ${antes} para ${corpo.modelo}. Base: ${prova}.`;
    exigeConfirmacao(corpo, resumo);
    const copia = `${arqPolitica}.bak-${hoje().replace(/[:.]/g, '')}`;
    fs.copyFileSync(arqPolitica, copia);
    const tabela = { ...(p.tabela || {}) };
    if (corpo.modelo === padrao) delete tabela[corpo.classe]; else tabela[corpo.classe] = corpo.modelo;
    grava(arqPolitica, { ...p, tabela });
    return { feito: resumo, copia, desfazer: { rota: '/api/k/modelos/politica', corpo: { classe: corpo.classe, modelo: antes } } };
  }

  // Bake-off → PROPOSTA de mudança de catálogo, com o registro da medida. Só lê. `mapa` liga o nome da tabela ao id do catálogo.
  function proporBakeoff({ pasta, mapa = {} } = {}) {
    if (!/^bakeoff_[A-Za-z0-9._-]+$/.test(pasta ?? '')) recusa(400, 'pasta de bake-off inválida');
    const arquivo = path.join(work, pasta, 'resultado.md'), bruto = tenta(() => fs.readFileSync(arquivo), null);
    if (!bruto) return { pasta, pronto: false, motivo: 'a fila ainda não escreveu o resultado.md: nada a propor', registros: [], mudancas: [], sem_id: [] };
    const cat = catalogo(), padrao = politica().default_model, s = sha(bruto), data = new Date(fs.statSync(arquivo).mtimeMs).toISOString().slice(0, 10);
    const notaPadrao = cat.modelos[padrao]?.medidas?.notas?.codigo?.nota, registros = [], mudancas = [], sem_id = [];
    for (const r of lerResultado(bruto.toString('utf8'))) {
      const id = mapa[r.nome];
      if (!ID.test(id ?? '')) { sem_id.push(r.nome); continue; }
      const reg = { modelo: id, nome_no_resultado: r.nome, tarefa: 'codigo', regua: 'REA', nota: r.mediana, mediana_de_rodadas: r.notas.length, notas: r.notas,
        ferramentas_de_15: r.ferramentas, ptbr_de_10: r.ptbr, tok_s: r.tps, veredito: r.veredito, data, arquivo, sha256: s };
      registros.push(reg);
      const de = cat.modelos[id]?.estado ?? 'fora do catálogo', aprovado = r.veredito.startsWith('APROVADO'), soAvaliacao = /so avaliacao/i.test(r.veredito);
      const para = aprovado ? (soAvaliacao || !cat.modelos[id] ? 'candidato' : ['residente', 'sob_demanda'].includes(de) ? de : 'sob_demanda') : r.veredito.startsWith('REPROVADO') ? 'descartado' : null;
      if (para && para !== de) mudancas.push({ modelo: id, de, para, motivo: `${r.veredito}; REA mediana ${r.mediana ?? 'não medida'} de ${r.notas.length} rodadas; ferramentas ${r.ferramentas ?? 'não medido'}/15` });
      // Campeão superado em nota por candidato aprovado e elegível: rebaixado no catálogo. O padrão da política NÃO muda aqui.
      if (aprovado && !soAvaliacao && id !== padrao && r.mediana != null && notaPadrao != null && r.mediana > notaPadrao && cat.modelos[padrao]?.estado !== 'rebaixado' && !mudancas.some((m) => m.modelo === padrao))
        mudancas.push({ modelo: padrao, de: cat.modelos[padrao].estado, para: 'rebaixado', motivo: `superado por ${id} na régua REA (${r.mediana} contra ${notaPadrao}); trocar o residente é decisão à parte` });
    }
    return { pasta, pronto: true, arquivo, sha256: s, data, registros, mudancas, sem_id };
  }
  function aplicarBakeoff(corpo) {
    const p = proporBakeoff(corpo);
    if (!p.pronto || !p.registros.length) recusa(409, p.motivo || 'nenhuma linha do resultado tem modelo identificado: informe o mapa nome → id');
    const resumo = [`Catálogo de modelos, pelo resultado de ${p.pasta} (sha ${p.sha256.slice(0, 12)}):`,
      ...p.mudancas.map((m) => `- ${m.modelo}: ${m.de} → ${m.para} (${m.motivo})`), ...(p.mudancas.length ? [] : ['- nenhuma mudança de estado']),
      `Medidas registradas: ${p.registros.map((r) => `${r.modelo} ${r.nota ?? 'não medido'}`).join(', ')}.`].join('\n');
    exigeConfirmacao(corpo, resumo);
    const cat = catalogo();
    for (const r of p.registros) {
      const f = (cat.modelos[r.modelo] ||= { nome: r.nome_no_resultado, motor: 'local', estado: 'candidato', capacidades: { contexto: null, ferramentas: null, visao: null }, medidas: { tok_s: null, notas: {} } });
      const fonte = `${r.arquivo} (sha256 ${r.sha256})`;
      if (r.nota != null) f.medidas.notas.codigo = { nota: r.nota, regua: 'REA', rodadas: r.mediana_de_rodadas, fonte, data: r.data, sha256: r.sha256, veredito: r.veredito };
      if (r.tok_s != null) f.medidas.tok_s = { valor: r.tok_s, fonte, data: r.data };
      if (r.ferramentas_de_15 != null) f.medidas.notas.ferramentas = { nota: r.ferramentas_de_15, de: 15, fonte, data: r.data, sha256: r.sha256 };
      acrescenta(arq('promocoes.jsonl'), { em: hoje(), ...r });
    }
    for (const m of p.mudancas) if (ESTADOS.includes(m.para)) cat.modelos[m.modelo].estado = m.para;
    grava(ARQ_CATALOGO, cat);
    return { feito: resumo, catalogo: ARQ_CATALOGO };
  }

  // D1034 · bake-off automático: grava o registro medido na pasta da política e o cadastra em `evaluations` (path + sha256).
  // É medida, não decisão: a tabela continua mudando só pelo clique (editarPolitica). Cópia da política antes de gravar.
  function registrarAvaliacao(r) {
    if (r?.kind !== 'local-task-evaluation' || !ID.test(r.model ?? '') || !/^[a-z]+$/.test(r.task ?? '')) recusa(400, 'registro de avaliação inválido');
    const p = politica(), raiz = path.dirname(path.resolve(arqPolitica)), rel = path.join('evidence', 'auto', `${r.model}__${r.task}__${r.measured_at.replace(/[:.+]/g, '')}.json`);
    const texto = JSON.stringify(r, null, 2) + '\n';
    fs.mkdirSync(path.join(raiz, 'evidence', 'auto'), { recursive: true });
    fs.writeFileSync(path.join(raiz, rel), texto, { flag: 'wx', mode: 0o600 });
    fs.copyFileSync(arqPolitica, `${arqPolitica}.bak-${hoje().replace(/[:.]/g, '')}`);
    const models = r.model in p.models ? p.models : { ...p.models, [r.model]: { role: 'candidate-measured-auto', context: catalogo().modelos[r.model]?.capacidades?.contexto?.valor ?? null } };
    grava(arqPolitica, { ...p, models, evaluations: [...(p.evaluations ?? []), { path: rel, sha256: sha(texto) }] });
    return { arquivo: path.join(raiz, rel), sha256: sha(texto) };
  }

  // N12: arquivo de política ou catálogo mudou desde a última escrita confirmada por aqui?
  function integridade() {
    const s = json(arq('selos.json'), {});
    return Object.entries(s).filter(([p, selo]) => tenta(() => sha(fs.readFileSync(p, 'utf8')), null) !== selo).map(([p]) => `${p} foi alterado fora do app desde a última escrita confirmada`);
  }

  // O que a tela Modelos mostra. Medida ausente vira "não medido", nunca zero.
  const med = (m) => (m && (m.valor ?? m.nota) != null ? m : { valor: null, texto: 'não medido' });
  async function telaCatalogo() {
    const cat = catalogo(), v = await vivo(), p = fs.existsSync(arqPolitica) ? politica() : null;
    const ids = [...new Set([...Object.keys(cat.modelos), ...Object.keys(v.modelos)])];
    return { padrao: p?.default_model ?? null, vivo: { ok: v.ok, carregado: v.carregado, ocupado: v.ocupado, fonte: v.fonte, lido_em: v.lido_em }, filas: nomesFilas(),
      avisos: [...integridade(), ...(!p ? ['Nenhuma política de roteamento local configurada. As fontes e contas escolhidas no guia continuam disponíveis.'] : [])],
      modelos: ids.map((id) => {
        const f = cat.modelos[id], c = f?.capacidades || {}, n = f?.medidas?.notas || {};
        return { id, nome: f?.nome ?? id, estado: f?.estado ?? 'fora do catálogo', no_motor: id in v.modelos, carregado: v.carregado === id, obs: f?.obs ?? null,
          capacidades: { contexto: med(c.contexto), ferramentas: med(c.ferramentas), visao: med(c.visao) }, esforco: v.modelos[id]?.esforco ?? null,
          medidas: { tok_s: med(f?.medidas?.tok_s), notas: Object.fromEntries(['codigo', ...Object.keys(n).filter((k) => k !== 'codigo')].map((k) => [k, med(n[k])])) } };
      }) };
  }
  function telaPolitica() {
    const p = politica(), av = avaliacoes(p), cat = catalogo(), e = { catalogo: cat, politica: p, avaliacoes: av, agora: agora() };
    return { arquivo: arqPolitica, padrao: p.default_model, avaliacoes_cadastradas: (p.evaluations ?? []).length, erro_avaliacoes: av.erro ?? null, avisos: integridade(),
      fixo: [`R0 privacidade: calculada em todo turno e gravada; nesta onda não muda a escolha (não há motor de nuvem). Não é editável.`,
        `Piso de Número: só modelo com nota REA medida de ${PISO_NUMERO_REA} ou mais. Não é editável.`],
      classes: Object.entries(CLASSES).map(([id, c]) => ({ id, nome: c.nome, editavel: Boolean(c.tarefa), fixo: c.fixo ?? null, modelo: p.tabela?.[id] ?? p.default_model, placar: placar(id, e),
        // lista filtrada pelo servidor: só o padrão e quem tem avaliação que vale agora
        opcoes: c.tarefa ? Object.keys(p.models).map((m) => ({ modelo: m, ...(m === p.default_model ? { ok: true, resumo: 'padrão' } : evidencia(id, m, e)) })) : [] })) };
  }

  return { catalogo, politica, avaliacoes, vivo, estado, modo, preferenciaEsforco, definirModo, iniciarTurno, lerRunning, revalidarFixado, fecharTurno, historico, editarPolitica, registrarAvaliacao, proporBakeoff, aplicarBakeoff, integridade, telaCatalogo, telaPolitica, registrarMedicaoReal: MEDIDOR.registrarMedicaoReal, medicoesReais: MEDIDOR.medicoesReais }; // D688
}
