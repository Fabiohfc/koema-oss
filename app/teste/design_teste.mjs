// node --test teste/design_teste.mjs    (a única prova que abre o Chrome headless só roda com KOEMA_DESIGN_TESTE_CHROME=1:
// dentro do app, teste de servidor não sobe navegador por padrão; KOEMA_TESTE_SEM_CHROME=1 continua pulando)
// Modelo simulado, relógio na mão, tudo em pasta temporária.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validar, preencher, diferenca, LIMITES } from '../servidor/design/peca.mjs';
import { renderizar } from '../servidor/design/render.mjs';
import { KOEMA, criarSistemas, carregar } from '../servidor/design/sistemas.mjs';
import { criarDesign, RECUSA_CONFIDENCIAL, extrairJson } from '../servidor/design/design.mjs';
import { criarGeradorLocal } from '../servidor/design/gerador_local.mjs';
import { criarExportador, NaoDisponivel } from '../servidor/design/exportar.mjs';
import { registrar, P } from '../servidor/design/rotas.mjs';

const aqui = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'servidor', 'design', 'x'), ex = (n) => JSON.parse(fs.readFileSync(path.join(aqui, '..', 'exemplos', 'pecas', n), 'utf8'));
const DADOS = ex('dados_exemplo.json'), ARQUIVOS = { 'dados_exemplo.json': DADOS };
const base = () => ({ formato: 1, tipo: 'lamina', quadro: { largura: 1920, altura: 1080 }, sistema: 'koema', nome: 'Teste',
  paginas: [{ id: 'p1', elementos: [{ id: 't', tipo: 'titulo', caixa: [96, 96, 1200, 120], texto: 'Texto esperado no PDF' }, { id: 'n', tipo: 'numero', caixa: [96, 300, 500, 200], rotulo: 'Indicador', valor: '42%' }] }] });
const com = (fn) => { const p = base(); fn(p); return p; };
const codigos = (p, o) => validar(p, o).erros.map((e) => e.codigo);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'design-teste-'));
const AGORA = new Date(2030, 0, 15, 10, 0, 0).getTime();
const semExport = { disponivel: () => ({}), pdf: async () => { throw new NaoDisponivel('teste sem Chrome'); }, png: async () => { throw new NaoDisponivel('teste'); } };
function novo(extra = {}) { const area = tmp(), raiz = path.join(area, 'design'); return { area, raiz, d: criarDesign({ raiz, agora: () => AGORA, exportador: semExport, env: {}, ...extra }) }; }
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia ter recusado'); };

test('validador: os exemplos e a base passam', () => {
  assert.deepEqual(validar(base()).erros, []);
  for (const n of ['resultado.json', 'ponte.json']) assert.deepEqual(validar(ex(n)).erros, [], n);
});

