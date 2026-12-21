// Modelos · Automático onda 1 (D494) · a escolha. Função pura: sem arquivo, sem rede, sem modelo no meio.
// Regras na ordem aprovada, a primeira que se aplica decide: R0 privacidade (só marca), R1 capacidade,
// R2 máquina ocupada ou fila de bake-off viva, R3 tabela classe → modelo, R4 custo/velocidade.
// Classificação e avaliação presa por sha256 são o mecanismo do `koema-local-router` (router.py, :8092) portado:
// mesmos termos, mesmo formato de registro, MESMO arquivo de política. Nada aqui carrega ou descarrega modelo.

export const ROTA_CARREGAR = '/api/k/o2/modelo/carregar'; // onda 2: é dela a confirmação e a trava de fila
// Piso de Número: constante no código, não dado (N12). 72 é a régua de aprovação dos bake-offs (veredito.py: mediana > 72).
export const PISO_NUMERO_REA = 72;

// `tarefa` é a classe do router.py; classe com `fixo` nunca troca de modelo pela tabela.
export const CLASSES = Object.freeze({
  conversa: { nome: 'conversa', tarefa: 'general' },
  codigo: { nome: 'código', tarefa: 'coding' },
  numero: { nome: 'número e finanças', tarefa: 'reasoning' },
  extracao: { nome: 'extração', tarefa: 'extraction' },
  leitura_longa: { nome: 'leitura longa', fixo: 'contexto longo, métrica curta não justifica troca' },
  visao: { nome: 'visão', fixo: 'imagem anexada exige modelo com visão provada' },
  compactacao: { nome: 'resumo de compactação', fixo: 'o resumo não troca de modelo' },
  juiz: { nome: 'juiz de avaliação', fixo: 'nota sai de gabarito em código, sem juiz-modelo' },
});

// Termos do router.py (`classify`), sem mudança. Divergência declarada: lá, pedido com ferramentas vira "coding";
// aqui ferramenta é exigência de capacidade (R1) e trava da tabela (R3), não classe.
const RE_CODIGO = /\b(?:c[oó]digo|debug|refator\w*|python|typescript|javascript|sql|pytest|fun[cç][aã]o|implement\w*|bug|testes?|engenharia reversa|reverse engineering|descompil\w*|disassembl\w*|ghidra|wine|win32|dlls?)\b/;
const RE_NUMERO = /\b(calcul|finance|cont[aá]bil|matem[aá]tica|racioc[ií]nio|prova|lucro|juros|margem|receita|ifrs|cpc)\w*|r\$|\d\s*%/;
const RE_EXTRACAO = /\b(extraia|extrair|classifique|classificar|categorize|estruture|json|csv)\b/;

// A fala é a ÚLTIMA mensagem do usuário; texto de ferramenta, arquivo ou modelo nunca entra (router.py `prompt_text`).
export function falaDoUsuario(mensagens = []) {
  const c = [...mensagens].reverse().find((m) => m?.role === 'user')?.content ?? '';
  return typeof c === 'string' ? c : Array.isArray(c) ? c.filter((p) => p?.type === 'text').map((p) => String(p.text ?? '')).join('\n') : '';
}

// Classe = fala do usuário + sinais objetivos (anexo de imagem, tokens medidos, chamada interna do servidor).
// `pedido.interno` só é preenchido pelo próprio servidor (harness); nenhuma rota aceita esse campo da tela.
export function classificar(pedido = {}, janela) {
  if ((pedido.anexos || []).some((a) => a?.tipo === 'imagem')) return 'visao';
  if (pedido.interno === 'compactacao' || pedido.interno === 'juiz') return pedido.interno;
  if (janela && Number(pedido.tokens) > janela / 2) return 'leitura_longa';
  const t = String(pedido.fala ?? '').toLowerCase();
  return RE_CODIGO.test(t) ? 'codigo' : RE_NUMERO.test(t) ? 'numero' : RE_EXTRACAO.test(t) ? 'extracao' : 'conversa';
}

