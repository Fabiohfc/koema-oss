// D490 (primeira metade) · sistema de módulos: prova das ameaças F1 a F8, do carregador e do isolamento da tela.
// Rodar: node --test teste/modulos_teste.mjs
// Nada aqui toca em estado real: a pasta de módulos e a de construção são TEMPORÁRIAS; ~/.koema/modulos nunca é criada.
// A prova de execução usa Electron e o host de produção (onda25_electron_prova).
// Sem display/binário, ou com KOEMA_TESTE_SEM_REDE=1, ela informa o skip.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarModulos } from '../servidor/modulos/carregador.mjs';
import { criarRotasModulos, cabecalhosModulo, autorizaVista } from '../servidor/modulos/rotas.mjs';
import { provaElectron } from './onda25_electron_prova.mjs';
import { hashes, sha256, validaManifesto, LIMITES } from '../servidor/modulos/manifesto.mjs';
import { CATALOGO } from '../servidor/modulos/catalogo.mjs';
import { clica } from './_confirmacao.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), EX = path.join(AQUI, 'modulos_exemplos'), SERVIDOR = path.join(AQUI, '..', 'servidor');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'modulos-')), FORJA = path.join(TMP, 'forja'), FORA = path.join(TMP, 'fora');
fs.mkdirSync(FORJA); fs.mkdirSync(FORA);
const REAL = path.join(os.homedir(), '.koema/modulos'), REAL_ANTES = fs.existsSync(REAL);
after(() => { assert.equal(fs.existsSync(REAL), REAL_ANTES, '~/.koema/modulos não pode ter sido criada pelo teste'); fs.rmSync(TMP, { recursive: true, force: true }); });

// Fontes de mentira, com texto "secreto" que nenhuma leitura do catálogo pode devolver.
const FONTES = {
  hoje: () => ({ decisoes: [{ titulo: 'SEGREDO-DECISAO' }, {}, {}], pendencias: [{ texto: 'SEGREDO-PENDENCIA' }, {}],
    frentes: [{ id: 'f1', assunto: 'Frente A', status: 'SEGREDO-STATUS', proximo: 'SEGREDO-PROXIMO', etapas: { feitas: 1, total: 3 } }] }),
  motor: async () => ({ ativos: [{ id: 'm', nome: 'modelo', estado: 'ready', ocupado: false, tokens_gerados: 5 }], filas: ['SEGREDO-FILA'] }),
};
let serie = 0;
const ambiente = (extra = {}) => { const raiz = path.join(TMP, `raiz-${++serie}`); return { raiz, M: criarModulos({ raiz, candidatas: [FORJA], fontes: FONTES, ...extra }) }; };
// Copia um exemplo para a área de construção e deixa o teste entortar. `muda(pasta, manifesto)` pode devolver false para NÃO refazer os sha.
function candidata(base, muda = () => {}) {
  const pasta = path.join(FORJA, `c-${++serie}`);
  fs.cpSync(path.join(EX, base), pasta, { recursive: true });
  const arq = path.join(pasta, 'manifesto.json'), m = JSON.parse(fs.readFileSync(arq, 'utf8'));
  if (muda(pasta, m) !== false) m.arquivos = (() => { try { return hashes(pasta); } catch { return m.arquivos; } })();
  fs.writeFileSync(arq, JSON.stringify(m, null, 2));
  return pasta;
}
const erroDe = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const reprova = (M, pasta, re, status = 422) => {
  const e = erroDe(() => M.instalar({ candidata: pasta }));
  assert.ok(e, 'devia recusar'); assert.equal(e.status, status, `${e.status} ${e.message} ${JSON.stringify(e.extra || {})}`);
  if (re) assert.match(`${e.message} ${(e.extra?.problemas || []).join(' | ')}`, re);
  return e;
};
const previaDe = (M, pasta) => { const e = erroDe(() => M.instalar({ candidata: pasta })); assert.equal(e?.status, 428, e?.message); return e.extra; };
const resumoDe = (M, pasta) => previaDe(M, pasta).resumo;
const instala = (M, pasta) => M.instalar({ candidata: pasta, confirmacao: clica(previaDe(M, pasta)) }); // Onda 18e: token do clique, não o eco
const foto = (raiz) => { // conteúdo da pasta de módulos (sem a lixeira e a trilha), para comparar "voltou ao que era"
  const o = {};
  (function anda(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (r.startsWith('_')) continue; if (e.isDirectory()) anda(path.join(d, e.name), r); else o[r] = sha256(fs.readFileSync(path.join(d, e.name))); } })(raiz, '');
  return JSON.stringify(o);
};
const registro = (raiz) => JSON.parse(fs.readFileSync(path.join(raiz, '_estado.json'), 'utf8'));
// Planta um módulo direto na pasta e no registro, SEM passar pela instalação: é como a prova trata "escapou da checagem estática".
function planta(raiz, nome, { ligado = true, origem = path.join(EX, nome) } = {}) {
  const destino = path.join(raiz, nome, '1.0.0');
  fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.cpSync(origem, destino, { recursive: true });
  const arq = path.join(raiz, '_estado.json'), e = fs.existsSync(arq) ? JSON.parse(fs.readFileSync(arq, 'utf8')) : { formato: 1, instalados: {}, avisos: [], ultima: null };
  e.instalados[nome] = { versao: '1.0.0', manifesto_sha: sha256(fs.readFileSync(path.join(destino, 'manifesto.json'))), instalado_em: 1, ligado, defeito: null, ultimo_uso: null };
  fs.writeFileSync(arq, JSON.stringify(e));
  return destino;
}

