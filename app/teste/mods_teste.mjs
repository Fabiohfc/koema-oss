// Onda núcleo 2 (item 2) · mods: extensão DECLARATIVA (gancho, comando de barra, painel), sem código de terceiro. Esquema fechado, dois tempos
// para instalar/ligar/desligar/remover/desfazer, proposta só como texto, e a regra central: gancho SÓ APERTA.
// Pasta temporária, motor simulado. Rodar: node --test teste/mods_teste.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { clica } from './_confirmacao.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarMods, registrarMods, validarManifesto, descrever, ACOES, ROTAS_PAINEL } from '../servidor/mods/mods.mjs';
import { criarHarness } from '../servidor/harness/harness.mjs';
import { criarHarnessContinuo } from '../servidor/harness/contexto/contexto.mjs';
import { textoDeLigar } from '../servidor/harness/controle.mjs';
import { Recusa } from '../servidor/onda2/comum.mjs';

const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'mods-teste-'));
after(() => fs.rmSync(BASE, { recursive: true, force: true }));
const chama = (nome, args) => ({ tipo: 'chamada', nome, args: JSON.stringify(args) }), diz = (t) => ({ tipo: 'texto', delta: t });
const pega = (fn) => { try { fn(); } catch (e) { return e; } return assert.fail('devia ter recusado'); };
const confirma = (fn, corpo) => { const e = pega(() => fn(corpo)); assert.ok(e instanceof Recusa && e.status === 428, `esperava 428: ${e.message}`); assert.equal(pega(() => fn({ ...corpo, confirmacao: e.extra.resumo })).status, 428, 'o eco do resumo não confirma (Onda 18e)'); return { r: fn({ ...corpo, confirmacao: clica(e.extra) }), resumo: e.extra.resumo }; };
// Onda 18e: cartão e Controle total também confirmam por token do clique; o eco do texto exato volta 428 com o pedido.
const comToken = (fn, texto) => { let e; try { fn(texto); } catch (x) { e = x; } assert.equal(e?.status, 428, e?.message ?? 'o eco devia ser recusado'); if (texto !== undefined) assert.equal(e.extra.resumo, texto); return fn(clica(e.extra)); };
const responde = (h, a, escolha) => comToken((t) => h.responderAprovacao(a.id, { escolha, texto: t }), a.texto);
const ligaTotal = (h, s) => comToken((t) => h.definirModo(s, 'controle_total', { prazo: '1h', confirmacao: t }), textoDeLigar({ pastas: h.estado().controle.pastas, prazo: '1h' }));
const BOM = { id: 'guarda-ata', nome: 'Guarda da ata', versao: '1', descricao: 'Aperta a gravação de atas.',
  ganchos: [{ quando: 'antes', ferramenta: 'gravar_arquivo', argumento: { campo: 'caminho', contem: 'atas/' }, acao: 'confirmar', texto: 'Ata é documento oficial: confira antes de gravar.' }],
  comandos: [{ barra: 'ata', descricao: 'Pede uma ata', modelo: 'Monte a ata de {reuniao} com {itens}.', campos: [{ nome: 'reuniao', rotulo: 'Reunião' }, { nome: 'itens', rotulo: 'Itens', padrao: 'os pontos decididos' }] }],
  paineis: [{ titulo: 'Tarefas', rota: 'h/tarefas', componente: 'tabela', caminho: 'tarefas', campos: ['objetivo', 'estado'] }] };
