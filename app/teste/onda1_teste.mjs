// Onda 1 · teste por módulo com dados de mentira + chamadas reais só de leitura (relata contagens, nunca conteúdo).
// Uso: node teste/onda1_teste.mjs. O bloco real (lê a casa e faz GET em 8091) só roda com KOEMA_TESTE_REAL=1. Não sobe servidor na ponte, não fala com 8095/8096.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import * as servicos from '../servidor/onda1/servicos.mjs';
import * as logs from '../servidor/onda1/logs.mjs';
import * as arquivos from '../servidor/onda1/arquivos.mjs';
import * as sessoes from '../servidor/onda1/sessoes.mjs';
import * as anexos from '../servidor/onda1/anexos.mjs';
import * as memoria from '../servidor/onda1/memoria.mjs';
import * as repos from '../servidor/onda1/repos.mjs';
import * as config from '../servidor/onda1/mcp.mjs';
import * as skills from '../servidor/onda1/skills.mjs';
import * as motor from '../servidor/onda1/motor.mjs';
import { perfil } from '../servidor/onda1/perfil.mjs';
import { criarRoteador, registrar, padroes } from '../servidor/onda1/rotas.mjs';
import { Recusa, limpa } from '../servidor/onda1/comum.mjs';

// Onda de tela 1: padrão invertido. O bloco real só roda com KOEMA_TESTE_REAL=1; `--sem-real` e KOEMA_TESTE_SEM_REAL=1 continuam desligando.
const REAL = process.env.KOEMA_TESTE_REAL === '1' && !process.argv.includes('--sem-real') && process.env.KOEMA_TESTE_SEM_REAL !== '1';
const T = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'onda1-'));
const falhas = [], porModulo = {};
const SEM_MODO = process.platform === 'win32'; // Windows: sem bits de modo (vale a ACL da pasta do usuário)
let modulo = '';
function confere(nome, ok, extra = '') {
  const m = (porModulo[modulo] ||= { ok: 0, falha: 0 });
  ok ? m.ok++ : m.falha++;
  if (!ok) falhas.push(`${modulo}: ${nome}`);
  console.log(ok ? 'ok   ' : 'FALHA', `[${modulo}]`, nome, extra);
}
// espera uma Recusa com o status dado (função síncrona ou assíncrona)
async function recusa(nome, status, fn) {
  try { await fn(); confere(nome, false, '-> não recusou'); } catch (e) { confere(nome, e instanceof Recusa && e.status === status, `-> ${e.status ?? e.message}`); }
}
const escreve = (p, txt) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); return p; };
// exec de mentira: registra cada chamada e responde pelo que o teste mandar
function execFalso(responde) {
  const chamadas = [];
  const exec = (cmd, args, _o, cb) => { chamadas.push([cmd, ...args]); const r = responde(cmd, args); r === null ? cb(new Error('falhou')) : cb(null, r); };
  return { exec, chamadas };
}
const TOKEN_FALSO = 'sk-' + 'A1b2C3d4E5f6G7h8I9j0K1l2';

// ───────────────────────── serviços
modulo = 'servicos';
{
  const unidades = [{ unit: 'koema-a.service' }, { unit: 'koema-b.timer' }, { unit: 'koema-x.service; rm -rf ~' }, { unit: '--now.service' }, { unit: 'outra.service' }];
  const { exec, chamadas } = execFalso((cmd, a) => {
    if (a.includes('list-units')) return JSON.stringify(unidades);
    if (a.includes('list-unit-files')) return JSON.stringify([{ unit_file: 'koema-c.service', state: 'disabled' }, { unit_file: 'koema-a.service' }]);
    if (a.includes('show')) return 'Id=koema-a.service\nDescription=A = serviço\nLoadState=loaded\nActiveState=active\nSubState=running\nUnitFileState=enabled\nActiveEnterTimestamp=@1794491593\nNRestarts=3\nMemoryCurrent=1048576\nCPUUsageNSec=2500000000\nMainPID=42\nResult=success\n\n' +
      'Id=koema-b.timer\nLoadState=loaded\nActiveState=active\nSubState=waiting\nNRestarts=0\nMemoryCurrent=[not set]\nCPUUsageNSec=[not set]\nResult=success\n\nId=koema-c.service\nLoadState=loaded\nActiveState=failed\nSubState=failed\nActiveEnterTimestamp=\nNRestarts=7\nMemoryCurrent=18446744073709551615\nResult=exit-code\n';
    if (a.includes('list-timers')) return JSON.stringify([{ next: 1794495069267806, last: 1794494769266298, unit: 'koema-b.timer', activates: 'koema-b.service' }, { next: null, last: null, unit: 'outro.timer', activates: 'outro.service' }]);
    return null;
  });
  const r = await servicos.servicos({ exec });
  const show = chamadas.find((c) => c.includes('show'));
  confere('só nomes válidos chegam ao `show` (injeção e nome com hífen inicial ficam fora)', show.slice(show.indexOf('--') + 1).join(',') === 'koema-a.service,koema-b.timer,koema-c.service');
  confere('nenhuma chamada de escrita (start/stop/restart/enable/kill)', !chamadas.flat().some((x) => /^(start|stop|restart|reload|enable|disable|kill|mask|daemon-reload)$/.test(x)));
  const a = r.unidades.find((u) => u.nome === 'koema-a.service'), c = r.unidades.find((u) => u.nome === 'koema-c.service'), b = r.unidades.find((u) => u.nome === 'koema-b.timer');
  confere('estado, desde quando e reinícios', a.estado === 'active' && a.desde === 1794491593000 && a.reinicios === 3 && a.memoria_bytes === 1048576 && a.cpu_seg === 2.5 && a.descricao === 'A = serviço');
  confere('"[not set]" e 2^64-1 viram null, não número falso', b.memoria_bytes === null && c.memoria_bytes === null && c.desde === null);
  confere('resumo conta ativas e falhas', r.resumo.total === 3 && r.resumo.ativas === 2 && r.resumo.falhas === 1);
  const t = await servicos.timers({ exec });
  confere('timers: próximo e último em ms, marca os da Koema', t.timers.length === 2 && t.timers[0].proximo === 1794495069268 && t.timers[0].da_koema && !t.timers[1].da_koema);
  confere('systemd mudo devolve null (tela mostra "sem resposta", não lista vazia)', (await servicos.servicos({ exec: execFalso(() => null).exec })) === null);
  const bin = escreve(path.join(T, 'bin/ferramenta'), '#!/bin/sh\n'); fs.chmodSync(bin, 0o755);
  const s = servicos.sondas([{ nome: 'x', tipo: 'bin', alvo: 'ferramenta' }, { nome: 'y', tipo: 'bin', alvo: 'nao-existe' }, { nome: 'z', tipo: 'bin', alvo: '../bin/ferramenta' }, { nome: 'w', tipo: 'caminho', alvo: T }], { pathEnv: path.join(T, 'bin') });
  confere('sondas: binário no PATH, ausente, nome com barra recusado, caminho', s.map((x) => x.existe).join() === 'true,false,false,true');
}

