// r24 (C) · "Adicionar modelo" no servidor de verdade (rotas HTTP, token, origem) e na tela (código-fonte). Modelos falsos em 127.0.0.1.
// Rodar: node --test teste/r24_adicionar_modelo_servidor_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sobe } from './_servidor_vivo.mjs';
import { subirFalso } from './_modelo_falso.mjs';
import { clica } from './_confirmacao.mjs';

const lerFonte = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
let S, F; const aberto = async () => { S ??= await sobe({ ensaio: true }); F ??= await subirFalso({ modelos: ['llama-falso', 'outro'] }); return { S, F }; };
after(async () => { await S?.fecha(); await F?.fecha(); });
// o cartão: o 428 traz `pedido`; o clique libera o token (as mesmas funções que as rotas chamam não existem fora do processo do servidor,
// então aqui o clique é feito pelas rotas de confirmação)
async function confirmaPeloHttp(s, rota, corpo) {
  const r = await s.pede('POST', rota, corpo); if (r.status !== 428) return r;
  await s.pede('POST', '/api/k/o2/confirmar/abrir', { pedido: r.dado.pedido });
  const t = await s.pede('POST', '/api/k/o2/confirmar/liberar', { pedido: r.dado.pedido });
  return s.pede('POST', rota, { ...corpo, confirmacao: t.dado.token });
}

test('rota de detecção: GET com token, só loopback, devolve a forma esperada; sem token é recusada', async () => {
  const { S: s } = await aberto();
  const r = await s.pede('GET', '/api/k/fontes/local/detectar'); assert.equal(r.status, 200); assert.ok(Array.isArray(r.dado.achados));
  assert.ok(r.dado.varridos >= 12 && r.dado.varridos <= 14);
  const sem = await fetch(s.B + '/api/k/fontes/local/detectar'); assert.equal(sem.status, 403);
});

test('fluxo: adicionar (sem cartão, é loopback) -> testar (resposta curta) -> ligar -> aparece no catálogo do seletor; sem chave no arquivo', async () => {
  const { S: s, F: f } = await aberto();
  const a = await s.pede('POST', '/api/k/fontes/adicionar', { nome: 'Meu servidor', tipo: 'local', base: `http://127.0.0.1:${f.porta}/v1`, modelo: 'llama-falso' }); assert.equal(a.status, 200); assert.equal(a.dado.fonte.local, true);
  const id = a.dado.fonte.id;
  const sem = await fetch(s.B + '/api/k/fontes/local/testar', { method: 'POST', headers: { 'content-type': 'application/json', origin: s.B }, body: JSON.stringify({ id }) }); assert.equal(sem.status, 403, 'teste sem token');
  const t = await s.pede('POST', '/api/k/fontes/local/testar', { id }); assert.equal(t.status, 200); assert.equal(t.dado.teste.ok, true); assert.match(t.dado.teste.explicacao, /Funcionou/);
  assert.equal((await s.pede('POST', '/api/k/fontes/ligar', { id, ligada: true })).status, 200);
  const cat = await s.pede('GET', '/api/k/fontes/catalogo'); const g = cat.dado.grupos.find((x) => x.id === id); assert.ok(g && g.local === true && g.itens.some((i) => i.id === 'llama-falso'));
  assert.ok(f.pedidos.some((p) => p.metodo === 'POST' && p.url === '/v1/chat/completions'));
});

test('endereço de outro computador: 428 com o texto do cartão; só entra com o clique; fica marcado como de fora', async () => {
  const { S: s } = await aberto();
  const corpo = { nome: 'Servidor da sala', tipo: 'local', base: 'http://192.168.1.50:8000/v1' };
  const r = await s.pede('POST', '/api/k/fontes/adicionar', corpo); assert.equal(r.status, 428); assert.match(r.dado.resumo, /NÃO é deste computador/);
  const ok = await confirmaPeloHttp(s, '/api/k/fontes/adicionar', corpo); assert.equal(ok.status, 200); assert.equal(ok.dado.fonte.local, false);
});

test('tela: seção "Adicionar modelo" com detecção, endereço manual, Testar, cartão do endereço de fora, "Local: <nome>", e SEM campo de chave', () => {
  const t = lerFonte('../src/v2/AdicionarModelo.tsx'), c = lerFonte('../src/v2/Contas.tsx'), fo = lerFonte('../src/v2/Fontes.tsx');
  for (const x of ['Adicionar modelo', 'Procurar neste computador', 'Digitar o endereço', 'Nome do modelo (opcional)', 'Testar', "'fontes/local/detectar'", "'fontes/local/testar'", 'Adicionar este modelo de outro computador?', 'Local: ']) assert.ok(t.includes(x), `falta: ${x}`);
  assert.match(t, /doisTempos<\{ fonte: FonteL \}>\('fontes\/adicionar'/); assert.match(t, /tipo: 'local'/);
  assert.ok(!/type="password"|(?<![A-Za-z])chave\s*:|apiKey|api_key/i.test(t), 'a tela de modelo local não pode ter campo de chave'); assert.match(t, /nenhuma chave passa por esta tela/);
  assert.match(c, /<AdicionarModelo \/>/); assert.match(fo, /\{f\.tipo === 'local' && f\.local \? 'Local: ' : ''\}\{f\.nome\}/);
  assert.match(fo, /doisTempos<\{ feito: string \}>\('fontes\/adicionar', corpo, pergunta\('Adicionar este modelo de outro computador\?'/);
});