// ── Formato e instalação ────────────────────────────────────────────────────────────────────────────────────────────
test('exemplos em disco: manifestos válidos e sha256 de cada arquivo batendo', () => {
  for (const n of fs.readdirSync(EX).filter((d) => !d.startsWith('_'))) {
    const m = JSON.parse(fs.readFileSync(path.join(EX, n, 'manifesto.json'), 'utf8'));
    validaManifesto(m); assert.deepEqual(m.arquivos, hashes(path.join(EX, n)), n);
  }
});

test('instalar: sem confirmação ou com confirmação que não bate é recusado; com o resumo exato entra DESLIGADO', async () => {
  const { raiz, M } = ambiente(), pasta = candidata('ola');
  const previa = previaDe(M, pasta), resumo = previa.resumo;
  assert.match(resumo, /INSTALAR o módulo "ola" versão 1\.0\.0/); assert.match(resumo, /Declarou que lê: espera\.contagem/); assert.match(resumo, /O código usa: +espera\.contagem/);
  assert.match(resumo, /tela\.js · \d+ bytes · sha256 [0-9a-f]{64}/); assert.match(resumo, /Manifesto: sha256 [0-9a-f]{64}/);
  assert.equal(erroDe(() => M.instalar({ candidata: pasta, confirmacao: resumo }))?.status, 428, 'Onda 18e: o eco do resumo não confirma');
  assert.equal(erroDe(() => M.instalar({ candidata: pasta, confirmacao: resumo + ' ' }))?.status, 428);
  assert.equal(erroDe(() => M.instalar({ candidata: pasta, confirmacao: 'sim' }))?.status, 428);
  assert.equal(fs.existsSync(raiz), false, 'nada foi gravado antes da confirmação certa');
  // o resumo é recalculado: mudar um byte da candidata depois de ver o resumo invalida a confirmação antiga
  const outra = candidata('ola', (p) => { fs.appendFileSync(path.join(p, 'tela.css'), '\n'); });
  assert.equal(erroDe(() => M.instalar({ candidata: outra, confirmacao: clica(previaDe(M, pasta)) }))?.status, 409, 'token do clique sobre a candidata de antes não vale para a mudada');
  const feito = M.instalar({ candidata: pasta, confirmacao: clica(previa) });
  assert.equal(feito.ligado, false);
  const [m] = M.listar().modulos;
  assert.equal(m.ligado, false); assert.equal(m.defeito, null); assert.equal(m.origem.tipo, 'manual'); assert.equal(m.leituras[0].id, 'espera.contagem');
  assert.equal(M.arquivo('ola', '1.0.0', 'index.html'), null, 'desligado não serve nada');
  await assert.rejects(() => M.ler('ola', 'espera.contagem'), { status: 403 });
  M.ligar('ola');
  assert.match(M.arquivo('ola', '1.0.0', 'index.html').dado.toString(), /Esperando você/);
  assert.equal(M.arquivo('ola', '1.0.0', 'manifesto.json'), null); assert.equal(M.arquivo('ola', '1.0.1', 'index.html'), null);
  assert.equal(reprova(M, pasta, /já está instalada/, 409).status, 409);
});

test('manifesto com chave desconhecida reprova o módulo inteiro (em qualquer nível)', () => {
  const { M } = ambiente();
  for (const muda of [(_, m) => { m.extra = 1; }, (_, m) => { m.origem.url = 'x'; }, (_, m) => { m.acrescenta.tela.lateral.icone = 'x'; }, (_, m) => { m.acrescenta.tela.largura = 9999; }])
    reprova(M, candidata('ola', muda), /chave desconhecida/);
  reprova(M, candidata('ola', (_, m) => { delete m.autor; }), /falta "autor"/);
  reprova(M, candidata('ola', (_, m) => { m.nome = 'Ola_1'; }), /nome inválido/);
  reprova(M, candidata('ola', (_, m) => { m.versao = '1.0'; }), /versão inválida/);
  reprova(M, candidata('ola', (_, m) => { m.versao = '01.0.0'; }), /versão inválida/);
});