// ───────────────────────── logs
modulo = 'logs';
{
  const permitidos = new Set(['koema-a.service']);
  const linha = (i, msg, p = 6) => JSON.stringify({ MESSAGE: msg, PRIORITY: String(p), __REALTIME_TIMESTAMP: String(1794491593000000 + i), _PID: '7' });
  const corpo = [...Array.from({ length: 900 }, (_, i) => linha(i, `linha ${i}`)), linha(901, `falha de rede api_key=${TOKEN_FALSO}`, 3), JSON.stringify({ MESSAGE: [111, 105], PRIORITY: '6', __REALTIME_TIMESTAMP: '1' }), 'lixo que não é json'].join('\n');
  const { exec, chamadas } = execFalso(() => corpo);
  for (const [nome, servico] of [['serviço fora da lista', 'koema-z.service'], ['injeção de argumento no nome', 'koema-a.service --file=/etc/shadow'], ['nome começando com hífen', '-u'], ['quebra de linha no nome', 'koema-a.service\n'],
    ['travessia no nome', '../koema-a.service'], ['nome que não é texto', ['koema-a.service']], ['shell no nome', 'koema-a.service;id']])
    await recusa(nome, 400, () => logs.cauda({ servico }, { permitidos, exec }));
  await recusa('nome válido mas fora da lista fechada', 400, () => logs.cauda({ servico: 'koema-b.service' }, { permitidos, exec }));
  await recusa('nível inválido', 400, () => logs.cauda({ servico: 'koema-a.service', nivel: '7 --all' }, { permitidos, exec }));
  await recusa('busca acima de 100 caracteres', 400, () => logs.cauda({ servico: 'koema-a.service', busca: 'x'.repeat(101) }, { permitidos, exec }));
  confere('nada foi executado nas recusas', chamadas.length === 0);
  const r = await logs.cauda({ servico: 'koema-a.service', linhas: '99999' }, { permitidos, exec });
  confere('limite de linhas: pedido de 99.999 vira 500', r.limite === 500 && r.linhas.length === 500 && chamadas.at(-1).includes('--lines=500'));
  confere('segredo em linha de log sai redigido', !JSON.stringify(r).includes(TOKEN_FALSO) && r.linhas.some((l) => l.texto.includes('•••')));
  confere('mensagem em bytes é decodificada; linha quebrada é ignorada', r.linhas.at(-1).texto === 'oi' && r.lidas === 902);
  const inj = '--grep=x; $(id) `id`';
  const b = await logs.cauda({ servico: 'koema-a.service', busca: inj, linhas: 5 }, { permitidos, exec });
  confere('termo de busca nunca vira argumento do journalctl', !chamadas.at(-1).some((x) => x.includes('grep') || x.includes('$(')) && b.achadas === 0);
  const f = await logs.cauda({ servico: 'koema-a.service', busca: 'FALHA', nivel: 'erro', linhas: 5 }, { permitidos, exec });
  confere('busca por texto sem diferenciar maiúscula; nível vira --priority', f.achadas === 1 && chamadas.at(-1).includes('--priority=3') && chamadas.at(-1)[0] === 'journalctl' && chamadas.at(-1)[1] === '--user');
  confere('journalctl mudo: erro declarado', (await logs.cauda({ servico: 'koema-a.service' }, { permitidos, exec: execFalso(() => null).exec })).linhas === null);
}

