// OD190 · auth portado de apps/daemon/src/api-token-auth.ts e server.ts:3320-3360
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizationTokenOk, exigirTokenHost, flagVerdadeira, peerLoopback } from '../servidor/seguranca/host_auth.mjs';

describe('OD190 · autenticação da ponte', () => {
  test('Bearer e Basic válido aceitam o token; Basic exige open-design', () => {
    assert.equal(authorizationTokenOk('Bearer token-sintetico', 'token-sintetico'), true);
    const credencial = Buffer.from('open-design:token-sintetico').toString('base64');
    assert.equal(authorizationTokenOk(`Basic ${credencial}`, 'token-sintetico'), true);
    assert.equal(authorizationTokenOk(`Basic ${Buffer.from('outro:token-sintetico').toString('base64')}`, 'token-sintetico'), false);
  });

  test('token remoto aceita ASCII imprimível com espaços internos e recusa Unicode na subida', () => {
    assert.doesNotThrow(() => exigirTokenHost('0.0.0.0', { KOEMA_UI_TOKEN: 'x$\'y-tok' }));
    assert.doesNotThrow(() => exigirTokenHost('0.0.0.0', { KOEMA_UI_TOKEN: 'a b' }));
    assert.throws(() => exigirTokenHost('127.0.0.1', { KOEMA_UI_TOKEN: 'tökén-1' }), /printable ASCII/);
  });

  test('loopback considera o endereço do peer, inclusive IPv4 mapeado em IPv6', () => {
    for (const ip of ['127.0.0.1', '127.9.8.7', '::1', '::ffff:127.0.0.1']) {
      assert.equal(peerLoopback(ip), true, ip);
    }
    assert.equal(peerLoopback('192.0.2.20'), false);
  });

  test('a exceção aceita 1, true, yes e on sem diferenciar caixa ou espaços', () => {
    for (const flag of ['1', 'true', ' YES ', 'On']) assert.equal(flagVerdadeira(flag), true, flag);
    for (const flag of ['', '0', 'false', undefined]) assert.equal(flagVerdadeira(flag), false, String(flag));
  });
});