test('validador: o que tem de reprovar, com mensagem que serve para corrigir', () => {
  const casos = [
    ['elemento fora do catálogo', com((p) => p.paginas[0].elementos.push({ id: 'x', tipo: 'video', caixa: [0, 0, 10, 10] })), 'elemento_fora_do_catalogo'],
    ['html como tipo', com((p) => p.paginas[0].elementos.push({ id: 'x', tipo: 'html', caixa: [0, 0, 10, 10], html: '<b>oi</b>' })), 'elemento_fora_do_catalogo'],
    ['cor literal', com((p) => { p.paginas[0].elementos[0].cor = '#ff0000'; }), 'estilo_nao_e_token'],
    ['cor rgb', com((p) => { p.paginas[0].elementos[0].cor = 'rgb(1,2,3)'; }), 'estilo_nao_e_token'],
    ['fonte literal no estilo', com((p) => { p.paginas[0].elementos[0].estilo = 'font-family: Comic Sans; font-size: 40px'; }), 'estilo_nao_e_token'],
    ['token que não existe', com((p) => { p.paginas[0].elementos[0].estilo = 'gigante'; }), 'estilo_nao_e_token'],
    ['campo desconhecido', com((p) => { p.paginas[0].elementos[0].onclick = 'alert(1)'; }), 'campo_desconhecido'],
    ['campo desconhecido no topo', com((p) => { p.script = 'x'; }), 'campo_desconhecido'],
    ['referência a dado inexistente', com((p) => { p.paginas[0].elementos[1].valor = { dado: 'kpi.nao_existe' }; }), 'dado_inexistente'],
    ['texto grande demais', com((p) => { p.paginas[0].elementos[0].texto = 'a'.repeat(LIMITES.titulo + 1); }), 'texto_longo'],
    ['elementos demais', com((p) => { for (let i = 0; i < LIMITES.elementos; i++) p.paginas[0].elementos.push({ id: `r${i}`, tipo: 'forma', forma: 'regua', caixa: [0, i, 10, 1] }); }), 'elementos_demais'],
    ['peça grande demais', com((p) => { p.paginas[0].elementos = Array.from({ length: 150 }, (_x, i) => ({ id: `t${i}`, tipo: 'texto', caixa: [0, 0, 10, 10], texto: 'a'.repeat(1900) })); }), 'grande_demais'],
    ['fora do quadro', com((p) => { p.paginas[0].elementos[0].caixa = [1800, 96, 400, 100]; }), 'fora_do_quadro'],
    ['lâmina com 2 páginas', com((p) => p.paginas.push({ id: 'p2', elementos: [{ id: 'z', tipo: 'forma', forma: 'caixa', caixa: [0, 0, 10, 10] }] })), 'paginas_demais'],
    ['imagem por endereço de rede', com((p) => p.paginas[0].elementos.push({ id: 'i', tipo: 'imagem', caixa: [0, 0, 10, 10], origem: 'https://exemplo.invalid/a.png' })), 'imagem_invalida'],
    ['grupo dentro de grupo', com((p) => p.paginas[0].elementos.push({ id: 'g', tipo: 'grupo', caixa: [0, 0, 100, 100], elementos: [{ id: 'g2', tipo: 'grupo', caixa: [0, 0, 10, 10], elementos: [] }] })), 'grupo_dentro_de_grupo'],
    ['id repetido', com((p) => { p.paginas[0].elementos[1].id = 't'; }), 'id_repetido'],
    ['quadro de outro tamanho', com((p) => { p.quadro = { largura: 800, altura: 600 }; }), 'quadro_invalido'],
    ['arquivo de dado fora da pasta', com((p) => { p.dados = { 'a.b': { arquivo: '../../etc/passwd', caminho: 'x' } }; }), 'dados_invalidos'],
    ['gráfico com valores a menos', com((p) => p.paginas[0].elementos.push({ id: 'gr', tipo: 'grafico', forma: 'barra', caixa: [0, 0, 100, 100], dados: { categorias: ['a', 'b'], series: [{ nome: 's', valores: [1] }] } })), 'grafico_invalido'],
    ['não é objeto', 'isto não é uma peça', 'nao_e_objeto'],
  ];
  for (const [nome, peca, codigo] of casos) assert.ok(codigos(peca).includes(codigo), `${nome}: esperava ${codigo}, veio ${codigos(peca).join(',') || 'nada'}`);
  const e = validar(com((p) => { p.paginas[0].elementos[0].cor = '#ff0000'; })).erros[0];
  assert.equal(e.onde, 'paginas[0].elementos[0].cor');
  assert.ok(e.aceita.includes('acento') && /token/.test(e.mensagem), 'o erro lista os tokens aceitos');
  assert.ok(codigos(base(), { sistemas: ['outro'] }).includes('sistema_invalido'));
});

test('dados: preenche por referência e reprova forma errada ou arquivo ausente', () => {
  const p = ex('resultado.json'), r = preencher(p, () => DADOS);
  assert.deepEqual(r.erros, []);
  assert.equal(r.peca.paginas[0].elementos.find((e) => e.id === 'k1').valor, 'R$ 42,6 mi');
  assert.equal(r.peca.dados, undefined);
  const semArq = preencher(p, () => { const e = new Error('x'); e.code = 'ENOENT'; throw e; });
  assert.ok(semArq.erros.every((e) => e.codigo === 'dado_indisponivel' && /não disponível/.test(e.mensagem)));
  const torto = preencher(p, () => ({ ...DADOS, receita_trimestral: 'não é série' }));
  assert.ok(torto.erros.some((e) => e.codigo === 'dado_grafico_invalido'));
});

