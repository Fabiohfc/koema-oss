// Rotas de importação de sessões externas e busca no histórico.
// GET /api/k/h/importar-historico/previa · POST /api/k/h/importar-historico · GET /api/k/h/busca-historico
// Onda 18f (C9): (1) a ponte passa o harness (antes não passava: as rotas quebravam); (2) a pasta lida é a do servidor, nunca a do pedido
// (antes `baseDir` vinha do corpo: qualquer pasta da máquina); (3) prévia antes de importar e importação com confirmação, só das escolhidas.
import { lerClaudeCode, lerCodex, importarParaHarness } from './importador.mjs';
import { construirIndice, buscarNoIndice } from './busca_memoria.mjs';
import { exigeConfirmacao, recusa } from '../onda2/comum.mjs';

let indiceCache = null;
let indiceVersao = -1;
const ORIGENS = { 'claude-code': 'Claude Code', codex: 'Codex' };

function indiceAtual(harness) {
  // Reconstrói se o número de sessões mudou (sinal simples de invalidação).
  const versao = harness.sessoes().length;
  if (!indiceCache || versao !== indiceVersao) {
    indiceCache = construirIndice(harness);
    indiceVersao = versao;
  }
  return indiceCache;
}

export function registrarImportacao(roteador, harness, { dirs = {} } = {}) {
  const externas = (origem = 'todas') => [...(origem === 'claude-code' || origem === 'todas' ? lerClaudeCode(dirs.claude || null) : []), ...(origem === 'codex' || origem === 'todas' ? lerCodex(dirs.codex || null) : [])]
    .filter((s) => s.mensagens.length).sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 200);
  const chave = (s) => `${s.origem}:${s.id}`;
  const jaImportadas = () => new Set(harness.sessoes().map((s) => harness.logDe(s.sessao).eventos().find((e) => e.type === 'ui.importada')?.payload).filter(Boolean).map((p) => `${p.origem}:${p.id_original}`));
  roteador.leitura('/api/k/h/importar-historico/previa', (q) => {
    const ja = jaImportadas();
    const sessoes = externas(q.get('origem') || 'todas').map((s) => ({ chave: chave(s), origem: s.origem, programa: ORIGENS[s.origem], em: s.em, mensagens: s.mensagens.length,
      titulo: String(s.mensagens.find((m) => m.role === 'user')?.content || '').replace(/\s+/g, ' ').slice(0, 100), ja_importada: ja.has(chave(s)) }));
    return { sessoes, novas: sessoes.filter((s) => !s.ja_importada).length };
  });
  roteador.escrita('/api/k/h/importar-historico', (corpo) => {
    const lista = Array.isArray(corpo?.chaves) ? corpo.chaves.filter((c) => typeof c === 'string').slice(0, 200) : recusa(400, 'escolha as conversas a importar (lista "chaves")');
    if (!lista.length) recusa(400, 'nenhuma conversa escolhida');
    const todas = externas('todas'), escolhidas = todas.filter((s) => lista.includes(chave(s)));
    if (!escolhidas.length) recusa(404, 'nenhuma das conversas escolhidas foi encontrada');
    const ja = jaImportadas(), novas = escolhidas.filter((s) => !ja.has(chave(s)));
    exigeConfirmacao(corpo, [`Importar ${novas.length === 1 ? '1 conversa' : `${novas.length} conversas`} para a lista de conversas da Koema (só leitura dos originais; nada é apagado nem mudado neles).`,
      ...novas.slice(0, 20).map((s) => `${ORIGENS[s.origem]}: ${String(s.mensagens.find((m) => m.role === 'user')?.content || s.id).replace(/\s+/g, ' ').slice(0, 60)} (${s.mensagens.length} mensagens)`),
      ...(novas.length > 20 ? [`e mais ${novas.length - 20}`] : []), ...(escolhidas.length > novas.length ? [`${escolhidas.length - novas.length === 1 ? '1 já estava importada e fica' : `${escolhidas.length - novas.length} já estavam importadas e ficam`} como está.`] : [])].join('\n'));
    const resultados = escolhidas.map((s) => importarParaHarness(harness, s)).filter(Boolean);
    indiceVersao = -1; // invalida o índice da busca
    const importadas = resultados.filter(r => !r.ja_estava).length;
    return { feito: importadas === 1 ? '1 conversa importada' : `${importadas} conversas importadas`, importadas, ja_existentes: resultados.filter(r => r.ja_estava).length, total_processado: escolhidas.length, sessoes: resultados };
  });

  roteador.leitura('/api/k/h/busca-historico', (q) => {
    const termo = q.get('q');
    try {
      return buscarNoIndice(indiceAtual(harness), termo);
    } catch (e) {
      if (e.status) recusa(e.status, e.message);
      throw e;
    }
  });
}
