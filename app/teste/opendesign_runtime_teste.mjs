import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararOpenDesignWindows, finalizarOpenDesignWindows } from '../electron/opendesign-runtime.ts';

test('prepara integração com caminhos da instalação e preserva outros agentes', contexto => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od-portatil-'));
  contexto.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const resources = path.join(casa, 'Meu Aplicativo', 'resources');
  for (const arquivo of ['opendesign-win/Open Design.exe', 'opendesign-win/koema-agent.exe', 'opendesign-win/resources/app/prebundled/daemon/daemon-cli.mjs', 'servidor/koema-opendesign-agent.mjs']) {
    const alvo = path.join(resources, arquivo); fs.mkdirSync(path.dirname(alvo), { recursive: true }); fs.writeFileSync(alvo, 'fixture');
  }
  const pasta = path.join(casa, '.koema/opendesign'); fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, 'agents.json'), JSON.stringify([{ id: 'anterior', bin: 'anterior' }]));
  const preparo = prepararOpenDesignWindows({ resources, casa, baseKoema: 'http://127.0.0.1:3032',
    ambiente: { Path: 'CAMINHO_ANTERIOR', NODE_OPTIONS: '--inspect', KOEMA_UI_CHAVE_FD: '3', OPENAI_API_KEY: 'segredo-sintetico', ACCESS_TOKEN: 'token-sintetico' } });
  const agentes = JSON.parse(fs.readFileSync(preparo.perfis));
  assert.equal(agentes[0].id, 'anterior');
  assert.equal(agentes[1].bin, 'koema-agent');
  assert.equal(agentes[1].args[0], path.join(resources, 'servidor/koema-opendesign-agent.mjs'));
  assert.equal(preparo.env.KOEMA_AGENT_BASE, 'http://127.0.0.1:3032');
  assert.equal(preparo.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(preparo.env.NODE_OPTIONS, undefined);
  assert.equal(preparo.env.KOEMA_UI_CHAVE_FD, undefined);
  assert.equal(preparo.env.OPENAI_API_KEY, undefined);
  assert.equal(preparo.env.ACCESS_TOKEN, undefined);
  assert.equal(preparo.env.Path, undefined);
  assert.ok(preparo.env.PATH.endsWith(';CAMINHO_ANTERIOR'));
  assert.ok(preparo.primeiraIntegracao);
  preparo.confirmarIntegracao();
  assert.equal(prepararOpenDesignWindows({ resources, casa, baseKoema: 'http://127.0.0.1:3032' }).primeiraIntegracao, false);
  assert.equal(JSON.parse(fs.readFileSync(preparo.perfis)).length, 2);
});

test('recusa ponte externa e pacote incompleto sem instalar configuração parcial', contexto => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'koema-od-incompleto-'));
  contexto.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  for (const baseKoema of ['https://example.com', 'http://localhost:3030', 'http://usuario:senha@127.0.0.1:3030']) {
    assert.throws(() => prepararOpenDesignWindows({ resources: casa, casa, baseKoema }), /ponte da Koema/);
  }
  assert.throws(() => prepararOpenDesignWindows({ resources: casa, casa, baseKoema: 'http://127.0.0.1:3030' }), /componente integrado/);
  assert.equal(fs.existsSync(path.join(casa, '.koema')), false);
});

test('seleciona Koema no formato da API original sem apagar preferências; falha permite retomar', async () => {
  let marcas = 0, falhar = true, escrito, chamadas = 0;
  const preparo = { primeiraIntegracao: true, confirmarIntegracao: () => marcas++ };
  const buscar = async (_url, opcoes) => {
    chamadas++;
    if (opcoes.method !== 'PUT') return new Response(JSON.stringify({ config: escrito || { idioma: 'pt-BR', agentModels: { anterior: { model: 'modelo-anterior' } } } }));
    escrito = JSON.parse(opcoes.body);
    return new Response('{}', { status: falhar ? 500 : 200 });
  };
  await assert.rejects(() => finalizarOpenDesignWindows(preparo, buscar));
  assert.equal(marcas, 0);
  falhar = false;
  await finalizarOpenDesignWindows(preparo, buscar);
  assert.equal(marcas, 1);
  assert.equal(escrito.agentId, 'koema');
  assert.equal(escrito.agentModels.anterior.model, 'modelo-anterior');
  assert.equal(escrito.agentModels.koema.model, 'koema-atual');
  assert.equal(escrito.idioma, 'pt-BR');
  assert.deepEqual(escrito.telemetry, { metrics: false, content: false });
  const anteriores = chamadas;
  await finalizarOpenDesignWindows(preparo, buscar);
  assert.equal(chamadas, anteriores);
});
