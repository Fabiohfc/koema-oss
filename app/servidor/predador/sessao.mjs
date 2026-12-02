// Onda servidor 2 · Predador com sessão própria: o que a tela "caderno de investigação" lê e faz, em cima do `predador.mjs` (nada de
// portão novo: baixar e executar continuam recusando com pedido de decisão; o texto do alvo continua em arquivo de contexto não confiável).
//   caderno(id)   UMA projeção por caso: Alvo · Brief · Plano (passos com estado) · Achados (cada um com a evidência) · Incógnitas · Entrega.
//   comando(c)    reconhece `/predador <alvo>` (texto, link ou caminho local) SEM criar caso e sem mandar nada a modelo nenhum.
//   parar/retomar parar = marcar o estudo como parado; retomar = despachar de novo o caso que já foi despachado (o briefing diz "continuação").
// Achados e incógnitas saem de arquivos escritos pela SESSÃO despachada: são texto não confiável (a tela mostra como texto, nunca como ordem).
import os from 'node:os';
import path from 'node:path';
import { limpa, recusa, tenta } from '../onda2/comum.mjs';
import { TIPOS, INTENCOES, NIVEIS, ATE_ONDE, NAO_FAZER } from './tabela.mjs';
import { P } from './rotas.mjs';
import { textoDoCaso, confirmacaoDoTexto } from './predador.mjs';

export const RE_COMANDO = /^\s*\/predador(?:\s+([\s\S]*))?$/;
const TETO = { celula: 400, achados: 200, incognitas: 60, linha: 300 };
const plano = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const celula = (s) => limpa(String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, TETO.celula);

