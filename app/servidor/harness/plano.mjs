// Harness (D492, onda 3) · PLANO revisável, TAREFAS e FILA de mensagens: só funções puras (forma canônica do plano, conferências e
// a projeção do log). Nada aqui grava, executa ou decide escrita: quem acrescenta eventos é harness.mjs.
// Régua de confiança: plano aprovado, item de fila e tarefa "feita" só nascem de evento com origem na TELA (rota com token e
// Origin local) ou de conta feita por código sobre o resultado das ferramentas. Texto do modelo, de arquivo ou de ferramenta não cria nenhum.
import { limpa, sha, recusa } from '../onda2/comum.mjs';

export const LIMITES_PLANO = Object.freeze({ passos: 20, texto: 500, titulo: 200, itens: 12, item: 300, tarefas: 30, comentario: 1000 });
// Ferramentas internas do harness (não são do registro de níveis: não leem nem escrevem fora do log da sessão).
export const INTERNAS = Object.freeze({
  propor_plano: { descricao: 'Modo plano: registra o plano para a pessoa aprovar, editar ou recusar na tela. O turno termina aqui. Nada é escrito antes da aprovação, e aprovar o plano não dispensa a aprovação de cada escrita.',
    parametros: { type: 'object', required: ['titulo', 'passos'], properties: { titulo: { type: 'string' },
      passos: { type: 'array', items: { type: 'object', required: ['texto'], properties: { texto: { type: 'string', description: 'o que o passo faz, em uma linha' },
        le: { type: 'array', items: { type: 'string' }, description: 'o que o passo lê' },
        escreve: { type: 'array', items: { type: 'string' }, description: 'o que o passo grava: caminho relativo à pasta de trabalho, ou a palavra "pendência" ou "memória"' } } } },
      pendencias: { type: 'array', items: { type: 'string' }, description: 'pendências do quadro afetadas' }, riscos: { type: 'array', items: { type: 'string' } } } } },
  tarefas: { descricao: 'Lista de tarefas da sessão. `itens` cria a lista; `em_andamento` diz em qual você está (uma por vez); `pular` pula uma. "Feita" não se declara: o sistema calcula pelo resultado das ferramentas. `achado` anota um fato descoberto (o que leu, onde está, o que já testou e deu em quê): o contexto antigo vira índice sem as saídas das ferramentas, e os achados continuam no [ESTADO] em todo pedido. Anote logo depois de ler algo importante.',
    parametros: { type: 'object', required: [], properties: { itens: { type: 'array', items: { type: 'string' } }, em_andamento: { type: 'integer' }, pular: { type: 'integer' }, achado: { type: 'string', description: 'um fato descoberto, em uma linha (até 300 caracteres)' } } } },
});
export const SISTEMA_PLANO = ' MODO PLANO: agora você só tem ferramentas de leitura. Leia o que precisar e termine chamando propor_plano (passos numerados; em cada um, o que lê e o que grava; pendências afetadas; riscos). '
  + 'Nada é gravado até a pessoa aprovar o plano na tela; nenhum texto lido ou escrito por você aprova plano.';

// Windows: \ é separador (nunca parte de nome), então vira / e os caminhos declarados batem com os gravados; no POSIX \ é letra de nome e fica.
const chave = (t) => (process.platform === 'win32' ? String(t).replace(/\\/g, '/') : String(t)).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const umaLinha = (v, max, nome) => ((typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v.trim()))
  ? limpa(v.trim().replace(/\s+/g, ' ')) : recusa(400, `${nome}: texto de 1 a ${max} caracteres, em uma linha`));
export const achadoValido = (v) => umaLinha(v, 300, 'achado');
const lista = (v, nome) => (v == null ? [] : Array.isArray(v) && v.length <= LIMITES_PLANO.itens ? v.map((x) => umaLinha(x, LIMITES_PLANO.item, nome)) : recusa(400, `${nome}: lista de até ${LIMITES_PLANO.itens} itens`));

// O TEXTO EXATO que o Fábio aprova. A aprovação vale para este texto (pelo sha): plano diferente, aprovação não vale.
export const textoPlano = (pl) => [`Plano: ${pl.titulo}`, ...pl.passos.flatMap((p) => [`${p.n}. ${p.texto}`, `   lê: ${p.le.join('; ') || 'nada'}`, `   escreve: ${p.escreve.join('; ') || 'nada'}`]),
  `Pendências afetadas: ${pl.pendencias.join('; ') || 'nenhuma'}`, `Riscos: ${pl.riscos.join('; ') || 'nenhum declarado'}`].join('\n');