// ───────────────────────── arquivos
modulo = 'arquivos';
{
  const raiz = path.join(T, 'jaula'), fora = path.join(T, 'fora');
  escreve(path.join(raiz, 'a.txt'), `texto livre\nlinha com agulha aqui\ntoken=${TOKEN_FALSO}\n`);
  escreve(path.join(raiz, 'sub/b.md'), '# nota\nagulha no conteúdo\n');
  escreve(path.join(raiz, '.env'), 'CHAVE=agulha-secreta\n'); escreve(path.join(raiz, 'sub/producao.env'), 'X=agulha\n');
  escreve(path.join(raiz, 'chave.pem'), 'agulha'); escreve(path.join(raiz, 'trust.json'), '{"agulha":1}'); escreve(path.join(raiz, 'sub/id_rsa'), 'agulha');
  escreve(path.join(raiz, 'secrets/x.txt'), 'agulha'); escreve(path.join(raiz, '.git/config'), 'agulha');
  escreve(path.join(raiz, 'grande.txt'), 'x'.repeat(2 * 1024 * 1024)); escreve(path.join(raiz, 'bin.dat'), Buffer.from([1, 2, 0, 3]));
  escreve(path.join(fora, 'segredo.txt'), 'agulha de fora');
  fs.symlinkSync(fora, path.join(raiz, 'atalho_pasta')); fs.symlinkSync(path.join(fora, 'segredo.txt'), path.join(raiz, 'atalho.txt'));
  fs.symlinkSync(path.join(raiz, '.env'), path.join(raiz, 'config.txt')); // link de nome inocente para segredo DENTRO da raiz
  const R = { jaula: raiz };
  for (const [nome, st, cam] of [['travessia ../', 403, '../fora/segredo.txt'], ['travessia no meio do caminho', 403, 'sub/../../fora/segredo.txt'], ['travessia codificada já decodificada', 403, 'sub/../../../../../etc/passwd'],
    ['caminho absoluto é tratado como relativo à raiz', 404, '/etc/hostname'], ['caminho absoluto com nome de segredo', 403, '/etc/passwd'], ['link simbólico para arquivo fora da raiz', 403, 'atalho.txt'], ['link simbólico para pasta fora da raiz', 403, 'atalho_pasta/segredo.txt'],
    ['.env', 403, '.env'], ['arquivo *.env', 403, 'sub/producao.env'], ['chave .pem', 403, 'chave.pem'], ['trust.json', 403, 'trust.json'], ['chave ssh', 403, 'sub/id_rsa'], ['pasta secrets', 403, 'secrets/x.txt'],
    ['miolo do .git', 403, '.git/config'], ['link de nome inocente apontando para .env', 403, 'config.txt'], ['byte nulo no caminho', 400, 'a.txt\0.md'], ['arquivo inexistente', 404, 'nao_existe.txt']])
    await recusa(`ler recusa: ${nome}`, st, () => arquivos.ler(R, 'jaula', cam));
  await recusa('listar recusa pasta fora via link', 403, () => arquivos.listar(R, 'jaula', 'atalho_pasta'));
  await recusa('listar recusa ../', 403, () => arquivos.listar(R, 'jaula', '..'));
  await recusa('raiz não cadastrada', 400, () => arquivos.listar(R, 'home', ''));
  await recusa('raiz "__proto__"', 400, () => arquivos.listar(R, '__proto__', ''));
  await recusa('raiz como caminho absoluto', 400, () => arquivos.ler(R, '/etc', 'passwd'));
  const l = arquivos.listar(R, 'jaula', '');
  confere('listar: pastas primeiro, segredo marcado como bloqueado, link não seguido', l.entradas[0].tipo === 'pasta' && l.entradas.find((e) => e.nome === '.env').bloqueado && l.entradas.find((e) => e.nome === 'atalho.txt').tipo === 'link');
  const a = arquivos.ler(R, 'jaula', 'a.txt');
  confere('ler: texto com segredo redigido', a.texto.includes('texto livre') && !a.texto.includes(TOKEN_FALSO));
  const g = arquivos.ler(R, 'jaula', 'grande.txt');
  confere('limite de tamanho: 2 MiB vira 512 KiB com aviso de corte', g.texto.length === arquivos.MAX_LER && g.cortado === true && g.tamanho === 2 * 1024 * 1024);
  confere('limite pedido acima do teto não passa do teto; limite pequeno é respeitado', arquivos.ler(R, 'jaula', 'grande.txt', { limite: '99999999' }).texto.length === arquivos.MAX_LER && arquivos.ler(R, 'jaula', 'grande.txt', { limite: 10 }).texto.length === 10);
  confere('binário não é renderizado', arquivos.ler(R, 'jaula', 'bin.dat').binario === true && arquivos.ler(R, 'jaula', 'bin.dat').texto === null);
  const b = arquivos.buscar(R, 'jaula', { q: 'agulha', conteudo: true });
  confere('busca por conteúdo acha só o que é legível (2 arquivos), nunca segredo nem o que está fora', b.resultados.map((x) => x.caminho.split(path.sep).join('/')).sort().join() === 'a.txt,sub/b.md' && !JSON.stringify(b).includes('secreta') && !JSON.stringify(b).includes('de fora'));
  confere('busca por nome', arquivos.buscar(R, 'jaula', { q: 'B.MD' }).resultados[0]?.por === 'nome');
  confere('busca por nome não devolve arquivo de segredo', arquivos.buscar(R, 'jaula', { q: 'env' }).resultados.length === 0 && arquivos.buscar(R, 'jaula', { q: 'trust' }).resultados.length === 0);
  confere('busca: teto de resultados e de visitas', arquivos.buscar(R, 'jaula', { q: 'txt', limite: 1 }).resultados.length === 1 && arquivos.buscar(R, 'jaula', { q: 'zz', maxVisitas: 2 }).parou === 'teto de arquivos visitados');
  await recusa('busca curta demais', 400, () => arquivos.buscar(R, 'jaula', { q: 'a' }));
  await recusa('busca partindo de fora da raiz', 403, () => arquivos.buscar(R, 'jaula', { q: 'agulha', caminho: '../fora' }));
}

// ───────────────────────── sessões
modulo = 'sessoes';
{
  const pasta = path.join(T, 'sessoes'), legado = escreve(path.join(T, 'api_sessions.json'), JSON.stringify({ 'antiga-1': [{ role: 'user', content: `pergunta velha password=${TOKEN_FALSO}` }, { role: 'assistant', content: 'resposta velha' }], '../x': [] }));
  const F = { pasta, legado };
  const s = sessoes.salvar(pasta, { id: 'c1', titulo: 'Teste', mensagens: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'olá' }] });
  confere('salvar grava em pasta 0700 e arquivo 0600', s.ok && (SEM_MODO || ((fs.statSync(pasta).mode & 0o777) === 0o700 && (fs.statSync(path.join(pasta, 'c1.json')).mode & 0o777) === 0o600)));
  for (const id of ['../fora', 'a/b', '.oculto', '', 'x'.repeat(81)]) await recusa(`salvar recusa id "${id.slice(0, 12)}"`, 400, () => sessoes.salvar(pasta, { id, mensagens: [{ role: 'user', content: 'x' }] }));
  await recusa('salvar recusa papel inventado', 400, () => sessoes.salvar(pasta, { id: 'c2', mensagens: [{ role: 'system', content: 'x' }] }));
  await recusa('salvar recusa mensagem acima de 8.000 caracteres', 400, () => sessoes.salvar(pasta, { id: 'c2', mensagens: [{ role: 'user', content: 'x'.repeat(8001) }] }));
  const l = sessoes.listar(F);
  confere('listar: 1 do disco, 1 antiga (id inválido do arquivo antigo fica fora), título redigido', l.sessoes.length === 1 && l.antigas.length === 1 && !JSON.stringify(l).includes(TOKEN_FALSO));
  confere('ler do disco e do brain antigo', sessoes.ler(F, 'disco', 'c1').mensagens.length === 2 && sessoes.ler(F, 'brain-antigo', 'antiga-1').mensagens[1].content === 'resposta velha');
  await recusa('ler recusa travessia no id', 400, () => sessoes.ler(F, 'disco', '../api_sessions'));
  await recusa('ler recusa origem inventada', 400, () => sessoes.ler(F, 'outra', 'c1'));
  await recusa('ler "__proto__" no arquivo antigo', 400, () => sessoes.ler(F, 'brain-antigo', '__proto__'));
  await recusa('ler "constructor" no arquivo antigo (chave herdada não é sessão)', 404, () => sessoes.ler(F, 'brain-antigo', 'constructor'));
  const proj = path.join(T, 'projects'), id = '0a1b2c3d-0000-4000-8000-000000000001';
  escreve(path.join(proj, '-home-x', `${id}.jsonl`), ['{"cortada', JSON.stringify({ type: 'user', message: { content: 'p' } }),
    JSON.stringify({ type: 'assistant', timestamp: '2026-11-12T10:00:00Z', message: { content: [{ type: 'text', text: 't' }, { type: 'tool_use', name: 'Read', input: { file_path: '/x/a.md' } }, { type: 'tool_use', name: 'Bash', input: { command: `curl -H "Authorization: Bearer ${TOKEN_FALSO}" x`, description: 'Baixa o arquivo' } }] } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'sem ferramenta' }] } })].join('\n'));
  const p = sessoes.passos(proj, id);
  confere('fontes de cada resposta: ferramenta e alvo, sem segredo', p.total_passos === 2 && p.respostas[0].passos[0].alvo === '/x/a.md' && p.respostas[0].passos[1].alvo === 'Baixa o arquivo' && !JSON.stringify(p).includes(TOKEN_FALSO));
  await recusa('transcrição: id com travessia', 400, () => sessoes.passos(proj, '../../etc/passwd'));
  await recusa('transcrição inexistente', 404, () => sessoes.passos(proj, 'ffffffff-0000-4000-8000-000000000009'));
  const rt = sessoes.rastros(escreve(path.join(T, 'traces.json'), JSON.stringify([{ ts: 1790000000, question: 'q1', tools: ['a', { name: 'b' }], sources: [1, 2], success: true, task_type: 'chat' }])));
  confere('rastros antigos: pergunta, ferramentas, contagem de fontes', rt.total === 1 && rt.rastros[0].ferramentas.join() === 'a,b' && rt.rastros[0].fontes === 2 && rt.rastros[0].ts === 1790000000000);
}

