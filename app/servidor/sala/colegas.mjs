// Cadastro de colegas (segundo degrau): só o dado e a conferência. Nada aqui chama modelo, terminal ou assinatura.
// Regras fixas: o papel não concede nada (a permissão vem de `pode`, recortada pela origem); revisor é de outra família de modelo
// e de outro motor que o executor; agente nunca aprova trabalho de outro em nome do dono; tetos de repasse são configuração.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ORIGENS = Object.freeze(['terminal_app', 'sessao', 'subagente', 'assinatura']);
export const CONFIDENCIAL = Object.freeze(['so_local', 'recusa']);
// O máximo que cada origem pode ter. `pode` do cadastro nunca passa disto, diga o papel o que disser.
export const TETO_POR_ORIGEM = Object.freeze({
  assinatura: { ler: true, gravar: false, terminal: false },   // uma pergunta, uma resposta, sem ferramentas
  subagente: { ler: true, gravar: true, terminal: false },     // turno filho do harness: grava com cartão de aprovação do dono
  sessao: { ler: true, gravar: true, terminal: true },
  terminal_app: { ler: true, gravar: true, terminal: true },
});
export const TETOS_PADRAO = Object.freeze({ profundidade: 1, repasses_por_turno: 3, voltas_automaticas: 1 });
const TETO_MAXIMO = { profundidade: 3, repasses_por_turno: 12, voltas_automaticas: 3 }; // a configuração não passa disto
const ID = /^[a-z][a-z0-9_-]{0,31}$/;
const CAMPOS = ['id', 'nome', 'papel', 'origem', 'motor', 'pode', 'pode_pedir_a', 'revisado_por', 'confidencial'];
const APROVA = /^(aprova|aprovar|aprovacao|aprovação|pode_aprovar|em_nome_do_dono|responde_aprovacao)$/i;

export class RecusaSala extends Error { constructor(status, erro, extra) { super(erro); this.status = status; this.extra = extra; } }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Família de modelo a partir do motor. `lancadores` é a tabela do app (id → { familia, local? }), por injeção.
 *  "local:<modelo>" → família pelo primeiro nome do modelo. Motor que a tabela não conhece → null (família desconhecida). */
export function familiaDe(motor, lancadores = {}) {
  const m = String(motor || '');
  if (m.startsWith('local:')) { const f = /^[a-z]+/i.exec(m.slice(6))?.[0]?.toLowerCase(); return f ? { familia: `local:${f}`, local: true } : null; }
  const l = lancadores[m.replace(/^lancador:/, '')];
  return l?.familia ? { familia: String(l.familia), local: l.local === true } : null;
}

export function conferirTetos(t = {}) {
  const out = { ...TETOS_PADRAO };
  for (const [k, v] of Object.entries(t)) {
    if (!(k in TETOS_PADRAO)) throw new Error(`teto desconhecido: ${k}`);
    if (!Number.isInteger(v) || v < 0 || v > TETO_MAXIMO[k]) throw new Error(`teto ${k}: inteiro de 0 a ${TETO_MAXIMO[k]}`);
    out[k] = v;
  }
  return Object.freeze(out);
}