const com = (muda) => { const m = structuredClone(BOM); muda(m); return m; };
function mundo({ ligada = true } = {}) {
  const raiz = fs.mkdtempSync(path.join(BASE, 'm-')), dir = path.join(raiz, 'mods'), propostas = path.join(raiz, 'area/mods-propostos'), daCasa = path.join(raiz, 'da_casa');
  fs.mkdirSync(propostas, { recursive: true }); fs.mkdirSync(path.join(daCasa, 'casa-exemplo'), { recursive: true });
  fs.writeFileSync(path.join(daCasa, 'casa-exemplo/mod.json'), JSON.stringify({ id: 'casa-exemplo', nome: 'Da casa', versao: '1', descricao: 'Exemplo.', ganchos: [{ quando: 'pedido', acao: 'avisar', texto: 'LEMBRETE-DA-CASA: confira cada afirmação.' }] }));
  let t = 1_800_000_000_000;
  const M = criarMods({ dir, ligada, propostas, daCasa, agora: () => t++ });
  return { raiz, dir, propostas, daCasa, M, registro: () => fs.readFileSync(path.join(dir, 'registro.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}

test('esquema FECHADO: campo desconhecido, ação fora da lista, HTML/script/código, rota fora da lista e nome reservado são recusa (com o motivo); o bom passa', () => {
  assert.equal(validarManifesto(JSON.stringify(BOM)).ok, true); assert.equal(validarManifesto(BOM).manifesto.comandos[0].enviar, false);
  const ruins = [[(m) => { m.codigo = 'x'; }, /campo desconhecido \(codigo\)/], [(m) => { m.ganchos[0].script = 'alert(1)'; }, /ganchos\[0\]: campo desconhecido \(script\)/], [(m) => { m.paineis[0].html = '<b>x</b>'; }, /paineis\[0\]: campo desconhecido \(html\)/],
    [(m) => { m.ganchos[0].acao = 'liberar'; }, /não existe ação que libere/], [(m) => { m.ganchos[0].acao = 'executar'; }, /só vale/], [(m) => { m.ganchos[0].quando = 'sempre'; }, /pedido, antes ou depois/],
    [(m) => { m.ganchos[0] = { quando: 'depois', ferramenta: 'x_y', acao: 'bloquear', texto: 't' }; }, /em "depois" só vale avisar, registrar/], [(m) => { m.ganchos[0] = { quando: 'pedido', acao: 'bloquear', texto: 't' }; }, /em "pedido" só vale/],
    [(m) => { m.ganchos[0].argumento = { campo: 'caminho', regex: '.*' }; }, /campo desconhecido \(regex\)/], [(m) => { m.ganchos[0].argumento = { campo: 'caminho', contem: 'a', igual: 'b' }; }, /exatamente um/],
    [(m) => { m.ganchos[0].ferramenta = 'Gravar Arquivo; rm'; }, /nome de ferramenta/], [(m) => { m.ganchos[0].texto = 'x'.repeat(501); }, /texto de 1 a 500/], [(m) => { m.ganchos[0].texto = 'a\u0000b'; }, /caractere de controle/],
    [(m) => { m.comandos[0].barra = 'predador'; }, /não seja comando do próprio app/], [(m) => { m.comandos[0].modelo = 'Use {outro}'; }, /campo não declarado \(\{outro\}\)/], [(m) => { m.comandos[0].executar = 'ls'; }, /campo desconhecido \(executar\)/],
    [(m) => { m.paineis[0].rota = 'o2/arquivo/apagar'; }, /só rota de leitura da lista/], [(m) => { m.paineis[0].rota = '../../etc/passwd'; }, /só rota de leitura/], [(m) => { m.paineis[0].componente = 'iframe'; }, /lista, tabela, contador, texto/],
    [(m) => { m.paineis[0].caminho = 'a[0].__proto__'; }, /caminho/], [(m) => { m.id = '../fora'; }, /id:/], [(m) => { m.ganchos = []; m.comandos = []; m.paineis = []; }, /não declara nenhum/], [(m) => { m.ganchos = Array(13).fill(m.ganchos[0]); }, /lista de até 12/]];
  for (const [muda, re] of ruins) { const v = validarManifesto(com(muda)); assert.equal(v.ok, false, String(re)); assert.match(v.erros.join(' | '), re); }
  assert.match(validarManifesto('{nao json').erros[0], /não é JSON/); assert.match(validarManifesto('x'.repeat(40_000)).erros[0], /acima de/); assert.equal(validarManifesto([]).ok, false);
  assert.deepEqual(Object.values(ACOES).flat().filter((a) => /liber|aprov|permit|execut/.test(a)), [], 'a lista de ações não tem nada que afrouxe ou execute');
  assert.ok(Object.keys(ROTAS_PAINEL).every((r) => !/apagar|enviar|gravar|ligar|instalar/.test(r)));
});

test('chave DESLIGADA (fábrica): nada aparece, nenhum gancho vale e toda escrita é recusada, mesmo com estado antigo no disco dizendo "ligado"', () => {
  const m = mundo(); confirma((c) => m.M.ligar(c), { id: 'casa-exemplo' }); assert.equal(m.M.pedido({ texto: 'oi' }).avisos.length, 1);
  const off = criarMods({ dir: m.dir, ligada: false, propostas: m.propostas, daCasa: m.daCasa });
  assert.deepEqual(off.estado(), { ligada: false, mods: [], propostas: [], rotas_painel: ROTAS_PAINEL, ultima: null }); assert.deepEqual(off.ativos(), { ligada: false, comandos: [], paineis: [] });
  assert.deepEqual(off.pedido({ texto: 'oi' }), { avisos: [], registros: [] }); assert.deepEqual(off.ferramenta('antes', { nome: 'gravar_arquivo', args: {} }), { avisos: [], registros: [], bloqueio: null, cartao: null });
  for (const a of ['instalar', 'ligar', 'desligar', 'remover', 'desfazer']) assert.equal(pega(() => off[a]({ id: 'casa-exemplo', manifesto: JSON.stringify(BOM) })).status, 403, a);
});

test('instalar, ligar, desligar, remover e desfazer: tudo em dois tempos com o texto exato; instalado nasce DESLIGADO; procedência e sha no registro; nada é apagado', () => {
  const m = mundo(), bruto = JSON.stringify(BOM);
  assert.deepEqual(m.M.estado().mods.map((x) => [x.id, x.da_casa, x.ligado]), [['casa-exemplo', true, false]], 'o mod da casa aparece, desligado');
  assert.equal(pega(() => m.M.instalar({ manifesto: JSON.stringify(com((x) => { x.codigo = 1; })) })).status, 422); assert.equal(pega(() => m.M.instalar({})).status, 400);
  assert.equal(pega(() => m.M.instalar({ manifesto: bruto, confirmacao: 'sim, pode' })).status, 428, 'texto errado não instala (Onda 18e: o que não é token do clique volta 428)');
  const { r, resumo } = confirma((c) => m.M.instalar(c), { manifesto: bruto });
  for (const re of [/^Instalar o mod "Guarda da ata" \(guarda-ata, versão 1\)\./, /antes de a ferramenta gravar_arquivo quando o argumento "caminho" contém "atas\/": exige cartão com este texto \(e BLOQUEIA se for ferramenta só de leitura\): "Ata é documento oficial/, /Acrescenta o comando \/ata: põe no campo de mensagem, para você revisar/, /Painel "Tarefas": mostra as tarefas acompanhadas \(leitura\), como tabela/, /não roda código, não lê arquivo e não fala com a rede/, /só aperta/, /Procedência: manifesto colado por você na tela/, /sha256 [a-f0-9]{64}/, /fica DESLIGADO/]) assert.match(resumo, re);
  assert.equal(r.mod.ligado, false); assert.deepEqual(m.M.ativos().comandos, []); assert.equal(m.M.ferramenta('antes', { nome: 'gravar_arquivo', args: { caminho: 'atas/a.md' } }).cartao, null, 'instalado e desligado não vale');
  assert.equal(pega(() => m.M.instalar({ manifesto: bruto })).status, 409, 'mesmo nome de novo');
  const l = confirma((c) => m.M.ligar(c), { id: 'guarda-ata' }); assert.match(l.resumo, /^Ligar o mod "Guarda da ata"/); assert.match(l.resumo, /Se o manifesto mudar no disco, o mod desliga sozinho/);
  assert.deepEqual(m.M.ativos().comandos.map((c) => [c.mod, c.barra, c.enviar]), [['guarda-ata', 'ata', false]]); assert.deepEqual(m.M.ativos().paineis.map((p) => [p.titulo, p.rota, p.componente]), [['Tarefas', 'h/tarefas', 'tabela']]);
  assert.deepEqual(m.M.ferramenta('antes', { nome: 'gravar_arquivo', args: { caminho: 'Atas/a.md' } }).cartao, { mod: 'guarda-ata', texto: 'Ata é documento oficial: confira antes de gravar.', confirmar: true }, 'o padrão simples ignora caixa');
  assert.equal(m.M.ferramenta('antes', { nome: 'gravar_arquivo', args: { caminho: 'notas/a.md' } }).cartao, null); assert.equal(m.M.ferramenta('antes', { nome: 'editar_arquivo', args: { caminho: 'atas/a.md' } }).cartao, null);
  // manifesto trocado no disco depois de ligado: o mod desliga sozinho (o sha do estado não bate) e a tela diz que mudou
  const arq = path.join(m.dir, 'instalados/guarda-ata/mod.json'); fs.writeFileSync(arq, JSON.stringify(com((x) => { x.ganchos[0].acao = 'registrar'; })));
  assert.deepEqual(m.M.estado().mods.find((x) => x.id === 'guarda-ata').mudou, true); assert.deepEqual(m.M.ativos().comandos, []); fs.writeFileSync(arq, bruto);
  // link simbólico no lugar do manifesto não é lido
  fs.renameSync(arq, arq + '.x'); fs.symlinkSync(arq + '.x', arq); assert.ok(!m.M.estado().mods.some((x) => x.id === 'guarda-ata')); fs.unlinkSync(arq); fs.renameSync(arq + '.x', arq);
  const d = confirma((c) => m.M.desligar(c), { id: 'guarda-ata' }); assert.match(d.resumo, /^Desligar o mod "Guarda da ata"/); assert.match(d.resumo, /Deixa de valer/); assert.deepEqual(m.M.ativos().comandos, []);
  let u = confirma((c) => m.M.desfazer(c), {}); assert.match(u.resumo, /ligar de novo o mod "Guarda da ata"/); assert.match(u.resumo, /volta a valer/); assert.equal(m.M.ativos().comandos.length, 1);
  assert.equal(pega(() => m.M.desfazer({})).status, 409, 'desfazer de um desfazer não existe');
  assert.equal(pega(() => m.M.remover({ id: 'casa-exemplo' })).status, 409, 'mod da casa não se remove');
  const rm = confirma((c) => m.M.remover(c), { id: 'guarda-ata' }); assert.match(rm.resumo, /nada é apagado/); assert.ok(!m.M.estado().mods.some((x) => x.id === 'guarda-ata'));
  assert.equal(fs.readdirSync(path.join(m.dir, 'removidos')).length, 1, 'a pasta foi guardada, não apagada');
  u = confirma((c) => m.M.desfazer(c), {}); assert.match(u.resumo, /trazer de volta o mod "guarda-ata" \(desligado\)/); assert.deepEqual(m.M.estado().mods.find((x) => x.id === 'guarda-ata').ligado, false);
  assert.deepEqual(m.registro().map((x) => [x.acao, x.id]), [['instalar', 'guarda-ata'], ['ligar', 'guarda-ata'], ['desligar', 'guarda-ata'], ['desfazer', 'guarda-ata'], ['remover', 'guarda-ata'], ['desfazer', 'guarda-ata']]);
  assert.match(m.registro()[0].procedencia, /colado por você/); assert.match(m.registro()[0].sha, /^[a-f0-9]{64}$/); assert.equal(m.M.estado().ultima.acao, 'desfazer');
});

test('a Koema só PROPÕE: arquivo de texto na pasta de propostas é listado e validado, nunca carregado; quem instala (e depois liga) é o dono, e a procedência fica dita', () => {
  const m = mundo();
  fs.writeFileSync(path.join(m.propostas, 'guarda-ata.json'), JSON.stringify(BOM)); fs.writeFileSync(path.join(m.propostas, 'torto.json'), JSON.stringify(com((x) => { x.ganchos[0].acao = 'liberar'; })));
  fs.writeFileSync(path.join(m.raiz, 'fora.json'), JSON.stringify(com((x) => { x.id = 'por-link'; }))); fs.symlinkSync(path.join(m.raiz, 'fora.json'), path.join(m.propostas, 'por-link.json')); fs.writeFileSync(path.join(m.propostas, 'Nome Ruim.json'), '{}');
  const p = m.M.estado().propostas;
  assert.deepEqual(p.map((x) => [x.arquivo, x.valida]), [['guarda-ata.json', true], ['por-link.json', false], ['torto.json', false]]); assert.match(p[2].erros.join(' '), /não existe ação que libere/); assert.match(p[1].erros[0], /não deu para ler/);
  assert.deepEqual(m.M.ativos().comandos, []); assert.equal(m.M.ferramenta('antes', { nome: 'gravar_arquivo', args: { caminho: 'atas/a.md' } }).cartao, null, 'proposta não vale nada enquanto não for instalada E ligada');
  assert.equal(pega(() => m.M.instalar({ proposta: '../fora.json' })).status, 400); assert.equal(pega(() => m.M.instalar({ proposta: 'torto.json' })).status, 422); assert.equal(pega(() => m.M.instalar({ proposta: 'por-link.json' })).status, 404);
  const { r, resumo } = confirma((c) => m.M.instalar(c), { proposta: 'guarda-ata.json' });
  assert.match(resumo, /Procedência: proposta escrita pela Koema \(guarda-ata\.json\)/); assert.equal(r.mod.ligado, false); assert.match(r.mod.procedencia, /proposta escrita pela Koema/);
  assert.equal(m.M.estado().propostas[0].ja_instalado, true);
});

// ── no harness: gancho SÓ APERTA
function harnessCom(mods, passos, extra = {}) {
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'); fs.mkdirSync(raiz);
  const pedidos = [];
  const h = criarHarness({ dir: path.join(casa, 'estado'), raiz, home: casa, sincronizadas: { pastas: [], falhas: [] }, controle: { pastas: [raiz] },
    leitura: { ler_nota: { descricao: 'lê nota', parametros: {}, roda: () => 'nota lida', resumo: () => 'lido' } },
    motor: async function* ({ mensagens }) { pedidos.push(structuredClone(mensagens)); for (const p of passos.shift() ?? [diz('(fim)')]) yield p; },
    efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }), ...(mods ? { mods } : {}) }, ...extra });
  const x = { h, casa, raiz, pedidos, p: (s) => h.desde(s).projecoes, ev: (s) => h.logDe(s).eventos() };
  x.turno = async (s, texto, ...p) => { passos.push(...p); h.enviar(s, texto); await h.espera(s); return x.p(s); };
  x.sistema = (i = -1) => pedidos.at(i).find((m) => m.role === 'system').content;
  x.total = () => { const s = h.novaSessao().sessao; h.definirModo(s, 'escrita_aprovada'); ligaTotal(h, s); return s; };
  return x;
}
function modsCom(ganchos) {
  const m = mundo(); confirma((c) => m.M.instalar(c), { manifesto: JSON.stringify({ id: 'teste', nome: 'Teste', versao: '1', descricao: 'd', ganchos }) }); confirma((c) => m.M.ligar(c), { id: 'teste' }); return m.M;
}

test('gancho de PEDIDO (o mod "contraditório"): o lembrete entra no fim da instrução de sistema só no turno em que casou, fica no registro, e não mexe na fala do dono', async () => {
  const M = modsCom([{ quando: 'pedido', argumento: { contem: 'tenho certeza' }, acao: 'avisar', texto: 'LEMBRETE: separe e verifique cada afirmação.' }, { quando: 'pedido', acao: 'registrar' }]);
  const x = harnessCom(M, []), s = x.h.novaSessao().sessao;
  await x.turno(s, 'Tenho certeza de que o saldo fechou.', [diz('Vou conferir item a item.')]);
  assert.match(x.sistema(), /\n\n\[Lembrete do mod "teste", ligado pelo dono\] LEMBRETE: separe e verifique cada afirmação\.$/);
  assert.equal(x.pedidos.at(-1).filter((m) => m.role === 'user').at(-1).content.includes('LEMBRETE'), false, 'a fala do dono vai como ele escreveu');
  assert.deepEqual(x.ev(s).filter((e) => e.type.startsWith('mod.')).map((e) => [e.type, e.payload.acao ?? e.payload.avisos ?? e.payload.texto?.slice(0, 8)]), [['mod.pedido', 1], ['mod.hook', 'registrar'], ['mod.note', 'LEMBRETE']]);
  assert.deepEqual(x.p(s).turnos[0].mods.map((y) => [y.mod, y.quando, y.acao]), [['teste', 'pedido', 'registrar'], ['teste', 'pedido', 'avisar']]);
  await x.turno(s, 'E o resto?', [diz('ok')]);
  assert.ok(!x.sistema().includes('LEMBRETE'), 'turno seguinte sem casar: sem lembrete');
  const sem = harnessCom(null, []), s2 = sem.h.novaSessao().sessao; await sem.turno(s2, 'Tenho certeza.', [diz('ok')]);
  assert.ok(!sem.sistema().includes('Lembrete')); assert.equal(sem.ev(s2).filter((e) => e.type.startsWith('mod.')).length, 0, 'sem a chave o harness nem consulta mods');
});

test('pelo caminho de PRODUÇÃO (harness com contexto contínuo): o lembrete do mod chega ao modelo na instrução de sistema, fora do bloco de estado e fora de envelope', async () => {
  const M = modsCom([{ quando: 'pedido', acao: 'avisar', texto: 'LEMBRETE-CONTINUO: confira cada afirmação.' }]);
  const casa = fs.mkdtempSync(path.join(BASE, 'casa-')), raiz = path.join(casa, 'Koema-area'); fs.mkdirSync(raiz); const pedidos = [];
  const h = criarHarnessContinuo({ dir: path.join(casa, 'estado'), raiz, home: casa, sincronizadas: { pastas: [], falhas: [] }, efeitos: { lerQuadro: () => ({ pendencias: [] }), kernel: async () => ({ ok: true }), mods: M },
    motor: async function* ({ mensagens }) { pedidos.push(structuredClone(mensagens)); yield diz('ok'); } });
  const s = h.novaSessao().sessao; h.enviar(s, 'O saldo fechou.'); await h.espera(s);
  const sis = pedidos[0].find((m) => m.role === 'system').content, resto = pedidos[0].filter((m) => m.role !== 'system').map((m) => String(m.content)).join('\n');
  assert.ok(sis.includes('\n\n[Lembrete do mod "teste", ligado pelo dono] LEMBRETE-CONTINUO: confira cada afirmação.\n\nContexto contínuo:'), sis.slice(-900)); assert.ok(!resto.includes('LEMBRETE-CONTINUO'), 'não entra como fala do dono nem como dado');
});

test('gancho ANTES · bloquear recusa sem cartão; exigir_cartao e confirmar FORÇAM o cartão onde ele seria dispensado (Controle total e "Nesta sessão"); em leitura viram bloqueio; registrar só registra', async () => {
  const M = modsCom([{ quando: 'antes', ferramenta: 'gravar_arquivo', argumento: { campo: 'caminho', comeca: 'proibido/' }, acao: 'bloquear', texto: 'Pasta congelada.' },
    { quando: 'antes', ferramenta: 'gravar_arquivo', argumento: { campo: 'caminho', contem: 'atas/' }, acao: 'confirmar', texto: 'Ata é documento oficial.' },
    { quando: 'antes', ferramenta: 'ler_nota', acao: 'exigir_cartao', texto: 'Nota sensível.' }, { quando: 'antes', ferramenta: '*', acao: 'registrar' }]);
  const x = harnessCom(M, []), s = x.total();
  let p = await x.turno(s, 'grave', [chama('gravar_arquivo', { caminho: 'proibido/a.md', conteudo: 'x' })], [diz('ok')]);
  assert.match(p.chamadas[0].recusada, /bloqueada pelo mod "teste", que o dono ligou: Pasta congelada\./); assert.equal(p.aprovacoes.length, 0); assert.ok(!fs.existsSync(path.join(x.raiz, 'proibido/a.md')));
  p = await x.turno(s, 'grave', [chama('gravar_arquivo', { caminho: 'livre/a.md', conteudo: 'x' })], [diz('ok')]);
  assert.equal(p.aprovacoes.length, 0, 'sem gancho que case, o Controle total segue dispensando o cartão'); assert.ok(fs.existsSync(path.join(x.raiz, 'livre/a.md')));
  p = await x.turno(s, 'grave', [chama('gravar_arquivo', { caminho: 'atas/a.md', conteudo: 'x' })]);
  const a = p.aprovacoes.at(-1);
  assert.equal(p.status, 'waiting_approval', 'o mod força o cartão mesmo em Controle total'); assert.deepEqual(a.escolhas, ['negar', 'uma_vez']); assert.deepEqual(a.mod, { id: 'teste', texto: 'Ata é documento oficial.', confirmar: true }); assert.match(a.motivo_cartao, /o mod "teste" exige cartão/);
  assert.ok(!fs.existsSync(path.join(x.raiz, 'atas/a.md'))); responde(x.h, a, 'uma_vez'); await x.h.espera(s);
  assert.ok(fs.existsSync(path.join(x.raiz, 'atas/a.md')), 'aprovado pelo dono, grava'); assert.equal(x.ev(s).filter((e) => e.type === 'mod.hook' && e.payload.acao === 'confirmar').length, 1, 'a retomada depois do cartão não reavalia o gancho');
  // "Nesta sessão" já concedida não dispensa o cartão que o mod exige
  const y = harnessCom(M, []), s2 = y.h.novaSessao().sessao; y.h.definirModo(s2, 'escrita_aprovada');
  await y.turno(s2, 'grave', [chama('gravar_arquivo', { caminho: 'notas/a.md', conteudo: 'x' })]); let b = y.p(s2).aprovacoes[0]; responde(y.h, b, 'sessao'); await y.h.espera(s2);
  await y.turno(s2, 'grave', [chama('gravar_arquivo', { caminho: 'notas/b.md', conteudo: 'x' })], [diz('ok')]); assert.equal(y.p(s2).aprovacoes.length, 1, 'controle do teste: a concessão dispensa o cartão em notas/');
  await y.turno(s2, 'grave', [chama('gravar_arquivo', { caminho: 'atas/b.md', conteudo: 'x' })]); assert.equal(y.p(s2).status, 'waiting_approval', 'em atas/ o mod exige o cartão apesar da concessão'); y.h.parar(s2); await y.h.espera(s2);
  // leitura não tem cartão: exigir cartão vira bloqueio (aperto), e a ferramenta não roda
  p = await x.turno(s, 'leia', [chama('ler_nota', {})], [diz('ok')]);
  assert.match(p.chamadas.at(-1).recusada, /exige cartão para esta ferramenta; leitura não tem cartão, então ela foi bloqueada: Nota sensível\./); assert.ok(!String(p.chamadas.at(-1).saida).includes('nota lida'));
  assert.ok(x.ev(s).filter((e) => e.type === 'mod.hook' && e.payload.acao === 'registrar').length >= 4, 'cada chamada ficou registrada pelo gancho "*"');
});

test('gancho DEPOIS avisa no passo seguinte; o motor de ganchos que falha fecha NEGADO; com mod ligado, nada que pedia cartão passa a ser dispensado', async () => {
  const M = modsCom([{ quando: 'depois', ferramenta: 'ler_nota', acao: 'avisar', texto: 'DEPOIS-DE-LER: cite a nota pelo nome.' }]);
  const x = harnessCom(M, []), s = x.h.novaSessao().sessao;
  await x.turno(s, 'leia', [chama('ler_nota', {})], [diz('Li a nota.')]);
  assert.ok(!x.sistema(0).includes('DEPOIS-DE-LER'), 'antes da ferramenta, o lembrete não existe'); assert.match(x.sistema(1), /DEPOIS-DE-LER: cite a nota pelo nome\.$/); assert.match(x.p(s).chamadas[0].saida, /nota lida/, 'a saída da ferramenta não é alterada pelo mod');
  // ferramenta recusada não dispara "depois"
  await x.turno(s, 'x', [chama('nao_existe', {})], [diz('ok')]); assert.equal(x.ev(s).filter((e) => e.type === 'mod.note').length, 1);
  const quebrado = { pedido: () => { throw new Error('x'); }, ferramenta: () => { throw new Error('x'); } }, q = harnessCom(quebrado, []), sq = q.total();
  const p = await q.turno(sq, 'grave', [chama('gravar_arquivo', { caminho: 'a.md', conteudo: 'x' })], [diz('ok')]);
  assert.match(p.chamadas[0].recusada, /não deu para avaliar os ganchos desta chamada; por segurança ela não rodou/); assert.ok(!fs.existsSync(path.join(q.raiz, 'a.md'))); assert.equal(q.ev(sq).find((e) => e.type === 'mod.pedido').payload.falhou, true);
  // propriedade: para as mesmas chamadas, ligar qualquer mod nunca tira um cartão que existia sem ele
  const tudo = modsCom([{ quando: 'antes', ferramenta: '*', acao: 'avisar', texto: 'a' }, { quando: 'antes', ferramenta: '*', acao: 'registrar' }, { quando: 'depois', ferramenta: '*', acao: 'avisar', texto: 'd' }, { quando: 'pedido', acao: 'avisar', texto: 'p' }]);
  for (const cham of [chama('gravar_arquivo', { caminho: 'n.md', conteudo: 'x' }), chama('criar_pendencia', { texto: 'pendência de teste' }), chama('propor_memoria', { titulo: 't', conteudo: 'c' })]) {
    const pede = async (mods, modo) => { const w = harnessCom(mods, []), sw = modo === 'ct' ? w.total() : (() => { const z = w.h.novaSessao().sessao; w.h.definirModo(z, 'escrita_aprovada'); return z; })(); const r = await w.turno(sw, 'faça', [cham]); const st = r.status; if (st === 'waiting_approval') { w.h.parar(sw); await w.h.espera(sw); } return st; };
    for (const modo of ['ea', 'ct']) { const semMod = await pede(null, modo), comMod = await pede(tudo, modo); if (semMod === 'waiting_approval') assert.equal(comMod, 'waiting_approval', `${cham.nome} em ${modo}: com mod continua pedindo cartão`); }
  }
});

test('rotas: estado e ativos são leitura; configuração, verificação e ações são escrita; não há rota que avalie gancho', () => {
  const rotas = []; registrarMods({ leitura: (r) => rotas.push(`GET ${r}`), escrita: (r) => rotas.push(`POST ${r}`) }, mundo().M);
  assert.deepEqual(rotas, ['GET /api/k/mods/estado', 'GET /api/k/mods/ativos', 'POST /api/k/mods/configurar', 'POST /api/k/mods/verificar', 'POST /api/k/mods/instalar', 'POST /api/k/mods/ligar', 'POST /api/k/mods/desligar', 'POST /api/k/mods/remover', 'POST /api/k/mods/desfazer']);
  assert.equal(validarManifesto(fs.readFileSync(new URL('../servidor/mods/da_casa/contraditorio/mod.json', import.meta.url), 'utf8')).ok, true, 'o mod da casa passa no esquema');
  assert.ok(descrever(BOM).length === 3);
});
