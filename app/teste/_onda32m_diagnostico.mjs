// Onda 32m (item 1) · DIAGNÓSTICO MEDIDO, antes/depois. Roda as duas entregas (assinatura e harness local) para 4
// perguntas, com o cofre sintético de ~40 notas (6 de "hoje") e 3 conversas anteriores do mesmo dia. Compara o
// comportamento ANTES da onda 32m (reconstruído do texto literal que estava no código — ver antes/HUNKS_ANTES.md)
// com o comportamento DEPOIS (o código real deste diretório, já corrigido).
// Rodar: node teste/_onda32m_diagnostico.mjs   (sem rede; escreve só em tmp_testes/onda32m_exp)
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarnessContinuo, montar } from '../servidor/harness/contexto/contexto.mjs';
import { motorRoteiro } from '../servidor/harness/contexto/medicao.mjs';
import { SISTEMA } from '../servidor/harness/harness.mjs';
import { gerarVault, plantarConversasDeHoje, relogioDe, fmtData, diaMs } from './_onda32m_vault.mjs';

const BASE = fs.mkdtempSync(path.join(process.env.KOEMA_TESTE_TMP || os.tmpdir(), 'onda32m-diagnostico-'));
// `intervaloDeData` (contexto.mjs) usa `new Date()` (o relógio REAL) como "hoje" — não dá para injetar um relógio de
// mentira nela sem mexer na função de produção. Por isso o cofre sintético é gerado em cima do dia REAL de hoje, às 9h
// (nunca depois das 9h: as perguntas deste diagnóstico "acontecem" sempre à tarde do mesmo dia, nunca viram a meia-noite).
const HOJE = new Date(); HOJE.setHours(9, 0, 0, 0);
const HUB = path.join(BASE, 'hub'); gerarVault(HUB, HOJE);

// ---- ferramenta `koema_recall` ANTES da onda 32m (texto literal do código antigo, ver antes/HUNKS_ANTES.md) ----
function buscarNotasBruto(q, limite = 6) {
  const termos = [...new Set((String(q).toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) || []))].slice(0, 10);
  const notas = fs.readdirSync(HUB).filter((f) => f.endsWith('.md')).map((f) => {
    const texto = fs.readFileSync(path.join(HUB, f), 'utf8'), fm = /^---\n([\s\S]*?)\n---/.exec(texto)?.[1] || '';
    return { id: f.slice(0, -3), texto, baixo: texto.toLowerCase(), data: /^date:\s*(\d{4}-\d{2}-\d{2})/m.exec(fm)?.[1] || null,
      tag: /^tags:\s*\[?\s*([\w-]+)/m.exec(fm)?.[1] || 'nota', desc: (/^description:\s*"?(.*?)"?\s*$/m.exec(fm)?.[1] || '').slice(0, 300) };
  });
  if (!termos.length) return [];
  return notas.map((n) => { const nome = termos.filter((t) => n.id.toLowerCase().includes(t)).length, corpo = termos.filter((t) => n.baixo.includes(t)).length;
    return nome || corpo >= Math.min(2, termos.length) ? { n, pontos: nome * 30 + corpo * 10 } : null; }).filter(Boolean)
    .sort((a, b) => b.pontos - a.pontos).slice(0, limite).map(({ n }) => ({ id: n.id, tag: n.tag, data: n.data, desc: n.desc }));
}
const koema_recall_ANTES = { descricao: 'memória (antes)', parametros: { query: { type: 'string' } },
  roda: ({ query }) => buscarNotasBruto(query).map((r) => ({ id: r.id, tipo: r.tag, data: r.data, trecho: (r.desc || '').slice(0, 260) })), // ANTES: só a descrição (título), nunca o corpo
  resumo: () => 'notas (antes)' };
// ---- ferramenta `koema_recall` DEPOIS da onda 32m · chama a função de PRODUÇÃO de verdade (não uma reimplementação):
// `buscarNotasLocais` (servidor/identidade/memoria_local.mjs) é exatamente o caminho portátil real, já com o fallback
// por data (item 3) e o trecho do corpo (item 2). ----
import { buscarNotasLocais } from '../servidor/identidade/memoria_local.mjs';
const koema_recall_DEPOIS = { descricao: 'memória (depois)', parametros: { query: { type: 'string' } },
  roda: ({ query }) => buscarNotasLocais(HUB, query, 6).map((r) => ({ id: r.id, tipo: r.tag, data: r.data, trecho: (r.trecho || r.desc || '').slice(0, 1100) })),
  resumo: () => 'notas (depois)' };