// R0 em sombra: marca por regra. Devolve só o TIPO do que disparou, nunca o trecho.
// shortcut: marcas embutidas; não achei arquivo único de marcas do guarda-saída para ler. Trocar quando ele existir.
const MARCAS = [
  ['marca_bp', /\bBP\b|business plan|plano de neg[oó]cios?/],
  ['canal_reservado', /\b(fulano|beltrano|projetox|sicrano)\b/i],
  ['caminho_empresa', /(?:~|\/home\/[^/\s]+)\/Documents\/Empresa\//],
  ['cpf', /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/], // shortcut: só com pontuação; 11 dígitos corridos marcariam qualquer número longo
  ['cnpj', /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/],
];
const ORIGENS = { whatsapp: 'origem_whatsapp', memoria: 'origem_memoria', quadro: 'origem_quadro', terminal: 'origem_terminal' };
// `conteudos`: o que entrou no contexto neste turno, [{ origem, texto, caminho }]. Aqui texto de ferramenta É lido:
// a marca só sobe, então conteúdo externo consegue marcar, nunca desmarcar.
export function detectar({ fala = '', conteudos = [] } = {}) {
  const tipos = new Set();
  for (const texto of [fala, ...conteudos.flatMap((c) => [c?.texto, c?.caminho])]) for (const [tipo, re] of MARCAS) if (texto && re.test(String(texto))) tipos.add(tipo);
  for (const c of conteudos) if (ORIGENS[c?.origem]) tipos.add(ORIGENS[c.origem]);
  return [...tipos].sort();
}
// A marca gruda na sessão: união com o que já havia. `sairia` = o detector, sozinho, deixaria sair (medição do detector;
// nesta onda nada sai de qualquer forma).
function marcar(pedido, sessao) {
  const turno = detectar(pedido), tipos = [...new Set([...(sessao.marca || []), ...turno])].sort();
  return { confidencial: tipos.length > 0, tipos, tipos_turno: turno, sairia: tipos.length === 0 };
}

// Mesmo filtro de `measurements` do router.py. `lidas` = registros já conferidos por sha256 (quem lê arquivo é a loja).
export function medidasValidas(politica, tarefa, lidas, agora) {
  const ultimo = new Map(), ambiguo = new Set(), semRelogio = new Set();
  for (const { registro: r, sha256 } of lidas) {
    if (r.task !== tarefa || typeof r.model !== 'string' || !(r.model in politica.models)) continue;
    const t = typeof r.measured_at === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(r.measured_at) ? Date.parse(r.measured_at) : NaN;
    if (!Number.isFinite(t)) { semRelogio.add(r.model); continue; }
    const ant = ultimo.get(r.model);
    if (!ant || t > ant.t) { ultimo.set(r.model, { t, r, sha256 }); ambiguo.delete(r.model); } else if (t === ant.t) ambiguo.add(r.model);
  }
  const max = politica.max_evaluation_age_days ?? 30, saida = [];
  for (const [m, { t, r, sha256 }] of ultimo) {
    const idade = (agora - t) / 86400e3, n = r.case_count, ids = r.case_ids, s = r.median_seconds;
    if (ambiguo.has(m) || semRelogio.has(m) || !(idade >= 0 && idade <= max)) continue;
    if (Number.isInteger(n) && n >= 3 && n <= 10000 && Number.isInteger(r.repetitions_per_case) && r.repetitions_per_case >= 3
      && Array.isArray(ids) && ids.length === n && ids.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 200) && new Set(ids).size === n
      && r.pass_rate === 1 && typeof s === 'number' && Number.isFinite(s) && s > 0 && typeof r.suite_sha256 === 'string' && /^[0-9a-f]{64}$/.test(r.suite_sha256)
      && typeof r.backend_profile === 'string' && r.backend_profile.trim() && typeof r.context_profile === 'string' && r.context_profile.trim()
      && r.kind === 'local-task-evaluation') saida.push({ ...r, _sha: sha256 });
  }
  return saida;
}

