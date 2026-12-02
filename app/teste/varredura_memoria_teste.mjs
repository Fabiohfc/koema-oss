import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarVarredura, raizesDoComputador } from '../servidor/importacao/varredura.mjs';

function mundo(contexto, opcoes = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'koema-scan-')));
  contexto.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const origem = path.join(base, 'disco'); fs.mkdirSync(origem);
  const arquivo = path.join(base, 'estado/scan.json');
  const gravar = (relativo, conteudo = 'Memória sintética, não executar.') => {
    const alvo = path.join(origem, relativo); fs.mkdirSync(path.dirname(alvo), { recursive: true }); fs.writeFileSync(alvo, conteudo); return alvo;
  };
  const args = { arquivo, raizes: [{ id: 'disco', caminho: origem }], ...opcoes };
  return { base, origem, gravar, args, scanner: criarVarredura(args) };
}

test('encontra perfis não padrão e memórias em projetos aninhados sem ler credenciais', async contexto => {
  const ambiente = mundo(contexto);
  ambiente.gravar('projetos/fundo/app/AGENTS.md');
  ambiente.gravar('pessoa/.codex-padrao/memories_v2/memory_summary.md');
  ambiente.gravar('pessoa/.claude/projects/demo/memory/decisao.md');
  ambiente.gravar('pessoa/.codex-padrao/sessions/2026/11/24/rollout.jsonl', '{"type":"session_meta"}');
  ambiente.gravar('pessoa/.ssh/MEMORY.md', 'SEGREDO_NAO_LER');
  ambiente.gravar('pessoa/.claude/projects/demo/memory/token.md', 'SEGREDO_NAO_LER');
  ambiente.gravar('node_modules/falso/AGENTS.md');
  ambiente.gravar('qualquer/documento.md');
  fs.symlinkSync(ambiente.origem, path.join(ambiente.origem, 'ciclo'));
  assert.equal(ambiente.scanner.estado().status, 'nao_iniciada');
  ambiente.scanner.iniciar({ ids: ['disco'] });
  const resultado = await ambiente.scanner.esperar();
  assert.equal(resultado.status, 'concluida');
  assert.equal(resultado.fontes.length, 4);
  assert.ok(resultado.fontes.some(fonte => fonte.tipo === 'registro_agente'));
  assert.ok(!JSON.stringify(resultado).includes('SEGREDO_NAO_LER'));
  assert.ok(!resultado.fontes.some(fonte => /ssh|token|node_modules|documento/.test(fonte.caminho)));
  assert.equal(resultado.visitados, undefined);
});

test('busca limitada é declarada parcial e pode continuar sem perder candidatos', async contexto => {
  const ambiente = mundo(contexto, { maxEntradas: 3 });
  for (let indice = 0; indice < 8; indice++) ambiente.gravar(`projeto-${indice}/AGENTS.md`);
  ambiente.scanner.iniciar({ ids: ['disco'] });
  let resultado = await ambiente.scanner.esperar(), rodadas = 0;
  assert.equal(resultado.status, 'parcial');
  assert.equal(resultado.completa, false);
  while (resultado.pendentes && rodadas++ < 20) {
    ambiente.scanner.iniciar({ retomar: true });
    resultado = await ambiente.scanner.esperar();
  }
  assert.equal(resultado.status, 'concluida');
  assert.equal(resultado.fontes.length, 8);
  const reaberta = criarVarredura(ambiente.args);
  assert.equal(reaberta.estado().fontes.length, 8);
});

test('fonte substituída por link é recusada; caminhos arbitrários não iniciam busca', async contexto => {
  const ambiente = mundo(contexto);
  const arquivo = ambiente.gravar('AGENTS.md');
  assert.throws(() => ambiente.scanner.iniciar({ ids: ['/'] }), /Escolha locais/);
  ambiente.scanner.iniciar({ ids: ['disco'] }); const resultado = await ambiente.scanner.esperar();
  assert.ok(ambiente.scanner.fonte(resultado.fontes[0].id));
  fs.unlinkSync(arquivo); fs.symlinkSync('/etc/passwd', arquivo);
  assert.equal(ambiente.scanner.fonte(resultado.fontes[0].id), null);
});

test('Windows oferece somente unidades existentes, sem solicitar elevação', () => {
  const raizes = raizesDoComputador({ casa: 'C:\\Users\\Teste', plataforma: 'win32', existe: caminho => ['C:\\Users\\Teste', 'C:\\', 'D:\\'].includes(caminho) });
  assert.deepEqual(raizes.map(raiz => raiz.caminho), ['C:\\Users\\Teste', 'C:\\', 'D:\\']);
  assert.equal(new Set(raizes.map(raiz => raiz.id)).size, 3);
});
