import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';
import { criarTerminaisDoApp } from '../servidor/onda2/terminais_app.mjs';
import { rotaDoComando } from '../servidor/harness/controle.mjs';
import { clica } from './_confirmacao.mjs';
const SEM_BIT_EXEC = process.platform === 'win32' && 'o inventário só conta em ~/.local/bin arquivo com bit de execução (POSIX); o Windows não tem esse bit';

const pedido = 'arruma o app que você criou para acessar o SAP';
const sentinela = 'CONTEUDO_INTERNO_NAO_ENTREGAR';
function mundo(t, entreConversas = false, notas = []) {
  const casa = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'entregas-')));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const em = p => path.join(casa, p);
  function arquivo(p, texto = sentinela, modo = 0o600) {
    fs.mkdirSync(path.dirname(em(p)), { recursive: true });
    fs.writeFileSync(em(p), texto, { mode: modo });
    return em(p);
  }
  fs.mkdirSync(em('area'));
  const m = { casa, em, arquivo, fora: false, escrita: null, pedidos: [], ofertas: [], ocultas: new Set(), marcas: new Set() };
  const api = () => criarHarnessContinuo({ home: casa, dir: em('estado'), raiz: em('area'), sincronizadas: { pastas: [], falhas: [] },
    contexto: { entreConversas, lembrarDoHub: notas.length > 0 }, leitura: {
      koema_recall: { descricao: 'Notas da fixture', parametros: {}, roda: () => notas, resumo: () => 'notas sintéticas' }
    }, fontesDeMemoria: { buscarEntregas: args =>
      createRequire(import.meta.url)('../servidor/memoria/entregas.mjs').buscarEntregas({ ...args, casa, dir: em('estado') }), falaComFora: () => m.fora,
      marcar: () => {}, marcasDe: id => m.marcas.has(id) ? ['reservada'] : [], ignorar: id => m.ocultas.has(id) },
    motor: async function* ({ mensagens, ferramentas }) {
      m.ofertas.push(ferramentas.map(f => f.function.name));
      m.pedidos.push(mensagens);
      if (m.escrita) { const args = m.escrita; m.escrita = null; yield { tipo: 'chamada', nome: 'gravar_arquivo', args: JSON.stringify(args) }; }
      else yield { tipo: 'texto', delta: 'Recebido.' };
    } });
  m.h = api();
  m.reabrir = () => { m.h = api(); };
  m.pedir = async (texto = pedido) => {
    const s = m.h.novaSessao().sessao;
    m.h.enfileirar(s, texto);
    await m.h.espera(s);
    return m.pedidos.at(-1).map(p => p.content || '').join('\n');
  };
  return m;
}
function instalar(m, nome) {
  const desktop = '.local/share/applications/koema-' + nome + '.desktop', bin = '.local/bin/' + nome;
  const pasta = 'Documents/Empresa sintética/11 Contabilidade, Razão/' + nome.toUpperCase().replaceAll('-', '_') + '_automacao';
  m.arquivo(desktop, '[Desktop Entry]\nName=Teste\nExec=' + m.em(bin) + '\nComment=' + sentinela);
  m.arquivo(bin, sentinela, 0o700);
  m.arquivo(pasta + '/dados.csv');
  m.arquivo(pasta + '/acesso.log');
  return [desktop, bin, pasta];
}
for (const [nome, texto] of [['sap-b1', pedido], ['orquidea', 'conserte o atalho que montou para o Orquídea']]) {
  test('primeiro pedido do harness recebe os três caminhos para ' + nome, { skip: SEM_BIT_EXEC }, async t => {
    const m = mundo(t), caminhos = instalar(m, nome), entrada = await m.pedir(texto);
    for (const p of caminhos) assert.ok(entrada.includes(p), p);
    assert.ok(!entrada.includes(sentinela));
    assert.match(entrada, /próximo passo|próxima verificação/i);
    assert.match(m.pedidos.at(-1)[0].content, /campo Exec/i, 'próxima verificação do lançador em modo de leitura');
  });
}
test('colisão entre dois atalhos, nome sem executável e pedido irrelevante', async t => {
  const m = mundo(t);
  instalar(m, 'sap-b1'); instalar(m, 'sap-demo');
  fs.unlinkSync(m.em('.local/bin/sap-demo'));
  const r = await m.pedir();
  assert.match(r, /koema-sap-b1\.desktop/); assert.match(r, /koema-sap-demo\.desktop/);
  assert.doesNotMatch(r, /\.local\/bin\/sap-demo/);
  assert.doesNotMatch(await m.pedir('explique o que é SAP'), /koema-sap-b1\.desktop/);
});
test('inventário não segue diretório simbólico, não consulta conteúdo nem entrega descoberta a motor externo', async t => {
  const m = mundo(t);
  instalar(m, 'sap-b1');
  m.arquivo('segredo/SAP_PRIVADO/dados.csv');
  fs.symlinkSync(m.em('segredo'), m.em('Documents/empresa-link'));
  const lidas = [], ler = fs.readFileSync.bind(fs);
  t.mock.method(fs, 'readFileSync', (p, ...args) => { if (typeof p === 'string') lidas.push(p); return ler(p, ...args); });
  const r = await m.pedir();
  assert.doesNotMatch(r, /SAP_PRIVADO|CONTEUDO_INTERNO/);
  assert.deepEqual(lidas.filter(p => p.startsWith(m.em('Documents/')) || p.startsWith(m.em('.local/'))), []);
  m.fora = true;
  assert.doesNotMatch(await m.pedir(), /koema-sap-b1\.desktop|SAP_B1_automacao/);
});
test('escrita aprovada deixa recibo e outra sessão reencontra o caminho após reiniciar', async t => {
  const m = mundo(t, true), s = m.h.novaSessao().sessao, nome = 'apoio-orquidea.json';
  m.h.definirModo(s, 'escrita_aprovada');
  m.escrita = { caminho: nome, conteudo: sentinela };
  m.h.enviar(s, 'Grave o arquivo solicitado'); await m.h.espera(s);
  const a = m.h.desde(s).projecoes.aprovacoes.at(-1);
  try { m.h.responderAprovacao(a.id, { escolha: 'uma_vez' }); } catch (e) {
    if (e.status !== 428) throw e;
    m.h.responderAprovacao(a.id, { escolha: 'uma_vez', texto: clica(e.extra) });
  }
  await m.h.espera(s);
  assert.ok(fs.existsSync(m.em('area/' + nome)));
  const recibo = m.h.logDe(s).eventos().find(e => e.type === 'tool.end' && e.payload.entrega);
  assert.equal(recibo?.payload.entrega, m.em('area/' + nome));
  m.reabrir();
  const consultar = async () => inventario(await m.pedir('localize o arquivo que criou para orquídea'));
  assert.match(await consultar(), /area\/apoio-orquidea\.json/);
  m.ocultas.add(s); assert.doesNotMatch(await consultar(), /apoio-orquidea\.json/);
  m.ocultas.clear(); m.marcas.add(s); assert.doesNotMatch(await consultar(), /apoio-orquidea\.json/);
  m.marcas.clear(); fs.unlinkSync(m.em('area/' + nome)); assert.doesNotMatch(await consultar(), /area\/apoio-orquidea\.json/);
});
function inventario(texto) {
  return texto.split('[INVENTÁRIO LOCAL]')[1]?.split('[/INVENTÁRIO LOCAL]')[0] || '';
}
for (const ligado of [false, true]) test('interruptor de histórico ' + (ligado ? 'ligado' : 'desligado'), async t => {
  const m = mundo(t, ligado);
  instalar(m, 'violeta');
  await m.pedir('Um trabalho antigo sobre violeta. ' + sentinela);
  m.arquivo('.codex/session_index.jsonl', JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', thread_name: 'Atalho Violeta ' + sentinela }));
  m.arquivo('.claude/history.jsonl', JSON.stringify({ sessionId: '22222222-2222-4222-8222-222222222222', display: 'App Violeta ' + sentinela }));
  const r = inventario(await m.pedir('ache o app que fez para a violeta'));
  assert.match(r, /koema-violeta.desktop/);
  for (const origem of ['conversa do app', 'Claude Code', 'Codex']) assert.equal(r.includes(origem), ligado, origem);
  assert.doesNotMatch(r, /CONTEUDO_INTERNO/);
});
test('terminal aceita formato com espaços, vírgula e flags e mantém recusa de quebra de linha', async t => {
  const m = mundo(t), term = criarTerminaisDoApp({ tmux: async () => '' });
  for (const cmd of ["ls -la '11 Contabilidade, Razão'", "grep -n -i -E 'x|y' 'arquivo teste'"]) {
    assert.equal(term.validar(cmd, ['Enter']).texto, cmd);
    assert.equal(rotaDoComando(cmd).caixa, true);
  }
  assert.throws(() => term.validar('ls\n', []), /uma linha/);
  const r = await m.pedir();
  assert.match(r, /recusa de formato/i);
});
test('instalação vista de fora do harness deixa memória de nomes, inclusive quando a pasta nasce depois', { skip: SEM_BIT_EXEC }, async t => {
  const m = mundo(t);
  const { observarInstalados } = await import('../servidor/memoria/entregas.mjs');
  const dados = m.em('dados');
  fs.mkdirSync(dados);
  const obs = observarInstalados({casa:m.casa, dados});
  t.after(() => obs.fechar());
  const [desktop, bin] = instalar(m,'violeta');
  m.arquivo('.config/systemd/user/violeta.service');
  const tipos = [['atalho',desktop],['executável',bin],['serviço','.config/systemd/user/violeta.service']];
  const recibos = tipos.map(([tipo,p])=>path.join(dados,'inventario-instalado',tipo,path.basename(p)));
  const fim = Date.now()+3000;
  while(!recibos.every(p=>fs.existsSync(p)) && Date.now()<fim) await new Promise(ok=>setTimeout(ok,30));
  for (const p of recibos) {
    const st=fs.lstatSync(p);
    assert.ok(st.isFile());assert.equal(st.size,0);
  }
});

test('pedido simples já identificado em leitura recebe síntese; colisão, outra tarefa e escrita mantêm ferramentas', { skip: SEM_BIT_EXEC }, async t => {
  const m = mundo(t);
  instalar(m, 'sap-b1');
  await m.pedir();
  assert.deepEqual(m.ofertas.at(-1), []);
  await m.pedir(pedido + ' e consulte o quadro');
  assert.ok(m.ofertas.at(-1).includes('sessao_ler'));
  const id = m.h.novaSessao().sessao;
  m.h.definirModo(id, 'escrita_aprovada');
  m.h.enviar(id, pedido); await m.h.espera(id);
  assert.ok(m.ofertas.at(-1).includes('gravar_arquivo'));
  instalar(m,'sap-demo'); await m.pedir();
  assert.ok(m.ofertas.at(-1).includes('sessao_ler'));
});

test('HOME com barra final conserva os três caminhos relativos', { skip: SEM_BIT_EXEC }, async t => {
  const m = mundo(t);
  const esperados = instalar(m, 'sap-b1').map(p => '~/' + p);
  const { buscarEntregas } = await import('../servidor/memoria/entregas.mjs');
  const { itens, identificado } = buscarEntregas({ casa: m.casa + path.sep, pedido });
  for (const valor of esperados) assert.ok(itens.some(i => i.valor === valor), valor);
  assert.equal(identificado, true);
});

test('síntese do alvo único entrega a nota do executável e descarta uma menção genérica a outro sistema', { skip: SEM_BIT_EXEC }, async t => {
  const m = mundo(t, false, [
    {titulo:'Manual genérico', texto:'Manual do SAP S/4 de outra equipe'},
    {titulo:'Aplicativo sap-b1', texto:'O SAP B1 tinha um lançador local.'},
  ]);
  instalar(m, 'sap-b1');
  const entrada = await m.pedir();
  assert.match(entrada, /O SAP B1 tinha um lançador/);
  assert.doesNotMatch(entrada, /SAP S\/4 de outra equipe/);
  assert.deepEqual(m.ofertas.at(-1), []);
  assert.match(await m.pedir(pedido + ' e consulte o quadro'), /SAP S\/4 de outra equipe/);
  assert.ok(m.ofertas.at(-1).includes('sessao_ler'));
});

test('a pasta específica que justificou a síntese aparece mesmo com muitas pastas genéricas', { skip: SEM_BIT_EXEC }, async t => {
  const m = mundo(t);
  const [, , pasta] = instalar(m, 'sap-b1');
  for (let i = 0; i < 6; i++) fs.mkdirSync(m.em('Documents/A' + i + ' SAP'));
  const entrada = inventario(await m.pedir());
  assert.ok(entrada.includes('~/' + pasta), 'a resposta precisa receber a pasta de automação específica');
  assert.deepEqual(m.ofertas.at(-1), []);
});

test('observador fica dentro do HOME mesmo quando a raiz com barra final está ausente', async t => {
  const m = mundo(t);
  const vigia = t.mock.method(fs, 'watch');
  const { observarInstalados } = await import('../servidor/memoria/entregas.mjs');
  const casa = m.em('casa-ainda-ausente');
  const obs = observarInstalados({ casa: casa + path.sep, dados: path.join(casa, 'dados') });
  t.after(() => obs.fechar());
  for (const chamada of vigia.mock.calls) assert.equal(chamada.arguments[0], casa);
});