let n = 0;
function mundo(koema_recall, extraCfg = {}) {
  const casa = path.join(BASE, `casa${++n}`); fs.mkdirSync(path.join(casa, 'Koema-area'), { recursive: true });
  const relogio = relogioDe(HOJE), r = motorRoteiro({ janela: 6000, razao: 0.25 });
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz: path.join(casa, 'Koema-area'), home: casa, agora: () => relogio.t,
    motor: r.motor, leitura: { koema_recall }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true, dado: {} }) },
    contexto: { lembrarDoHub: true, ...extraCfg } });
  plantarConversasDeHoje(h, relogio, HOJE);
  relogio.t = new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate(), 20, 0, 0).getTime(); // a pergunta "acontece" às 20h do MESMO dia (nunca vira a meia-noite)
  return { h, r, relogio, id: h.novaSessao().sessao };
}

const PERGUNTAS = ['o que fizemos hoje', 'o que fizemos ontem', 'o que decidimos sobre o rateio de P&D', 'qual é a regra para medir o churn'];

async function rodarAssinatura(koema_recall, pergunta) {
  const { h, id } = mundo(koema_recall);
  const bloco = await h.lembrancasParaFora(id, pergunta, { pode: (t) => !/reservado/i.test(t.texto) });
  return { caminho: 'assinatura', pergunta, bloco, tamanho: bloco ? bloco.length : 0 };
}
async function rodarLocal(koema_recall, pergunta) {
  const { h, r, id } = mundo(koema_recall, { entregaAtiva: true });
  r.passos.push([{ tipo: 'texto', delta: 'Vendo o que encontrei.' }]);
  h.enviar(id, pergunta); await h.espera(id);
  const ev = h.logDe(id).eventos(), e = ev.findLast((x) => x.type === 'memory.delivered');
  const pedido = r.pedidos.at(-1)?.mensagens || montar(ev, SISTEMA.leitura, h.config);
  const texto = pedido.map((m) => m.content || '').join('\n');
  const bloco = (texto.match(/\[LEMBRANÇAS[\s\S]*?\[\/LEMBRANÇAS\]/) || [null])[0];
  return { caminho: 'local (harness)', pergunta, bloco, tamanho: bloco ? bloco.length : 0, evento: e ? { itens: e.payload.itens?.length ?? 0, periodo: e.payload.periodo ?? null, tem_resumo_dia: Boolean(e.payload.resumo_dia) } : null };
}

function titulosDe(bloco) { if (!bloco) return []; return [...bloco.matchAll(/\((?:outra conversa "([^"]*)"|esta conversa|memória de longo prazo, nota)[^)]*\)/g)].map((m) => m[1] || '(nota/local)'); }

const saida = { gerado_em: new Date().toISOString(), hub: HUB, hoje: fmtData(HOJE), perguntas: [] };
for (const pergunta of PERGUNTAS) {
  const linha = { pergunta, antes: {}, depois: {} };
  for (const [rotulo, rec] of [['antes', koema_recall_ANTES], ['depois', koema_recall_DEPOIS]]) {
    const assin = await rodarAssinatura(rec, pergunta);
    const local = await rodarLocal(rec, pergunta);
    linha[rotulo] = { assinatura: { tamanho: assin.tamanho, titulos: titulosDe(assin.bloco), corpo_amostra: assin.bloco ? assin.bloco.slice(0, 220) : null },
      local: { tamanho: local.tamanho, titulos: titulosDe(local.bloco), evento: local.evento, corpo_amostra: local.bloco ? local.bloco.slice(0, 220) : null } };
  }
  saida.perguntas.push(linha);
}
const OUT = path.join(path.dirname(fileURLToPath(new URL(import.meta.url))), '..', '..', 'tmp_testes', 'onda32m_exp');
fs.writeFileSync(path.join(OUT, 'diagnostico.json'), JSON.stringify(saida, null, 2));
console.log(JSON.stringify(saida, null, 2));

// Dump do texto INTEIRO (sem corte de amostra) do caminho "depois", para citar no RELATORIO.md sem adivinhar pelo corte de 220 chars.
let cheio = '';
for (const pergunta of PERGUNTAS) {
  const assin = await rodarAssinatura(koema_recall_DEPOIS, pergunta), local = await rodarLocal(koema_recall_DEPOIS, pergunta);
  cheio += `\n${'='.repeat(90)}\nPERGUNTA: ${pergunta}\n--- assinatura (entregaParaFora) ---\n${assin.bloco ?? '(nenhum bloco — nada entregue)'}\n`
    + `--- local/harness (entrega, dentro do [ESTADO]) ---\n${local.bloco ?? '(nenhum bloco — nada entregue)'}\n`;
}
fs.writeFileSync(path.join(OUT, 'diagnostico_full_depois.txt'), cheio);
fs.rmSync(BASE, { recursive: true, force: true });
