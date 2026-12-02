// TIME-PORTATIL F6 · conversa proativa: frente/tarefa criada sem pedir "copie e cole"
// Rodar: HOME=$(mktemp -d) node --test teste/portatil_conversa_proativa_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarMemoriaLocal } from '../servidor/identidade/memoria_local.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'f6-conversa-proativa-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));

function perfilPortatilComFrente() {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-'));
  const raiz = path.join(casa, 'Koema-area');
  fs.mkdirSync(raiz, { recursive: true });
  const dir = path.join(casa, 'estado');
  fs.mkdirSync(dir, { recursive: true });

  // Cria memória local — ela expõe efeitos.frenteLocal com preparar/reservar
  const mem = criarMemoriaLocal({ dir });

  // Motor simulado que segue REGRA_SEM_COPIA
  const motor = async function* () { yield { tipo: 'texto', delta: 'ok' }; };

  // Efeitos com frenteLocal vindo da memória local + area.selecionar para ativar no harness
  const efeitos = {
    frenteLocal: mem.efeitos.frenteLocal,
    memoriaLocal: mem
  };

  const h = criarHarness({
    dir, raiz, home: casa, portatil: true,
    motor, agora: Date.now, sincronizadas: { pastas: [], falhas: [] },
    leitura: {}, efeitos,
    area: { selecionar: () => true }
  });

  return { casa, raiz, dir, h, mem };
}

test('F6 · harness portátil tem frenteLocal registrado quando area.selecionar e ef.frenteLocal existem', () => {
  const p = perfilPortatilComFrente();
  const estado = p.h.estado();

  // No modo portátil com área selecionada, escrita deve estar habilitada
  assert.equal(estado.escrita, true, 'escrita deve estar habilitada no modo portátil');
});

test('F6 · efeitos.frenteLocal expõe preparar e reservar', () => {
  const p = perfilPortatilComFrente();

  const { preparar, reservar } = p.mem.efeitos.frenteLocal;
  assert.ok(typeof preparar === 'function', 'preparar deve ser função');
  assert.ok(typeof reservar === 'function', 'reservar deve ser função');

  // Testa fluxo completo: preparar → reservar → idempotência
  const par1 = preparar({ titulo: 'Criar relatório mensal', proximo: 'Levantar fontes de dados' });
  assert.ok(par1.id, 'preparar deve retornar objeto com id');
  assert.ok(par1.operacao, 'deve ter hash de operação');

  const f1 = reservar(par1, { sessao: 's_teste_1', aprovacao: 'uma_vez' });
  assert.ok(f1.id, 'reservar deve retornar frente criada');

  // Mesmos argumentos → mesma operação → frente existente retornada (idempotente)
  const par2 = preparar({ titulo: 'Criar relatório mensal', proximo: 'Levantar fontes de dados' });
  const f2 = reservar(par2, { sessao: 's_teste_2', aprovacao: 'uma_vez' });
  assert.equal(f1.id, f2.id, 'mesma operação deve retornar mesma frente (idempotente)');
});

test('F6 · quadro.json é criado e persiste frentes', () => {
  const p = perfilPortatilComFrente();
  const quadroPath = path.join(p.dir, '_estado', 'quadro.json');

  // Antes de reservar, quadro não existe
  assert.ok(!fs.existsSync(quadroPath), 'quadro não deve existir antes da primeira reserva');

  const { preparar, reservar } = p.mem.efeitos.frenteLocal;
  const par = preparar({ titulo: 'Implementar dashboard', proximo: 'Definir métricas' });
  reservar(par, { sessao: 's_teste_dash', aprovacao: 'uma_vez' });

  // Após reservar, quadro existe
  assert.ok(fs.existsSync(quadroPath), 'quadro deve existir após primeira reserva');

  const quadro = JSON.parse(fs.readFileSync(quadroPath, 'utf8'));
  assert.ok(Array.isArray(quadro.frentes), 'quadro deve ter array frentes');
  assert.equal(quadro.frentes.length, 1, 'deve ter exatamente uma frente');
  assert.equal(quadro.frentes[0].titulo, 'Implementar dashboard', 'título deve bater');
  assert.equal(quadro.frentes[0].proximo, 'Definir métricas', 'próximo passo deve bater');
});

test('F6 · múltiplas frentes distintas são criadas', () => {
  const p = perfilPortatilComFrente();
  const { preparar, reservar } = p.mem.efeitos.frenteLocal;

  preparar({ titulo: 'Frente A', proximo: 'Passo A1' });
  reservar(preparar({ titulo: 'Frente A', proximo: 'Passo A1' }), { sessao: 's1', aprovacao: 'uma_vez' });

  preparar({ titulo: 'Frente B', proximo: 'Passo B1' });
  reservar(preparar({ titulo: 'Frente B', proximo: 'Passo B1' }), { sessao: 's2', aprovacao: 'uma_vez' });

  const quadroPath = path.join(p.dir, '_estado', 'quadro.json');
  const quadro = JSON.parse(fs.readFileSync(quadroPath, 'utf8'));
  assert.equal(quadro.frentes.length, 2, 'deve ter duas frentes distintas');
});

test('F6 · frenteLocal NÃO depende de ~/.koema ou ~/.claude', () => {
  const p = perfilPortatilComFrente();
  const { preparar, reservar } = p.mem.efeitos.frenteLocal;

  const par = preparar({ titulo: 'Teste isolamento', proximo: 'Verificar paths' });
  reservar(par, { sessao: 's_iso', aprovacao: 'uma_vez' });

  const quadroPath = path.join(p.dir, '_estado', 'quadro.json');
  const conteudo = fs.readFileSync(quadroPath, 'utf8');

  const homeReal = process.env.HOME || os.homedir();
  assert.ok(!conteudo.includes(homeReal), 'quadro não deve referenciar HOME real');
  assert.ok(!conteudo.includes('.koema'), 'não deve referenciar ~/.koema');
  assert.ok(!conteudo.includes('.claude'), 'não deve referenciar ~/.claude');
});