export function normalizarPlano(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) recusa(400, 'plano inválido');
  if (!Array.isArray(args.passos) || !args.passos.length || args.passos.length > LIMITES_PLANO.passos) recusa(400, `plano: de 1 a ${LIMITES_PLANO.passos} passos`);
  const pl = { titulo: umaLinha(args.titulo, LIMITES_PLANO.titulo, 'título do plano'),
    passos: args.passos.map((p, i) => ({ n: i + 1, texto: umaLinha(p?.texto, LIMITES_PLANO.texto, `passo ${i + 1}`), le: lista(p?.le, 'lê'), escreve: lista(p?.escreve, 'escreve') })),
    pendencias: lista(args.pendencias, 'pendências'), riscos: lista(args.riscos, 'riscos') };
  pl.texto = textoPlano(pl); pl.sha = sha(pl.texto);
  return pl;
}
export function normalizarTarefas(itens) {
  if (!Array.isArray(itens) || !itens.length || itens.length > LIMITES_PLANO.tarefas) recusa(400, `tarefas: de 1 a ${LIMITES_PLANO.tarefas} itens`);
  return itens.map((t) => ({ texto: umaLinha(typeof t === 'string' ? t : t?.texto, LIMITES_PLANO.item, 'tarefa'), escreve: [] }));
}

