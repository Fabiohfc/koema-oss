import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sobe } from './_servidor_vivo.mjs';

test('ponte sem modo de ensaio aceita aprovação móvel válida e rejeita sessão revogada', async () => {
  const ponte = await sobe({ servidor: process.env.KOEMA_TESTE_SERVIDOR });
  try {
    const sessao = crypto.randomBytes(32).toString('base64url');
    const hash = crypto.createHash('sha256').update(sessao).digest('hex');
    const arquivo = path.join(ponte.casa, '.koema/celular/estado.json');
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, JSON.stringify({ sessoes: { [hash]: { expira: Date.now() + 60000 } } }), { mode: 0o600 });
    const headers = { 'x-koema-celular-sessao': sessao, 'x-koema-origem': 'mobile-prova' };
    const prefixo = '/api/k/o2/confirmar';
    assert.equal((await ponte.pede('GET', prefixo + '/modo')).dado.http_libera, false);
    assert.equal((await ponte.pede('GET', prefixo + '/modo', undefined, headers)).dado.http_libera, true);
    const previa = await ponte.pede('POST', '/api/k/o2/prefs/confiar-pastas', { ligada: true }, headers);
    assert.equal(previa.status, 428);
    const pedido = previa.dado.pedido;
    assert.equal((await ponte.pede('POST', prefixo + '/abrir', { pedido }, headers)).status, 200);
    const liberacao = await ponte.pede('POST', prefixo + '/liberar', { pedido }, headers);
    assert.equal(liberacao.status, 200);
    assert.equal((await ponte.pede('POST', '/api/k/o2/prefs/confiar-pastas', { ligada: true, confirmacao: liberacao.dado.token }, headers)).status, 200);
    fs.writeFileSync(arquivo, JSON.stringify({ sessoes: {} }), { mode: 0o600 });
    assert.equal((await ponte.pede('GET', prefixo + '/modo', undefined, headers)).dado.http_libera, false);
  } finally {
    await ponte.fecha();
    fs.rmSync(ponte.base, { recursive: true, force: true });
  }
});
