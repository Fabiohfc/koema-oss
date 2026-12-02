// Onda servidor (item D) · Fontes de modelo: "qualquer modelo, por API ou por conta". Um cadastro só para três tipos de fonte:
//   api    endereço-base + protocolo (compatível com OpenAI, ou Anthropic) + CHAVE, que mora no cofre cifrado pelo safeStorage;
//   local  servidor compatível com OpenAI em outro endereço (sem chave); só conta como "local" se o endereço for desta máquina;
//   (as contas, por programa instalado, e o motor local do app chegam injetados: `contas` e `locais`).
// A chave NUNCA volta em resposta, nunca vai a registro e nunca fica em arquivo em claro: o cadastro em disco (<dados>/fontes.json) guarda
// nome, endereço, protocolo, a lista de modelos e o resultado do último teste. Fonte nova entra DESLIGADA.
// Conversar por uma fonte é `conversa.mjs` (onda servidor 2): ele pede a fonte por `paraUso`, que passa por `exigeUso` (a trava de
// confidencial) e pela trava de fila antes de qualquer envio.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { contratoEsforco } from '../harness/motor.mjs';
import { recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, limpa, tenta } from '../onda2/comum.mjs';

export const PROTOCOLOS = Object.freeze({
  openai: { nome: 'Compatível com OpenAI', cabecalhos: (chave) => (chave ? { authorization: `Bearer ${chave}` } : {}) },
  anthropic: { nome: 'Anthropic', cabecalhos: (chave) => ({ 'x-api-key': chave, 'anthropic-version': '2023-06-01' }) },
});
export const TIPOS = Object.freeze(['api', 'local']);
export const RECUSA_CONFIDENCIAL = 'Conversa confidencial: só fontes locais. Nada foi enviado para fora desta máquina.';
export const LIMITES = Object.freeze({ fontes: 40, modelos: 500, respostaBytes: 2 << 20, tempoMs: 8000, favoritos: 200 });
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/, MODELO = /^[\w.:\/@+-]{1,120}$/;

export const textoRemoto = (nome, base) => `Adicionar "${nome}" em ${base}. Esse endereço NÃO é deste computador: tudo o que você conversar com este modelo será ENVIADO para o outro computador. Conversa marcada como confidencial nunca usa este modelo.`;
const desta_maquina = (host) => host === 'localhost' || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host);
// → { base (sem barra no fim), local } ou recusa. Sem usuário/senha, consulta ou âncora no endereço (token em endereço não entra no cadastro).
export function normalizarBase(base, tipo, recusa = recusaPadrao) {
  const u = typeof base === 'string' && base.length <= 300 ? tenta(() => new URL(base.trim()), null) : null;
  if (!u || !['http:', 'https:'].includes(u.protocol)) recusa(400, 'endereço-base inválido: comece por https:// (ou http:// para servidor desta máquina)');
  if (u.username || u.password || u.search || u.hash) recusa(400, 'o endereço-base não leva usuário, senha, parâmetros nem âncora: a chave vai no campo próprio');
  const local = desta_maquina(u.hostname);
  // D946: http só em loopback (a chave não sai da máquina); fora dela, só https
  if (tipo === 'api' && u.protocol !== 'https:' && !local) recusa(400, 'fonte com chave fora desta máquina só por https: por http a chave viajaria em claro');
  return { base: `${u.origin}${u.pathname.replace(/\/+$/, '')}`, local };
}