// ───────────────────────── anexos
modulo = 'anexos';
{
  const pasta = path.join(T, 'anexos'), b64 = (x) => Buffer.from(x).toString('base64');
  const r = await anexos.receber(pasta, { nome: 'relatório (1).txt', base64: b64(`conteúdo senha=${TOKEN_FALSO}`) });
  confere('texto: guardado em 0600, texto extraído e redigido', r.ok && r.texto.includes('conteúdo') && !r.texto.includes(TOKEN_FALSO) && (SEM_MODO || ((fs.statSync(path.join(pasta, r.id)).mode & 0o777) === 0o600 && (fs.statSync(pasta).mode & 0o777) === 0o700)));
  confere('mesmo arquivo de novo não duplica', (await anexos.receber(pasta, { nome: 'relatório (1).txt', base64: b64(`conteúdo senha=${TOKEN_FALSO}`) })).id === r.id && fs.readdirSync(pasta).length === 1);
  for (const [nome, st, arq] of [['travessia no nome', 400, '../../.bashrc.txt'], ['barra no nome', 400, 'a/b.txt'], ['arquivo oculto (.env)', 400, '.env'], ['byte nulo no nome', 400, 'a\0.txt'], ['executável', 415, 'virus.exe'],
    ['sem extensão', 415, 'arquivo'], ['script', 415, 'roda.sh'], ['html', 415, 'pagina.html'], ['nome acima de 120 caracteres', 400, 'x'.repeat(121) + '.txt']])
    await recusa(`recusa: ${nome}`, st, () => anexos.receber(pasta, { nome: arq, base64: b64('x') }));
  await recusa('limite de tamanho', 413, () => anexos.receber(pasta, { nome: 'g.txt', base64: b64('x'.repeat(2000)) }, { maxBytes: 1000 }));
  await recusa('conteúdo que não é base64', 400, () => anexos.receber(pasta, { nome: 'g.txt', base64: '%%%%' }));
  await recusa('pdf de mentira (conteúdo não bate com a extensão)', 415, () => anexos.receber(pasta, { nome: 'falso.pdf', base64: b64('MZ executável') }));
  await recusa('txt com byte nulo (binário disfarçado)', 415, () => anexos.receber(pasta, { nome: 'falso.txt', base64: Buffer.from([65, 0, 66]).toString('base64') }));
  await recusa('pasta cheia', 507, () => anexos.receber(pasta, { nome: 'h.txt', base64: b64('xxxx') }, { cota: 10 }));
  await recusa('pedido sem conteúdo', 400, () => anexos.receber(pasta, { nome: 'h.txt' }));
  confere('teto padrão é 8 MiB', anexos.MAX_BYTES === 8 * 1024 * 1024);
  const { exec, chamadas } = execFalso(() => 'texto do pdf');
  const p = await anexos.receber(pasta, { nome: 'doc.pdf', base64: b64('%PDF-1.7 corpo') }, { exec });
  confere('pdf: extração por pdftotext com caminho absoluto como argumento', p.texto === 'texto do pdf' && chamadas[0][0] === 'pdftotext' && path.isAbsolute(chamadas[0].at(-2)) && chamadas[0].at(-2).startsWith(pasta));
  const i = await anexos.receber(pasta, { nome: 'foto.png', base64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString('base64') });
  confere('imagem: guardada, com aviso explícito de que não é lida', i.ok && i.texto === null && /não leio/.test(i.aviso));
  confere('listar', anexos.listar(pasta).anexos.length === 3 && anexos.listar(pasta).anexos.every((a) => !a.nome.includes('/')));
}

