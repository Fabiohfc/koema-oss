// R2 (adendo da gestão 26/11, item 2) · OpenBot dentro dos colegas da Sala, sem aba própria. Espec: evidencias/retomada-maquina-a/r2-openbot/F3.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { carregarTs } from './_carregar_ts.mjs';

const fonte = (rel) => fs.readFileSync(new URL(`../src/v2/${rel}`, import.meta.url), 'utf8');

test('R2 S1 · Agentes fica com Sessões, Sala e Tarefas; o endereço antigo do OpenBot abre a Sala com o OpenBot selecionado', () => {
  const a = fonte('Agentes.tsx');
  assert.doesNotMatch(a, /\['openbot', 'OpenBot'\]/, 'sem aba OpenBot');
  assert.match(a, /\['sessoes', 'Sessões'\], \['sala', 'Sala'\], \['tarefas', 'Tarefas'\]\] as const/);
  assert.match(a, /#\/agentes\/openbot[\s\S]{0,200}#\/agentes\/sala\/colega\/openbot/, 'redireciona o endereço antigo');
});

test('R2 S2 · as 6 funções provadas do OpenBot, com recibo, e nenhuma das que faltam', async () => {
  const { FUNCOES_OPENBOT, FALTAM_OPENBOT } = await carregarTs(new URL('../src/v2/agentes/openbotFuncoes.ts', import.meta.url));
  assert.equal(FUNCOES_OPENBOT.length, 6);
  for (const f of FUNCOES_OPENBOT) { assert.ok(f.nome.length > 10, f.nome); assert.match(f.recibo, /^D7(41|62|64|67)/, f.nome); }
  const tudo = JSON.stringify(FUNCOES_OPENBOT);
  for (const t of ['conta local', 'identidade', 'encerramento', 'Parar', 'histórico', 'membros']) assert.ok(tudo.includes(t), t);
  for (const t of ['Dock', 'Files', 'relay', 'ACP próprio']) assert.ok(!tudo.includes(t), `não pronto: ${t}`);
  assert.ok(FALTAM_OPENBOT.length >= 4);
  // achado F3 do Inkling: recibo certo por função e as faltantes exatamente as do dossiê
  assert.deepEqual(FUNCOES_OPENBOT.map((f) => f.recibo), ['D741 R1', 'D741 R1', 'D741 R1', 'D762', 'D764', 'D767']);
  const faltam = FALTAM_OPENBOT.join(' | ');
  for (const t of ['ACP próprio', 'relay', 'Dock', 'Files', 'WSS']) assert.ok(faltam.includes(t), `falta listada: ${t}`);
  assert.ok(!FUNCOES_OPENBOT.some((f) => FALTAM_OPENBOT.some((x) => x.includes(f.nome))), 'nenhuma faltante aparece como pronta');
});

test('R2 S2 · Sala tem o OpenBot como colega fixo, painel com a ficha e a vista integrada, sem compositor para ele', () => {
  const s = fonte('Sala.tsx');
  assert.match(s, /id: 'openbot'/);
  assert.match(s, /<OpenBotColega/);
  // achado da prova em navegador: Sala sem colegas não pode esconder o OpenBot
  assert.match(s, /&& selecionado !== 'openbot';/); assert.match(s, /data-sala-vazia-openbot/);
  // achados F4 do Inkling: compositor explícito, faltantes com os termos da espec, regressão dos colegas e do Enviar a todos
  assert.match(s, /selecionado && podeConversar && selecionado !== 'openbot' && <div className="av-compositor">/);
  assert.match(s, /\{\[\.\.\.itensLista, \{ id: 'openbot'/, 'os colegas de sempre continuam na lista, o OpenBot entra no fim');
  assert.match(s, /data-enviar-toda-sala/); assert.match(s, /data-aviso-sem-colega/);
  // ajuste pós-RED: o compositor de conversa já depende de colega cadastrado (podeConversar); o bloco a excluir era o de "somente leitura"
  assert.match(s, /const podeConversar = !!colegaSelecionado &&/);
  assert.match(s, /selecionado && selecionado !== 'openbot' && !podeConversar/);
  const c = fonte('agentes/OpenBotColega.tsx');
  assert.match(c, /FUNCOES_OPENBOT/); assert.match(c, /<OpenBot \/>/); assert.match(c, /data-openbot-funcoes/);
});