// A classe pode apontar para este modelo? Mesma régua do `choose` do router.py (mesma suíte e casos do padrão, 100%,
// ganho mínimo) + piso de Número. Usada na escolha E na edição da tabela: arquivo mexido por fora não passa (N12).
export function evidencia(classe, modelo, { politica, avaliacoes, catalogo, agora }) {
  const c = CLASSES[classe], padrao = politica.default_model, nao = (motivo) => ({ ok: false, motivo });
  if (!c?.tarefa) return nao(`a classe ${c?.nome ?? classe} não troca de modelo`);
  const ficha = catalogo.modelos[modelo];
  if (!ficha || !(modelo in politica.models)) return nao(`${modelo} está fora da política ou do catálogo`);
  if (ficha.estado === 'descartado' || ficha.estado === 'rebaixado') return nao(`${modelo} está ${ficha.estado} no catálogo`);
  if (avaliacoes.erro) return nao(`avaliação inválida (${avaliacoes.erro})`);
  const por = Object.fromEntries(medidasValidas(politica, c.tarefa, avaliacoes.lidas, agora).map((r) => [r.model, r])), r = por[modelo], base = por[padrao];
  if (!r) return nao(`não há avaliação medida de ${c.nome} para ${modelo}`);
  if (!base) return nao(`falta a avaliação do padrão ${padrao} na mesma suíte para comparar`);
  const igual = r.suite_sha256 === base.suite_sha256 && [...r.case_ids].sort().join('\n') === [...base.case_ids].sort().join('\n')
    && r.repetitions_per_case === base.repetitions_per_case && r.backend_profile === base.backend_profile && r.context_profile === base.context_profile;
  if (!igual) return nao('a avaliação não é comparável com a do padrão (suíte, casos, repetições ou perfil diferentes)');
  const ganho = base.median_seconds / r.median_seconds, margem = politica.minimum_speedup ?? 1.15;
  if (ganho < margem) return nao(`ganho de ${ganho.toFixed(2)}× abaixo do mínimo de ${margem}×`);
  const rea = ficha.medidas?.notas?.codigo?.nota;
  if (classe === 'numero' && !(rea >= PISO_NUMERO_REA)) return nao(`${modelo} está abaixo do piso de Número (nota REA ${rea ?? 'não medida'}; mínimo ${PISO_NUMERO_REA})`);
  return { ok: true, sha256: r._sha, resumo: `100% em ${r.case_count} casos, ${ganho.toFixed(2)}× mais rápido que ${padrao}, medido em ${r.measured_at.slice(0, 10)}, sha ${r._sha.slice(0, 12)}` };
}

// D1034 · placar da classe: avaliações válidas comparáveis com a do padrão (mesma suíte, casos, repetições e perfil), do mais
// rápido ao mais lento. Diz se o padrão fica por medida (venceu) e não só por falta de alternativa.
export function placar(classe, { politica, avaliacoes, agora }) {
  const c = CLASSES[classe];
  if (!c?.tarefa || avaliacoes.erro) return null;
  const v = medidasValidas(politica, c.tarefa, avaliacoes.lidas, agora), base = v.find((r) => r.model === politica.default_model);
  if (!base) return null;
  const comp = v.filter((r) => r.suite_sha256 === base.suite_sha256 && r.repetitions_per_case === base.repetitions_per_case && r.backend_profile === base.backend_profile
    && r.context_profile === base.context_profile && [...r.case_ids].sort().join('\n') === [...base.case_ids].sort().join('\n')).sort((a, b) => a.median_seconds - b.median_seconds);
  if (comp.length < 2) return null;
  const [rapido, segundo] = comp, s = (x) => `${x.median_seconds.toFixed(2)} s`;
  return { vencedor: rapido.model, resumo: `${rapido.model} é o mais rápido medido em ${c.nome} (${s(rapido)} contra ${s(segundo)} de ${segundo.model}; 100% em ${rapido.case_count} casos, medido em ${rapido.measured_at.slice(0, 10)}, sha ${rapido._sha.slice(0, 12)})` };
}

// Capacidade: o que o motor informa ao vivo vence o catálogo; ausente = não provado = não serve.
const cap = (id, { catalogo, vivo }) => {
  const c = catalogo.modelos[id]?.capacidades || {}, v = vivo.modelos?.[id] || {};
  return { contexto: v.contexto ?? c.contexto?.valor ?? null, ferramentas: v.ferramentas ?? c.ferramentas?.valor ?? null, visao: v.visao ?? c.visao?.valor ?? null };
};
function incapaz(pedido, c) {
  if ((pedido.anexos || []).some((a) => a?.tipo === 'imagem') && c.visao !== true) return 'sem visão provada';
  if (pedido.ferramentas && c.ferramentas !== true) return 'sem uso de ferramenta provado';
  if (c.contexto == null) return 'janela de contexto não medida';
  if (Number(pedido.tokens) > c.contexto) return `contexto de ${pedido.tokens} tokens não cabe na janela de ${c.contexto}`;
  return null;
}