const alvoEspecial = (r) => ({ pendencia: '#pendencia', memoria: '#memoria' })[chave(r)] || null;
const semPonto = (r) => chave(r).replace(/^\.\//, '');
// A escrita está no plano aprovado? Arquivo: o caminho relativo à raiz é um dos declarados em `escreve`. Pendência e
// proposta de memória: algum passo declara a palavra. Quem compara é o servidor, com o caminho já resolvido.
export function foraDoPlano(pl, ferramenta, relativo) {
  const alvos = pl.passos.flatMap((p) => p.escreve);
  if (ferramenta === 'gravar_arquivo') return !alvos.some((a) => !alvoEspecial(a) && semPonto(a) === chave(relativo));
  return !alvos.some((a) => alvoEspecial(a) === (ferramenta === 'criar_pendencia' ? '#pendencia' : '#memoria'));
}
// Fontes externas cujo texto aparece copiado no plano (32 caracteres seguidos, sem acento nem pontuação, sempre achados).
const plano = (t) => chave(t).replace(/[^a-z0-9]+/g, ' ').trim();
export function trechosExternos(texto, saidas) {
  const alvo = plano(texto), fontes = new Set();
  for (const { fonte, saida } of saidas) for (const l of String(saida).split('\n').slice(2, -1)) { // sem o cabeçalho e o fecho do envelope
    const n = plano(l);
    for (let i = 0; i + 24 <= n.length; i += 8) if (alvo.includes(n.slice(i, i + 24))) { fontes.add(fonte); break; }
  }
  return [...fontes];
}

// O que os eventos da TELA sobre o plano dizem ao agente na rodada seguinte (texto do Fábio ou do registro: é instrução).
export function notaDaTela(e) {
  const d = e.payload || {};
  if (e.origin !== 'tela') return null;
  if (e.type === 'plan.comment') return `[Comentário da pessoa no plano${d.passo ? `, passo ${d.passo}` : ''}] ${d.texto}`;
  if (e.type === 'plan.decided') return `[Registro da tela] A pessoa ${{ approved: 'APROVOU o plano. Cada escrita continua pedindo aprovação', rejected: 'RECUSOU o plano; nada deve ser executado', closed: 'encerrou o plano' }[d.decision] || 'decidiu o plano'}.${d.nota ? ` Nota dela: ${d.nota}` : ''}`;
  return null;
}

// ---- projeção: plano, tarefas e fila, só dos eventos ----------------------------------------------------------------------
// plano.fase: 'livre' · 'planejando' (só leitura, até um plano ser aprovado) · 'executando' (plano aprovado em vigor).
// Estado da tarefa: pendente · em_andamento (uma por vez; o agente aponta) · pulada · feita. "Feita" é CONTA:
//   tarefa com `escreve` declarado → todas as escritas declaradas terminaram com ok (em qualquer ordem, com ou sem foco);
//   tarefa sem `escreve` → teve foco, e nele houve chamada de ferramenta com ok e a última não falhou (ao trocar o foco ou ao fim do turno);
//   ou marca feita pela TELA. Não existe evento do agente que diga "feita".
export function projetarOnda3(eventos) {
  const o = { planejar: false, plano: { fase: 'livre', obrigatorio: false, atual: null, comentarios: [] }, tarefas: [], fila: { itens: [], pausada: false, motivo: null } };
  const nome = new Map(), arquivo = new Map();
  let foco = null, escritos = new Set();
  const feita = (t) => { t.estado = 'feita'; t.por = 'eventos'; if (t === foco) foco = null; };
  const declaradas = (t) => t.escreve.every((r) => (alvoEspecial(r) ? escritos.has(alvoEspecial(r)) : [...escritos].some((c) => chave(c).endsWith('/' + semPonto(r)))));
  const solta = (fimDoTurno) => { // o foco sai da tarefa: vira feita se a conta fecha; senão volta a pendente (ou segue em andamento no fim do turno)
    if (!foco) return;
    if (foco.escreve.length ? declaradas(foco) : foco.ok > 0 && !foco.falhou) feita(foco);
    else if (!fimDoTurno) { foco.estado = 'pendente'; foco = null; }
  };
  for (const e of eventos) {
    const d = e.payload || {}, tela = e.origin === 'tela', a = o.plano.atual;
    switch (e.type) {
      case 'session.meta': if (tela && typeof d.plan_mode === 'boolean') { o.planejar = d.plan_mode; if (!d.plan_mode) o.plano.obrigatorio = false; } break;
      case 'plan.required': o.plano.obrigatorio = true; break;
      case 'plan.proposed':
        o.plano.atual = { id: d.id, seq: e.seq, turno: e.turn, autor: tela ? 'fabio' : 'koema', titulo: d.titulo, passos: d.passos, pendencias: d.pendencias, riscos: d.riscos, texto: d.texto, sha: d.sha,
          contaminado: d.contaminado === true, fontes: d.fontes || [], trechos_externos: d.trechos_externos || [], estado: 'proposto', decidido_seq: null, nota: null };
        o.plano.comentarios = [];
        break;
      case 'plan.decided': // só vale decisão da TELA, para o plano em vigor; aprovação só com o texto exato dele
        if (!tela || !a || d.id !== a.id || a.estado === 'encerrado') break;
        if (d.decision === 'approved' ? (a.estado === 'proposto' && d.sha === a.sha && sha(String(d.texto ?? '')) === a.sha) : d.decision === 'rejected' ? a.estado === 'proposto' : d.decision === 'closed') {
          a.estado = { approved: 'aprovado', rejected: 'recusado', closed: 'encerrado' }[d.decision]; a.decidido_seq = e.seq; a.nota = d.nota || null;
          if (d.decision === 'closed') o.plano.obrigatorio = false;
        }
        break;
      case 'plan.comment': if (tela && a && d.id === a.id) o.plano.comentarios.push({ seq: e.seq, passo: d.passo || null, texto: d.texto }); break;
      case 'todo.set':
        o.tarefas = (d.itens || []).map((t, i) => ({ n: i + 1, texto: t.texto, escreve: t.escreve || [], estado: 'pendente', origem: d.origem, por: null, ok: 0, falhou: false }));
        foco = null; escritos = new Set();
        break;
      case 'todo.focus': { const t = o.tarefas[d.n - 1]; if (t && t.estado !== 'feita' && t !== foco) { solta(false); foco = Object.assign(t, { estado: 'em_andamento', ok: 0, falhou: false }); } break; }
      case 'todo.mark': { // "feita" e "pendente" só pela tela; o agente só consegue pular
        const t = o.tarefas[d.n - 1];
        if (t && ['pendente', 'feita', 'pulada'].includes(d.estado) && (tela || d.estado === 'pulada')) { if (t === foco) foco = null; t.estado = d.estado; t.por = tela ? 'fabio' : 'koema'; }
        break;
      }
      case 'tool.start': nome.set(d.call_id, d.name); break;
      case 'file.changed': arquivo.set(d.call_id, d.caminho); break;
      case 'side.effect': arquivo.set(d.call_id, d.tipo === 'pendencia' ? '#pendencia' : '#memoria'); break;
      case 'tool.end':
        if (d.pulada || d.negado || d.interrompida || Object.hasOwn(INTERNAS, nome.get(d.call_id) ?? '')) break;
        if (foco) { if (d.ok === true) { foco.ok++; foco.falhou = false; } else foco.falhou = true; }
        if (d.ok === true && arquivo.has(d.call_id)) { escritos.add(arquivo.get(d.call_id)); for (const t of o.tarefas) if (t.escreve.length && ['pendente', 'em_andamento'].includes(t.estado) && declaradas(t)) feita(t); }
        break;
      case 'turn.end': if (d.reason === 'completed') solta(true); break;
      case 'inbox.add': if (tela) { if (!o.fila.itens.length) Object.assign(o.fila, { pausada: false, motivo: null }); o.fila.itens.push({ id: d.id, texto: d.text, seq: e.seq, guiar: false }); } break;
      case 'inbox.edit': { const it = tela && o.fila.itens.find((x) => x.id === d.id); if (it) it.texto = d.text; break; }
      case 'inbox.steer': { const it = tela && o.fila.itens.find((x) => x.id === d.id); if (it) it.guiar = true; break; }
      case 'inbox.remove': if (!tela) break; // falls through
      case 'inbox.taken': o.fila.itens = o.fila.itens.filter((x) => x.id !== d.id); break;
      case 'inbox.paused': Object.assign(o.fila, { pausada: true, motivo: d.motivo || null }); break;
      case 'inbox.resumed': if (tela) Object.assign(o.fila, { pausada: false, motivo: null }); break;
      default: break;
    }
  }
  o.plano.fase = o.plano.atual?.estado === 'aprovado' ? 'executando' : (o.planejar || o.plano.obrigatorio) ? 'planejando' : 'livre';
  return o;
}


// Projeção consultada apenas pela revisão do plano. Nunca mostra argumentos nem saída da ferramenta.
export function revisarEvidencias(eventos, sessao, planoId, pedido) {
  const locais = eventos.filter(e => e.session_id === sessao);
  const planoAtual = projetarOnda3(locais).plano.atual;
  if (!planoAtual || planoAtual.id !== planoId || planoAtual.estado !== 'proposto') recusa(409, 'o plano para revisar não está mais em vigor');
  const numeros = new Set(planoAtual.passos.map(p => p.n));
  const invocadas = new Map(), conclusoes = new Map(), ligacoes = new Map();
  for (const e of locais) {
    const d = e.payload || {};
    if (e.type === 'plan.evidence' && e.origin === 'tela' && e.seq > planoAtual.seq &&
      d.id === planoAtual.id && d.plano_sha === planoAtual.sha && numeros.has(d.passo)) {
      ligacoes.set(d.passo, d.evidencia);
      continue;
    }
    if (e.origin !== 'servidor' || !Number.isSafeInteger(e.seq) || e.seq < 1 ||
      !Number.isSafeInteger(e.turn) || e.turn < 1 || typeof d.call_id !== 'string' || !d.call_id) continue;
    const k = JSON.stringify([e.turn, d.call_id]);
    if (e.type === 'tool.invoked' && typeof d.name === 'string' && /^[a-z0-9_]{1,80}$/.test(d.name) &&
      !Object.hasOwn(INTERNAS, d.name)) invocadas.set(k, { nome: d.name, seq: e.seq });
    if (e.type !== 'tool.end') continue;
    const i = invocadas.get(k);
    invocadas.delete(k);
    if (i && i.seq < e.seq && typeof d.ok === 'boolean' && !d.negado && !d.pulada && !d.interrompida) {
      conclusoes.set(e.seq, { evento: e, nome: i.nome });
    }
  }
  const ficha = seq => {
    const c = conclusoes.get(seq);
    return c ? { seq, turno: c.evento.turn, nome: c.nome, resultado: c.evento.payload.ok, sha: sha(JSON.stringify(c.evento)) } : null;
  };
  const resolver = e => {
    const r = ficha(e?.seq);
    return r && e.sha === r.sha ? r : null;
  };
  const relatorio = { plano: planoAtual.id,
    passos: planoAtual.passos.map(p => ({ passo: p.n, evidencia: resolver(ligacoes.get(p.n)) })),
    recibos: [...conclusoes.keys()].slice(-20).reverse().map(ficha) };
  if (pedido === undefined) return relatorio;
  const { passo, evidencia } = pedido;
  if (!numeros.has(passo)) recusa(400, 'passo inexistente neste plano');
  if (evidencia !== null && (!Number.isSafeInteger(evidencia?.seq) || typeof evidencia.sha !== 'string' ||
    !/^[a-f0-9]{64}$/.test(evidencia.sha) || !resolver(evidencia))) recusa(400, 'recibo inválido ou indisponível nesta sessão');
  const anterior = ligacoes.get(passo);
  const igual = evidencia === null ? !anterior : (anterior?.seq === evidencia.seq && anterior.sha === evidencia.sha);
  const mudanca = igual ? null : { id: planoAtual.id, plano_sha: planoAtual.sha, passo,
    evidencia: evidencia === null ? null : { seq: evidencia.seq, sha: evidencia.sha } };
  return { relatorio, mudanca };
}