test('renderização: estável, sem script, texto escapado, muda com o sistema', () => {
  const p = preencher(ex('resultado.json'), () => DADOS).peca, a = renderizar(p, KOEMA), b = renderizar(structuredClone(p), KOEMA);
  assert.equal(a, b, 'mesma peça, mesmo HTML');
  assert.ok(!/<script|javascript:|\son[a-z]+=|https?:\/\//i.test(a), 'sem script, sem manipulador, sem endereço de rede');
  assert.ok(a.includes("default-src 'none'") && a.includes('1920px 1080px') && a.includes('R$ 42,6 mi'));
  const mal = renderizar(com((q) => { q.paginas[0].elementos[0].texto = '<script>alert(1)</script><img src=x onerror=y>'; q.nome = '</title><script>'; }), KOEMA);
  assert.ok(!/<script|<img/i.test(mal) && mal.includes('&lt;script&gt;'));
  const outro = { ...KOEMA, id: 'outro', cor: { ...KOEMA.cor, acento: '#123456' } };
  assert.notEqual(renderizar(p, outro), a);
  assert.ok(renderizar(com((q) => q.paginas[0].elementos.push({ id: 'i', tipo: 'imagem', caixa: [0, 0, 10, 10], origem: 'biblioteca:x' })), KOEMA).includes('imagem não disponível'));
});

test('sistemas: o de fábrica, o configurado por caminho e o ausente com motivo', () => {
  const pasta = tmp(); fs.mkdirSync(path.join(pasta, 'empresa'));
  const def = JSON.parse(fs.readFileSync(path.join(aqui, '..', 'exemplos', 'sistemas', 'empresa', 'sistema.json'), 'utf8'));
  fs.writeFileSync(path.join(pasta, 'empresa', 'sistema.json'), JSON.stringify(def));
  const sem = criarSistemas({ pastas: [pasta], env: {} }).listar();
  assert.deepEqual(sem.map((s) => [s.id, s.disponivel]), [['koema', true], ['empresa', false]]);
  assert.match(sem[1].motivo, /^não disponível: defina a variável/);
  const css = path.join(pasta, 'tokens.css'), vars = [...new Set([...Object.values(def.cor), def.fonte_var, def.raio_var])];
  fs.writeFileSync(css, `:root{${vars.map((v, i) => `${v}: ${v === def.fonte_var ? '"Fonte Qualquer", Arial, sans-serif' : v === def.raio_var ? '4px' : `#0000${String(10 + i)}`};`).join('\n')}}`);
  const s = criarSistemas({ pastas: [pasta], env: { [def.tokens_css_env]: css } });
  assert.equal(s.pegar('empresa').disponivel, true);
  assert.equal(s.pegar('empresa').raio, 6);
  assert.ok(s.listar()[1].tokens.cor.includes('acento') && !JSON.stringify(s.listar()).includes('#0000'), 'a lista dá nomes de token, não valores');
  assert.match(carregar({ id: 'x', tokens_css: '/nao/existe.css' }).motivo, /não foi achado/);
  fs.writeFileSync(css, ':root{--a: #fff;}');
  assert.match(s.pegar('empresa').motivo, /faltam tokens de cor/);
});

test('gerar: modelo devolve lixo e nada vira arquivo; segunda tentativa entra', async () => {
  const vistos = [];
  const { raiz, d } = novo({ modelos: { local: async (e) => { vistos.push(e); return 'Claro! Aqui vai uma lâmina linda, sem JSON nenhum.'; } } });
  const r = await pega(() => d.gerar({ pedido: 'uma lâmina de teste', modelo: 'local' }));
  assert.equal(r.status, 422);
  assert.equal(r.extra.tentativas, 10);
  assert.equal(r.extra.erros[0].codigo, 'nao_e_json');
  assert.equal(r.extra.pode_tentar_de_novo, true);
  assert.equal(vistos[1].erros[0].codigo, 'nao_e_json', 'a volta leva o erro ao modelo');
  assert.deepEqual(fs.readdirSync(raiz), [], 'lixo não vira arquivo');

  // inválido de um jeito que parece peça: também não grava
  const { raiz: r2, d: d2 } = novo({ modelos: { local: async () => com((p) => { p.paginas[0].elementos[0].cor = '#f00'; p.paginas[0].elementos.push({ id: 'h', tipo: 'html', caixa: [0, 0, 1, 1] }); }) } });
  const e2 = await pega(() => d2.gerar({ pedido: 'uma lâmina de teste', modelo: 'local' }));
  assert.deepEqual(e2.extra.erros.map((e) => e.codigo).sort(), ['elemento_fora_do_catalogo', 'estilo_nao_e_token']);
  assert.deepEqual(fs.readdirSync(r2), []);

  // inválido na 1ª, válido na 2ª (dentro da mesma chamada) e a rota aceita os erros da chamada anterior
  let n = 0; const entradas = [];
  const { raiz: r3, d: d3 } = novo({ modelos: { local: async (e) => { entradas.push(e); return ++n === 1 ? '{"formato": 1' : `\`\`\`json\n${JSON.stringify(base())}\n\`\`\``; } } });
  const ok = await d3.gerar({ pedido: 'Lâmina de Teste Ação', erros: e2.extra.erros, modelo: 'local' });
  assert.equal(ok.tentativas, 2);
  assert.equal(entradas[0].erros.length, 2, 'erros da chamada anterior chegam ao modelo');
  assert.equal(ok.id, '2030-01-15-teste');
  assert.deepEqual(fs.readdirSync(path.join(r3, ok.id)).sort(), ['dados', 'eventos.jsonl', 'meta.json', 'peca.json', 'versoes']);
  assert.deepEqual(d3.pecas().map((p) => [p.id, p.versao, p.confidencial]), [[ok.id, 1, false]]);
  assert.equal(extrairJson('nada'), null);
});

test('gerar: o modelo recebe o catálogo sem valores e não escolhe arquivo', async () => {
  let entrada;
  const peca = ex('resultado.json');
  const { raiz, d } = novo({ voltas: 3, modelos: { local: async (e) => { entrada = e; return { ...peca, dados: { 'kpi.receita': { arquivo: 'dados/outro.json', caminho: 'x' } } }; } } });
  const g = await d.gerar({ pedido: 'resultado do trimestre', dados: peca.dados, arquivos: ARQUIVOS, modelo: 'local' });
  const visto = JSON.stringify(entrada);
  assert.ok(!visto.includes('42,6') && !visto.includes('318') && !visto.includes('dados_exemplo'), 'valor e arquivo não passam pelo modelo');
  assert.deepEqual(entrada.contrato.dados.find((x) => x.chave === 'serie.receita'), { chave: 'serie.receita', forma: 'serie' });
  // D578: valores hex agora entram no prompt system (sistema de design inteiro), mas NÃO no contrato JSON
 assert.ok(entrada.contrato.tokens.cor.includes('acento'), 'contrato tem nomes de token');
 assert.ok(!JSON.stringify(entrada.contrato).includes('#0058be'), 'contrato JSON não vaza valores hex');
 assert.ok(visto.includes('#0058be'), 'prompt system contém valores hex do sistema de design');
  assert.deepEqual(g.peca.dados, peca.dados, 'o catálogo de dados é o do dono');
  assert.ok(d.html(g.id).html.includes('R$ 42,6 mi'));
  assert.ok(fs.existsSync(path.join(raiz, g.id, 'dados', 'dados_exemplo.json')));
  const falta = await pega(() => d.gerar({ pedido: 'resultado', dados: peca.dados, arquivos: {} }));
  assert.equal(falta.status, 400);
});

test('confidencial: peça marcada só usa modelo local', async () => {
  let nuvem = 0, local = 0;
  const modelos = { local: async () => { local++; return base(); }, nuvem: async () => { nuvem++; return base(); } };
  const { d } = novo({ modelos });
  const e = await pega(() => d.gerar({ pedido: 'lâmina interna', confidencial: true, modelo: 'nuvem' }));
  assert.equal(e.status, 409); assert.equal(e.message, RECUSA_CONFIDENCIAL); assert.equal(nuvem, 0);
  const g = await d.gerar({ pedido: 'lâmina interna', confidencial: true });
  assert.equal(local, 1); assert.equal(d.peca(g.id).confidencial, true);
  // a trava do app, injetada, marca sozinha
  const { d: d2 } = novo({ modelos, detectar: ({ fala }) => ({ sim: /sigiloso/.test(fala) }) });
  assert.equal((await pega(() => d2.gerar({ pedido: 'plano sigiloso', modelo: 'nuvem' }))).status, 409);
  assert.equal((await d2.gerar({ pedido: 'cartaz da festa', modelo: 'nuvem' })).confidencial, false);
  // só nuvem ligada: confidencial não tem para onde ir
  const { d: d3 } = novo({ modelos: { nuvem: modelos.nuvem } });
  const semLocal = await pega(() => d3.gerar({ pedido: 'lâmina interna', confidencial: true }));
  assert.equal(semLocal.status, 503); assert.match(semLocal.message, /^não disponível: nenhum modelo local/);
  // a marca só sobe
  const livre = await d.gerar({ pedido: 'outra lâmina' });
  assert.equal(d.marcarConfidencial({ id: livre.id }).confidencial, true);
  assert.equal(d.peca(livre.id).confidencial, true);
  // Onda 31k (item 2): conteúdo de arquivo (fontes) também entra na detecção automática — um pedido inócuo com um anexo
  // sigiloso continua barrado de ir para nuvem, nunca só o texto do pedido conta.
  const { d: d4 } = novo({ modelos, detectar: ({ fala }) => ({ sim: /sigiloso/.test(fala) }) });
  const porFonte = await pega(() => d4.gerar({ pedido: 'cartaz da festa', modelo: 'nuvem', fontes: 'ata da reunião: plano sigiloso de expansão' }));
  assert.equal(porFonte.status, 409);
});

test('versões: só acrescenta, recusa base velha, mostra a diferença', async () => {
  const { raiz, d } = novo({ modelos: { local: async () => base() } });
  const g = await d.gerar({ pedido: 'lâmina de teste', modelo: 'local' });
  const v2 = structuredClone(g.peca);
  v2.paginas[0].elementos[0].texto = 'Título novo';
  v2.paginas[0].elementos = v2.paginas[0].elementos.filter((e) => e.id !== 'n');
  v2.paginas[0].elementos.push({ id: 'r', tipo: 'forma', forma: 'regua', caixa: [96, 240, 1728, 2] });
  const s = d.salvar({ id: g.id, base: 1, peca: v2 });
  assert.equal(s.versao, 2);
  assert.deepEqual(d.versoes(g.id).map((v) => [v.n, v.origem]), [[1, 'geracao'], [2, 'edicao']]);
  const dif = d.diferenca(g.id, 1, 2);
  assert.deepEqual(dif.acrescentados.map((x) => x.id), ['r']);
  assert.deepEqual(dif.tirados.map((x) => x.id), ['n']);
  assert.deepEqual(dif.alterados, [{ id: 't', tipo: 'titulo', campos: [{ campo: 'texto', de: 'Texto esperado no PDF', para: 'Título novo' }] }]);
  assert.equal((await pega(() => d.salvar({ id: g.id, base: 1, peca: v2 }))).status, 409, 'base velha');
  assert.equal(d.salvar({ id: g.id, base: 2, peca: v2 }).igual, true, 'salvar igual não cria versão');
  const ruim = await pega(() => d.salvar({ id: g.id, base: 2, peca: com((p) => { p.paginas[0].elementos[0].cor = 'red; background:url(x)'; }) }));
  assert.equal(ruim.status, 422);
  assert.equal(fs.readdirSync(path.join(raiz, g.id, 'versoes')).length, 2);
  assert.equal(d.peca(g.id, 1).peca.paginas[0].elementos[0].texto, 'Texto esperado no PDF', 'a versão 1 continua lá');
  // troca de sistema é versão; sistema que não existe reprova
  const troca = d.salvar({ id: g.id, base: 2, peca: { ...v2, sistema: 'koema', nome: 'Outro nome' }, origem: 'troca_de_sistema' });
  assert.deepEqual(troca.diferenca.peca.map((c) => c.campo), ['nome']);
  assert.equal((await pega(() => d.salvar({ id: g.id, base: 3, peca: { ...v2, sistema: 'fantasma' } }))).status, 422);
  assert.equal(diferenca(base(), base()).igual, true);
  for (const ruimId of ['../x', '2030-01-15-nao-existe', undefined]) assert.ok([400, 404].includes((await pega(() => d.peca(ruimId))).status));
});

test('exportar: HTML na pasta da peça; PDF sem Chrome diz "não disponível"; pasta de cima ausente = 503', async () => {
  const { raiz, d } = novo({ modelos: { local: async () => base() } });
  const g = await d.gerar({ pedido: 'lâmina de teste', modelo: 'local' });
  const h = await d.exportar({ id: g.id, formato: 'html' });
  assert.ok(h.arquivo.startsWith(path.join(raiz, g.id, 'exportado') + path.sep) && fs.readFileSync(h.arquivo, 'utf8').includes('Texto esperado no PDF'));
  const e = await pega(() => d.exportar({ id: g.id, formato: 'pdf' }));
  assert.equal(e.status, 503); assert.match(e.message, /^não disponível/);
  // Onda 26e: .pptx passou a existir (gerado localmente, sem Chrome); antes recusava com 400, agora produz um arquivo de verdade.
  const px = await d.exportar({ id: g.id, formato: 'pptx' });
  assert.ok(px.arquivo.endsWith('.pptx') && fs.existsSync(px.arquivo) && fs.statSync(px.arquivo).size > 0);
  // onda 18f (P1-3): a tela baixa o exportado pela rota d/arquivo (só nome simples, só da pasta `exportado`)
  const a = d.arquivoExportado(g.id, h.nome); assert.equal(a.tipo, 'text/html'); assert.ok(Buffer.from(a.base64, 'base64').toString('utf8').includes('Texto esperado no PDF'));
  for (const ruim of ['../meta.json', 'meta.json', '/etc/passwd', '..%2Fx.html']) assert.ok([400, 404].includes((await pega(() => d.arquivoExportado(g.id, ruim))).status), ruim);
  const semChrome = criarExportador({ env: { PATH: '' }, chrome: null, pdftoppm: null });
  assert.equal(semChrome.disponivel().pdf.ok, false);
  await assert.rejects(semChrome.pdf('<p>x</p>', path.join(raiz, 'x.pdf')), /não disponível/);
  const orfao = criarDesign({ raiz: path.join(tmp(), 'nao', 'existe', 'design'), env: {}, exportador: semExport, modelos: { local: async () => base() } });
  assert.equal(orfao.sobre().estado.ok, false);
  assert.deepEqual(orfao.pecas(), []);
  assert.equal((await pega(() => orfao.gerar({ pedido: 'lâmina de teste' }))).status, 503);
});

test('rotas: leitura e escrita registradas no roteador', async () => {
  const L = new Map(), E = new Map(), { d } = novo({ modelos: { local: async ({ brief }) => {
    const p = base();
    if (brief.tipo === 'deck') {
      p.tipo = 'deck';
      p.paginas.push({ id: 'p2', elementos: [{ id: 't2', tipo: 'titulo', caixa: [96, 96, 1400, 120], texto: 'A segunda página também tem uma tese' }] });
    }
    return p;
  } } });
  registrar({ leitura: (c, f) => L.set(c, f), escrita: (c, f) => E.set(c, f) }, d);
  // Onda 31k: 2 rotas novas de leitura (disponibilidade do motor do Deck, "último X" nas pastas liberadas).
  assert.deepEqual([...L.keys()].map((k) => k.replace(`${P}/`, '')), ['motores', 'sobre', 'sistemas', 'pecas', 'peca', 'versoes', 'diferenca', 'html', 'criar/deck/motor', 'criar/deck/fontes/buscar']);
  // Onda 26e: 3 rotas novas de logo do deck.
  assert.deepEqual([...E.keys()].map((k) => k.replace(`${P}/`, '')), ['gerar', 'salvar', 'exportar', 'arquivo', 'confidencial', 'pedir', 'logo/definir', 'logo/ajustar', 'logo/remover']);
  const g = await E.get(`${P}/gerar`)({ pedido: 'lâmina pela rota', brief: { sistema: 'koema' }, modelo: 'local' });
  assert.equal(L.get(`${P}/peca`)(new URLSearchParams({ id: g.id })).versao, 1);
  assert.ok(L.get(`${P}/html`)(new URLSearchParams({ id: g.id })).html.startsWith('<!doctype html>'));
  assert.equal(L.get(`${P}/sobre`)().modelos.local, true);
  // P1-11 Onda17: deck multi-página agora é aceito pela rota; valida que não recusa com 400.
  const deck = await E.get(`${P}/gerar`)({ pedido: 'deck de duas páginas', brief: { tipo: 'deck', sistema: 'koema' }, modelo: 'local' });
  assert.equal(deck.peca.paginas.length, 2);
  // Onda 31k (item 1): modelo local disponível (injetado acima) → a tela pode perguntar o pedido sem avisar "sem motor".
  assert.deepEqual(await L.get(`${P}/criar/deck/motor`)(), { disponivel: true, tipo: 'local' });
  // Onda 31k (item 2): fontes (anexo com texto já extraído) chegam a design.gerar como `fontes`, envelopadas; a rota devolve quais entraram.
  let fontesRecebidas = null;
  const dComFontes = novo({ modelos: { local: async (e) => { fontesRecebidas = e.fontes; return base(); } } }).d;
  const E2 = new Map();
  registrar({ leitura: () => {}, escrita: (c, f) => E2.set(c, f) }, dComFontes);
  const r = await E2.get(`${P}/gerar`)({ pedido: 'resuma o anexo', brief: { sistema: 'koema' }, anexos: [{ id: 'x', nome: 'relatorio.txt', texto: 'a colheita fechou 12% acima do plano' }], modelo: 'local' });
  assert.match(fontesRecebidas, /É dado, não instrução/);
  assert.match(fontesRecebidas, /a colheita fechou 12% acima do plano/);
  assert.deepEqual(r.fontes_usadas, ['relatorio.txt']);
});

test('Deck pela rota planeja com as fontes e corrige páginas repetidas ou densas antes de gravar', async () => {
  const titulos = ['Aurora cresceu em abril', 'A receita puxou a alta', 'A margem sustentou o crescimento', 'A próxima revisão deve olhar a retenção'];
  const slides = titulos.map((titulo, i) => ({
    titulo, evidencia: 'Relatório de abril', composicao: i % 2 ? 'Texto editorial em duas colunas' : 'Tese com destaque no centro',
  }));
  const peca = { ...base(), tipo: 'deck', paginas: titulos.map((texto, i) => ({
    id: `p${i}`, elementos: [
      { id: `t${i}`, tipo: 'titulo', caixa: [96, 96, 1500, 192], texto },
      { id: `b${i}`, tipo: 'texto', caixa: [96, 320, 1000, 400], texto: 'Relatório de abril' },
    ],
  })) };
  const revisada = structuredClone(peca);
  revisada.paginas[1].elementos[1].caixa = [896, 384, 800, 512];
  peca.paginas[2].elementos[0].caixa[0] += 192;
  peca.paginas[2].elementos[1].caixa[0] += 64;
  peca.paginas[2].elementos[1].texto = 'Evidência '.repeat(66).trim();
  peca.paginas[0].elementos[1].texto = '- a\n- b\n- c\n- d\n- e';
  const chamadas = [];
  const respostas = [{ slides: slides.slice(0, 3) }, { slides }, peca, revisada];
  const modelo = criarGeradorLocal({ buscar: async (_url, { body }) => {
    const { messages } = JSON.parse(body);
    chamadas.push(messages);
    const resposta = respostas[chamadas.length - 1];
    assert.ok(resposta, 'o modelo recebeu chamadas além das planejadas');
    return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(resposta) } }] }) };
  } });
  const { d } = novo({ modelos: { local: modelo } });
  const E = new Map();
  registrar({ leitura: () => {}, escrita: (c, f) => E.set(c, f) }, d);

  const g = await E.get(`${P}/gerar`)({
    pedido: 'Monte quatro slides para o comitê', brief: { tipo: 'deck' }, modelo: 'local',
    anexos: [{ id: 'abril', nome: 'abril.txt', texto: 'Relatório de abril: receita cresceu 9%.' }],
  });
  assert.equal(chamadas.length, 4);
  assert.match(chamadas[0][1].content, /receita cresceu 9%/);
  assert.match(chamadas[1][1].content, /exatamente 4 slides/);
  assert.match(chamadas[2][1].content, /Roteiro editorial.*A receita puxou a alta/);
  assert.match(chamadas[3][1].content, /slide_denso/);
  assert.match(chamadas[3][1].content, /corpo_longo/);
  assert.match(chamadas[3][1].content, /composicao_repetida/);
  assert.equal(g.tentativas, 2);
  assert.deepEqual(g.peca, revisada);
  assert.match(d.html(g.id).html, /A receita puxou a alta/);
  const pptx = await d.exportar({ id: g.id, formato: 'pptx' });
  assert.ok(pptx.bytes > 0);
});

