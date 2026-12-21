// D1031 · a pasta de habilidades pode ser link para o clone do arsenal (só leitura). Com `propria`, carga, atualização, voltar e desfazer
// gravam só na pasta do app; o arsenal não muda um byte. Rodar: node --test teste/d1031_oficina_pasta_propria_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { clica } from './_confirmacao.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarCargaHabilidades } from '../servidor/personalizar/habilidades_massa.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'd1031-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const escreve = (arq, t) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, t); };
const pega = (fn) => { try { fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };
const confirma = (fn, corpo) => { const e = pega(() => fn(corpo)); assert.equal(e.status, 428, e.message); return fn({ ...corpo, confirmacao: clica(e.extra) }); };
const foto = (dir) => { const h = crypto.createHash('sha256'); (function anda(d) { for (const n of fs.readdirSync(d).sort()) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) anda(p); else h.update(`${path.relative(dir, p)}\n`).update(fs.readFileSync(p)); } })(dir); return h.digest('hex'); };
const skill = (dir, nome, corpo) => escreve(path.join(dir, nome, 'SKILL.md'), `---\nname: ${nome}\ndescription: prova\n---\n${corpo}\n`);

test('arsenal por link fica intacto: carga nova, atualização, uso, voltar e desfazer só na pasta do app', () => {
  const arsenal = path.join(TMP, 'arsenal'), dados = path.join(TMP, 'dados'), v1 = path.join(TMP, 'v1'), v2 = path.join(TMP, 'v2');
  skill(arsenal, 'do-arsenal', 'original'); fs.mkdirSync(dados); fs.symlinkSync(arsenal, path.join(dados, 'habilidades'));
  skill(v1, 'prova-oficina', 'versão um'); skill(v2, 'prova-oficina', 'versão dois'); skill(v1, 'do-arsenal', 'por cima');
  const antes = foto(arsenal);
  const H = criarCargaHabilidades({ pasta: path.join(dados, 'habilidades'), propria: path.join(dados, 'habilidades_app'), estado: path.join(dados, 'habilidades.json'), cargas: path.join(dados, 'cargas'), pedidos: path.join(dados, 'pedidos.jsonl') });
  assert.equal(pega(() => H.carregar({ pasta: v1, escolhidos: ['do-arsenal'] })).status, 409, 'nome que mora no arsenal não é sobrescrito');
  const c1 = confirma((c) => H.carregar(c), { pasta: v1, escolhidos: ['prova-oficina'] });
  assert.ok(fs.existsSync(path.join(dados, 'habilidades_app', 'prova-oficina', 'SKILL.md')));
  assert.equal(c1.pasta, path.join(dados, 'habilidades_app'));
  const c2 = confirma((c) => H.carregar(c), { pasta: v2, escolhidos: ['prova-oficina'] });
  const ler = () => fs.readFileSync(path.join(dados, 'habilidades_app', 'prova-oficina', 'SKILL.md'), 'utf8');
  assert.match(ler(), /versão dois/);
  confirma((c) => H.ligar(c), { nome: 'prova-oficina' });
  assert.equal(H.ler({ nome: 'prova-oficina' }).ok, true);
  const u = H.uso({ dias: 30 }).habilidades.find((h) => h.nome === 'prova-oficina');
  assert.equal(u.uso.no_periodo, 1); assert.ok(u.anterior, 'a versão um ficou guardada');
  const v = confirma((c) => H.voltar(c), { nome: 'prova-oficina' });
  assert.equal(v.ligada, false); assert.match(ler(), /versão um/);
  assert.ok(c2.carga && c1.carga);
  assert.equal(foto(arsenal), antes, 'o arsenal não mudou');
  assert.ok(fs.lstatSync(path.join(dados, 'habilidades')).isSymbolicLink());
});
