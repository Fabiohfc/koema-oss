// D1043 · Hub da Koema: o CELULAR guarda memórias e conversas; computador, outra máquina ou um servidor próprio são DESTINOS de sincronização.
// Este arquivo é o mesmo no celular (navegador, servido em /celular/nucleo.mjs), no computador e no servidor opcional: sem import nenhum.
// Modelo: cada registro { id, tipo, dados, v, por, apagado? } vale pela versão `v` mais nova (relógio lógico híbrido: tempo + contador +
// aparelho, comparável como texto). Mensagem nunca é editada (id novo a cada uma), então conversa não conflita; memória editada em dois
// aparelhos fica com a última versão. Cada réplica numera o que recebe (`seq`): o cursor de sincronização é esse número.
export const TIPOS = ['memoria', 'conversa', 'mensagem'];
export const CATEGORIA = { memoria: 'memorias', conversa: 'conversas', mensagem: 'conversas' };
const ID = /^[A-Za-z0-9_.:-]{1,80}$/, MAX_DADOS = 64 * 1024;

export function criarRelogio(aparelho, agora = () => Date.now()) {
  if (!ID.test(aparelho)) throw new Error('aparelho inválido');
  let ms = 0, c = 0;
  const fmt = () => `${String(ms).padStart(15, '0')}.${String(c).padStart(6, '0')}.${aparelho}`;
  return {
    agora() { const t = agora(); if (t > ms) { ms = t; c = 0; } else c += 1; return fmt(); },
    viu(v) { const [t, n] = String(v).split('.'); const tt = Number(t), nn = Number(n); if (tt > ms || (tt === ms && nn > c)) { ms = tt; c = nn; } },
  };
}

// Valida o que veio de fora (outro aparelho ou servidor): forma, tamanho e tipo. Nada aqui executa conteúdo.
export function valido(r) {
  return Boolean(r && typeof r === 'object' && ID.test(r.id) && TIPOS.includes(r.tipo) && /^\d{15}\.\d{6}\.[A-Za-z0-9_.:-]{1,80}$/.test(r.v)
    && ID.test(r.por) && r.dados && typeof r.dados === 'object' && JSON.stringify(r.dados).length <= MAX_DADOS);
}

// Réplica: mapa id -> { r, seq }. `persistir(registro, seq)` grava (arquivo, IndexedDB ou memória). `iniciais` = o que já estava gravado.
export function criarReplica({ aparelho, iniciais = [], persistir = () => {}, agora }) {
  const relogio = criarRelogio(aparelho, agora), mapa = new Map();
  let seq = 0, n = 0;
  for (const { r, seq: s } of iniciais) { const a = mapa.get(r.id); if (!a || a.r.v < r.v) mapa.set(r.id, { r, seq: s }); seq = Math.max(seq, s); relogio.viu(r.v); }
  const entra = (r) => {
    const atual = mapa.get(r.id);
    if (atual && atual.r.v >= r.v) return false;
    seq += 1; mapa.set(r.id, { r, seq }); relogio.viu(r.v); persistir(r, seq);
    return true;
  };
  const novoId = (tipo) => `${tipo}_${aparelho}_${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return {
    aparelho,
    get seq() { return seq; },
    // escrever local: nova versão com o relógio deste aparelho
    escrever(tipo, dados, id) { const r = { id: id || novoId(tipo), tipo, dados, v: relogio.agora(), por: aparelho }; if (!valido(r)) throw new Error('registro inválido'); entra(r); return r; },
    apagar(id) { const a = mapa.get(id); if (!a) return null; const r = { ...a.r, dados: {}, apagado: true, v: relogio.agora(), por: aparelho }; entra(r); return r; },
    // receber de fora: só o que passa na validação; devolve quantos mudaram algo aqui
    receber(lista) { let k = 0; for (const r of lista || []) if (valido(r) && entra(r)) k += 1; return k; },
    desde(cursor = 0, categorias = null) {
      return [...mapa.values()].filter((x) => x.seq > cursor && (!categorias || categorias.includes(CATEGORIA[x.r.tipo]))).sort((a, b) => a.seq - b.seq).map((x) => x.r);
    },
    ler(id) { return mapa.get(id)?.r ?? null; },
    lista(tipo) { return [...mapa.values()].map((x) => x.r).filter((r) => r.tipo === tipo && !r.apagado).sort((a, b) => (a.v < b.v ? -1 : 1)); },
  };
}

// Lado de quem RECEBE a sincronização (computador ou servidor próprio): aplica o que o aparelho mandou e devolve o que ele não tem.
// `categorias`: o que este destino aceita (a pessoa escolhe no celular; o destino também pode limitar).
export function atenderSync(replica, corpo, { categorias = null } = {}) {
  const desde = Number.isInteger(corpo?.desde) && corpo.desde >= 0 ? corpo.desde : 0;
  const pedidas = Array.isArray(corpo?.categorias) ? corpo.categorias.filter((c) => c === 'memorias' || c === 'conversas') : ['memorias', 'conversas'];
  const vale = categorias ? pedidas.filter((c) => categorias.includes(c)) : pedidas;
  const entrada = (Array.isArray(corpo?.mudancas) ? corpo.mudancas : []).slice(0, 2000).filter((r) => vale.includes(CATEGORIA[r?.tipo]));
  const recebidos = replica.receber(entrada);
  return { recebidos, mudancas: replica.desde(desde, vale), cursor: replica.seq };
}

// Lado do APARELHO: manda o que mudou desde o último envio a este destino e traz o que o destino tem de novo.
// destino = { id, url, categorias, enviado (seq local já enviado), cursor (seq remoto já recebido) }. `postar(url, corpo)` -> JSON.
// O eco (o que acabou de chegar volta no próximo envio) é inofensivo: o destino ignora versão que já tem.
export async function sincronizar(replica, destino, postar) {
  const alvo = replica.seq, mudancas = replica.desde(destino.enviado || 0, destino.categorias);
  const r = await postar(destino.url, { aparelho: replica.aparelho, desde: destino.cursor || 0, categorias: destino.categorias, mudancas });
  if (!r || !Array.isArray(r.mudancas) || !Number.isInteger(r.cursor)) throw new Error('resposta de sincronização inválida');
  const recebidos = replica.receber(r.mudancas);
  return { ...destino, enviado: alvo, cursor: r.cursor, ultima: { em: Date.now(), enviados: mudancas.length, recebidos } };
}