export function criarFontes({ arquivo, cofre, buscar = fetch, agora = Date.now, marcaDe = () => [], filas = () => [], locais = async () => null, contas = async () => null,
  recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, limites = {} } = {}) {
  if (!arquivo || !cofre) throw new Error('criarFontes: informe o arquivo do cadastro e o cofre');
  const L = { ...LIMITES, ...limites };
  const ler = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return d && typeof d.fontes === 'object' && !Array.isArray(d.fontes) ? { fontes: d.fontes, favoritos: Array.isArray(d.favoritos) ? d.favoritos : [] } : { fontes: {}, favoritos: [] }; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, `${JSON.stringify(d, null, 2)}\n`, { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  // A política é relida também no uso, para que novas restrições valham sem reiniciar.
  const politica = path.join(path.dirname(arquivo), 'politica-fontes.json');
  function exigePolitica(base) {
    let hosts;
    try { hosts = JSON.parse(fs.readFileSync(politica, 'utf8')); }
    catch (e) { if (e?.code === 'ENOENT') return; recusa(403, 'não foi possível ler a política de fontes'); }
    if (!Array.isArray(hosts) || !hosts.every((h) => typeof h === 'string' && /^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])$/i.test(h))) recusa(403, 'política de fontes inválida');
    if (!hosts.some((h) => h.toLowerCase() === new URL(base).hostname)) recusa(403, 'o provedor não está autorizado pela política de fontes');
  }
  function exigeApi(f) {
    if (f.tipo !== 'api') return;
    const { base } = normalizarBase(f.base, f.tipo, recusa);
    exigePolitica(base);
  }
  const hoje = () => new Date(agora()).toISOString();
  const acha = (d, id) => (typeof id === 'string' && ID.test(id) && Object.hasOwn(d.fontes, id) ? d.fontes[id] : recusa(404, 'fonte não cadastrada'));
  const vista = (f, favoritos = []) => ({ id: f.id, nome: f.nome, tipo: f.tipo, protocolo: f.protocolo, protocolo_nome: PROTOCOLOS[f.protocolo]?.nome ?? f.protocolo, base: limpa(f.base), local: f.tipo !== 'api' && f.local === true, ligada: f.ligada === true,
    tem_chave: f.tipo === 'api', ferramentas: f.local === true || f.ferramentas === true, criada: f.criada, modelos: (f.modelos || []).map((m) => ({ id: m, favorito: favoritos.includes(`${f.id}:${m}`), ...(f.esforco_modelos?.[m] ? { esforco: contratoEsforco(f.esforco_modelos[m]) } : {}) })), modelos_em: f.modelos_em ?? null, ultimo_teste: f.ultimo_teste ?? null });
  const nomesFilas = () => tenta(() => filas().map((x) => path.basename(String(x?.pasta ?? x))), []);

  // Uma consulta ao endereço: GET <base>/models. Nunca segue redirecionamento (a chave iria para outro endereço) e nunca devolve o corpo
  // do erro (há provedor que repete a chave na mensagem): só a classe do desfecho.
  async function consulta(f) {
    let chave = null;
    exigeApi(f);
    if (f.tipo === 'api') { const c = await cofre.ler(f.id); if (!c.ok) return { ok: false, status: null, motivo: `não disponível: cofre (${c.motivo})` }; chave = c.segredo; exigeApi(f); }
    const t0 = agora();
    try {
      const r = await buscar(`${f.base}/models`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(L.tempoMs), headers: { accept: 'application/json', ...PROTOCOLOS[f.protocolo].cabecalhos(chave) } });
      const ms = agora() - t0;
      if (r.status >= 300 && r.status < 400) return { ok: false, status: r.status, ms, motivo: 'o endereço redirecionou para outro lugar: nada foi seguido (a chave não acompanha redirecionamento)' };
      if (r.status === 401 || r.status === 403) return { ok: false, status: r.status, ms, motivo: f.tipo === 'api' ? 'o endereço recusou a chave' : 'o endereço pede uma chave: cadastre como fonte por chave' };
      if (!r.ok) return { ok: false, status: r.status, ms, motivo: `o endereço respondeu ${r.status}` };
      const texto = await r.text();
      if (texto.length > L.respostaBytes) return { ok: false, status: r.status, ms, motivo: 'a lista de modelos veio grande demais' };
      const j = tenta(() => JSON.parse(texto), null), lista = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : null;
      if (!lista) return { ok: false, status: r.status, ms, motivo: 'a resposta não é uma lista de modelos neste protocolo' };
      const modelos = [...new Set(lista.map((m) => String(m?.id ?? m?.name ?? '')).filter((m) => MODELO.test(m) && (!chave || !m.includes(chave))))].sort().slice(0, L.modelos);
      const contratos = new Map(), repetidos = new Set(), ids = new Set(modelos);
      for (const m of lista) {
        const id = String(m?.id ?? m?.name ?? '');
        if (!ids.has(id)) continue;
        if (contratos.has(id)) repetidos.add(id);
        contratos.set(id, contratoEsforco(m?.capabilities?.reasoning_effort));
      }
      const esforco_modelos = Object.fromEntries([...contratos].filter(([id, c]) => c && !repetidos.has(id)));
      return { ok: true, status: r.status, ms, modelos, esforco_modelos };
    } catch (e) {
      return { ok: false, status: null, ms: agora() - t0, tempo: e?.name === 'TimeoutError', rede: String(e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? ''), motivo: e?.name === 'TimeoutError' ? `sem resposta em ${Math.round(L.tempoMs / 1000)} s` : 'não consegui falar com o endereço' };
    } finally { chave = null; }
  }
  // Onda 19d (seção 16) · o desfecho do teste em linguagem de gente, por tipo de falha: endereço errado, chave recusada, modelo não existe,
  // sem resposta. `motivo` continua sendo a frase curta de antes; `classe` e `explicacao` são o que a tela mostra.
  function explica(f, r, modelo) {
    const onde = tenta(() => new URL(f.base).host, f.base), em = (classe, explicacao) => ({ classe, explicacao });
    if (r.ok) return modelo && !r.modelos.includes(modelo) ? em('modelo', `Modelo não existe: "${modelo}" não está na lista deste endereço (${r.modelos.length} ${r.modelos.length === 1 ? 'modelo' : 'modelos'}). Confira o nome ou use “Buscar modelos”.`) : em('ok', `Conexão certa: ${onde} respondeu em ${r.ms} ms com ${r.modelos.length} ${r.modelos.length === 1 ? 'modelo' : 'modelos'}.`);
    if (/^não disponível: cofre/.test(r.motivo)) return em('cofre', 'Sem a chave: o cofre do sistema não entregou a chave desta fonte. Nada foi enviado ao endereço. Cadastre a chave de novo.');
    if (r.status === 401 || r.status === 403) return f.tipo === 'api' ? em('chave', `Chave recusada: ${onde} respondeu, mas não aceitou a chave. Confira se ela está inteira, ativa e se é deste serviço; para trocar, use o Cofre.`) : em('chave', `Chave recusada: ${onde} pede uma chave e esta fonte foi cadastrada sem. Cadastre de novo como fonte por chave.`);
    if (r.tempo) return em('sem_resposta', `Sem resposta: ${onde} não respondeu em ${Math.round(L.tempoMs / 1000)} s. O serviço pode estar parado, ocupado ou a rede está lenta.`);
    if (r.status === null) return r.rede === 'ECONNREFUSED' ? em('sem_resposta', `Sem resposta: não há nada escutando em ${onde}.${f.local ? ' O programa de modelos (Ollama, LM Studio ou o seu roteador) está aberto?' : ''}`) : em('endereco', `Endereço errado: não consegui chegar a ${onde}. Confira o nome do servidor e a porta.`);
    if (r.status >= 300 && r.status < 400) return em('endereco', `Endereço errado: ${onde} manda para outro lugar. Nada foi seguido (a chave não acompanha redirecionamento); use o endereço final.`);
    if (r.status === 404 || r.status === 405 || r.status === 200) return em('endereco', `Endereço errado: ${onde} respondeu, mas não como um serviço de modelos neste caminho. Em geral falta o “/v1” no fim do endereço.`);
    if (r.status === 429) return em('outro', `Limite de uso: ${onde} recusou por excesso de pedidos (429). Espere um pouco e teste de novo.`);
    return em('outro', `O serviço em ${onde} está com problema: respondeu ${r.status}. Não é o endereço nem a chave; tente de novo mais tarde.`);
  }
  const anota = (id, r, comLista) => { const d = ler(), f = d.fontes[id]; if (!f) return; f.ultimo_teste = { ok: r.ok, em: hoje(), status: r.status, ms: r.ms ?? null, motivo: r.ok ? null : r.motivo, ...(r.ok ? {} : { explicacao: explica(f, r).explicacao }) }; if (comLista && r.ok) { f.modelos = r.modelos; f.esforco_modelos = r.esforco_modelos; f.modelos_em = hoje(); } grava(d); };

  // Um grupo do catálogo: { id, nome, tipo, local, itens: [{ id, nome, local, ... }] }.
  async function grupos() {
    const d = ler(), fav = (g, m) => d.favoritos.includes(`${g}:${m}`), out = [];
    const marca = (g) => ({ ...g, itens: g.itens.map((i) => ({ ...i, favorito: fav(g.id, i.id) })) });
    const l = await Promise.resolve().then(locais).catch(() => null);
    out.push(marca({ id: 'local', nome: 'Neste computador', tipo: 'local', local: true, usa_placa: true, ...(l ? {} : { motivo: 'não disponível: o motor local não respondeu' }), itens: (l || []).map((m) => ({ ...m, local: true })) }));
    for (const f of Object.values(d.fontes).filter((x) => x.tipo === 'local' && x.ligada)) out.push(marca({ id: f.id, nome: f.nome, tipo: 'local', local: f.local === true, usa_placa: f.local === true, itens: (f.modelos || []).map((m) => ({ id: m, nome: m, local: f.local === true })) }));
    const c = await Promise.resolve().then(contas).catch(() => null);
    out.push(marca({ id: 'contas', nome: 'Contas', tipo: 'conta', local: false, ...(c ? {} : { motivo: 'não disponível: as contas não foram lidas' }), itens: (c || []).filter((x) => x.instalado && x.suportado !== false).map((x) => ({ id: x.id, nome: x.nome, local: x.local === true, estado: x.estado, motivo: x.motivo ?? null })) }));
    for (const f of Object.values(d.fontes).filter((x) => x.tipo === 'api' && x.ligada)) out.push(marca({ id: f.id, nome: f.nome, tipo: 'api', local: false, protocolo: f.protocolo, itens: (f.modelos || []).map((m) => ({ id: m, nome: m, local: false })) }));
    return out;
  }

  return {
    limites: L,
    async listar() {
      const d = ler();
      return { fontes: Object.values(d.fontes).map((f) => vista(f, d.favoritos)), contas: await Promise.resolve().then(contas).catch(() => null), cofre: { nome: cofre.nome, simulado: cofre.simulado === true },
        protocolos: Object.entries(PROTOCOLOS).map(([id, p]) => ({ id, nome: p.nome })), tipos: TIPOS, limites: { fontes: L.fontes } };
    },
    // corpo: { nome, tipo: 'api' | 'local', protocolo?, base, chave? }
    async adicionar(c = {}) {
      const nome = typeof c.nome === 'string' ? c.nome.trim() : '';
      if (nome.length < 2 || nome.length > 60 || /[\u0000-\u001f\u007f]/.test(nome) || limpa(nome) !== nome) recusa(400, 'nome: de 2 a 60 caracteres, em uma linha, sem chave nem token');
      if (!TIPOS.includes(c.tipo)) recusa(400, `tipo de fonte: ${TIPOS.join(' ou ')}`);
      const protocolo = c.tipo === 'local' ? (c.protocolo ?? 'openai') : c.protocolo;
      if (!Object.hasOwn(PROTOCOLOS, protocolo ?? '') || (c.tipo === 'local' && protocolo !== 'openai')) recusa(400, c.tipo === 'local' ? 'servidor local: só o protocolo compatível com OpenAI' : `protocolo: ${Object.keys(PROTOCOLOS).join(' ou ')}`);
      if (c.tipo === 'local' && c.chave != null) recusa(400, 'servidor local não leva chave: para endereço com chave, cadastre como fonte por chave');
      const api = c.tipo === 'api';
      if (api && (typeof c.chave !== 'string' || c.chave.length < 8 || c.chave.length > 400 || /\s|[\u0000-\u001f\u007f]/.test(c.chave))) recusa(400, 'chave: de 8 a 400 caracteres, sem espaço');
      const { base, local } = normalizarBase(c.base, c.tipo, recusa);
      const semente = typeof c.modelo === 'string' && c.modelo.trim() ? c.modelo.trim() : null;
      if (semente && !MODELO.test(semente)) recusa(400, 'modelo: nome inválido');
      if (api) {
        if ([nome, base, semente, tenta(() => decodeURIComponent(base), base)].some((v) => v?.includes(c.chave))) recusa(400, 'a chave deve ficar apenas no campo próprio');
        exigePolitica(base);
        exigeConfirmacao(c, `Adicionar "${nome}" em ${base}, por ${PROTOCOLOS[protocolo].nome}${semente ? ` (modelo "${semente}")` : ''}. Ao usar este modelo, o conteúdo da conversa sai desta máquina e é enviado ao provedor. Conversas confidenciais nunca usam esta fonte.`);
      } else if (!local) exigeConfirmacao(c, textoRemoto(nome, base));
      const exigeVaga = (d) => {
        if (Object.keys(d.fontes).length >= L.fontes) recusa(409, `teto de ${L.fontes} fontes cadastradas: remova uma antes`);
        if (Object.values(d.fontes).some((f) => f.nome.toLowerCase() === nome.toLowerCase())) recusa(409, `já existe uma fonte chamada ${nome}`);
      };
      let d = ler();
      exigeVaga(d);
      const id = `${nome.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'fonte'}-${crypto.randomBytes(6).toString('hex')}`;
      if (api) {
        const g = await cofre.guardar(id, c.chave, nome);
        if (!g.ok) recusa(503, `não disponível: cofre (${g.motivo}). A fonte não foi cadastrada e a chave não foi guardada em lugar nenhum`);
      }
      try {
        if (api) { exigePolitica(base); d = ler(); exigeVaga(d); }
        d.fontes[id] = { id, nome, tipo: c.tipo, protocolo, base, local, ligada: false, criada: hoje(), modelos: semente ? [semente] : [], modelos_em: null, ultimo_teste: null };
        grava(d);
      } catch (e) { if (api) await cofre.apagar(id); throw e; }
      return { feito: `Fontes: "${nome}" cadastrada, desligada${c.tipo === 'api' ? '; a chave foi para o cofre e não fica no app' : ''}`, fonte: vista(d.fontes[id]) };
    },
    // `modelo` (opcional, 19d): além do endereço e da chave, confere se aquele modelo existe na lista que o endereço devolve.
    async testar(c = {}) {
      if (c.modelo != null && (typeof c.modelo !== 'string' || !MODELO.test(c.modelo))) recusa(400, 'modelo: nome inválido');
      const f = acha(ler(), c.id), r = await consulta(f), e = explica(f, r, c.modelo), ok = r.ok && e.classe === 'ok'; anota(f.id, r, false);
      return { feito: `Fontes: teste de "${f.nome}" (${ok ? `respondeu em ${r.ms} ms` : r.ok ? 'modelo não existe' : r.motivo})`,
        teste: { ok, status: r.status, ms: r.ms ?? null, motivo: ok ? null : r.ok ? `o modelo ${c.modelo} não existe neste endereço` : r.motivo, modelos: r.ok ? r.modelos.length : null, classe: e.classe, explicacao: e.explicacao } };
    },
    // r24 · o que o teste "responda ok" precisa: endereço e modelos, sem exigir que a fonte esteja ligada. Nunca a chave.
    paraTeste(c = {}) { const f = acha(ler(), c.id); exigeApi(f); return { id: f.id, nome: f.nome, tipo: f.tipo, protocolo: f.protocolo, base: f.base, local: f.tipo !== 'api' && f.local === true, modelos: [...(f.modelos || [])] }; },
    // r24 · endereços de servidores locais já cadastrados (a detecção marca os que a pessoa já tem)
    bases() { return Object.values(ler().fontes).map((f) => ({ id: f.id, base: f.base })); },
    async buscarModelos(c = {}) {
      const f = acha(ler(), c.id), r = await consulta(f); anota(f.id, r, true);
      if (!r.ok) recusa(r.status === null && /cofre/.test(r.motivo) ? 503 : 502, `não consegui buscar os modelos de "${f.nome}": ${r.motivo}`);
      return { feito: `Fontes: ${r.modelos.length} modelo(s) lidos de "${f.nome}"`, modelos: r.modelos };
    },
    async ligar(c = {}) {
      const d = ler(), f = acha(d, c.id);
      if (typeof c.ligada !== 'boolean') recusa(400, 'diga `ligada`: verdadeiro ou falso');
      if (c.ligada) exigeApi(f);
      f.ligada = c.ligada; grava(d);
      return { feito: `Fontes: "${f.nome}" ${f.ligada ? 'ligada' : 'desligada'}`, fonte: vista(f, d.favoritos) };
    },
    async remover(c = {}) {
      let d = ler(); const f = acha(d, c.id);
      exigeConfirmacao(c, `Remover a fonte "${f.nome}" (${f.base}).${f.tipo === 'api' ? ' A chave também é apagada do cofre do sistema.' : ''} Não dá para desfazer: para voltar, cadastre de novo.`);
      if (f.tipo === 'api') { const a = await cofre.apagar(f.id); if (!a.ok) recusa(502, `a chave não saiu do cofre (${a.motivo}): a fonte foi mantida para não deixar chave órfã`); }
      d = ler(); delete d.fontes[f.id]; d.favoritos = d.favoritos.filter((x) => !x.startsWith(`${f.id}:`)); grava(d);
      return { feito: `Fontes: "${f.nome}" removida${f.tipo === 'api' ? ' e a chave apagada do cofre' : ''}`, id: f.id };
    },
    async favorito(c = {}) {
      if (typeof c.fonte !== 'string' || !ID.test(c.fonte) || typeof c.modelo !== 'string' || !MODELO.test(c.modelo) || typeof c.favorito !== 'boolean') recusa(400, 'favorito: { fonte, modelo, favorito: verdadeiro ou falso }');
      const d = ler(), chave = `${c.fonte}:${c.modelo}`, tinha = d.favoritos.includes(chave);
      if (c.favorito && !tinha) { if (d.favoritos.length >= L.favoritos) recusa(409, `teto de ${L.favoritos} favoritos`); d.favoritos.push(chave); }
      if (!c.favorito && tinha) d.favoritos = d.favoritos.filter((x) => x !== chave);
      grava(d);
      return { feito: `Fontes: ${c.modelo} ${c.favorito ? 'marcado como' : 'deixou de ser'} favorito`, favoritos: d.favoritos };
    },
    // O catálogo do seletor: modelos agrupados por fonte, com favorito. Conversa confidencial só enxerga o que é local; com teste de
    // modelos em fila, só os grupos que usam a placa desta máquina ficam travados (o resto segue livre), com o motivo em uma linha.
    async catalogo({ conversa } = {}) {
      const marca = conversa ? tenta(() => marcaDe(conversa), ['a marca da conversa não pôde ser lida']) : [], vivas = nomesFilas();
      const todos = await grupos(), confidencial = marca.length > 0;
      let escondidos = 0;
      const vistos = todos.map((g) => {
        const itens = confidencial ? g.itens.filter((i) => i.local) : g.itens; escondidos += g.itens.length - itens.length;
        const travado = Boolean(g.usa_placa && vivas.length);
        return { ...g, itens, travado, ...(travado ? { motivo: `há teste de modelos em fila (${vivas.join(', ')}): a placa de vídeo está reservada para a medição` } : {}) };
      }).filter((g) => !confidencial || g.local || g.itens.length);
      const fora = confidencial ? todos.filter((g) => !vistos.some((v) => v.id === g.id)).length : 0;
      return { grupos: vistos, favoritos: vistos.flatMap((g) => g.itens.filter((i) => i.favorito).map((i) => ({ grupo: g.id, id: i.id, nome: i.nome }))),
        confidencial: confidencial ? { ativa: true, tipos: marca, motivo: `Conversa confidencial: só fontes locais (${escondidos} ${escondidos === 1 ? 'opção' : 'opções'} fora desta máquina não ${escondidos === 1 ? 'aparece' : 'aparecem'}).`, grupos_escondidos: fora } : { ativa: false },
        filas: vivas };
    },
    // A trava no servidor, para toda rota que for USAR uma fonte: confidencial + fonte que não é desta máquina = 403, sem depender da tela.
    exigeUso({ fonte, conversa, confidencial } = {}) {
      const d = ler(), f = acha(d, fonte), marca = [...(conversa ? tenta(() => marcaDe(conversa), ['a marca da conversa não pôde ser lida']) : []), ...(confidencial === true ? ['marcado_na_tela'] : [])];
      if (!f.ligada) recusa(409, `a fonte "${f.nome}" está desligada`);
      if (marca.length && (f.tipo === 'api' || !f.local)) recusa(403, RECUSA_CONFIDENCIAL, { marcas: [...new Set(marca)].sort(), alternativa: 'fonte local' });
      exigeApi(f);
      return { ok: true, fonte: f.id, local: f.tipo !== 'api' && f.local === true };
    },
    // Onda servidor 2 · o que `conversa.mjs` precisa para chamar a fonte (nunca a chave: essa ele lê do cofre na hora). Passa por `exigeUso`;
    // fonte que usa a placa desta máquina não conversa com teste de modelos em fila (423), igual ao que o catálogo mostra travado.
    paraUso(c = {}) {
      this.exigeUso(c);
      const f = acha(ler(), c.fonte), local = f.tipo !== 'api' && f.local === true, vivas = local ? nomesFilas() : [];
      if (vivas.length) recusa(423, `há teste de modelos em fila (${vivas.join(', ')}): a placa de vídeo está reservada para a medição`, { filas: vivas });
      return { id: f.id, nome: f.nome, tipo: f.tipo, protocolo: f.protocolo, base: f.base, local, modelos: [...(f.modelos || [])], esforco_modelos: f.esforco_modelos || {}, ferramentas: local || f.ferramentas === true };
    },
    // Ferramentas da conversa por fonte FORA desta máquina: desligadas até o dono confirmar o texto exato (o resultado das leituras vai junto).
    // Fonte desta máquina não precisa: o dado não sai.
    async ferramentas(c = {}) {
      const d = ler(), f = acha(d, c.id);
      if (typeof c.ligadas !== 'boolean') recusa(400, 'diga `ligadas`: verdadeiro ou falso');
      if (f.local) recusa(409, `"${f.nome}" é desta máquina: as ferramentas já valem, não há o que ligar`);
      if (c.ligadas) exigeConfirmacao(c, `Ligar as ferramentas da conversa para a fonte "${f.nome}" (${f.base}). O que a Koema ler para responder (memória, quadro, arquivos, tela de terminal) passa a ser ENVIADO a esse endereço, fora desta máquina. Escrita continua pedindo aprovação na tela. Conversa confidencial continua recusada.`);
      f.ferramentas = c.ligadas; grava(d);
      return { feito: `Fontes: ferramentas ${f.ferramentas ? 'ligadas' : 'desligadas'} para "${f.nome}"`, fonte: vista(f, d.favoritos) };
    },
  };
}