export function criarColegas({ pasta, lancadores = {}, sessoes = () => null, tetos, agora = Date.now, exigeConfirmacao = null,
  recusa = (status, erro, extra) => { throw new RecusaSala(status, erro, extra); } } = {}) {
  const TETOS = conferirTetos(tetos);
  const fam = (motor) => familiaDe(motor, lancadores);

  const ler = () => { if (!pasta || !fs.existsSync(pasta)) return []; return fs.readdirSync(pasta).filter((f) => /^[a-z][a-z0-9_-]{0,31}\.json$/.test(f)).sort().map((f) => { try { return JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')); } catch { return null; } }).filter(Boolean); };

  /** validar(colega, { existentes }) → { ok, erros: [{ onde, codigo, mensagem }], colega (normalizado, com família derivada) } */
  function validar(c, { existentes = ler() } = {}) {
    const erros = [], erro = (onde, codigo, mensagem) => erros.push({ onde, codigo, mensagem });
    if (!c || typeof c !== 'object' || Array.isArray(c)) return { ok: false, erros: [{ onde: '', codigo: 'nao_e_objeto', mensagem: 'o colega é um objeto' }] };
    for (const k of Object.keys(c)) {
      if (APROVA.test(k)) erro(k, 'agente_nao_aprova', 'agente nunca aprova trabalho de outro em nome do dono: esse campo não existe');
      else if (!CAMPOS.includes(k) && !['familia', 'local', 'criado_em', 'sha_papel'].includes(k)) erro(k, 'campo_desconhecido', `o campo "${k}" não existe; aceitos: ${CAMPOS.join(', ')}`);
    }
    if (typeof c.id !== 'string' || !ID.test(c.id)) erro('id', 'id_invalido', 'id: minúsculas, números, _ e -, começando por letra, até 32');
    if (typeof c.nome !== 'string' || !c.nome.trim() || c.nome.length > 40 || /[@\s]/.test(c.nome.trim())) erro('nome', 'nome_invalido', 'nome: até 40 caracteres, sem espaço nem @ (é o que se digita depois do @)');
    else if (existentes.some((e) => e.id !== c.id && e.nome.toLowerCase() === c.nome.trim().toLowerCase())) erro('nome', 'nome_repetido', `já existe um colega chamado ${c.nome.trim()}`);
    if (typeof c.papel !== 'string' || c.papel.trim().length < 20 || c.papel.length > 4000) erro('papel', 'papel_invalido', 'papel: de 20 a 4000 caracteres, o texto inteiro que aparece no cartão');
    if (!ORIGENS.includes(c.origem)) erro('origem', 'origem_invalida', `origem: uma de ${ORIGENS.join(', ')}`);
    if (typeof c.motor !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:\/-]{0,80}$/.test(c.motor)) erro('motor', 'motor_invalido', 'motor: id do lançador da assinatura, "local:<modelo>" ou "sessao:<nome>"');
    else {
      const combina = { assinatura: !/^(local|sessao):/.test(c.motor), subagente: c.motor.startsWith('local:'), sessao: c.motor.startsWith('sessao:'), terminal_app: c.motor.startsWith('sessao:') || !/^local:/.test(c.motor) }[c.origem];
      if (combina === false) erro('motor', 'motor_nao_combina', `motor "${c.motor}" não combina com a origem ${c.origem}`);
      if (c.origem === 'assinatura' && combina && !fam(c.motor)) erro('motor', 'motor_desconhecido', `a assinatura "${c.motor}" não está na tabela de lançadores do app`);
    }
    // permissões: recorte pela origem
    const teto = TETO_POR_ORIGEM[c.origem] || { ler: false, gravar: false, terminal: false }, pode = { ler: false, gravar: false, terminal: false };
    if (c.pode !== undefined && (typeof c.pode !== 'object' || c.pode === null || Array.isArray(c.pode))) erro('pode', 'pode_invalido', '"pode" é { "ler", "gravar", "terminal" }');
    else for (const [k, v] of Object.entries(c.pode || {})) {
      if (APROVA.test(k)) erro(`pode.${k}`, 'agente_nao_aprova', 'agente nunca aprova trabalho de outro em nome do dono: essa permissão não existe');
      else if (!(k in pode)) erro(`pode.${k}`, 'campo_desconhecido', 'permissões aceitas: ler, gravar, terminal');
      else if (typeof v !== 'boolean') erro(`pode.${k}`, 'pode_invalido', 'verdadeiro ou falso');
      else if (v && !teto[k]) erro(`pode.${k}`, 'acima_do_teto', `colega de origem ${c.origem} não pode "${k}"; o papel não concede permissão`);
      else pode[k] = v;
    }
    const f = typeof c.motor === 'string' ? fam(c.motor) : null;
    if (!CONFIDENCIAL.includes(c.confidencial ?? 'recusa')) erro('confidencial', 'confidencial_invalido', `confidencial: ${CONFIDENCIAL.join(' ou ')}`);
    else if (c.confidencial === 'so_local' && !(f?.local)) erro('confidencial', 'nao_e_local', 'só colega de modelo local pode atender conversa confidencial; para os demais é "recusa"');
    // a quem pode pedir: lista fechada, de colegas que existem, nunca ele mesmo
    const ids = new Set(existentes.map((e) => e.id)), pedir = c.pode_pedir_a ?? [];
    if (!Array.isArray(pedir) || pedir.some((x) => typeof x !== 'string')) erro('pode_pedir_a', 'lista_invalida', 'lista de ids de colegas');
    else {
      if (pedir.length > TETOS.repasses_por_turno) erro('pode_pedir_a', 'acima_do_teto', `no máximo ${TETOS.repasses_por_turno} (o teto de repasses por turno)`);
      for (const x of pedir) { if (x === c.id) erro('pode_pedir_a', 'pede_a_si_mesmo', 'colega não pede a si mesmo'); else if (!ids.has(x)) erro('pode_pedir_a', 'colega_inexistente', `o colega "${x.slice(0, 32)}" não existe`); }
      if (TETOS.profundidade <= 1) for (const x of pedir) if ((existentes.find((e) => e.id === x)?.pode_pedir_a || []).length) erro('pode_pedir_a', 'profundidade', `"${x}" também pede a outros; o teto de profundidade é ${TETOS.profundidade} (colega chamado não chama outro)`);
    }
    // revisor: outro colega, de outra família e de outro motor
    const rev = c.revisado_por ?? null;
    if (rev !== null) {
      const r = existentes.find((e) => e.id === rev);
      if (typeof rev !== 'string' || !r) erro('revisado_por', 'colega_inexistente', 'o revisor tem de ser um colega cadastrado');
      else if (rev === c.id) erro('revisado_por', 'revisa_a_si_mesmo', 'ninguém revisa o próprio trabalho');
      else {
        const fr = fam(r.motor);
        if (!f || !fr) erro('revisado_por', 'familia_desconhecida', `não sei a família de modelo de ${!f ? 'quem executa' : 'quem revisa'}; sem isso não dá para garantir revisor de outra família`);
        else if (fr.familia === f.familia) erro('revisado_por', 'mesma_familia', `revisor e executor são da família ${f.familia}; troque um dos dois`);
        else if (r.motor === c.motor) erro('revisado_por', 'mesmo_motor', 'revisor e executor usam o mesmo motor');
        if (r.pode?.gravar || r.pode?.terminal) erro('revisado_por', 'revisor_que_age', 'revisor só lê: não corrige, não grava, não usa terminal');
      }
    }
    // quem já é revisor de alguém não pode passar a ser da mesma família do revisado
    if (f) for (const e of existentes) if (e.revisado_por === c.id && e.id !== c.id) { const fe = fam(e.motor); if (fe?.familia === f.familia) erro('motor', 'mesma_familia', `este colega revisa "${e.id}", que é da mesma família (${f.familia})`); if (pode.gravar || pode.terminal) erro('pode', 'revisor_que_age', `este colega revisa "${e.id}": revisor só lê`); }
    const colega = erros.length ? null : { id: c.id, nome: c.nome.trim(), papel: c.papel, origem: c.origem, motor: c.motor, familia: f?.familia ?? null, local: f?.local === true, pode, pode_pedir_a: [...pedir], revisado_por: rev, confidencial: c.confidencial ?? 'recusa' };
    return { ok: !erros.length, erros, colega };
  }

  /** Confere UM repasse contra os tetos, sem executar nada. Recusa no estouro; não corta em silêncio. */
  function conferirRepasse({ de, para, profundidade = 0, repasses_no_turno = 0, voltas = 0, volta_automatica = false, pedido = {}, confidencial = false } = {}, { existentes = ler() } = {}) {
    const nao = (codigo, motivo) => ({ ok: false, codigo, motivo }), alvo = existentes.find((e) => e.id === para), quem = de === 'dono' ? null : existentes.find((e) => e.id === de);
    if (!alvo) return nao('colega_inexistente', `o colega "${String(para).slice(0, 32)}" não existe`);
    if (de !== 'dono' && de !== 'koema' && !quem) return nao('colega_inexistente', 'quem pede não é o dono, nem a Koema, nem um colega cadastrado');
    if (pedido && typeof pedido === 'object' && Object.keys(pedido).some((k) => APROVA.test(k) || k === 'confirmacao')) return nao('agente_nao_aprova', 'repasse não leva resposta a aprovação: só o dono aprova, pela tela');
    if (quem && !(quem.pode_pedir_a || []).includes(para)) return nao('fora_da_lista', `${quem.nome} não tem ${alvo.nome} na lista de a quem pode pedir`);
    if (de !== 'dono' && profundidade >= TETOS.profundidade) return nao('profundidade', `teto de profundidade (${TETOS.profundidade}): colega chamado não chama outro`);
    if (de !== 'dono' && repasses_no_turno >= TETOS.repasses_por_turno) return nao('repasses', `teto de ${TETOS.repasses_por_turno} repasses por turno`);
    if (volta_automatica && voltas >= TETOS.voltas_automaticas) return nao('voltas', `teto de ${TETOS.voltas_automaticas} volta automática; daqui quem decide é o dono`);
    if (confidencial && !(alvo.local && alvo.confidencial === 'so_local')) return nao('confidencial', 'conversa confidencial: só colega local');
    return { ok: true, quem_pediu: de, para: alvo.id };
  }

  return {
    tetos: TETOS, validar, conferirRepasse, familiaDe: fam,
    listar: () => ler().map((c) => { const f = fam(c.motor), nomeSessao = c.motor.startsWith('sessao:') ? c.motor.slice(7) : null, viva = nomeSessao ? sessoes(nomeSessao) : null;
      return { ...c, familia: f?.familia ?? null, local: f?.local === true, papel_alterado: sha(c.papel) !== c.sha_papel,
        disponivel: nomeSessao && viva === false ? { ok: false, motivo: 'não disponível: sessão encerrada' } : c.origem === 'assinatura' && !f ? { ok: false, motivo: 'não disponível: assinatura fora da tabela de lançadores' } : { ok: true } }; }),
    /** Criar ou editar é ato do dono: a rota é de escrita e, com `exigeConfirmacao` injetado, pede o papel inteiro de volta. */
    salvar(c = {}) {
      if (!pasta) recusa(503, 'não disponível: pasta de colegas não configurada');
      const { confirmacao, ...dado } = c, existentes = ler(), v = validar(dado, { existentes });
      if (!v.ok) recusa(422, 'o colega não passou na conferência; nada foi gravado', { erros: v.erros });
      if (exigeConfirmacao) exigeConfirmacao(c, `Colega ${v.colega.nome} (${v.colega.origem}, ${v.colega.motor}). Papel:\n${v.colega.papel}`);
      const antes = existentes.find((e) => e.id === v.colega.id), arq = path.join(pasta, `${v.colega.id}.json`);
      const novo = { ...v.colega, criado_em: antes?.criado_em ?? new Date(agora()).toISOString(), sha_papel: sha(v.colega.papel) };
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${arq}.tmp`, `${JSON.stringify(novo, null, 2)}\n`, { mode: 0o600 }); fs.renameSync(`${arq}.tmp`, arq);
      return { colega: novo, papel_mudou: Boolean(antes) && antes.sha_papel !== novo.sha_papel };
    },
    /** Remover colega pelo id. Recusa se outro colega depende deste (pede_a ou revisado_por). */
    remover(id) {
      if (!pasta) recusa(503, 'não disponível: pasta de colegas não configurada');
      if (typeof id !== 'string' || !ID.test(id)) recusa(422, 'id inválido');
      const existentes = ler(), alvo = existentes.find((e) => e.id === id);
      if (!alvo) recusa(404, `colega "${id}" não existe`);
      const dependentes = existentes.filter((e) => e.id !== id && ((e.pode_pedir_a || []).includes(id) || e.revisado_por === id));
      if (dependentes.length) recusa(409, `não é possível remover: ${dependentes.map((d) => d.id).join(', ')} depende(m) deste colega`, { dependentes: dependentes.map((d) => d.id) });
      const arq = path.join(pasta, `${id}.json`);
      try { fs.unlinkSync(arq); } catch { /* já sumiu */ }
      return { removido: id };
    },
  };
}