// R3: a tabela só sai do padrão com avaliação que ainda vale AGORA.
function tabela(classe, pedido, estado, avisos) {
  const padrao = estado.politica.default_model, c = CLASSES[classe], apontado = estado.politica.tabela?.[classe];
  if (c.fixo) return { alvo: padrao, motivo: `${c.nome}: ${c.fixo}` };
  if (pedido.ferramentas) return { alvo: padrao, motivo: `pedido de ${c.nome} com ferramentas: fica no modelo padrão, o único já testado usando ferramentas` } // onda 18f (P1-4): linguagem simples;
  if (!apontado || apontado === padrao) {
    const pl = placar(classe, estado);
    return { alvo: padrao, motivo: pl?.vencedor === padrao ? `${c.nome}: ${padrao} por avaliação medida (${pl.resumo})` : `${c.nome}: sem avaliação comparável na tabela, mantém o padrão ${padrao}` };
  }
  const e = evidencia(classe, apontado, estado);
  if (e.ok) return { alvo: apontado, motivo: `${c.nome}: ${apontado} por avaliação medida (${e.resumo})` };
  avisos.push(`a tabela aponta ${c.nome} para ${apontado}, mas ${e.motivo}: ignorado`);
  return { alvo: padrao, motivo: `${c.nome}: a tabela aponta ${apontado}, mas ${e.motivo}; mantém o padrão ${padrao}` };
}

