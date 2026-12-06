// D1043 · núcleo do hub: celular, computador e servidor próprio convergem; destino só recebe a categoria escolhida;
// memória editada nos dois lados fica com a última versão; registro malformado de fora é recusado; reenvio não duplica.
// Rodar: node --test teste/d1043_hub_nucleo_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { criarReplica, atenderSync, sincronizar, valido } from '../servidor/hub/nucleo.mjs';

const relogio = (t0) => { let t = t0; return () => (t += 1); };
const rede = (destinos) => async (url, corpo) => JSON.parse(JSON.stringify(atenderSync(destinos[url], JSON.parse(JSON.stringify(corpo)))));

test('celular é o hub: computador e servidor recebem o que foi escolhido e devolvem o que escreveram', async () => {
  const cel = criarReplica({ aparelho: 's25', agora: relogio(1000) });
  const pc = criarReplica({ aparelho: 'z13', agora: relogio(2000) });
  const srv = criarReplica({ aparelho: 'servidor', agora: relogio(3000) });
  const postar = rede({ pc, srv });
  const m = cel.escrever('memoria', { texto: 'prefiro reunião de manhã' });
  const c = cel.escrever('conversa', { titulo: 'teste' });
  cel.escrever('mensagem', { conversa: c.id, papel: 'user', texto: 'oi' });
  let dPc = { id: 'pc', url: 'pc', categorias: ['memorias', 'conversas'] };
  let dSrv = { id: 'srv', url: 'srv', categorias: ['memorias'] }; // a pessoa escolheu: servidor só guarda memórias
  dPc = await sincronizar(cel, dPc, postar);
  dSrv = await sincronizar(cel, dSrv, postar);
  assert.equal(pc.lista('mensagem').length, 1);
  assert.equal(srv.lista('memoria').length, 1);
  assert.equal(srv.lista('mensagem').length + srv.lista('conversa').length, 0, 'conversa não vai para destino que não a aceita');
  // o computador responde na conversa (motor dele) e a resposta volta ao celular
  pc.escrever('mensagem', { conversa: c.id, papel: 'assistant', texto: 'Koema aqui' });
  dPc = await sincronizar(cel, dPc, postar);
  assert.deepEqual(cel.lista('mensagem').map((x) => x.dados.papel), ['user', 'assistant']);
  // reenvio sem mudança: nada novo em lugar nenhum
  const antes = pc.seq; dPc = await sincronizar(cel, dPc, postar);
  assert.equal(pc.seq, antes); assert.equal(dPc.ultima.recebidos, 0);
  // conflito: memória editada nos dois; vence a versão mais nova (pc escreveu depois no relógio dele)
  cel.escrever('memoria', { texto: 'manhã, antes das 10' }, m.id);
  pc.escrever('memoria', { texto: 'manhã, antes das 11' }, m.id);
  dPc = await sincronizar(cel, dPc, postar);
  assert.equal(cel.ler(m.id).dados.texto, pc.ler(m.id).dados.texto, 'convergiu');
  // apagar viaja como registro
  cel.apagar(m.id); dPc = await sincronizar(cel, dPc, postar);
  assert.equal(pc.lista('memoria').length, 0);
});

test('de fora: registro malformado ou grande demais é recusado', () => {
  const r = criarReplica({ aparelho: 'a' });
  assert.equal(r.receber([{ id: 'x y', tipo: 'memoria', dados: {}, v: '000000000000001.000000.b', por: 'b' }, { id: 'ok', tipo: 'script', dados: {}, v: '000000000000001.000000.b', por: 'b' },
    { id: 'gde', tipo: 'memoria', dados: { t: 'x'.repeat(70000) }, v: '000000000000001.000000.b', por: 'b' }]), 0);
  assert.equal(valido({ id: 'ok', tipo: 'memoria', dados: { t: 1 }, v: '000000000000001.000000.b', por: 'b' }), true);
});

test('réplica recarregada do disco continua de onde parou', () => {
  const gravados = [];
  const a = criarReplica({ aparelho: 'a', persistir: (r, seq) => gravados.push({ r, seq }) });
  a.escrever('memoria', { t: 1 }, 'm1'); a.escrever('memoria', { t: 2 }, 'm1');
  const b = criarReplica({ aparelho: 'a', iniciais: gravados });
  assert.equal(b.ler('m1').dados.t, 2); assert.equal(b.seq, 2);
  b.escrever('memoria', { t: 3 }, 'm1'); assert.ok(b.ler('m1').v > gravados[1].r.v, 'relógio não volta');
});

test('o celular recebe o MESMO núcleo do servidor: public/celular/nucleo.mjs é cópia byte a byte de servidor/hub/nucleo.mjs', () => {
  const raiz = new URL('..', import.meta.url);
  assert.equal(fs.readFileSync(new URL('public/celular/nucleo.mjs', raiz), 'utf8'), fs.readFileSync(new URL('servidor/hub/nucleo.mjs', raiz), 'utf8'), 'rode: cp servidor/hub/nucleo.mjs public/celular/nucleo.mjs');
});