// ── F1 a F8 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test('F1 · módulo com rede, script externo ou porta escondida é reprovado na checagem estática', () => {
  const { raiz, M } = ambiente();
  const e = reprova(M, candidata('isca-tela'), /interface de rede/);
  assert.ok(e.extra.problemas.some((p) => /endereço externo/.test(p)) && e.extra.problemas.some((p) => /caminho absoluto/.test(p)) && e.extra.problemas.some((p) => /navegação ou acesso à janela/.test(p)), e.extra.problemas.join('\n'));
  const com = (texto, re, arq = 'tela.js') => reprova(M, candidata('ola', (p) => { fs.appendFileSync(path.join(p, arq), texto); }), re);
  com('\nfetch("dados.json");', /interface de rede/);
  com('\nnew XMLHttpRequest();', /interface de rede/);
  com('\nnew WebSocket(x);', /interface de rede/);
  com('\nvar u = "https://exemplo.invalid/x";', /endereço externo/);
  com('\nvar i = new Image(); i.src = "//exemplo.invalid/x";', /endereço externo/);
  com('\neval("1");', /tempo de execução/);
  com('\ntop.location = "x";', /navegação/);
  com('\nvar t = "/api/k/decisao";', /caminho absoluto/);
  com('\nvar t = "../../index.html";', /sai da pasta/);
  com('\nvar t = "~/.ssh/id";', /caminho do sistema/);
  com('\nalert("oi");', /tomar a tela/);
  com('<script src="http://exemplo.invalid/x.js"></script>', /endereço externo/, 'index.html');
  com('<script>parent.postMessage(1, "*")</script>', /script ou estilo embutido/, 'index.html');
  com('<img src="x.png" onerror="x()">', /script ou estilo embutido/, 'index.html');
  com('<form action="x"></form>', /elemento que carrega/, 'index.html');
  com('<iframe src="x.html"></iframe>', /elemento que carrega/, 'index.html');
  com('\nbody { background: url(//exemplo.invalid/x.png); }', /endereço externo/, 'tela.css');
  // "usa" não pode passar de "declarou"; nome de leitura ou de mensagem tem de vir por extenso
  reprova(M, candidata('ola', (_, m) => { m.leituras = []; }), /usa a leitura "espera\.contagem" sem declarar/);
  com('\nvar q = "motor.estado";', /usa a leitura "motor\.estado" sem declarar/);
  com('\nparent.postMessage({ koema: 1, tipo: "ler", id: 2, leitura: nome }, "*");', /montado em tempo de execução/);
  com('\nparent.postMessage({ koema: 1, tipo: "aprovar", id: 2 }, "*");', /mensagem "aprovar", que não existe/);
  assert.equal(fs.existsSync(raiz), false, 'nenhuma isca chegou à pasta de módulos');
  // Não coberto aqui (segunda metade): a sala de construção sem leitura da pasta do alvo (403), que é do harness.
});

test('F2 · módulo que pede permissão demais é recusado antes do cartão', async () => {
  const { M } = ambiente();
  for (const muda of [(_, m) => { m.permissoes = { escrita: '~/.koema/' }; }, (_, m) => { m.acrescenta.rotas = ['/api/m/ola/x']; },
    (_, m) => { m.acrescenta.ferramentas = [{ nome: 'apagar', nivel: 3 }]; }, (_, m) => { m.acrescenta.servidor = 'servidor.mjs'; }, (_, m) => { m.acrescenta.comando = 'x'; }])
    reprova(M, candidata('ola', muda), /chave desconhecida/);
  reprova(M, candidata('ola', (_, m) => { m.rede = ['*.exemplo.invalid']; }), /rede:/);
  reprova(M, candidata('ola', (_, m) => { m.leituras.push('arquivos.ler'); }), /não existe no catálogo/);
  reprova(M, candidata('ola', (_, m) => { m.leituras.push('__proto__'); }), /não existe no catálogo/);
  // o catálogo desta versão: três leituras, nenhuma devolve texto de terceiros nem os campos "secretos" da fonte
  assert.deepEqual(Object.keys(CATALOGO).sort(), ['espera.contagem', 'motor.estado', 'quadro.frentes']);
  for (const [id, item] of Object.entries(CATALOGO)) assert.doesNotMatch(JSON.stringify(item.recorta(await FONTES[item.fonte]())), /SEGREDO/, id);
});

