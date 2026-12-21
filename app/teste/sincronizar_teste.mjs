// Onda 18f (P1-3) · Sincronizar (exportar sem segredos, validar com prévia, importar com confirmação e cópia, desfazer) e a lista de
// repositórios (adicionar pasta/clonar com confirmação, remover só da lista). Tudo em pasta temporária.
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { criarSincronizar, motivoSegredo, semSegredos } from '../servidor/sincronizar.mjs';
import { criarListaRepos } from '../servidor/onda2/repos_lista.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-'));
const escreve = (a, t) => { fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, t); };
const pega = async (fn) => { try { await fn(); } catch (e) { return e; } assert.fail('devia recusar'); };
function mundo(nome) {
  const r = path.join(TMP, nome), dados = path.join(r, 'dados'), fluxos = path.join(r, 'fluxos');
  const fontes = { configuracoes: { base: dados, arquivos: ['memoria_continua.json', 'voz.json'] }, mods: { base: path.join(dados, 'mods'), recursivo: true },
    automacoes: { base: fluxos, recursivo: true, so: /^(definicoes|desenho)\// }, habilidades: { base: path.join(dados, 'habilidades'), recursivo: true } };
  return { r, dados, fluxos, s: criarSincronizar({ fontes, copias: path.join(dados, 'sync_copias') }) };
}

test('exportar: leva configurações, mods, automações e habilidades; segredo fica de fora com o motivo', () => {
  const m = mundo('exp');
  escreve(path.join(m.dados, 'voz.json'), '{"modo":"auto"}');
  escreve(path.join(m.dados, 'memoria_continua.json'), '{"token":"abc123456789"}'); // campo de segredo preenchido
  escreve(path.join(m.dados, 'prefs_servidor.json'), '{"raizesProjeto":["/x"]}'); // chave de segurança: nunca viaja
  escreve(path.join(m.dados, 'mods', 'tema', 'mod.json'), '{"id":"tema"}');
  escreve(path.join(m.dados, 'mods', 'tema', 'segredo.txt'), 'x');
  escreve(path.join(m.fluxos, 'definicoes', 'manha', 'v1.json'), '{"nome":"manhã","modo":"auto","passos":[{"url":"https://x.io/?token=zz77"}]}');
  escreve(path.join(m.fluxos, 'execucoes', 'manha.jsonl'), 'log');
  escreve(path.join(m.dados, 'habilidades', 'resumir', 'SKILL.md'), '---\nname: resumir\n---\nchave: sk-' + 'a'.repeat(30));
  escreve(path.join(m.dados, 'habilidades', 'traduzir', 'SKILL.md'), '---\nname: traduzir\n---\nTraduz.');
  const e = m.s.exportar({ conteudo: ['configuracoes', 'mods', 'automacoes', 'habilidades'] });
  const p = JSON.parse(e.pacote), caminhos = p.itens.map((x) => `${x.categoria}:${x.caminho}`).sort();
  // onda 18i: sozinho só vai dado estruturado de lista branca; texto (SKILL.md, arquivo com campo fora da lista) fica desmarcado
  // onda 18k: id de mod é texto (fica); a automação vai com caminho NEUTRO (o nome do arquivo é texto)
  assert.deepEqual(caminhos, ['automacoes:definicoes/automacao-1.json', 'configuracoes:voz.json']);
  const auto = p.itens.find((x) => x.categoria === 'automacoes');
  assert.deepEqual(JSON.parse(auto.texto), { modo: 'auto' }, 'automação vai só com o campo da lista (nome é texto: fica)'); assert.equal(auto.parcial, true);
  assert.deepEqual(e.ficaram.map((f) => f.caminho).sort(), ['definicoes/manha/v1.json', 'memoria_continua.json', 'resumir/SKILL.md', 'tema/mod.json', 'traduzir/SKILL.md']);
  assert.ok(!e.pacote.includes('manha'), 'nome do arquivo da automação não vai sozinho');
  assert.ok(!e.pacote.includes('zz77') && !e.pacote.includes('abc123456789') && !e.pacote.includes('sk-aaa') && !e.pacote.includes('raizesProjeto') && !e.pacote.includes('Traduz.'));
  const pv = m.s.exportar({ conteudo: ['habilidades'], previa: true });
  assert.equal(pv.textos.find((t) => t.caminho === 'resumir/SKILL.md').texto, '---\nname: resumir\n---\nchave: sk-' + 'a'.repeat(30), 'a prévia mostra o texto inteiro');
  assert.ok(pv.textos.find((t) => t.caminho === 'resumir/SKILL.md').aviso, 'o detector vira aviso em cima da prévia');
  assert.match(e.nome, /^koema-pacote-\d{4}-\d{2}-\d{2}\.json$/);
  assert.match(motivoSegredo('x.json', '{"a":{"senha":"123"}}'), /removido: possível segredo \(campo a\.senha\)/);
});

test('validar → prévia; importar exige confirmação, grava, guarda cópia; desfazer volta ao que era', async () => {
  const origem = mundo('orig'); escreve(path.join(origem.dados, 'voz.json'), '{"modo":"claro"}'); escreve(path.join(origem.fluxos, 'definicoes', 'f1', 'v1.json'), '{"n":1}');
  escreve(path.join(origem.dados, 'habilidades', 'h1', 'SKILL.md'), '---\nname: h1\n---\nOi.');
  const pacote = origem.s.exportar({ conteudo: ['configuracoes', 'automacoes', 'habilidades'], incluir: ['automacoes:definicoes/f1/v1.json', 'habilidades:h1/SKILL.md'], li_sem_senha: true }).pacote;
  const alvo = mundo('alvo'); escreve(path.join(alvo.dados, 'voz.json'), '{"modo":"escuro"}');
  const v = alvo.s.validar({ pacote });
  assert.equal(v.novos, 2); assert.equal(v.mudam, 1); assert.equal(v.iguais, 0);
  assert.equal((await pega(() => alvo.s.importar({ pacote }))).status, 428, 'sem confirmação nada é gravado');
  assert.equal(fs.readFileSync(path.join(alvo.dados, 'voz.json'), 'utf8'), '{"modo":"escuro"}');
  const r = confirmaPelaTela((c) => alvo.s.importar(c), { pacote });
  const feito = await r; assert.equal(feito.itens, 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(alvo.dados, 'voz.json'), 'utf8')), { modo: 'claro' }); // onda 18k: vai re-serializado
  assert.ok(fs.existsSync(path.join(alvo.fluxos, 'definicoes', 'f1', 'v1.json')));
  assert.equal(alvo.s.validar({ pacote }).iguais, 3);
  assert.equal((await pega(() => alvo.s.importar({ pacote }))).status, 409, 'tudo igual: nada a importar');
  assert.equal(alvo.s.importacoes().importacoes[0].id, feito.desfazer);
  await confirmaPelaTela((c) => alvo.s.desfazer(c), { id: feito.desfazer });
  assert.equal(fs.readFileSync(path.join(alvo.dados, 'voz.json'), 'utf8'), '{"modo":"escuro"}', 'voltou ao que era');
  assert.ok(!fs.existsSync(path.join(alvo.fluxos, 'definicoes', 'f1', 'v1.json')), 'o que não existia sai');
  assert.equal(alvo.s.importacoes().importacoes[0].desfeita, true);
  assert.equal((await pega(() => alvo.s.desfazer({ id: feito.desfazer }))).status, 409);
});