// ───────────────────────── memória
modulo = 'memoria';
{
  const hub = path.join(T, 'hub');
  escreve(path.join(hub, 'project_alfa.md'), '---\ndate: 2026-11-10\ntags: [project]\ndescription: "Projeto alfa"\n---\nMargem de contribuição do projeto alfa. [[feedback_beta]] [[skill_gamma]]\n');
  escreve(path.join(hub, 'feedback_beta.md'), `---\ndate: 2026-11-12\ntags: [feedback]\n---\nAprendizado beta sobre conciliação. token=${TOKEN_FALSO}\n`);
  escreve(path.join(hub, 'solta.md'), 'sem frontmatter, fala de zebra\n');
  escreve(path.join(hub, 'skills/skill_gamma.md'), '---\ndate: 2026-07-22\ntags: [skill]\n---\n# skill: gamma\nAuditoria de planilha zebra. [[skill_delta]]\n');
  escreve(path.join(hub, 'skills/skill_delta.md'), '---\ntags: [skill]\n---\n# skill: delta\nGrafo de dependências.\n');
  const antes = fs.readdirSync(hub, { recursive: true }).sort().join();
  const rec = memoria.recentes(hub, {});
  confere('recentes: por data, só raiz, sem segredo', rec.notas[0].id === 'feedback_beta' && rec.notas.length === 3 && rec.por_tipo.project === 1 && !JSON.stringify(rec).includes(TOKEN_FALSO));
  confere('projetos: filtro por tipo', memoria.recentes(hub, { tipo: 'project' }).notas.map((n) => n.id).join() === 'project_alfa');
  await recusa('tipo inválido', 400, () => memoria.recentes(hub, { tipo: '../x' }));
  const r = memoria.recall(hub, 'auditoria zebra');
  confere('recall acha nota de skill (a busca da ponte, que lê só a raiz, não acha)', r.resultados[0].id === 'skill_gamma' && r.resultados[0].origem === 'skills' && r.modo === 'bm25-local' && r.verificado === false);
  confere('recall sem skills volta só a raiz', memoria.recall(hub, 'zebra', { skills: false }).resultados.every((x) => x.origem === 'raiz'));
  confere('recall ignora acento e redige segredo', memoria.recall(hub, 'conciliacao').resultados[0]?.id === 'feedback_beta' && !JSON.stringify(memoria.recall(hub, 'conciliacao')).includes(TOKEN_FALSO));
  confere('consulta vazia ou só de palavra vazia devolve nada', memoria.recall(hub, 'de a o').resultados.length === 0);
  await recusa('consulta acima de 200 caracteres', 400, () => memoria.recall(hub, 'x'.repeat(201)));
  const g = memoria.grafoSkills(hub);
  confere('grafo com skills: nós de skill e a ligação raiz → skill', g.total_skills === 2 && g.nos.some((n) => n.origem === 'skills') && g.arestas.some(([a, b]) => a === 'project_alfa' && b === 'skill_gamma') && g.arestas.length === 2);
  confere('nota de skill inteira', memoria.nota(hub, 'skill_gamma', 'skills').links.join() === 'skill_delta');
  await recusa('nota: travessia no id', 400, () => memoria.nota(hub, '../../etc/passwd'));
  await recusa('nota: origem inventada', 400, () => memoria.nota(hub, 'solta', '../'));
  await recusa('nota de skill pedida como raiz', 404, () => memoria.nota(hub, 'skill_gamma', 'raiz'));
  escreve(path.join(hub, 'x.sync-conflict-20261112.md'), 'c'); // cache de 60 s: a contagem de conflitos lê o disco direto
  const { exec, chamadas } = execFalso((_c, a) => (a.includes('log') ? '2026-11-12T10:00:00-03:00\n' : ' M a.md\n?? b.md\n'));
  const s = await memoria.saude(hub, { exec, logBackup: escreve(path.join(T, 'backup.log'), `ok 1\npush ok password=${TOKEN_FALSO}\n`) });
  confere('saúde: conflitos, git e backup, sem segredo', s.conflitos === 1 && s.git.arquivos_sem_commit === 2 && s.git.ultimo_commit > 0 && s.backup.ultima_linha.startsWith('push ok') && !JSON.stringify(s).includes(TOKEN_FALSO));
  confere('git chamado sem trava e sem escrita', chamadas.every((c) => c[1] === '--no-optional-locks') && !chamadas.flat().some((x) => /^(fetch|pull|push|commit|add|gc)$/.test(x)));
  fs.rmSync(path.join(hub, 'x.sync-conflict-20261112.md'));
  confere('nada foi gravado no hub', fs.readdirSync(hub, { recursive: true }).sort().join() === antes);
}

// ───────────────────────── repositórios
modulo = 'repos';
{
  const r1 = path.join(T, 'r1'); fs.mkdirSync(path.join(r1, '.git'), { recursive: true });
  const { exec, chamadas } = execFalso((_c, a) => {
    if (a.includes('rev-parse')) return 'main\n';
    if (a.includes('status')) return ' M x\n';
    if (a.includes('rev-list')) return '2\t1\n';
    return ['a1\x1fFabio H\x1f2026-11-12T10:00:00-03:00\x1fajuste | com barra', `b2\x1fTerceiro Qualquer\x1f2026-11-11T10:00:00-03:00\x1fmexe token=${TOKEN_FALSO}`, 'c3\x1fkoema-bot\x1f2026-11-10T10:00:00-03:00\x1fauto'].join('\n');
  });
  const r = await repos.repositorios([{ nome: 'um', caminho: r1 }, { nome: 'sem-git', caminho: T }], { exec });
  confere('commits, ramo, à frente/atrás e alerta de autor terceiro', r.repos[0].commits.length === 3 && r.repos[0].ramo === 'main' && r.repos[0].atras === 2 && r.repos[0].a_frente === 1 && r.alerta === 1 && r.repos[0].commits[1].terceiro);
  confere('assunto com barra não quebra a leitura; segredo redigido', r.repos[0].commits[0].assunto === 'ajuste | com barra' && !JSON.stringify(r).includes(TOKEN_FALSO));
  confere('pasta sem .git aparece como inexistente, sem rodar git', r.repos[1].existe === false && chamadas.every((c) => c.includes(r1)));
  confere('nenhum fetch/pull/push; sempre --no-optional-locks', chamadas.every((c) => c[1] === '--no-optional-locks') && !chamadas.flat().some((x) => /^(fetch|pull|push)$/.test(x)));
  const p = repos.proveniencia(escreve(path.join(T, 'UPSTREAM.md'), `# origem\nsecret=${TOKEN_FALSO}\n`));
  confere('proveniência: texto do arquivo, redigido; ausente vira null', p.texto.startsWith('# origem') && !p.texto.includes(TOKEN_FALSO) && repos.proveniencia(path.join(T, 'nao.md')).texto === null);
}

// ───────────────────────── MCP e configuração
modulo = 'mcp';
{
  const claudeJson = escreve(path.join(T, 'claude.json'), JSON.stringify({ mcpServers: { local: { type: 'stdio', command: '/opt/x/bin/servidor', args: ['--token', TOKEN_FALSO], env: { API_KEY: TOKEN_FALSO } },
    remoto: { type: 'http', url: `https://mcp.exemplo.dev/sse?key=${TOKEN_FALSO}`, headers: { Authorization: `Bearer ${TOKEN_FALSO}` } }, 'nome inválido!': { command: 'x' } }, outra: TOKEN_FALSO }));
  const codexToml = escreve(path.join(T, 'config.toml'), `model = "x"\n[mcp_servers.alfa]\ncommand = "/usr/bin/node"\nargs = ["${TOKEN_FALSO}"]\n[mcp_servers.alfa.env]\ncommand = "nao-e-comando"\nCHAVE = "${TOKEN_FALSO}"\n[mcp_servers.beta]\nurl = "https://b.exemplo.dev/x?t=${TOKEN_FALSO}"\n[outra]\ncommand = "y"\n`);
  const opencodeJson = escreve(path.join(T, 'opencode.json'), JSON.stringify({ mcp: { oc: { type: 'local', command: ['npx', '-y', TOKEN_FALSO], enabled: false } } }));
  const m = config.mcp({ claudeJson, codexToml, opencodeJson });
  confere('5 servidores das 3 fontes, com nome de programa ou host', m.servidores.length === 5 && m.por_origem.claude === 2 && m.por_origem.codex === 2 && m.por_origem.opencode === 1);
  confere('nunca env, args, headers ou URL inteira', !JSON.stringify(m).includes(TOKEN_FALSO) && m.servidores.find((s) => s.nome === 'remoto').host === 'mcp.exemplo.dev' && m.servidores.find((s) => s.nome === 'local').programa === 'servidor');
  confere('toml: subtabela .env não contamina; url vira host', m.servidores.find((s) => s.nome === 'alfa').programa === 'node' && m.servidores.find((s) => s.nome === 'beta').host === 'b.exemplo.dev' && m.servidores.find((s) => s.nome === 'oc').desligado === true);
  confere('config ausente não quebra', config.mcp({ claudeJson: path.join(T, 'nao.json') }).servidores.length === 0);
  const man = config.manifesto(escreve(path.join(T, 'sessoes.tsv'), `# c\nag1\t/p/1\tclaude --x "prompt com segredo ${TOKEN_FALSO}"\nag2\t/p/2\n`));
  confere('manifesto: nome, pasta e programa, sem o prompt', man.agentes.length === 2 && man.agentes[0].programa === 'claude --x' && !JSON.stringify(man).includes(TOKEN_FALSO));
  fs.mkdirSync(path.join(T, 'mods/guarda-saida'), { recursive: true }); escreve(path.join(T, 'mods/arquivo.txt'), 'x');
  confere('mods instalados: só pastas', config.mods(path.join(T, 'mods')).mods.join() === 'guarda-saida');
  confere('sobre: versão do pacote', config.sobre(escreve(path.join(T, 'package.json'), '{"name":"k","version":"1.2.3"}')).versao === '1.2.3');
}