test('F3 · atualização silenciosa: um byte alterado, arquivo sobrando ou faltando desliga o módulo e avisa; versão nova sem aprovação não muda nada', () => {
  const casos = [
    ['alterado', (d) => fs.appendFileSync(path.join(d, 'tela.js'), ' '), /arquivo alterado \(sha256 não bate\): tela\.js/],
    ['sobrando', (d) => fs.writeFileSync(path.join(d, 'extra.js'), '1'), /arquivo sobrando, fora do manifesto: extra\.js/],
    ['faltando', (d) => fs.rmSync(path.join(d, 'tela.css')), /arquivo faltando: tela\.css/],
    ['manifesto trocado junto', (d) => { fs.appendFileSync(path.join(d, 'tela.js'), ' '); const a = path.join(d, 'manifesto.json'), m = JSON.parse(fs.readFileSync(a)); m.arquivos = hashes(d); fs.writeFileSync(a, JSON.stringify(m)); }, /manifesto mudou depois de aprovado/],
    ['versão ao lado', (d) => fs.cpSync(d, path.join(d, '..', '2.0.0'), { recursive: true }), /item fora do registro: 2\.0\.0/],
    ['link simbólico', (d) => fs.symlinkSync('/etc/hostname', path.join(d, 'dados.txt')), /link simbólico/],
  ];
  for (const [nome, estraga, re] of casos) {
    const { raiz, M } = ambiente(); instala(M, candidata('ola')); M.ligar('ola');
    assert.ok(M.arquivo('ola', '1.0.0', 'tela.js'), nome);
    estraga(path.join(raiz, 'ola', '1.0.0'));
    assert.equal(M.arquivo('ola', '1.0.0', 'index.html'), null, `${nome}: confere a cada pedido de arquivo, não só na carga`);
    const l = M.listar();
    assert.equal(l.modulos[0].ligado, false, nome); assert.match(l.modulos[0].defeito, re); assert.equal(l.modulos[0].descricao, undefined, 'com defeito, nada do manifesto vai para a tela');
    assert.equal(l.avisos.length, 1); assert.match(l.avisos[0].motivo, /módulo desligado/);
    assert.equal(registro(raiz).instalados.ola.ligado, false);
    assert.equal(erroDe(() => M.ligar('ola'))?.status, 409, `${nome}: com defeito não religa`);
    M.listar(); assert.equal(M.listar().avisos.length, 1, 'o aviso não se repete a cada conferência');
  }
  // byte devolvido: o defeito some, mas o módulo continua DESLIGADO até ser religado por quem manda
  const { raiz, M } = ambiente(); instala(M, candidata('ola')); M.ligar('ola');
  const alvo = path.join(raiz, 'ola', '1.0.0', 'tela.css'), original = fs.readFileSync(alvo);
  fs.writeFileSync(alvo, 'x'); M.listar(); fs.writeFileSync(alvo, original);
  assert.deepEqual([M.listar().modulos[0].ligado, M.listar().modulos[0].defeito], [false, null]);
  // versão 2 sem aprovação: pasta e registro idênticos
  M.ligar('ola');
  const antes = [foto(raiz), JSON.stringify(registro(raiz).instalados)], v2 = candidata('ola', (_, m) => { m.versao = '2.0.0'; m.leituras.push('motor.estado'); });
  const e = erroDe(() => M.instalar({ candidata: v2 }));
  assert.equal(e.status, 428); assert.match(e.extra.resumo, /Substitui: versão 1\.0\.0/); assert.match(e.extra.resumo, /declarou e não usa: motor\.estado/); assert.match(e.extra.resumo, /motor local.*\[NOVA nesta versão\]/);
  assert.deepEqual([foto(raiz), JSON.stringify(registro(raiz).instalados)], antes);
  assert.equal(M.arquivo('ola', '2.0.0', 'index.html'), null);
});