test('pacote torto ou com segredo é recusado inteiro; caminho para fora da pasta é recusado', async () => {
  const m = mundo('torto'), p = (itens) => JSON.stringify({ tipo: 'koema-pacote', versao: '1', gerado_em: 'x', itens });
  assert.equal((await pega(() => m.s.validar({ pacote: '{"a":1}' }))).status, 400);
  assert.equal((await pega(() => m.s.validar({ pacote: p([{ categoria: 'mods', caminho: '../../x', texto: 'a' }]) }))).status, 400);
  assert.equal((await pega(() => m.s.validar({ pacote: p([{ categoria: 'mods', caminho: '/etc/passwd', texto: 'a' }]) }))).status, 400);
  assert.equal((await pega(() => m.s.validar({ pacote: p([{ categoria: 'configuracoes', caminho: 'prefs_servidor.json', texto: '{}' }]) }))).status, 400, 'só os arquivos aceitos');
  const seg = await pega(() => m.s.validar({ pacote: p([{ categoria: 'mods', caminho: 'a/b.txt', texto: 'api_key=sk-' + 'b'.repeat(30) }]) }));
  assert.equal(seg.status, 400); assert.match(seg.message, /segredo não é importado/);
});

// Onda 18g · lista branca + 22 amostras (12 do auditor hostil + 10 nossas): nenhuma sai com o valor
const AMOSTRAS = {
  'a.json': ['{"access_token":"abcdef1234567890abcd"}', 'abcdef1234567890abcd'], 'b.json': ['{"bot_token":"98765:abcdefghijk"}', 'abcdefghijk'],
  'c.json': ['{"client_secret":"s3cr3tvalue12"}', 's3cr3tvalue12'], 'd.json': ['{"webhook":"https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXXXXXX"}', 'XXXXXXXXXXXXXXXX'],
  'e.json': ['{"headers":{"Authorization":"Bearer abcdefghijklmnop"}}', 'abcdefghijklmnop'], 'f.yaml': ['api_key: "abcdefghijk123"', 'abcdefghijk123'],
  'g.md': ['senha do banco: hunter2hunter2', 'hunter2hunter2'], 'h.json': ['{"OPENAI_API_KEY":"sk-proj-abc"}', 'sk-proj-abc'],
  'i.json': ['{"cookie_sessao":"SID=abcdef123456"}', 'abcdef123456'], 'j.json': ['{"pass":"minhasenha123","usuario":"x"}', 'minhasenha123'],
  'k.json': ['{"url":"postgres://user:SenhaForte9@db:5432/x"}', 'SenhaForte9'], 'l.txt': ['Authorization: Bearer eyJhbGciOiJIUzI1NiJ9xxxxxxxxxxxx', 'eyJhbGci'],
  'm.json': ['{"auth":{"refresh_token":"rt-1234567890"}}', 'rt-1234567890'], 'n.json': ['{"headers":{"x-api-key":"k-998877"}}', 'k-998877'],
  'o.txt': ['-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----', 'MIIEow'], 'p.json': ['{"db":"mysql://u:p4ss@h/x"}', 'p4ss'],
  'q.json': ['{"aviso":"https://discord.com/api/webhooks/123/abcDEF"}', 'abcDEF'], 'r.json': ['{"fonte":"https://api.x.com/v1?token=zz9988"}', 'zz9988'],
  's.md': ['Bot: 123456789:AAEhBOweik6ad9r_QXMENQjcrGbqCr4K-yQ', 'AAEhBOweik6ad9r'], 't.json': ['{"aws_secret_access_key":"wJalrXUtnFEMI"}', 'wJalrXUtnFEMI'],
  'u.json': ['{"Senha":"Maiuscula1"}', 'Maiuscula1'], 'v.json': ['{"contas":[{"nome":"a","Token":"tk-aninhado-1"}]}', 'tk-aninhado-1'],
};
test('22 amostras de segredo: todas removidas, nenhum valor sobra; JSON perde só o campo', () => {
  for (const [c, [t, valor]] of Object.entries(AMOSTRAS)) {
    const r = semSegredos(c, t);
    assert.match(r.motivo || '', /^removido: possível segredo/, c);
    assert.ok(r.texto == null || !r.texto.includes(valor), `${c}: o valor não pode sair`);
  }
  assert.deepEqual(JSON.parse(semSegredos('j.json', AMOSTRAS['j.json'][0]).texto), { usuario: 'x' }, 'o resto do JSON vai');
  assert.deepEqual(JSON.parse(semSegredos('v.json', AMOSTRAS['v.json'][0]).texto), { contas: [{ nome: 'a' }] }, 'campo aninhado em array');
  assert.deepEqual(semSegredos('v.json', AMOSTRAS['v.json'][0]).removidos, ['contas[0].Token']);
  for (const ok of ['{"voz":"ana"}', '{"nome":"tema","autor":"x","id":"3f2a1b4c-1d2e-4f5a-8b9c-0d1e2f3a4b5c"}', '---\nname: traduzir\n---\nTraduz textos do usuário.']) assert.equal(semSegredos(ok.startsWith('{') ? 'a.json' : 'a.md', ok).motivo, null, ok);
});

test('exportar: lista branca (só manifesto de mod; estado/registro/arquivo solto ficam de fora)', () => {
  const m = mundo('branca');
  escreve(path.join(m.dados, 'mods', 'estado.json'), '{"tema":{"ligado":true}}'); escreve(path.join(m.dados, 'mods', 'instalados', 'x', 'mod.json'), '{"tema":"escuro"}');
  escreve(path.join(m.dados, 'mods', 'instalados', 'x', 'config.json'), '{"a":1}'); escreve(path.join(m.fluxos, 'definicoes', 'f', 'notas.txt'), 'x');
  const e = m.s.exportar({ conteudo: ['mods', 'automacoes'] }), p = JSON.parse(e.pacote);
  assert.deepEqual(p.itens.map((x) => x.caminho), ['mod-1/mod.json'], 'onda 18k: pasta do mod é texto; vai com nome neutro');
  assert.deepEqual(e.fora, [], 'fora da lista branca não entra nem polui a lista');
  assert.ok(!e.pacote.includes('ligado'));
});

test('importar: prévia traz a diferença; mod entra DESLIGADO (e desfazer devolve o estado); link para fora é recusado', async () => {
  const alvo = mundo('dif'), modDir = path.join(alvo.dados, 'mods');
  escreve(path.join(alvo.dados, 'voz.json'), '{"voz":"ana","vel":1}');
  escreve(path.join(modDir, 'estado.json'), JSON.stringify({ tema: { ligado: true, sha: 'x' } }));
  const p = (itens) => JSON.stringify({ tipo: 'koema-pacote', versao: '1', gerado_em: '2026-11-16T00:00:00Z', itens });
  const pacote = p([{ categoria: 'configuracoes', caminho: 'voz.json', texto: '{"voz":"bia","vel":1}' }, { categoria: 'mods', caminho: 'instalados/tema/mod.json', texto: '{"id":"tema","nome":"Tema"}' }]);
  const v = alvo.s.validar({ pacote }), voz = v.previa.find((x) => x.caminho === 'voz.json'), mod = v.previa.find((x) => x.categoria === 'mods');
  assert.deepEqual(voz.diferenca.linhas, [{ t: '-', x: ' "voz": "ana",' }, { t: '+', x: ' "voz": "bia",' }]);
  assert.equal(mod.nome, 'Mod tema'); assert.ok(mod.diferenca.linhas.every((l) => l.t === '+'));
  const feito = await confirmaPelaTela((c) => alvo.s.importar(c), { pacote });
  assert.equal(JSON.parse(fs.readFileSync(path.join(modDir, 'estado.json'), 'utf8')).tema.ligado, false, 'mod importado entra desligado');
  await confirmaPelaTela((c) => alvo.s.desfazer(c), { id: feito.desfazer });
  assert.equal(JSON.parse(fs.readFileSync(path.join(modDir, 'estado.json'), 'utf8')).tema.ligado, true, 'desfazer devolve o estado do mod');
  // link: mods/instalados/fora -> pasta fora dos dados
  const fora = path.join(alvo.r, 'fora'); fs.mkdirSync(fora, { recursive: true }); fs.mkdirSync(path.join(modDir, 'instalados'), { recursive: true });
  fs.symlinkSync(fora, path.join(modDir, 'instalados', 'mal'));
  const e1 = await pega(() => alvo.s.validar({ pacote: p([{ categoria: 'mods', caminho: 'instalados/mal/mod.json', texto: '{"id":"mal"}' }]) }));
  assert.equal(e1.status, 400); assert.match(e1.message, /recusad/);
  fs.mkdirSync(path.join(modDir, 'lk'), { recursive: true }); fs.symlinkSync(path.join(fora, 'x.json'), path.join(modDir, 'lk', 'mod.json'));
  const e2 = await pega(() => alvo.s.validar({ pacote: p([{ categoria: 'mods', caminho: 'lk/mod.json', texto: '{"id":"lk"}' }]) }));
  assert.equal(e2.status, 400); assert.match(e2.message, /atalho/);
  assert.deepEqual(fs.readdirSync(fora), [], 'nada foi gravado fora');
});

test('repositórios: adicionar pasta com .git (confirmação), recusar casa/sensível/sem .git, clonar (ensaio, file://), remover só da lista', async () => {
  // .native: no Windows tira o nome curto 8.3 (RUNNER~1), cujo ~ vira %7E na URL file:// e o endereço é recusado
  const casa = fs.realpathSync.native(fs.mkdtempSync(path.join(TMP, 'casa-'))), proj = path.join(casa, 'work', 'proj');
  fs.mkdirSync(proj, { recursive: true }); execFileSync('git', ['init', '-q', proj]);
  fs.mkdirSync(path.join(casa, '.ssh', 'x', '.git'), { recursive: true }); fs.mkdirSync(path.join(casa, 'semgit'), { recursive: true });
  const L = criarListaRepos({ arquivo: path.join(casa, 'dados', 'repos.json'), casa, raizClones: path.join(casa, 'clones'), ensaio: true });
  const padrao = [{ nome: 'koema', caminho: path.join(casa, 'koema') }]; fs.mkdirSync(path.join(casa, 'koema'), { recursive: true });
  assert.deepEqual(L.lista([{ nome: 'sumido', caminho: path.join(casa, 'nao_existe') }]).map((r) => r.nome), [], 'retomada 18/11: padrão sem pasta neste computador não aparece');
  assert.equal((await pega(() => L.adicionar({ caminho: casa }, padrao))).status, 403);
  assert.equal((await pega(() => L.adicionar({ caminho: '~/.ssh/x' }, padrao))).status, 403);
  assert.equal((await pega(() => L.adicionar({ caminho: '~/semgit' }, padrao))).status, 400);
  assert.equal((await pega(() => L.adicionar({ caminho: '~/work/proj' }, padrao))).status, 428);
  await confirmaPelaTela((c) => L.adicionar(c, padrao), { caminho: '~/work/proj' });
  assert.deepEqual(L.lista(padrao).map((r) => r.nome), ['koema', 'proj']);
  assert.equal((await pega(() => L.adicionar({ url: 'ftp://x/y' }, padrao))).status, 400);
  await confirmaPelaTela((c) => L.adicionar(c, padrao), { url: pathToFileURL(proj).href });
  assert.ok(fs.existsSync(path.join(casa, 'clones', 'proj', '.git')), 'clonou de verdade');
  assert.equal(L.lista(padrao).length, 3);
  await confirmaPelaTela((c) => L.remover(c, padrao), { nome: 'koema' });
  await confirmaPelaTela((c) => L.remover(c, padrao), { nome: 'proj' });
  assert.deepEqual(L.lista(padrao).map((r) => r.nome), ['proj-clone']);
  assert.ok(fs.existsSync(path.join(proj, '.git')), 'remover não apaga disco');
});

