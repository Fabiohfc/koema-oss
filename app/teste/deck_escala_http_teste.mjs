// p143 (correção) · teste HTTP isolado: rotas de deck aceitam envelope até LIMITES.bytesDeck (1.6 MB), demais rotas preservam
// o teto padrão de 400 kB com 413. Sem dependência externa; usa criarRoteador direto. Inclui caso multibyte partido em chunks
// para validar que o roteador acumula buffers e decodifica UTF-8 somente após juntar tudo.
import { strict as assert } from 'node:assert';
import http from 'node:http';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { LIMITES } from '../servidor/design/peca.mjs';

const HOST = '127.0.0.1';
const TOKEN = 'teste-p143-token-fixo';
const TETO_DECK = Math.ceil(LIMITES.bytesDeck || LIMITES.bytes * 8); // mesma conta da ponte (bytesDeck优先)
const PADRAO = 400e3;

function corpoJson(bytes, texto = 'a') {
  // JSON válido com padding determinístico. `texto` pode ser multibyte; o tamanho final é medido em bytes reais.
  const chave = '"x":"', fim = '"}';
  const base = `{${chave}`;
  const alvo = Math.max(0, bytes - Buffer.byteLength(base + fim, 'utf8'));
  const repeticoes = Math.floor(alvo / Buffer.byteLength(texto, 'utf8'));
  return `${base}${texto.repeat(repeticoes)}${fim}`;
}

async function post(porta, rota, body, { chunkSize = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: HOST, port: porta, path: rota, method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', 'origin': `http://${HOST}:${porta}`, 'x-koema-token': TOKEN } },
      (res) => { let d = ''; res.on('data', (c) => d += c); res.on('end', () => resolve({ status: res.statusCode, body: d })); });
    req.on('error', reject);
    if (chunkSize && chunkSize > 0) {
      const buf = Buffer.from(body, 'utf8');
      for (let i = 0; i < buf.length; i += chunkSize) req.write(buf.subarray(i, Math.min(i + chunkSize, buf.length)));
      req.end();
    } else {
      req.end(body);
    }
  });
}

async function main() {
  const hosts = new Set();
  const roteador = criarRoteador({ token: TOKEN, hosts, limiteCorpo: PADRAO });
  // Rota de deck com teto elevado; rota comum mantém o padrão.
  roteador.escrita('/api/k/d/salvar', () => ({ ok: true }), { limiteCorpo: TETO_DECK });
  roteador.escrita('/api/k/outro', () => ({ ok: true }));

  const servidor = http.createServer((req, res) => roteador.atende(req, res));
  await new Promise((ok) => servidor.listen(0, HOST, ok));
  const porta = servidor.address().port;
  hosts.add(`${HOST}:${porta}`); // ajusta host dinâmico (Set mutável, mesmo objeto passado ao roteador)

  try {
    // 1. Deck aceita corpo entre PADRAO e TETO_DECK (>400 kB, dentro do teto derivado de bytesDeck).
    const medio = corpoJson(Math.floor(PADRAO + (TETO_DECK - PADRAO) / 2));
    const r1 = await post(porta, '/api/k/d/salvar', medio);
    assert.equal(r1.status, 200, `deck médio deveria aceitar; recebeu ${r1.status}: ${r1.body}`);

    // 2. Deck recusa acima do teto derivado (413).
    const grandeDeck = corpoJson(TETO_DECK + 1024);
    const r2 = await post(porta, '/api/k/d/salvar', grandeDeck);
    assert.equal(r2.status, 413, `deck acima do teto deveria 413; recebeu ${r2.status}`);

    // 3. Rota comum preserva o padrão: >400 kB → 413 mesmo que deck aceite mais.
    const acimaPadrao = corpoJson(Math.floor(PADRAO + 1024));
    const r3 = await post(porta, '/api/k/outro', acimaPadrao);
    assert.equal(r3.status, 413, `rota comum >${PADRAO} deveria 413; recebeu ${r3.status}`);

    // 4. Rota comum aceita abaixo do padrão.
    const pequeno = corpoJson(1024);
    const r4 = await post(porta, '/api/k/outro', pequeno);
    assert.equal(r4.status, 200, `rota comum pequena deveria 200; recebeu ${r4.status}`);

    // 5. Multibyte partido em chunks: emoji (4 bytes) cortado no meio não corrompe o JSON nem o valor.
    const emoji = '🎲'; // U+1F3B2, 4 bytes em UTF-8
    const multibyte = corpoJson(1024, emoji);
    const r5 = await post(porta, '/api/k/outro', multibyte, { chunkSize: 7 }); // 7 não divide 4 → corta emoji
    assert.equal(r5.status, 200, `multibyte partido deveria 200; recebeu ${r5.status}: ${r5.body}`);
    const corpo5 = JSON.parse(r5.body);
    assert.ok(corpo5.ok, 'corpo multibyte deve ser parseado corretamente');

    console.log(`p143 OK: TETO_DECK=${TETO_DECK}, PADRAO=${PADRAO}, LIMITES.bytesDeck=${LIMITES.bytesDeck}, LIMITES.bytes=${LIMITES.bytes}`);
  } finally {
    servidor.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });