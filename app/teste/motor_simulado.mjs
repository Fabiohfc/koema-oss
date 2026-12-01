// Motor de mentira para testar a linha do tempo da Conversa SEM usar a GPU: imita o llama-swap (/running, /v1/models)
// e devolve um roteiro fixo em /v1/chat/completions: 1ª rodada pede 2 ferramentas (uma inexistente, para ver a falha), 2ª responde em Markdown.
import http from 'node:http';
// SIM_ATRASO_MS: pausa entre pedaços (para testar fila e interrupção); SIM_PORTA: porta (padrão 3033).
const ATRASO = Number(process.env.SIM_ATRASO_MS || 0), dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const sse = async (res, objs) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const o of objs) { if (ATRASO) await dorme(ATRASO); if (res.destroyed) return; res.write(`data: ${JSON.stringify(o)}\n\n`); } res.end('data: [DONE]\n\n'); };
const d = (delta, extra = {}) => ({ choices: [{ delta }], ...extra });
const MODELOS = { 'simulado-teste': 'Motor simulado (teste, sem GPU)', 'simulado-rapido': 'Simulado rápido (teste)', 'simulado-grande': 'Simulado grande (teste)' };
let emUso = 'simulado-teste';
http.createServer(async (req, res) => {
  const sobe = /^\/upstream\/([\w.-]+)\/health$/.exec(req.url);
  if (sobe) { if (MODELOS[sobe[1]]) setTimeout(() => { emUso = sobe[1]; }, Number(process.env.SIM_CARGA_MS || 4000)); return res.end('{}'); }
  if (req.url === '/running') return res.end(JSON.stringify({ running: [{ model: emUso, name: MODELOS[emUso], state: 'ready', ttl: 0, proxy: '' }] }));
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: Object.entries(MODELOS).map(([id, name]) => ({ id, name, status: { value: id === emUso ? 'loaded' : 'unloaded' } })) }));
  let b = ''; for await (const p of req) b += p;
  const msgs = JSON.parse(b || '{}').messages || [];
  if (!msgs.some((m) => m.role === 'tool')) return sse(res, [
    d({ reasoning_content: 'A pergunta depende do estado atual das sessões. Vou consultar os agentes e o quadro antes de responder.' }),
    d({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'agentes', arguments: '{}' } }] }),
    d({ tool_calls: [{ index: 1, id: 'c2', function: { name: 'apagar_tudo', arguments: '{"alvo":"teste"}' } }] })]);
  const ag = JSON.parse(msgs.find((m) => m.role === 'tool').content.replace(/…$/, '') .match(/^\[.*\]$/s)?.[0] || '[]');
  const paradas = ag.filter((a) => a.parada_esperando_tecla).map((a) => a.nome);
  sse(res, [d({ content: `**${paradas.length} de ${ag.length} sessões** estão paradas esperando uma tecla sua` }), d({ content: paradas.length ? `:\n\n${paradas.map((n) => `- \`${n}\``).join('\n')}\n\n` : '.\n\n' }),
    d({ content: 'A segunda ferramenta que tentei *não existe* e não rodou.' }, { timings: { predicted_per_second: 11.5, predicted_n: 40, prompt_n: 1960 } })]);
}).listen(Number(process.env.SIM_PORTA || 3033), '127.0.0.1');