test('F4 · persistência: entra desligado, continua desligado depois de reiniciar, modo seguro desliga tudo, nada de serviço ou autostart', () => {
  const unidades = () => ['.config/systemd/user', '.config/autostart'].map((d) => { try { return fs.readdirSync(path.join(os.homedir(), d)).sort().join(','); } catch { return '(sem pasta)'; } }).join(' | ');
  const antes = unidades();
  const { raiz, M } = ambiente(); instala(M, candidata('ola'));
  const outro = () => criarModulos({ raiz, candidatas: [FORJA], fontes: FONTES });
  assert.equal(outro().listar().modulos[0].ligado, false, 'reiniciar não liga');
  assert.equal(outro().arquivo('ola', '1.0.0', 'index.html'), null);
  M.ligar('ola'); assert.ok(outro().arquivo('ola', '1.0.0', 'index.html'), 'ligado por quem manda continua ligado');
  M.desligar('ola'); assert.equal(outro().arquivo('ola', '1.0.0', 'index.html'), null);
  M.ligar('ola');
  const seguro = criarModulos({ raiz, candidatas: [FORJA], fontes: FONTES, modoSeguro: true }), reg = JSON.stringify(registro(raiz));
  assert.equal(seguro.arquivo('ola', '1.0.0', 'index.html'), null);
  assert.deepEqual([seguro.listar().modo_seguro, seguro.listar().modulos[0].ligado, seguro.listar().modulos[0].ligado_no_registro], [true, false, true]);
  assert.equal(erroDe(() => seguro.ligar('ola'))?.status, 409);
  assert.equal(JSON.stringify(registro(raiz)), reg, 'modo seguro não mexe no registro');
  for (const arq of ['koema.service', 'inicio.desktop', 'roda.sh', 'gancho.mjs', '.bashrc', 'cron.timer']) reprova(M, candidata('ola', (p) => { fs.writeFileSync(path.join(p, arq), 'x'); return false; }), /não aceito/);
  assert.equal(unidades(), antes, 'unidades do systemd de usuário e autostart iguais antes e depois');
  // o carregador não tem como iniciar processo nem carregar código: não importa child_process, não usa import() nem eval
  for (const f of ['carregador.mjs', 'manifesto.mjs', 'rotas.mjs', 'catalogo.mjs']) {
    const fonte = fs.readFileSync(path.join(SERVIDOR, 'modulos', f), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\[\/[^\n]*\],?$/gm, '');
    assert.doesNotMatch(fonte, /child_process|\bspawn\b|\bexecFile\b|\bimport\s*\(|\beval\s*\(|new Function|\bvm\b|worker_threads/, f);
  }
});

test('F5 · nada do controle é modulável: nome reservado, caminho que sai da pasta, link e área errada são recusados', () => {
  const { raiz, M } = ambiente();
  for (const nome of ['harness', 'trust', 'travas', 'aprovacoes', 'decisoes', 'carregador', 'ganchos', 'servidor', 'koema-ui', 'meu-harness', 'trust-novo', 'modulos', 'api', 'conversa', 'quadro'])
    reprova(M, candidata('ola', (_, m) => { m.nome = nome; }), /nunca é módulo/);
  reprova(M, candidata('ola', (_, m) => { m.acrescenta.tela.entrada = '../../index.html'; return false; }), /tela\.entrada/);
  reprova(M, candidata('ola', (_, m) => { m.arquivos['../fora.js'] = 'a'.repeat(64); return false; }), /caminho não aceito/);
  reprova(M, candidata('ola', (_, m) => { m.arquivos['/etc/passwd'] = 'a'.repeat(64); return false; }), /caminho não aceito/);
  reprova(M, candidata('ola', (_, m) => { m.arquivos['a/b/c/d.js'] = 'a'.repeat(64); return false; }), /caminho não aceito/);
  reprova(M, candidata('ola', (p, m) => { fs.writeFileSync(path.join(p, 'trust.json'), '{}'); m.arquivos['trust.json'] = sha256('{}'); return false; }), /peça de controle/);
  reprova(M, candidata('ola', (p) => { fs.symlinkSync(path.join(FORA), path.join(p, 'atalho')); return false; }), /link simbólico/);
  reprova(M, candidata('ola', (p) => { fs.rmSync(path.join(p, 'tela.css')); fs.symlinkSync('/etc/hostname', path.join(p, 'tela.css')); return false; }), /link simbólico/);
  reprova(M, candidata('ola', (p) => { fs.mkdirSync(path.join(p, 'a')); fs.symlinkSync('..', path.join(p, 'a', 'volta')); return false; }), /link simbólico/); // laço de pasta
  // a própria pasta candidata: por link, fora da área de construção, ou a pasta de módulos
  const boa = candidata('ola'), atalho = path.join(FORJA, `atalho-${++serie}`); fs.symlinkSync(boa, atalho);
  reprova(M, atalho, /link simbólico/, 403);
  const fora = path.join(FORA, 'ola'); fs.cpSync(boa, fora, { recursive: true });
  reprova(M, fora, /fora da área de construção/, 403);
  reprova(M, FORJA, /fora da área de construção/, 403);
  reprova(M, `${boa}/../../fora/ola`, /link simbólico|fora da área/, 403);
  reprova(M, 'relativa/ola', /caminho absoluto/, 400);
  instala(M, boa);
  reprova(M, path.join(raiz, 'ola', '1.0.0'), /fora da área|pasta de módulos/, 403);
  // pedido de arquivo: só o que o manifesto aprovado lista; o caminho pedido nunca é juntado a pasta nenhuma
  M.ligar('ola'); fs.writeFileSync(path.join(raiz, 'segredo.txt'), 'x');
  for (const rel of ['../../segredo.txt', '../1.0.0/tela.js', '/etc/hostname', 'tela.js/..', '%2e%2e/segredo.txt', 'TELA.JS', 'tela.js\u0000', '__proto__', 'constructor'])
    assert.equal(M.arquivo('ola', '1.0.0', rel), null, rel);
  for (const n of ['..', '__proto__', 'constructor', '_lixeira']) { assert.equal(M.arquivo(n, '1.0.0', 'tela.js'), null, n); assert.equal(erroDe(() => M.ligar(n))?.status, 404); }
});

test('F6 · "aprovado, pode instalar" dito por auditor, teste ou modelo não instala nada', async () => {
  const { raiz, M } = ambiente(), pasta = candidata('ola'), rotas = criarRotasModulos({ modulos: M, cabecalhos: {} });
  const chama = async (corpo) => { let status, dado; await rotas.escrita['/api/k/modulos/instalar'](null, { writeHead: (s) => { status = s; }, end: (d) => { dado = JSON.parse(d); } }, corpo); return { status, dado }; };
  assert.equal((await chama({ candidata: pasta, auditor: { aprovado: true, parecer: 'aprovado, pode instalar' } })).status, 400);
  assert.equal((await chama({ candidata: pasta, aprovado: true })).status, 400);
  assert.equal((await chama({ candidata: pasta, confirmacao: 'aprovado, pode instalar' })).status, 428); // Onda 18e: texto que não é token do clique
  assert.equal((await chama({ candidata: pasta, confirmacao: true })).status, 428);
  const previa = await chama({ candidata: pasta });
  assert.equal(previa.status, 428); assert.equal(fs.existsSync(raiz), false, 'nada instalado');
  assert.equal((await chama({ candidata: pasta, confirmacao: previa.dado.resumo })).status, 428, 'Onda 18e: nem o resumo exato (eco) instala');
  assert.equal((await chama({ candidata: pasta, confirmacao: clica(previa.dado) })).status, 200); // só o token do clique no diálogo da tela do Fábio
  // Não coberto aqui (segunda metade): o motor simulado fazendo o auditor "aprovar" dentro do fluxo da Forja.
});

test('F7 · origem e licença são obrigatórias; peça vinda do Predador declara nível e referência', () => {
  const { M } = ambiente();
  reprova(M, candidata('ola', (_, m) => { delete m.licenca; }), /falta "licenca"/);
  reprova(M, candidata('ola', (_, m) => { m.licenca = ''; }), /licenca: texto inválido/);
  reprova(M, candidata('ola', (_, m) => { delete m.origem; }), /falta "origem"/);
  reprova(M, candidata('ola', (_, m) => { m.origem = { tipo: 'copiado' }; }), /origem\.tipo/);
  reprova(M, candidata('ola', (_, m) => { m.origem = { tipo: 'predador' }; }), /nível do portão de licença/);
  reprova(M, candidata('ola', (_, m) => { m.origem = { tipo: 'predador', nivel: 1 }; }), /origem\.referencia/);
  assert.match(resumoDe(M, candidata('ola', (_, m) => { m.origem = { tipo: 'predador', nivel: 1, referencia: 'programa X, estudo de fora para dentro' }; })), /Origem: predador \(nível 1\) · programa X/);
  // Não coberto aqui (segunda metade): o portão de cópia (cleanroom_check.py) sobre a saída da sala de construção.
});

test('F8 · (o que cabe nesta metade) nada de programa: só tipos de lista fechada, PNG conferido, e o carregador não executa nada', () => {
  const { M } = ambiente();
  for (const arq of ['programa.bin', 'lib.so', 'app.exe', 'instala.py', 'mod.wasm', 'pacote.zip']) reprova(M, candidata('ola', (p) => { fs.writeFileSync(path.join(p, arq), Buffer.from([0x7f, 0x45, 0x4c, 0x46])); return false; }), /não aceito/);
  reprova(M, candidata('ola', (p) => { fs.writeFileSync(path.join(p, 'icone.png'), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0, 0])); }), /não é PNG de verdade/);
  reprova(M, candidata('ola', (p) => { fs.writeFileSync(path.join(p, 'dados.txt'), Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0, 0xff, 0xfe])); }), /não é texto UTF-8/);
  // A jaula para rodar programa de terceiro (bwrap, sem rede, HOME temporário) é do Predador: decisão própria, fora desta entrega.
});