// ───────────────────────── skills
modulo = 'skills';
{
  const tsv = escreve(path.join(T, 'INDEX.tsv'), '#TYPE\tNAME\tSCOPE\tCATEGORY\tDESC\tPATH\nskill\talfa\tarsenal\tfin\tConciliação bancária\t/home/u/s/alfa/SKILL.md\nskill\tbeta\tarsenal\t\tGrafo\t/home/u/s/beta/SKILL.md\nagent\tgama\t\t\tAgente de conciliação\t/home/u/a/gama.md\n\n');
  const c = skills.catalogo(tsv, { q: 'concilia', casa: '/home/u' });
  confere('catálogo: totais por tipo, busca e caminho com ~', c.total === 3 && c.por_tipo.skill === 2 && c.achados === 2 && c.itens[0].caminho === '~/s/alfa/SKILL.md');
  confere('filtro por tipo e paginação', skills.catalogo(tsv, { tipo: 'skill', limite: 1, desde: 1 }).itens[0].nome === 'beta' && skills.catalogo(tsv, { limite: '9999' }).itens.length === 3);
  await recusa('tipo inválido', 400, () => skills.catalogo(tsv, { tipo: 'skill; x' }));
  await recusa('busca acima de 100 caracteres', 400, () => skills.catalogo(tsv, { q: 'x'.repeat(101) }));
  { const v = skills.catalogo(path.join(T, 'nao.tsv')); confere('índice ausente: mesma forma, vazia, com o motivo', Array.isArray(v.itens) && !v.itens.length && v.total === 0 && JSON.stringify(v.por_tipo) === '{}' && typeof v.sem_indice === 'string'); }
  const j = escreve(path.join(T, 'codep.json'), JSON.stringify({ alfa: { category: 'fin', declared: ['beta'], curated: [], thematic: ['gama', 7], branch: ['II'] } }));
  const d = skills.codeps(j, 'alfa');
  confere('co-dependências por classe', d.encontrada && d.declaradas.join() === 'beta' && d.tematicas.join() === 'gama');
  confere('skill inexistente e "__proto__" não achadas', !skills.codeps(j, 'zeta').encontrada && !skills.codeps(j, '__proto__').encontrada);
  await recusa('nome com travessia', 400, () => skills.codeps(j, '../x'));
}

// ───────────────────────── motor (servidor de mentira em porta livre)
modulo = 'motor';
{
  const pedidos = [];
  const srv = http.createServer((req, res) => {
    pedidos.push(`${req.method} ${req.url}`);
    const porta = srv.address().port, j = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/v1/models') return j({ data: [{ id: 'm1', name: 'Modelo 1', status: { value: 'loaded' } }, { id: 'm2', status: { value: 'unloaded' } }] });
    if (req.url === '/running') return j({ running: [{ model: 'm1', state: 'ready', proxy: `http://127.0.0.1:${porta}`, cmd: '/caminho/secreto --api-key x' }, { model: 'm9', state: 'ready', proxy: 'http://evil.example:80' }] });
    if (req.url === '/metrics') { res.writeHead(200); return res.end('llamacpp:tokens_predicted_total 1500\nllamacpp:prompt_tokens_total 9000\nllamacpp:tokens_predicted_seconds_total 30\n'); }
    if (req.url === '/v1/chat/completions' && req.method === 'POST') return j({ choices: [{ message: { content: 'ok' } }], usage: { completion_tokens: 1 } });
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const llm = `http://127.0.0.1:${srv.address().port}`;
  const m = await motor.modelos(llm);
  confere('modelos: lista e qual está carregado, sem a linha de comando', m.modelos.length === 2 && m.modelos[0].carregado && !m.modelos[1].carregado && !JSON.stringify(m).includes('secreto'));
  const c = await motor.consumoLocal(llm);
  confere('consumo local: tokens do /metrics; proxy fora do loopback não é consultado', c.modelos[0].tokens_gerados === 1500 && c.modelos[0].tokens_lidos === 9000 && c.modelos[1].tokens_gerados === null);
  confere('só GET nas leituras', pedidos.every((p) => p.startsWith('GET ')));
  const v = await motor.verificar(llm);
  confere('verificar (sem rota): um POST curto ao modelo já carregado', v.ok && v.modelo === 'm1' && pedidos.filter((p) => p.startsWith('POST')).length === 1);
  await new Promise((ok) => srv.close(ok));
  confere('motor fora do ar vira null, não lista vazia', (await motor.modelos(llm)).modelos === null && (await motor.consumoLocal(llm)).modelos === null);
  const proj = path.join(T, 'uso'), agora = Date.parse('2026-11-12T12:00:00Z'), u = (id, modelo, e, s, ts = '2026-11-12T10:00:00Z') => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, model: modelo, usage: { input_tokens: e, output_tokens: s, cache_read_input_tokens: 5 } } });
  escreve(path.join(proj, 'p1/a.jsonl'), [u('r1', 'modelo-a', 100, 10), u('r1', 'modelo-a', 100, 10), u('r2', 'modelo-b', 7, 3), u('r3', 'modelo-a', 1, 1, '2026-10-01T10:00:00Z'), '{"type":"user","message":{"usage":{}}}', 'lixo "usage"'].join('\n'));
  escreve(path.join(proj, 'p1/sessao/subagents/agent-x.jsonl'), u('r9', 'modelo-b', 1, 1));
  const t = await motor.usoTranscricoes(proj, { dias: 7, agora });
  confere('uso das transcrições: resposta repetida conta uma vez; fora do período não entra; subagente entra', t.por_modelo['modelo-a'].respostas === 1 && t.por_modelo['modelo-a'].entrada === 100 && t.por_modelo['modelo-b'].saida === 4 && t.por_modelo['modelo-b'].respostas === 2 && t.por_dia['2026-11-12'] === 122);
  confere('custo não é inventado: fica null com a razão', t.custo === null && /não calculado/.test(t.custo_nota));
  const serie = motor.criarSerie({ meminfo: escreve(path.join(T, 'meminfo'), 'MemTotal:       1000 kB\nMemAvailable:    250 kB\n'), minIntervaloMs: 0, max: 3 });
  for (let i = 0; i < 5; i++) serie();
  confere('série: anel com teto, % de RAM usada', serie().pontos.length === 3 && serie().pontos[0].ram_usada_pct === 75);
}

