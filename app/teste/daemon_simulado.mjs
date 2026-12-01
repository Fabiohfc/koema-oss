// WhatsApp de mentira para o ensaio da Caixa de entrada: imita o daemon (status, buscar, ler, enviar) com contatos inventados.
// Nada sai deste processo: `enviar` só conta e devolve o que recebeu. DAEMON_PORTA (padrão 3034), DAEMON_ATRASO_MS (padrão 0, por leitura).
import http from 'node:http';
const agora = Date.now(), h = 3600e3;
const CONTATOS = [
  ['5500000000001@c.us', 'Ana Exemplo', 'Oi! Você consegue me mandar a ata da reunião de ontem?', 1],
  ['5500000000002@c.us', 'Bruno Teste', 'Pode confirmar se quinta às 10h funciona para você?', 3],
  ['5500000000003@c.us', 'Carla Fictícia', 'Segue o comprovante. Obrigada!', 7],
  ['5500000000004@c.us', 'Diego Modelo', 'Quando tiver um tempo, me liga?', 26],
  ['5500000000005@c.us', 'Elisa Amostra', 'Combinado, até lá.', 50],
];
let enviados = 0, reinicios = 0;
const respondidos = new Set();
const ATRASO = Number(process.env.DAEMON_ATRASO_MS || 0);
http.createServer(async (req, res) => {
  let b = ''; for await (const p of req) b += p;
  const c = JSON.parse(b || '{}'), ok = (d) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
  if (req.url === '/status') return ok({ estado: 'ready', eu: '5500000000000@c.us', simulado: true, enviados, reinicios });
  if (req.url === '/reiniciar') { reinicios++; return ok({ reiniciado: true, reinicios }); } // rodada 10: "reconectar" do ensaio só conta aqui
  if (req.url === '/buscar') return ok({ itens: CONTATOS.map(([id, nome, , horas]) => ({ id, tipo: 'conversa', nome, ts: Math.round((agora - horas * h) / 1000) })) });
  if (req.url === '/ler') { if (ATRASO) await new Promise((r) => setTimeout(r, ATRASO)); const x = CONTATOS.find(([id]) => id === c.chat); return ok({ mensagens: x ? [{ id: `${x[0] === '5500000000005@c.us' || respondidos.has(x[0]) ? 'true' : 'false'}_${x[0]}_M1`, quando: new Date(agora - x[3] * h).toISOString(), tipo: 'chat', texto: x[2] }] : [] }); }
  if (req.url === '/enviar') { enviados++; respondidos.add(c.chat); return ok({ enviado: true, nome: CONTATOS.find(([id]) => id === c.chat)?.[1] || 'você', texto_final: c.texto }); }
  res.writeHead(404); res.end('{}');
}).listen(Number(process.env.DAEMON_PORTA || 3034), '127.0.0.1');