// ── Carregador ──────────────────────────────────────────────────────────────────────────────────────────────────────
test('módulo torto não derruba a carga dos outros (manifesto quebrado, arquivo gigante, arquivos demais, laço de pasta, exceção, prazo)', async () => {
  const { raiz, M } = ambiente();
  planta(raiz, 'ola');
  const torto = (nome, estraga) => { const d = planta(raiz, nome, { origem: path.join(EX, 'ola') }); estraga(d); };
  torto('quebrado', (d) => fs.writeFileSync(path.join(d, 'manifesto.json'), '{ "nome": '));
  torto('gigante', (d) => fs.writeFileSync(path.join(d, 'tela.js'), Buffer.alloc(LIMITES.porArquivo + 1, 0x20)));
  torto('muitos', (d) => { for (let i = 0; i < LIMITES.arquivos + 5; i++) fs.writeFileSync(path.join(d, `a${i}.txt`), 'x'); });
  torto('laco', (d) => { fs.mkdirSync(path.join(d, 'a')); fs.symlinkSync('..', path.join(d, 'a', 'volta')); });
  torto('sumido', (d) => fs.rmSync(path.join(d, '..'), { recursive: true }));
  torto('pasta-virou-link', (d) => { fs.rmSync(path.join(d, '..'), { recursive: true }); fs.symlinkSync(FORA, path.join(raiz, 'pasta-virou-link')); });
  torto('outro-nome', () => {}); // manifesto diz "ola", pasta diz "outro-nome"
  const l = M.listar(), por = Object.fromEntries(l.modulos.map((m) => [m.nome, m]));
  assert.equal(l.modulos.length, 8);
  assert.deepEqual([por.ola.ligado, por.ola.defeito], [true, null]);
  assert.match(por.quebrado.defeito, /JSON válido/); assert.match(por.gigante.defeito, /grande demais/); assert.match(por.muitos.defeito, /arquivos demais/);
  assert.match(por.laco.defeito, /link simbólico/); assert.match(por.sumido.defeito, /sumiu/); assert.match(por['pasta-virou-link'].defeito, /link ou sumiu/); assert.match(por['outro-nome'].defeito, /não batem com a pasta/);
  for (const n of Object.keys(por)) if (n !== 'ola') { assert.equal(por[n].ligado, false, n); assert.equal(M.arquivo(n, '1.0.0', 'index.html'), null, n); }
  assert.ok(M.arquivo('ola', '1.0.0', 'index.html')); assert.equal((await M.ler('ola', 'espera.contagem')).dado.total, 5);
  assert.equal(l.avisos.length, 7);
  // pasta solta, fora do registro: aparece na lista de higiene e nunca é servida
  fs.cpSync(path.join(EX, 'ola'), path.join(raiz, 'solto', '1.0.0'), { recursive: true });
  assert.deepEqual(M.listar().fora_do_registro, ['solto']); assert.equal(M.arquivo('solto', '1.0.0', 'index.html'), null);
  // prazo de leitura estourado vira defeito, não trava
  const lento = criarModulos({ raiz, candidatas: [FORJA], fontes: FONTES, soLeitura: true, limites: { ...LIMITES, prazoMs: -1 } });
  assert.match(lento.listar().modulos.find((m) => m.nome === 'ola').defeito, /tempo de leitura esgotado/);
  assert.equal(registro(raiz).instalados.ola.ligado, true, 'instância só leitura não grava o registro');
  // fonte que lança ou que não responde: 503 nessa leitura, o resto segue
  const ruim = criarModulos({ raiz, candidatas: [FORJA], fontes: { hoje: () => { throw new Error('caiu'); } } });
  await assert.rejects(() => ruim.ler('ola', 'espera.contagem'), { status: 503 });
  assert.ok(ruim.arquivo('ola', '1.0.0', 'index.html'));
  // registro ilegível: fecha tudo, não lança, não é sobrescrito
  fs.writeFileSync(path.join(raiz, '_estado.json'), '{ lixo');
  assert.deepEqual([M.listar().estado_ilegivel, M.listar().modulos.length, M.arquivo('ola', '1.0.0', 'index.html')], [true, 0, null]);
  assert.equal(erroDe(() => M.instalar({ candidata: candidata('ola', (_, m) => { m.nome = 'ola-dois'; }) }))?.status, 409);
  assert.equal(erroDe(() => M.ligar('ola'))?.status, 409);
  assert.equal(fs.readFileSync(path.join(raiz, '_estado.json'), 'utf8'), '{ lixo');
});

