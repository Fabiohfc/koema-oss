// D1019 · `habilidades` como link do dono para o arsenal: a oficina lista, importa e grava na pasta própria, sem escrever no alvo do link.
// Rodar: node --test teste/d1019_oficina_fora_do_link_teste.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarConteudos, skillExata } from '../servidor/mods/conteudos.mjs';
import { criarMods } from '../servidor/mods/mods.mjs';
import { clica } from './_confirmacao.mjs';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'd1019-')));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const escreve = (base, arqs) => { for (const [rel, b] of Object.entries(arqs)) { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), b); } return base; };

test('habilidades é link: listar não recusa, legada é lida, importar grava em oficina/ e o arsenal fica intacto', () => {
  const arsenal = escreve(path.join(TMP, 'arsenal'), { 'antiga/SKILL.md': skillExata('antiga', 'Skill do arsenal.', 'Corpo antigo.\n') });
  const dados = path.join(TMP, 'dados'); fs.mkdirSync(dados); fs.symlinkSync(arsenal, path.join(dados, 'habilidades'));
  const mods = criarMods({ dir: path.join(dados, 'mods') });
  const liga = (() => { try { return mods.configurar({ ligada: true }); } catch (e) { return mods.configurar({ ligada: true, confirmacao: clica(e.extra) }); } })(); void liga;
  const api = criarConteudos({ habilidades: path.join(dados, 'habilidades'), oficina: path.join(dados, 'oficina'), pacotes: path.join(dados, 'mods/pacotes'), mods,
    legadas: () => [{ nome: 'antiga', ligada: true }] });
  const antes = fs.readdirSync(arsenal).sort();
  assert.ok(api.listar().itens.some((i) => i.nome === 'antiga' && i.legada), 'legada lida através do link na raiz');
  const origem = escreve(path.join(TMP, 'plugin'), { '.claude-plugin/plugin.json': JSON.stringify({ name: 'meu-plugin', version: '1.0' }), 'skills/nova/SKILL.md': skillExata('nova', 'Nova.', 'Corpo novo.\n') });
  const p = api.previa({ pasta: origem }), c = { id: p.id, sha: p.sha };
  let e; try { api.importar(c); } catch (x) { e = x; } assert.equal(e?.status, 428);
  api.importar({ ...c, confirmacao: clica(e.extra) });
  assert.ok(fs.existsSync(path.join(dados, 'oficina/oficina.json')));
  assert.deepEqual(fs.readdirSync(arsenal).sort(), antes, 'nada escrito no alvo do link');
  assert.ok(api.listar().itens.some((i) => i.nome === 'nova'));
});