// ───────────────────────── perfil
modulo = 'perfil';
{
  const agora = Date.parse('2026-11-12T15:00:00Z'), e = (ts, acao, ok = true) => JSON.stringify({ ts, acao, ok, surface: 'cli' });
  const arq = escreve(path.join(T, 'eventos.jsonl'), [e('2026-11-12T12:00:00Z', 'a'), e('2026-11-11T12:00:00Z', 'a'), e('2026-11-10T12:00:00Z', 'b', false), e('2026-11-08T12:00:00Z', 'a'), e('2026-11-12T12:01:00Z', 'cli:decisao:listar'), 'lixo'].join('\n'));
  const p = perfil(arq, { agora });
  confere('52 semanas, sequência atual e maior, top de ações, sonda fora', p.dias.length === 364 && p.total === 4 && p.falhas === 1 && p.sequencia_atual === 3 && p.maior_sequencia === 3 && p.top_acoes[0].nome === 'a' && p.top_acoes[0].vezes === 3 && p.dias_ativos === 4);
  confere('arquivo ausente vira null', perfil(path.join(T, 'nao.jsonl')).dias === null);
}

// ───────────────────────── rotas
modulo = 'rotas';
{
  const rot = registrar(criarRoteador(), { casa: path.join(T, 'casa'), raizes: { jaula: path.join(T, 'jaula') }, anexos: path.join(T, 'anexos_rota'), soLeitura: true, exec: execFalso(() => null).exec });
  const chaves = [...rot.rotas.keys()];
  confere(`${chaves.length} rotas, todas em /api/k/, uma única de escrita (POST /api/k/anexo)`, chaves.every((k) => /^(GET|POST) \/api\/k\//.test(k)) && chaves.filter((k) => k.startsWith('POST')).join() === 'POST /api/k/anexo', `-> ${chaves.length}`);
  const comToken = chaves.filter((k) => rot.rotas.get(k).token);
  confere('rotas que devolvem conteúdo do disco exigem token', ['GET /api/k/logs', 'GET /api/k/arquivo', 'GET /api/k/arquivos', 'GET /api/k/arquivos/busca', 'GET /api/k/sessao', 'GET /api/k/sessoes', 'GET /api/k/transcricao', 'GET /api/k/rastros', 'GET /api/k/anexos', 'POST /api/k/anexo'].every((k) => comToken.includes(k)));
  const q = (o) => new URLSearchParams(o);
  confere('sem token: 403', (await rot.atende('GET', '/api/k/arquivo', { q: q({ raiz: 'jaula', caminho: 'a.txt' }) })).status === 403);
  confere('com token: lê dentro da raiz', (await rot.atende('GET', '/api/k/arquivo', { q: q({ raiz: 'jaula', caminho: 'a.txt' }), tokenOk: true })).status === 200);
  confere('travessia pela rota: 403', (await rot.atende('GET', '/api/k/arquivo', { q: q({ raiz: 'jaula', caminho: '../fora/segredo.txt' }), tokenOk: true })).status === 403);
  confere('.env pela rota: 403', (await rot.atende('GET', '/api/k/arquivo', { q: q({ raiz: 'jaula', caminho: '.env' }), tokenOk: true })).status === 403);
  confere('log de serviço fora da lista pela rota: 400', (await rot.atende('GET', '/api/k/logs', { q: q({ servico: 'sshd.service' }), tokenOk: true })).status === 400);
  const up = await rot.atende('POST', '/api/k/anexo', { corpo: { nome: 'a.txt', base64: 'eA==' }, tokenOk: true });
  confere('modo só leitura recusa o anexo e nada é gravado', up.status === 403 && !fs.existsSync(path.join(T, 'anexos_rota')));
  confere('rota desconhecida: 404; método errado: 404', (await rot.atende('GET', '/api/k/nada')).status === 404 && (await rot.atende('POST', '/api/k/servicos', { tokenOk: true })).status === 404);
  confere('fonte ausente não derruba rota de leitura', (await rot.atende('GET', '/api/k/servicos')).dado.unidades === null && (await rot.atende('GET', '/api/k/skills')).dado.sem_indice && (await rot.atende('GET', '/api/k/mcp')).dado.servidores.length === 0);
  const rw = registrar(criarRoteador(), { casa: path.join(T, 'casa'), anexos: path.join(T, 'anexos_rota') });
  const ok = await rw.atende('POST', '/api/k/anexo', { corpo: { nome: 'a.txt', base64: 'eA==' }, tokenOk: true });
  confere('com escrita ligada e token, o anexo entra; sem token, 403', ok.status === 200 && ok.dado.texto === 'x' && (await rw.atende('POST', '/api/k/anexo', { corpo: { nome: 'a.txt', base64: 'eA==' } })).status === 403);
  confere('redação padrão é a mesma régua da ponte', limpa(`api_key=${TOKEN_FALSO}`) === 'api_key=•••');
}

// ───────────────────────── chamadas reais, só leitura. Relata CONTAGEM, nunca conteúdo.
if (REAL) {
  modulo = 'real';
  const P = padroes(), n = (x) => (Array.isArray(x) ? x.length : x == null ? 'sem resposta' : x);
  const rot = registrar(criarRoteador(), { soLeitura: true });
  const pega = async (rota, o = {}) => (await rot.atende('GET', rota, { q: new URLSearchParams(o), tokenOk: true }));
  const sv = (await pega('/api/k/servicos')).dado;
  confere('serviços koema* do systemd', Array.isArray(sv.unidades) && sv.unidades.length > 0, `-> ${n(sv.unidades)} unidades; ativas ${sv.resumo?.ativas}, falhas ${sv.resumo?.falhas}, paradas ${sv.resumo?.paradas}`);
  const tm = (await pega('/api/k/timers')).dado;
  confere('timers', Array.isArray(tm.timers), `-> ${n(tm.timers)} timers, ${tm.timers?.filter((t) => t.da_koema).length} da Koema`);
  const alvo = sv.unidades?.find((u) => u.estado === 'active' && u.tipo === 'service')?.nome;
  const lg = alvo ? await pega('/api/k/logs', { servico: alvo, linhas: 20 }) : { status: 0, dado: {} };
  confere('cauda de log de 1 serviço ativo (20 linhas pedidas)', lg.status === 200 && Array.isArray(lg.dado.linhas) && lg.dado.linhas.length <= 20, `-> ${n(lg.dado.linhas)} linhas`);
  confere('log de unidade que não é koema*: 400', (await pega('/api/k/logs', { servico: 'dbus.service' })).status === 400);
  const sd = (await pega('/api/k/sondas')).dado.sondas;
  confere('sondas de dependência', sd.length > 0, `-> ${sd.filter((s) => s.existe).length} de ${sd.length} presentes`);
  const rz = (await pega('/api/k/arquivos/raizes')).dado.raizes;
  const ar = await pega('/api/k/arquivos', { raiz: 'work' });
  confere('arquivos: raízes e listagem de ~/work', ar.status === 200, `-> ${rz.filter((r) => r.existe).length} de ${rz.length} raízes existem; ${ar.dado.total} entradas em work`);
  confere('arquivos: ~/.ssh e ~/.koema fora de qualquer raiz', (await pega('/api/k/arquivos', { raiz: 'work', caminho: '../.ssh' })).status === 403 && (await pega('/api/k/arquivo', { raiz: 'work', caminho: '../.koema/koema.py' })).status === 403);
  const ss = (await pega('/api/k/sessoes')).dado;
  confere('sessões da Conversa', Array.isArray(ss.sessoes), `-> ${n(ss.sessoes)} no disco, ${n(ss.antigas)} antigas do brain`);
  const rs = (await pega('/api/k/rastros')).dado;
  confere('rastros antigos do brain', rs.rastros === null || Array.isArray(rs.rastros), `-> ${rs.total ?? 'arquivo ausente'}`);
  const md = (await pega('/api/k/modelos')).dado;
  confere('modelos do llama-swap (GET :8091)', md.modelos === null || Array.isArray(md.modelos), `-> ${n(md.modelos)} modelos, ${n(md.carregados)} carregados`);
  const hub0 = fs.statSync(P.hub).mtimeMs;
  const mr = (await pega('/api/k/memoria/recentes', { limite: 50 })).dado;
  confere('memórias recentes', mr.notas.length > 0, `-> ${mr.total} notas na raiz, ${Object.keys(mr.por_tipo).length} tipos`);
  const pj = (await pega('/api/k/memoria/recentes', { tipo: 'project', limite: 200 })).dado;
  confere('projetos (tipo project)', pj.total >= 0, `-> ${pj.total}`);
  const rc = (await pega('/api/k/memoria/recall', { q: 'grafo de skills co-dependentes' })).dado;
  confere('recall local sobre raiz + skills', rc.resultados.length > 0, `-> ${rc.resultados.length} resultados em ${rc.total_notas} notas; ${rc.resultados.filter((r) => r.origem === 'skills').length} de skills`);
  const gs = (await pega('/api/k/grafo/skills')).dado;
  confere('grafo com skills', gs.total_skills > 0, `-> ${gs.total_skills} skills, ${gs.total_ligacoes} ligações, ${gs.nos.length} nós e ${gs.arestas.length} arestas na tela`);
  const sa = (await pega('/api/k/memoria/saude')).dado;
  confere('saúde do hub', sa.notas_raiz > 0, `-> raiz ${sa.notas_raiz}, skills ${sa.notas_skills}, conflitos ${sa.conflitos}, sem commit ${sa.git?.arquivos_sem_commit ?? 'sem git'}`);
  confere('a pasta do hub não foi alterada pela leitura', fs.statSync(P.hub).mtimeMs === hub0);
  const rp = (await pega('/api/k/repos')).dado;
  confere('repositórios', rp.repos.length === 3, `-> ${rp.repos.filter((r) => r.existe).length} de 3 existem; ${rp.repos.reduce((t, r) => t + (r.commits?.length || 0), 0)} commits lidos; ${rp.alerta} de autor terceiro`);
  const pv = (await pega('/api/k/proveniencia')).dado;
  confere('proveniência', true, `-> ${pv.texto === null ? 'arquivo ausente' : pv.texto.length + ' caracteres'}`);
  const mc = (await pega('/api/k/mcp')).dado;
  confere('MCP configurados', mc.servidores.length > 0 && !JSON.stringify(mc).match(/"(env|args|headers|url)"/), `-> ${mc.servidores.length} servidores: ${JSON.stringify(mc.por_origem)}`);
  const mf = (await pega('/api/k/agentes/manifesto')).dado, mo = (await pega('/api/k/mods')).dado, sb = (await pega('/api/k/sobre')).dado;
  confere('manifesto, mods e sobre', true, `-> ${n(mf.agentes)} agentes no manifesto, ${n(mo.mods)} mods, versão ${sb.versao}`);
  const sk = (await pega('/api/k/skills', { tipo: 'skill', limite: 5 })).dado;
  confere('catálogo de skills', sk.total > 0, `-> ${sk.total} linhas no índice: ${JSON.stringify(sk.por_tipo)}`);
  const cd = sk.itens?.[0] ? (await pega('/api/k/skills/codeps', { nome: sk.itens[0].nome })).dado : {};
  confere('co-dependências da 1ª skill', cd.encontrada !== undefined, `-> encontrada: ${cd.encontrada}`);
  const us = await motor.usoTranscricoes(P.projetos, { dias: 1 });
  confere('uso nas transcrições do Claude Code (último dia)', us.custo === null, `-> ${us.arquivos_lidos} arquivos, ${Object.keys(us.por_modelo).length} modelos, ${Object.values(us.por_modelo).reduce((t, m) => t + m.respostas, 0)} respostas`);
  const pf = (await pega('/api/k/perfil')).dado, se = (await pega('/api/k/serie')).dado;
  confere('perfil e série', pf.dias === null || pf.dias.length === 364, `-> ${pf.total ?? 0} eventos, ${pf.dias_ativos ?? 0} dias ativos, sequência ${pf.sequencia_atual ?? 0}; série com ${se.pontos.length} ponto`);
  console.log('     [real] não chamado de propósito: /api/k/consumo parte local (GET no /metrics do llama-server), POST /api/k/anexo, verificar()');
}

fs.rmSync(T, { recursive: true, force: true });
console.log('\nPor módulo:', Object.entries(porModulo).map(([m, c]) => `${m} ${c.ok}/${c.ok + c.falha}`).join(' · '));
console.log('FALHAS:', falhas.length ? falhas : 'nenhuma');
process.exit(falhas.length ? 1 : 0);