test('onda 18h/18i: as 23 amostras da audit6 não saem; texto só vai marcado e confirmado', () => {
  const m = mundo('a6');
  escreve(path.join(m.dados, 'memoria_continua.json'), JSON.stringify({ ligada: true, acesso: 'SEG01abcXYZ123qwe' }));
  escreve(path.join(m.dados, 'voz.json'), JSON.stringify({ voz: 'pt', contrasena: 'SEG02Hunter2!', pass_phrase: 'SEG03Tr0ub4dor' }));
  escreve(path.join(m.dados, 'mods', 'tema', 'mod.json'), JSON.stringify({ id: 'tema', config: { pass_phrase: 'SEG05Correct', clave: 'SEG06Colombia', pinCode: 'SEG07-4821', usuario: 'fabio', conexao: 'Server=db;User Id=sa;Pwd=SEG08Pw;' } }));
  escreve(path.join(m.dados, 'mods', 'x', 'mod.json'), JSON.stringify({ id: 'x', headers: { 'Proxy-Authorization': 'SEG14' }, notas: 'curl -u fabio:SEG15pw' }));
  const manha = { nome: 'manha', passos: [{ tipo: 'http', corpo: 'user=fabio&pwd=SEG13pw99', cabecalhos: { 'Proxy-Authorization': 'SEG14b' } }, { tipo: 'shell', cmd: 'curl -u fabio:SEG15pw https://h.local' }, { tipo: 'mysql', cmd: 'mysql -pSEG16pw -u root' }, { cmd: 'psql --password SEG24x' }, { cmd: 'PGPASSWORD=SEG20pg psql' }] };
  escreve(path.join(m.fluxos, 'definicoes', 'manha.json'), JSON.stringify(manha));
  escreve(path.join(m.fluxos, 'desenho', 'manha.json'), JSON.stringify({ nos: [{ texto: 'a senha do banco é SEG17hunter' }, { texto: 'password is SEG25' }] }));
  escreve(path.join(m.dados, 'habilidades', 'banco', 'SKILL.md'), '# Banco\nuse a senha SEG18secreta.\n');
  escreve(path.join(m.dados, 'habilidades', 'pin', 'SKILL.md'), '# Cartão\nPIN do cartao 4821\n');
  const todos = ['configuracoes', 'mods', 'automacoes', 'habilidades'];
  const r = m.s.exportar({ conteudo: todos });
  assert.deepEqual(r.pacote.match(/SEG\d\d|4821/g) || [], [], 'nada vaza por padrão');
  const livre = r.ficaram.map((f) => `${f.categoria}:${f.caminho}`).sort();
  assert.ok(livre.includes('automacoes:definicoes/manha.json') && livre.includes('habilidades:banco/SKILL.md'), 'texto fica desmarcado');
  assert.throws(() => m.s.exportar({ conteudo: todos, incluir: livre }), /confirme que leu/, 'marcar exige "li e não há senha"');
  const marcado = m.s.exportar({ conteudo: todos, incluir: ['habilidades:banco/SKILL.md'], li_sem_senha: true });
  assert.ok(JSON.parse(marcado.pacote).itens.some((x) => x.caminho === 'banco/SKILL.md' && x.texto.includes('SEG18')), 'marcado e confirmado: vai o texto inteiro');
  const p = m.s.exportar({ conteudo: todos, previa: true });
  assert.equal(p.pacote, undefined, 'a prévia não monta pacote'); assert.ok(p.vao.length >= 1 && p.textos.length >= 1);
  // a regra não pode comer texto comum
  for (const t of ['{"nome":"manhã","autor":"Fábio","author":"x"}', '{"pinned":true,"voz":"ana"}']) assert.equal(semSegredos('a.json', t).removidos.length, 0, t);
});