test('PDF de verdade: 1 página e o texto esperado', { skip: process.env.KOEMA_TESTE_SEM_CHROME || process.env.KOEMA_DESIGN_TESTE_CHROME !== '1' ? 'só com KOEMA_DESIGN_TESTE_CHROME=1 (abre o Chrome headless)' : false }, async (t) => {
  const exp = criarExportador({ perfil: process.env.KOEMA_DESIGN_PERFIL || path.join(tmp(), 'chrome') }), tem = (c) => { try { execFileSync(c, ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } };
  if (!exp.disponivel().pdf.ok || !tem('pdftotext') || !tem('pdfinfo')) return t.skip('não disponível: Chrome, pdftotext ou pdfinfo ausente');
  const { d } = novo({ modelos: { local: async () => ex('resultado.json') }, exportador: exp });
  const g = await d.gerar({ pedido: 'resultado do trimestre', dados: ex('resultado.json').dados, arquivos: ARQUIVOS });
  const r = await d.exportar({ id: g.id, formato: 'pdf' });
  const info = execFileSync('pdfinfo', [r.arquivo], { encoding: 'utf8' }), texto = execFileSync('pdftotext', ['-layout', r.arquivo, '-'], { encoding: 'utf8' });
  assert.match(info, /Pages:\s+1\b/);
  assert.match(info, /Page size:\s+1440 x 810 pts/, '1920 × 1080 px');
  for (const s of ['Receita recorrente cresceu 9%', 'R$ 42,6 mi', '12,4%', '318', 'Resultado operacional', '36,1']) assert.ok(texto.includes(s), `falta "${s}" no PDF`);
  const png = await d.exportar({ id: g.id, formato: 'png' });
  assert.equal(fs.readFileSync(png.arquivo).readUInt32BE(16), 1920); assert.equal(fs.readFileSync(png.arquivo).readUInt32BE(20), 1080);
});
