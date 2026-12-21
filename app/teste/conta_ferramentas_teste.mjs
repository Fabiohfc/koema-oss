// Achado do teste no Windows real (maquina-b, r17, 28/11): conversa cujo motor padrão é uma CONTA (Claude Code pela assinatura)
// não conseguia gravar memória — "nesta conversa não tenho a ferramenta de memória". Causa: `motorDaConta` (primeira.mjs) anunciava
// oferta vazia e repassava só texto, ignorando as ferramentas do turno. A conta deve receber as ferramentas pelo mesmo protocolo dos
// agentes (`motorAssinatura`): o Claude devolve {texto, chamadas} em JSON validado e SÓ o harness executa, com política e cartão.
// Nenhuma ferramenta nativa da CLI e nenhum MCP são ligados.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarPrimeira } from '../servidor/primeira/primeira.mjs';
import { FAMILIAS } from '../servidor/assinaturas/tabela.mjs';

const SESSAO = 's_' + 'c'.repeat(16);
const PROPOR = { type: 'function', function: { name: 'propor_memoria', description: 'Guarda uma preferência da pessoa.',
  parameters: { type: 'object', properties: { titulo: { type: 'string' }, conteudo: { type: 'string' } }, required: ['titulo', 'conteudo'] } } };

function montar() {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'conta-ferr-')), arquivo = path.join(dados, 'primeira.json'), pedidos = [];
  // Assinatura falsa: com esquema (protocolo do executor) devolve o passo estruturado; sem esquema, só texto (o caminho antigo).
  const assinaturas = { fluxo: async function* (pedido) {
    pedidos.push(pedido);
    if (pedido.esquema) yield JSON.stringify({ texto: 'Proponho guardar a preferência; aprove no cartão.',
      chamadas: [{ nome: 'propor_memoria', args: JSON.stringify({ titulo: 'Arredondamento', conteudo: 'arredondar para centenas' }) }] });
    else yield 'Não consegui guardar: nesta conversa não tenho a ferramenta de memória.';
  } };
  fs.writeFileSync(arquivo, JSON.stringify({ concluida: true, consentidas: [SESSAO], motor: { tipo: 'conta', conta: 'claude', nome: 'Claude Code', local: false } }));
  return { p: criarPrimeira({ arquivo, dados, raizTrabalho: path.join(dados, 'area'), precisaPorModo: true, assinaturas }), pedidos };
}
const coletar = async (motor, a) => { const ev = []; for await (const e of motor(a)) ev.push(e); return ev; };
const pede = { role: 'user', content: 'Guarde: arredondar para centenas' };

test('conta por assinatura: com ferramenta no turno, devolve a chamada ao harness (memória deixa de ser impossível)', async () => {
  const { p, pedidos } = montar();
  const ev = await coletar(p.motorDaConta(SESSAO), { mensagens: [pede], ferramentas: [PROPOR] });
  assert.deepEqual(ev.find((e) => e.tipo === 'oferta')?.nomes, ['propor_memoria'], 'a conta tem de anunciar a ferramenta oferecida');
  const chamada = ev.find((e) => e.tipo === 'chamada');
  assert.ok(chamada, `nenhuma chamada saiu da conta: ${JSON.stringify(ev)}`);
  assert.equal(chamada.nome, 'propor_memoria');
  assert.equal(JSON.parse(chamada.args).conteudo, 'arredondar para centenas');
  assert.ok(pedidos.at(-1).esquema, 'o pedido à assinatura vai pelo protocolo estruturado (JSON validado), não por ferramenta nativa');
  assert.equal(ev.at(-1).motivo, 'tool_calls');
});

test('conta por assinatura: a CLI continua sem ferramenta nativa e sem MCP (só o harness executa)', () => {
  const args = FAMILIAS.claude.args('', 'sistema', { esquema: { type: 'object' } });
  assert.equal(args[args.indexOf('--tools') + 1], '', 'ferramentas nativas do Claude desligadas');
  assert.ok(args.includes('--strict-mcp-config') && !args.includes('--mcp-config'), 'nenhum servidor MCP ligado');
});

test('conta por assinatura: turno sem ferramenta continua só texto, como antes', async () => {
  const { p, pedidos } = montar();
  const ev = await coletar(p.motorDaConta(SESSAO), { mensagens: [pede], ferramentas: [] });
  assert.match(ev.filter((e) => e.tipo === 'texto').map((e) => e.delta).join(''), /Não consegui guardar/);
  assert.equal(pedidos.at(-1).esquema, undefined);
  assert.equal(ev.at(-1).motivo, 'stop');
});
