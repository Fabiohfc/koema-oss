// Onda 18g/18h (P1-1/P1-3) · prova HTTP contra a ponte de verdade: um processo do mesmo usuário que tem o token da sessão (GET /) não
// consegue liberar a confirmação. Onda 18h: não existe mais socket da chave (a 6ª auditoria roubou a da 18g com connect + fork + exec);
// a chave só chega à ponte pelo pipe herdado do processo que a subiu (o app). Ponte sem pai que entregou chave recusa liberar.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sobe } from './_servidor_vivo.mjs';

const ROTA = '/api/k/o2/prefs/confiar-pastas';
const procuraChaveNoDisco = (raiz) => {
  const achados = [];
  const anda = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) anda(p); else if (n.isFile() && /^[0-9a-f]{64}\s*$/.test(fs.readFileSync(p, 'utf8').slice(0, 80))) achados.push(p); } };
  anda(raiz); return achados;
};
const sockets = (raiz) => { const a = []; const anda = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) anda(p); else if (n.isSocket()) a.push(p); } }; anda(raiz); return a; };

test('18h P1-3: ponte sem pai que entregou chave: token da sessão + 428 + abrir + liberar → 403; não há socket da chave; nada gravado', async () => {
  const p = await sobe();
  try {
    assert.match(p.token, /^[0-9a-f]{64}$/, '(a) GET / entrega o token da sessão (qualquer processo local o pega)');
    const b = await p.pede('POST', ROTA, { ligada: true });
    assert.equal(b.status, 428, '(b) ligar pede confirmação'); assert.match(b.dado.pedido, /^[0-9a-f]{32}$/);
    assert.deepEqual(procuraChaveNoDisco(p.base), [], '(c) nenhum arquivo com cara de chave');
    assert.deepEqual(sockets(p.base), [], '(c) nenhum socket da chave para pedir (nem na pasta de execução)');
    assert.equal((await p.pede('POST', '/api/k/o2/confirmar/abrir', { pedido: b.dado.pedido })).status, 200, '(d) abrir só marca');
    for (const chave of [undefined, '', 'f'.repeat(64), p.token]) {
      const e = await p.pede('POST', '/api/k/o2/confirmar/liberar', { pedido: b.dado.pedido }, chave === undefined ? {} : { 'x-koema-app': chave });
      assert.equal(e.status, 403, `(e) liberar sem a chave do app: 403 (cabeçalho ${chave === undefined ? 'ausente' : JSON.stringify(chave.slice(0, 6))})`); assert.equal(e.dado.token, undefined);
    }
    const f = await p.pede('POST', ROTA, { ligada: true, confirmacao: 'cf_' + 'a'.repeat(48) });
    assert.equal(f.status, 428, '(f) sem token liberado, a gravação não acontece');
    assert.match(p.log(), /sem chave do app/);
  } finally { await p.fecha(); }
});

test('18h P1-3: a ponte filha recebe a chave pelo pipe herdado e libera com ela; a chave não toca o disco nem o ambiente', async () => {
  const chave = crypto.randomBytes(32).toString('hex');
  const p = await sobe({ chave });
  try {
    assert.match(p.log(), /chave recebida do app/);
    assert.deepEqual(sockets(p.base), [], 'sem socket');
    assert.deepEqual(procuraChaveNoDisco(p.base), [], 'sem arquivo de chave');
    const b = await p.pede('POST', ROTA, { ligada: true }); await p.pede('POST', '/api/k/o2/confirmar/abrir', { pedido: b.dado.pedido });
    assert.equal((await p.pede('POST', '/api/k/o2/confirmar/liberar', { pedido: b.dado.pedido }, { 'x-koema-app': 'f'.repeat(64) })).status, 403, 'chave errada: 403');
    const b2 = await p.pede('POST', ROTA, { ligada: true }); await p.pede('POST', '/api/k/o2/confirmar/abrir', { pedido: b2.dado.pedido });
    const l = await p.pede('POST', '/api/k/o2/confirmar/liberar', { pedido: b2.dado.pedido }, { 'x-koema-app': chave });
    assert.equal(l.status, 200); const g = await p.pede('POST', ROTA, { ligada: true, confirmacao: l.dado.token });
    assert.equal(g.status, 200, JSON.stringify(g.dado));
  } finally { await p.fecha(); }
});