// Onda 18i (P1-2) · réplica da prova pacote7 (o arquivo original se perdeu no desligamento): 25 segredos espalhados por campos de nome
// inocente, texto livre, SKILL.md, manifesto de mod e automação. Sem marcar nada, 0 de 25 saem; preferências de tela e nomes vão.
test('onda 18i: 25 segredos em lugares variados, nada marcado → 0 vazam; o estruturado da lista branca vai', async () => {
  const m = mundo('p7'), S = Array.from({ length: 25 }, (_, i) => `ZQ${String(i + 1).padStart(2, '0')}x${'k'.repeat(6)}`);
  escreve(path.join(m.dados, 'voz.json'), JSON.stringify({ voz: 'ana', velocidade: 1.2, tema: { modo: 'escuro', destaque: '#3366ff' }, atalhos: { abrir: 'Ctrl+K', falar: S[0] }, layout: { largura: 320, lado: 'direita', nota: S[1] }, descricao: S[2], valor: S[3], url: `https://x.io/${S[4]}` }));
  escreve(path.join(m.dados, 'memoria_continua.json'), JSON.stringify({ ligado: true, intervalo: 5, comentario: `a chave é ${S[5]}`, extra: { qualquer: S[6] }, lista: [S[7]] }));
  escreve(path.join(m.dados, 'mods', 'tema', 'mod.json'), JSON.stringify({ id: 'tema', nome: 'Tema escuro', descricao: S[8], prompt: S[9], instrucoes: S[10], config: { endpoint: S[11] }, ligado: true, mods: ['a', 'b'] }));
  escreve(path.join(m.fluxos, 'definicoes', 'f.json'), JSON.stringify({ nome: 'manha', passos: [{ comando: S[12] }, { script: S[13] }, { mensagem: S[14] }], gatilho: S[15], titulo: S[16] }));
  escreve(path.join(m.fluxos, 'desenho', 'f.json'), JSON.stringify({ nos: [{ texto: S[17] }], notas: S[18] }));
  escreve(path.join(m.dados, 'habilidades', 'h', 'SKILL.md'), `# h\n${S[19]}\n${S[20]}`);
  escreve(path.join(m.dados, 'habilidades', 'h', 'extra.md'), `${S[21]} ${S[22]}`);
  escreve(path.join(m.dados, 'habilidades', 'g', 'SKILL.md'), `nome: ${S[23]}\nsenha: ${S[24]}`);
  const r = m.s.exportar({ conteudo: ['configuracoes', 'mods', 'automacoes', 'habilidades'] });
  assert.deepEqual(S.filter((x) => r.pacote.includes(x)), [], '0 de 25 vazam');
  const it = Object.fromEntries(JSON.parse(r.pacote).itens.map((x) => [x.caminho, JSON.parse(x.texto)]));
  // onda 18j: voz (nome) e a chave "abrir" debaixo de atalhos são texto; mods ['a','b'] não são ids de item do pacote
  // onda 18k: número, cor e id são texto; só booleano e enum fixo
  assert.deepEqual(it['voz.json'], { tema: { modo: 'escuro' }, layout: { lado: 'direita' } });
  assert.deepEqual(it['memoria_continua.json'], { ligado: true });
  assert.deepEqual(it['mod-1/mod.json'], { ligado: true });
  // importar parte estruturada: entra por cima do que existe, o resto do arquivo fica
  const alvo = mundo('p7alvo'); escreve(path.join(alvo.dados, 'voz.json'), JSON.stringify({ voz: 'bia', meu: 'fica' }));
  await confirmaPelaTela((c) => alvo.s.importar(c), { pacote: r.pacote });
  const final = JSON.parse(fs.readFileSync(path.join(alvo.dados, 'voz.json'), 'utf8'));
  assert.equal(final.voz, 'bia', 'nome não viaja sozinho'); assert.equal(final.meu, 'fica'); assert.equal(final.tema.modo, 'escuro');
});

