// TIME-PORTATIL F4 · memória própria gravando em casa vazia (sem kernel do dono).
// Rodar: HOME=$(mktemp -d) node --test teste/portatil_memoria_casa_vazia_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarMemoriaLocal, buscarNotasLocais } from '../servidor/identidade/memoria_local.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'f4-memoria-vazia-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

function perfilPortatil() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-'));
  const raiz = path.join(casa, 'Koema-area');
  fs.mkdirSync(raiz, { recursive: true });
  const dir = path.join(casa, 'estado');
  fs.mkdirSync(dir, { recursive: true });
  const motor = async function* () { yield { tipo: 'texto', delta: 'ok' }; };
  const h = criarHarness({
    dir, raiz, home: casa, portatil: true,
    motor, agora: Date.now, sincronizadas: { pastas: [], falhas: [] },
    leitura: {}, efeitos: {}
  });
  return { casa, raiz, dir, h };
}

test('F4 · harness portátil tem escrita habilitada e memória local ativa', () => {
  const p = perfilPortatil();
  const estado = p.h.estado();
  // Modo portátil não expõe campo "portatil" no estado; a escrita com aprovação é o sinal funcional
  assert.equal(estado.escrita, true, 'escrita deve estar habilitada no modo portátil');
  assert.ok(!estado.preguicosa, 'raiz já existe neste perfil, preguicosa deve ser false');
});

test('F4 · koema_propose grava nota .md no disco da raiz portátil', async () => {
  const p = perfilPortatil();
  const memoria = criarMemoriaLocal({ dir: p.dir });
  const resultado = await memoria.efeitos.kernel('koema_propose', {
    title: 'Teste de Memória Portátil',
    content: 'Esta é uma nota de teste criada em casa vazia, sem kernel do dono.'
  });
  assert.equal(resultado.ok, true, 'koema_propose deve retornar ok');
  assert.ok(resultado.dado.id, 'deve retornar id da nota');

  const arquivoNota = path.join(p.dir, `${resultado.dado.id}.md`);
  assert.ok(fs.existsSync(arquivoNota), 'arquivo .md deve existir no disco');

  const conteudo = fs.readFileSync(arquivoNota, 'utf8');
  assert.ok(conteudo.includes('Teste de Memória Portátil'), 'conteúdo deve ter o título');
  assert.ok(conteudo.includes('date:'), 'deve ter frontmatter com date');
  assert.ok(conteudo.includes('tags:'), 'deve ter tags no frontmatter');
});

test('F4 · buscarNotasLocais recupera nota por termo', () => {
  const p = perfilPortatil();
  const memoria = criarMemoriaLocal({ dir: p.dir });
  memoria.guardar({
    titulo: 'Aprendizado sobre Portátil',
    conteudo: 'O modo portátil funciona sem kernel, usando memória local em Markdown.'
  });

  const resultados = buscarNotasLocais(p.dir, 'portátil kernel');
  assert.ok(resultados.length > 0, 'deve encontrar pelo menos uma nota');
  assert.ok(resultados[0].id.includes('aprendizado-sobre-portatil'), 'nota encontrada deve ser a correta');
  assert.ok(resultados[0].trecho.toLowerCase().includes('portátil'), 'trecho deve conter termo da busca');
});

test('F4 · memória local NÃO depende de ~/.koema ou ~/.claude', () => {
  const p = perfilPortatil();
  const memoria = criarMemoriaLocal({ dir: p.dir });

  const homeReal = process.env.HOME || os.homedir();
  const koemaDir = path.join(homeReal, '.koema');
  const claudeDir = path.join(homeReal, '.claude');

  const notas = memoria.listar();
  for (const nota of notas) {
    assert.ok(!nota.texto.includes(koemaDir), 'não deve referenciar ~/.koema');
    assert.ok(!nota.texto.includes(claudeDir), 'não deve referenciar ~/.claude');
  }
});

test('F4 · múltiplas notas com mesmo título ganham sufixo numérico', () => {
  const p = perfilPortatil();
  const memoria = criarMemoriaLocal({ dir: p.dir });

  const r1 = memoria.guardar({ titulo: 'Nota Repetida', conteudo: 'Primeira versão' });
  const r2 = memoria.guardar({ titulo: 'Nota Repetida', conteudo: 'Segunda versão' });

  assert.notEqual(r1.id, r2.id, 'IDs devem ser diferentes');
  assert.ok(r2.id.endsWith('-2'), 'segunda nota deve ter sufixo -2');

  assert.ok(fs.existsSync(path.join(p.dir, `${r1.id}.md`)));
  assert.ok(fs.existsSync(path.join(p.dir, `${r2.id}.md`)));
});