// `/predador <alvo>` → os itens do pedido de abertura, ou null se o texto não é o comando. Caminho absoluto ou "~/" vira item de caminho
// (o reconhecedor olha por fora, sem abrir o conteúdo); o resto vira item de texto (que o reconhecedor trata como link, se for um).
export function comandoPredador(texto, { home = os.homedir() } = {}) {
  const m = typeof texto === 'string' ? RE_COMANDO.exec(texto) : null;
  if (!m) return null;
  const alvo = (m[1] ?? '').trim().replace(/^(["'])(.*)\1$/s, '$2').trim();
  if (!alvo) recusa(400, 'diga o alvo: /predador <texto, link ou caminho de arquivo ou pasta>');
  // absoluto do sistema (no Windows também C:\... e ~\...); várias linhas é sempre texto
  const caminho = alvo.includes('\n') ? null : /^~[\\/]/.test(alvo) && (alvo[1] === '/' || path.sep === '\\') ? path.join(home, alvo.slice(2)) : path.isAbsolute(alvo) ? alvo : null;
  return { itens: [caminho ? { caminho } : { texto: alvo }] };
}

// ABSORCAO.md → as linhas da tabela `ideia | evidência | já temos? | esforço | veredito`, na ordem das colunas que o arquivo usou.
export function achadosDe(texto) {
  const linhas = String(texto ?? '').split('\n').filter((l) => l.trim().startsWith('|')).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
  const nomes = { ideia: 'ideia', evidencia: 'evidencia', 'ja temos': 'ja_temos', esforco: 'esforco', veredito: 'veredito' };
  const i = linhas.findIndex((l) => Object.keys(nomes).every((c) => l.some((x) => plano(x).includes(c))));
  if (i < 0) return [];
  const col = Object.fromEntries(Object.entries(nomes).map(([c, k]) => [k, linhas[i].findIndex((x) => plano(x).includes(c))]));
  return linhas.slice(i + 1).filter((l) => !l.every((c) => /^:?-*:?$/.test(c))).slice(0, TETO.achados).map((l, n) => {
    const a = Object.fromEntries(Object.entries(col).map(([k, c]) => [k, celula(l[c])]));
    return { n: n + 1, ...a, tem_evidencia: /[\p{L}\p{N}]{2,}/u.test(a.evidencia) };
  });
}
// Os itens (linhas de lista) das seções `## …` cujo título casa com `re`.
function itensDasSecoes(texto, re) {
  const out = [];
  for (const bloco of String(texto ?? '').split(/^##+ +/m).slice(1)) {
    const [titulo, ...resto] = bloco.split('\n');
    if (re.test(plano(titulo))) for (const l of resto) { const m = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(l); if (m) out.push(celula(m[1]).slice(0, TETO.linha)); }
  }
  return out;
}
const RE_ABERTO = /incognita|nao verificad|nao conferid|em aberto|duvida|pergunta|nao sei|falta/;

export function criarSessaoPredador(predador, { home = os.homedir() } = {}) {
  const le = (id, nome) => tenta(() => predador.arquivo(id, nome).texto, null); // arquivo de nome fixo; ausente = null

  async function caderno(id) {
    const v = await predador.caso(id), p = v.caso, t = TIPOS[p.tipo] ?? { nome: p.tipo };
    const absorcao = le(id, 'ABSORCAO.md'), proposta = le(id, 'PROPOSTA.md'), verificacao = le(id, 'VERIFICACAO.md'), espec = le(id, 'ESPEC.md');
    const achados = achadosDe(absorcao);
    const inc = [
      // Onda 30p (D619) · sem alvo de terceiro não há portão de licença a faltar: nenhuma incógnita nasce dele.
      ...(!p.tem_alvo_terceiro ? [] : !p.nivel ? [{ origem: 'portão', texto: 'portão de licença ainda não preenchido (nível de clean-room e por quê)' }] : p.nivel.nivel === 'PARA' ? [{ origem: 'portão', texto: 'nível PARA: há cláusula que trava o estudo; espera a sua decisão' }] : []),
      ...[...new Set(p.portoes_recusados.map((x) => x.qual))].map((qual) => ({ origem: 'portão', texto: `${qual} foi pedido e recusado: pede decisão própria` })),
      ...itensDasSecoes(proposta, /precisaria baixar/).map((texto) => ({ origem: 'PROPOSTA.md · Precisaria baixar', texto })),
      ...[['PROPOSTA.md', proposta], ['VERIFICACAO.md', verificacao], ['ESPEC.md', espec]].flatMap(([nome, txt]) => itensDasSecoes(txt, RE_ABERTO).map((texto) => ({ origem: nome, texto }))),
      ...achados.filter((a) => !a.tem_evidencia).map((a) => ({ origem: 'ABSORCAO.md', texto: `achado ${a.n} sem evidência: ${a.ideia}`.slice(0, TETO.linha) })),
      ...(p.despacho && verificacao === null ? [{ origem: 'entrega', texto: 'sem prova: VERIFICACAO.md ainda não existe' }] : []),
      ...(p.entrega?.estado === 'recusada' ? (p.entrega.motivos || []).map((m) => ({ origem: 'entrega recusada', texto: celula(m) })) : []),
      ...(p.passou_do_teto ? [{ origem: 'tempo', texto: 'o estudo passou do teto de tempo: espera a sua decisão (estender ou parar)' }] : []),
    ].slice(0, TETO.incognitas);
    const parado = Boolean(p.despacho) && !p.em_andamento && !p.fim;
    return {
      caso: p.id, pasta: p.pasta, titulo: p.apelido, estado: p.passo, esperando_voce: p.esperando_voce, aberto_em: p.aberto_em, fim: p.fim, veredito: p.veredito, avisos: p.avisos,
      alvo: { tipo: p.tipo, tipo_nome: t.nome, confidencial: p.confidencial, risco: p.risco, ja_visto: p.ja_visto, contexto: 'alvo/CONTEXTO_NAO_CONFIAVEL.md',
        // nome, endereço e caminho vêm de fora: a tela mostra como texto
        itens: p.itens.map((i) => ({ n: i.n, origem: i.origem, tipo: i.tipo, tipo_nome: TIPOS[i.tipo]?.nome ?? i.tipo, nome: i.nome ?? null, dominio: i.dominio ?? null, tamanho: i.tamanho ?? null, sha256: i.sha256, guardado: i.guardado ?? null, risco: i.risco, licenca: i.licenca?.texto ?? null, nao_confiavel: ['nome', 'dominio'] })) },
      brief: { intencao: p.intencao, intencao_nome: INTENCOES[p.intencao]?.nome ?? p.intencao, ate_onde: p.ate_onde ? ATE_ONDE[p.ate_onde] : null, nao_fazer: [].concat(p.nao_fazer ?? []).filter((n) => n && n !== 'nada').map((n) => NAO_FAZER[n]).join('; ') || null, /* onda 18i: lista ou um id */ o_que_melhorar: p.melhorar ? 'digitado na tela; guardado em alvo/CONTEXTO_NAO_CONFIAVEL.md' : null,
        tem_alvo_terceiro: p.tem_alvo_terceiro, // onda 30p (D619): a tela usa para não mostrar "falta o portão" numa ideia sem alvo de terceiro
        nivel: p.nivel ? { nivel: p.nivel.nivel, nome: NIVEIS[p.nivel.nivel], confere: p.nivel.confere } : null, briefing: v.arquivos.includes('BRIEFING.md') ? { arquivo: 'BRIEFING.md', sha: p.despacho?.briefing_sha ?? null } : null,
        lancador: p.despacho?.lancador ?? null, local: p.despacho?.local ?? null, teto_minutos: p.despacho ? Math.round(p.despacho.teto_ms / 60000) : null, frase: v.frase },
      plano: { arquivo: 'PLANO.md', sha: p.plano.sha, aprovado: p.plano.aprovado, aprovado_em: p.plano.aprovado_em, ajustado: p.plano.ajustado, passos: v.linha_do_tempo },
      achados: { arquivo: absorcao === null ? null : 'ABSORCAO.md', itens: achados, sem_evidencia: achados.filter((a) => !a.tem_evidencia).length, confiavel: 'conteúdo não confiável: escrito pela sessão' },
      incognitas: inc,
      entrega: { estado: p.entrega?.estado ?? (p.despacho ? 'esperando' : 'não despachado'), desfecho: p.entrega?.desfecho ?? null, veredito: p.veredito, motivos: p.entrega?.motivos ?? [], agora: v.entrega_agora,
        arquivos: v.arquivos, candidatos_memoria: v.candidatos.map((c) => ({ indice: c.indice, titulo: c.titulo, evidencia: c.evidencia, proposto: c.proposto })) },
      // o que a tela pode oferecer agora (a decisão continua em cada rota de escrita)
      pode: { parar: p.em_andamento, retomar: parado && p.plano.aprovado, despachar: !p.despacho && p.plano.aprovado && !p.fim, seletor: v.seletor },
    };
  }

  return {
    caderno,
    // corpo: { texto } · devolve o cartão de reconhecimento e o pedido de abertura PRONTO para a tela confirmar; nenhum caso nasce aqui.
    comando(c = {}) {
      const cmd = comandoPredador(c.texto, { home }) ?? recusa(400, 'isto não é o comando /predador');
      const r = predador.reconhecer(cmd);
      // onda 21: a abertura exige a marca do texto exato (18n). O cartão mostra esse texto (`texto_exato`) e o clique em "Abrir caso" manda a marca dele.
      const texto_exato = textoDoCaso(cmd.itens);
      return { feito: 'Predador: comando reconhecido (nenhum caso criado; nada foi enviado a modelo)', comando: 'predador', ...r, texto_exato,
        abrir: { rota: `${P}/abrir`, corpo: texto_exato ? { ...cmd, texto_confirmado: confirmacaoDoTexto(cmd.itens) } : cmd } };
    },
    // Retomar só existe para caso que já foi despachado e está parado; os portões e a confirmação são os de `despachar`.
    async retomar(c = {}) {
      const p = (await predador.caso(c.caso)).caso;
      if (!p.despacho) recusa(409, 'este caso ainda não foi despachado: não há o que retomar');
      if (p.em_andamento) recusa(409, 'este caso já está em andamento');
      return predador.despachar(c);
    },
  };
}

export function registrar(roteador, sessao, predador) {
  roteador.leitura(`${P}/caderno`, (q) => sessao.caderno(q.get('id') ?? recusa(400, 'falta o id do caso')));
  roteador.escrita(`${P}/comando`, (c) => sessao.comando(c));
  roteador.escrita(`${P}/parar`, (c) => predador.encerrar(c));
  roteador.escrita(`${P}/retomar`, (c) => sessao.retomar(c));
  return sessao;
}