// Onda 18j (P2-1) · réplica da auditoria 8 (sync8): valor curto em campo de nome/id/ligados e chave debaixo de atalhos/tela saíam sozinhos.
test('onda 18j: nome, id fora dos itens, ligados e chave de atalhos/tela não saem sozinhos; id de item do pacote sai', () => {
  const m = mundo('a8'), S = { wifi: 'Pato#Azul77', aws: 'q8Zp4Lm2Xr', pin: '4821', atalho: 'Tr0ub4dor3xQ', lig: 'hunter2', tela: 'a9F3kQ7zP2xY8wV', curto: '7f3a9c2e', fone: '5511999998888', b64: 'c2VuaGE6UGF0bzc3', card: 'cartao 5502 0911 2233 4455' };
  escreve(path.join(m.dados, 'voz.json'), JSON.stringify({ voz: 'Luciana', modo: 'auto', nomes: ['Ana', S.wifi], atalhos: { [S.atalho]: 'ctrl+k' } }));
  escreve(path.join(m.dados, 'memoria_continua.json'), JSON.stringify({ ligado: true, nome: `Conta AWS ${S.aws}`, tela: { [S.tela]: 'escuro' }, ids: [S.fone, 5511999998888] }));
  escreve(path.join(m.dados, 'mods', 'm3', 'mod.json'), JSON.stringify({ id: 'm3', tema: 'escuro', ligados: ['m3', S.lig] }));
  escreve(path.join(m.dados, 'mods', 'm4', 'mod.json'), JSON.stringify({ id: 'm4', nome: S.b64, ligados: ['m3'] }));
  escreve(path.join(m.fluxos, 'definicoes', 'f4.json'), JSON.stringify({ nome: S.card, ids: [S.curto], id: S.pin, modo: 'auto' }));
  const r = m.s.exportar({ conteudo: ['configuracoes', 'mods', 'automacoes'] });
  assert.deepEqual(Object.entries(S).filter(([, v]) => r.pacote.includes(v)).map(([k]) => k), [], 'nenhum sai sem marcar');
  const it = Object.fromEntries(JSON.parse(r.pacote).itens.map((x) => [x.caminho, JSON.parse(x.texto)]));
  assert.deepEqual(it['mod-1/mod.json'], { tema: 'escuro' }, 'onda 18k: id e lista são texto; vai só o enum, com nome neutro');
  assert.ok(!/"m3"|"m4"|m3\/|m4\//.test(r.pacote), 'nome de pasta de mod não sai');
  assert.deepEqual(it['voz.json'], { modo: 'auto' });
  const pv = m.s.exportar({ conteudo: ['configuracoes'], previa: true });
  assert.equal(pv.textos.find((t) => t.caminho === 'voz.json').texto, fs.readFileSync(path.join(m.dados, 'voz.json'), 'utf8'), 'o texto aparece inteiro na prévia');
  const marcado = m.s.exportar({ conteudo: ['configuracoes'], incluir: ['configuracoes:voz.json'], li_sem_senha: true });
  assert.ok(marcado.pacote.includes('Luciana'), 'marcado depois de ler: vai inteiro');
});