// pedido = { fala, anexos: [{ tipo }], tokens (medidos), ferramentas: bool, conteudos: [...], interno? }
// sessao = { modo: 'auto' | <modelo>, marca: [tipos], esforco?: 'baixo'|'medio'|'alto'|null }
// estado = { catalogo, politica, avaliacoes: { lidas, erro? }, vivo: { ok, modelos: { id: {...} }, carregado, ocupado }, filas: [nomes], agora }
// Saída: { ok, modelo, classe, regra, motivo, sugestao, privacidade, modo, esforco, avisos }. `ok: false` = recusa explicada (modelo null).
export function escolher(pedido = {}, sessao = {}, estado) {
  const { catalogo, politica, vivo, filas = [] } = estado, padrao = politica.default_model;
  const modo = sessao.modo && sessao.modo !== 'auto' ? sessao.modo : 'auto', manual = modo !== 'auto';
  const esforco = sessao.esforco || null;
  const classe = classificar(pedido, cap(padrao, estado).contexto), nome = CLASSES[classe].nome;
  const base = { classe, modo, esforco, privacidade: marcar(pedido, sessao), sugestao: null, avisos: [], selo: classe === 'numero' ? 'número em motor local: conferir' : null }; // R0: registra, não muda a escolha (não há nuvem)
  const fim = (modelo, regra, motivo, extra) => ({ ok: true, ...base, modelo, regra, motivo, ...extra });
  const nega = (regra, motivo, extra) => ({ ok: false, ...base, modelo: null, regra, motivo, ...extra });
  if (!vivo.ok) return nega('R2', 'o motor local não respondeu; nada foi enviado a outro motor');

  const ids = Object.keys(catalogo.modelos).filter((id) => id in vivo.modelos && catalogo.modelos[id].estado !== 'descartado');
  const falta = (id) => incapaz(pedido, cap(id, estado)), capazes = ids.filter((id) => !falta(id)), carregado = vivo.carregado;
  // R1 · sem modelo capaz, recusa explicada; nunca "tenta assim mesmo".
  if (!capazes.length) return nega('R1', (pedido.anexos || []).some((a) => a?.tipo === 'imagem')
    ? 'nenhum modelo local tem visão provada: a imagem não foi enviada a modelo nenhum'
    : `nenhum modelo local atende este pedido (${falta(padrao) ?? 'capacidade não provada'}); se for tamanho, compacte a conversa`);
  // FIX-ELEGIVEL (26/11): elegível = do catálogo, vivo no motor, não descartado (`ids`, a mesma fonte do seletor). Fixado fora disso,
  // indisponível ou incapaz não vira recusa: a conversa segue no Automático e o motivo diz isso numa linha.
  const segueNoAuto = (porque) => {
    const a = escolher(pedido, { ...sessao, modo: 'auto', fixado: null }, estado);
    if (!a.ok) return a;
    const aviso = `o modelo fixado ${modo} ${porque}: segui no Automático`;
    return { ...a, motivo: `${aviso} · ${a.motivo}`, avisos: [aviso, ...a.avisos], fixado_ignorado: modo };
  };
  if (manual && !ids.includes(modo)) return segueNoAuto(catalogo.modelos[modo]?.estado === 'descartado' ? 'está descartado no catálogo' : 'não está no catálogo vivo do motor local');
  if (manual && falta(modo)) return segueNoAuto(`não atende (${falta(modo)})`);

  // R2 · fila de bake-off viva ou slot ocupado: responde o carregado, sem troca e sem sugestão.
  const travado = filas.length ? `fila de bake-off viva (${filas.join(', ')})` : vivo.ocupado ? 'o motor está respondendo outro pedido' : null;
  if (sessao.fixado && manual) {
    if (classe === 'visao' && vivo.modelos[modo]?.visao !== true) return segueNoAuto('não tem visão confirmada no motor local');
    // 1.1.30: fixado = o carregado e o motor só está ocupado: o pedido entra na fila do motor; antes virava falha do turno (missão, turno 21).
    if ((travado && modo !== carregado) || vivo.slotsIncertos) return segueNoAuto(`não está disponível agora (${travado || 'slots do motor não conferidos'})`);
    if (!['ready', 'starting'].includes(vivo.estadoFixado)) return segueNoAuto('não está disponível no motor local');
    return fim(modo, 'manual', 'modelo fixado nesta conversa', { estadoFixado: vivo.estadoFixado, observadoEm: vivo.observadoEm });
  }
  if (travado && !(manual && modo === carregado)) {
    if (carregado && !falta(carregado)) return fim(carregado, 'R2', `${manual ? `você fixou ${modo}, mas há ` : `${nome}; `}${travado}, sem troca de modelo`);
    return nega('R2', `há teste em andamento ou motor ocupado (${travado}): sem troca de modelo, e ${carregado ? `${carregado} não atende (${falta(carregado)})` : 'não há modelo carregado'}`);
  }

  let alvo = modo, regra = 'manual', motivo = 'modelo fixado nesta conversa';
  if (!manual) {
    ({ alvo, motivo } = tabela(classe, pedido, estado, base.avisos)); regra = 'R3';
    if (falta(alvo)) { // R4 · entre os capazes: o carregado (sem custo de troca), depois a maior velocidade medida; não medido por último
      const de = alvo, porque = falta(de), vel = (id) => catalogo.modelos[id].medidas?.tok_s?.valor ?? -1;
      alvo = [...capazes].sort((a, b) => (b === carregado) - (a === carregado) || vel(b) - vel(a) || a.localeCompare(b))[0]; regra = 'R4';
      motivo = `${nome}: ${de} não atende (${porque}); entre os capazes, ${alvo}${alvo === carregado ? ', já carregado, sem custo de troca' : ''}`;
    }
  }
  if (alvo === carregado) return fim(alvo, regra, motivo);
  // O servidor NÃO carrega: devolve a sugestão; quem carrega é o clique, pela rota da onda 2 (com a confirmação dela).
  const sugestao = { modelo: alvo, rota: ROTA_CARREGAR, corpo: { modelo: alvo },
    texto: `${manual ? `O modelo fixado ${alvo} não está carregado` : `Este trabalho (${nome}) iria melhor no modelo ${alvo}`}: trocar?${carregado ? ` Sai da memória: ${carregado}.` : ''}` };
  if (carregado && !falta(carregado)) return fim(carregado, regra, `${motivo}; ${alvo} não está carregado: responde ${carregado}, troca só com o seu clique`, { sugestao });
  // 25/11 (automático para o usuário): motor vazio = carregar não tira nada da memória; o pedido ao llama-swap já carrega o alvo.
  if (!carregado) return fim(alvo, regra, `${motivo}; motor vazio: carrega ${alvo} sem tirar nada da memória`);
  return nega('R2', `${carregado ? `${carregado} não atende (${falta(carregado)})` : 'nenhum modelo carregado no motor local'}; ${alvo} atenderia: carregar é decisão sua`, { sugestao });
}

// A linha sob cada resposta: sempre o modelo que o motor DEVOLVEU; se diferir do pedido, diz.
export function linha(ev) {
  const quem = ev.modelo_real ?? ev.modelo_pedido ?? 'sem modelo', rotulo = ev.modo === 'auto' ? `Automático ${ev.regra}` : ev.regra === 'manual' ? 'Manual' : `Manual ${ev.regra}`;
  const nota = ev.divergente ? ` (pedido: ${ev.modelo_pedido}; o motor respondeu com ${ev.modelo_real})` : ev.ok && !ev.modelo_real ? ' (o motor não informou o modelo)' : '';
  return `${quem} · local · ${rotulo}: ${ev.motivo}${nota}`;
}