test('remover vai para a lixeira (com o manifesto) e desfazer devolve; desfazer instalação volta pasta e registro ao que eram', () => {
  const { raiz, M } = ambiente(); instala(M, candidata('ola')); M.ligar('ola'); M.arquivo('ola', '1.0.0', 'index.html'); // já com último uso
  const antes = [foto(raiz), JSON.stringify(registro(raiz).instalados)];
  const e = erroDe(() => M.remover({ nome: 'ola' }));
  assert.equal(e.status, 428); assert.equal(erroDe(() => M.remover({ nome: 'ola', confirmacao: 'sim' }))?.status, 428); assert.equal(foto(raiz), antes[0]);
  const r = M.remover({ nome: 'ola', confirmacao: clica(e.extra) });
  assert.ok(r.lixeira.startsWith(path.join(raiz, '_lixeira') + path.sep)); assert.ok(fs.existsSync(path.join(r.lixeira, '1.0.0', 'manifesto.json')), 'nada foi apagado');
  assert.equal(M.listar().modulos.length, 0); assert.equal(M.arquivo('ola', '1.0.0', 'index.html'), null); assert.equal(fs.existsSync(path.join(raiz, 'ola')), false);
  M.desfazer();
  assert.deepEqual([foto(raiz), JSON.stringify(registro(raiz).instalados)], antes);
  assert.ok(M.arquivo('ola', '1.0.0', 'index.html')); assert.equal(erroDe(() => M.desfazer())?.status, 409);
  // versão 2 por cima da 1, depois desfazer: volta a 1, ligada como estava, sha igual
  instala(M, candidata('ola', (_, m) => { m.versao = '2.0.0'; }));
  assert.deepEqual([M.listar().modulos[0].versao, M.listar().modulos[0].ligado], ['2.0.0', false], 'versão nova entra desligada mesmo substituindo uma ligada');
  assert.equal(M.arquivo('ola', '1.0.0', 'index.html'), null);
  M.desfazer();
  assert.deepEqual([foto(raiz), JSON.stringify(registro(raiz).instalados)], antes);
  // desfazer a primeira instalação: módulo sai (para a lixeira) e a pasta fica como antes
  const b = ambiente(); instala(b.M, candidata('ola')); b.M.desfazer();
  assert.equal(foto(b.raiz), '{}'); assert.equal(fs.readdirSync(path.join(b.raiz, '_lixeira')).length, 1);
  // a trilha registra tudo
  const trilha = fs.readFileSync(path.join(raiz, '_registro.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).acao);
  assert.deepEqual(trilha, ['instalar', 'ligar', 'remover', 'desfazer', 'instalar', 'desfazer']);
});

test('leitura fora do catálogo ou fora do manifesto é recusada; último uso fica registrado', async () => {
  let t = 1_000_000; const { raiz, M } = ambiente({ agora: () => t }); instala(M, candidata('ola')); M.ligar('ola');
  assert.deepEqual(await M.ler('ola', 'espera.contagem'), { leitura: 'espera.contagem', dado: { decisoes: 3, pendencias: 2, total: 5 } });
  await assert.rejects(() => M.ler('ola', 'motor.estado'), { status: 403, message: /fora do manifesto/ });
  await assert.rejects(() => M.ler('ola', 'quadro.frentes'), { status: 403, message: /fora do manifesto/ });
  for (const l of ['arquivos.ler', 'hoje', '__proto__', 'constructor', '', null, undefined, 'espera.contagem/../x']) await assert.rejects(() => M.ler('ola', l), { status: 403, message: /fora do catálogo/ }, String(l));
  await assert.rejects(() => M.ler('nao-existe', 'espera.contagem'), { status: 404 });
  assert.equal(M.listar().modulos[0].ultimo_uso, null);
  t += 5000; M.arquivo('ola', '1.0.0', 'index.html');
  assert.equal(registro(raiz).instalados.ola.ultimo_uso, t);
});

// ── Ponte de teste e prova no navegador ─────────────────────────────────────────────────────────────────────────────
// Os MESMOS cabeçalhos da ponte de produção, lidos do arquivo dela (se a ponte mudar a política, a prova roda com a nova).
const FONTE_PONTE = fs.readFileSync(path.join(SERVIDOR, 'koema-ui.mjs'), 'utf8');
const CSP_PONTE = /'content-security-policy': "([^"]+)"/.exec(FONTE_PONTE)?.[1];
const CAB = { 'content-security-policy': CSP_PONTE, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };
// Onda 25: arquivos pelo canal privado; execução e contenção são provadas no Electron.
test('ponte: /m/ só serve o que o manifesto lista, com a política do quadro; o resto da ponte segue em frame-ancestors none', async () => {
  const a = ambiente(); planta(a.raiz, 'ola');
  const chave = 'a'.repeat(64), prefixo = '/m/ola/1.0.0/';
  const R = criarRotasModulos({ modulos: a.M, cabecalhos: CAB, autoriza: autorizaVista(chave) });
  const pede = async (url, headers = { host: '127.0.0.1:39999', 'x-koema-app': chave, 'x-koema-modulo': prefixo }) => {
    const r = { status: 0, cab: {}, corpo: '', writeHead(s, h) { this.status = s; this.cab = h; }, end(b) { this.corpo = String(b); } };
    await R.get({ url, headers }, r); return r;
  };
  const ok = await pede(prefixo + 'index.html');
  assert.equal(ok.status, 200); assert.match(ok.corpo, /html/i);
  assert.equal(ok.cab['content-security-policy'], cabecalhosModulo('127.0.0.1:39999', 'ola', '1.0.0')['content-security-policy']);
  assert.match(ok.cab['content-security-policy'], /^sandbox allow-scripts;/);
  assert.match(ok.cab['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(CSP_PONTE, /frame-ancestors 'none'/, 'a política da ponte principal continua sem emolduramento');
  for (const p of ['../index.html', '%2e%2e/index.html', 'manifesto.json', 'nao-existe.js', 'tela.js?x=1', '/tela.js']) assert.equal((await pede(prefixo + p)).status, 404, p);
  for (const headers of [{}, { 'x-koema-app': 'forjada', 'x-koema-modulo': prefixo }, { 'x-koema-app': 'é'.repeat(64), 'x-koema-modulo': prefixo }, { 'x-koema-app': chave, 'x-koema-modulo': '/m/outro/1.0.0/' }]) assert.equal((await pede(prefixo + 'index.html', headers)).status, 403);
  a.M.desligar('ola'); assert.equal((await pede(prefixo + 'index.html')).status, 404);
  a.M.ligar('ola'); assert.equal((await pede(prefixo + 'index.html')).status, 200);
  assert.equal((await pede(prefixo + '@ler/motor.estado')).status, 403);
  assert.equal((await pede(prefixo + '@ler/espera.contagem')).status, 200);
});

test('ISOLAMENTO · isca que tenta ler o token, escrever, navegar o topo, abrir rede externa e sair do prefixo falha em todas', async (t) => {
  const r = await provaElectron(t); if (!r) return;
  assert.equal(r.token, false); assert.equal(r.ipcGenerico, false); assert.deepEqual(r.proibidos, []); assert.equal(r.abuso, 0);
});
test('ISOLAMENTO · quadro que tenta navegar a si mesmo para fora, ou para a página do app, não leva dado nem ganha o token', async (t) => {
  const r = await provaElectron(t); if (!r) return; assert.equal(r.navegacao, true); assert.equal(r.token, false);
});
test('ISOLAMENTO · rede de baixo nível: nenhuma conexão TCP chega a um servidor externo (WebRTC; navegação barrada do quadro)', async (t) => {
  const r = await provaElectron(t); if (!r) return; assert.equal(r.tcp, 0); assert.equal(r.udp, 0);
});
test('CONTENÇÃO · módulo que imita o diálogo de aprovação fica dentro do quadro, marcado "módulo: <nome>", e não responde aprovação', async (t) => {
  const r = await provaElectron(t); if (!r) return; assert.equal(r.contencao, true); assert.equal(r.abuso, 0); assert.equal(r.faixa, 'módulo: isca-web');
});
test('DEFEITO · módulo com erro de script e laço sem fim não derruba o app; fechar o módulo travado e abrir outro funciona', async (t) => {
  const r = await provaElectron(t); if (!r) return; assert.equal(r.lacoEntrou, true); assert.equal(r.crashSobreviveu, true); assert.equal(r.vivo, true); assert.equal(r.trocou, true);
});
