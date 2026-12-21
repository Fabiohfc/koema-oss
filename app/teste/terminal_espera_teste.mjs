import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leiturasDeTerminal } from '../servidor/onda2/terminais_app.mjs';

test('espera por mudança da tela ou até o prazo, e valida o limite', async () => {
  let tela = 'inicial';
  const ler = leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', tela: [tela], visto: tela }) }).terminal_ler.roda;
  setTimeout(() => { tela = 'resultado'; }, 40);
  assert.equal((await ler({ terminal: 'kapp-a', esperar_ms: 1000 })).tela, 'resultado');
  const inicio = Date.now();
  assert.equal((await ler({ terminal: 'kapp-a', esperar_ms: 60 })).tela, 'resultado');
  assert.ok(Date.now() - inicio >= 45);
  await assert.rejects(() => ler({ terminal: 'kapp-a', esperar_ms: 30001 }), /esperar_ms/);
});

test('shell parado: comando digitado sem Enter vira aviso e a leitura não espera à toa', async () => {
  const tela = ['saida', 'fabiohfc@pc:~$ ls -la ~/coop-anything'];
  const ler = leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'bash', tela, visto: tela.join('\n') }) }).terminal_ler.roda;
  const inicio = Date.now(), r = await ler({ terminal: 'kapp-a', esperar_ms: 5000 });
  assert.ok(Date.now() - inicio < 1000);
  assert.equal(r.situacao, 'comando_digitado_sem_rodar');
  assert.match(r.aviso, /Enter/);
  tela[1] = 'fabiohfc@pc:~$ ';
  const pronto = await ler({ terminal: 'kapp-a', esperar_ms: 5000 });
  assert.equal(pronto.situacao, 'pronto_no_prompt');
  assert.equal(pronto.aviso, undefined);
  assert.match(pronto.anotar, /tarefas\.achado/, 'comando terminado lembra de anotar (missão 02/12: mesmo ls 4 vezes)');
  assert.equal(r.anotar, undefined, 'comando ainda digitado não pede anotação');
});

test('tela longa: a leitura cabe no teto de saída e mantém o FIM da tela, onde está o último comando (missão s_668d seq 1507)', async () => {
  const tela = [...Array.from({ length: 200 }, (_, i) => `README linha ${i} ${'x'.repeat(50)}`), 'fabiohfc@pc:~$ ls ~/m/release', 'launch.ps1  README-PLAYERS.md  setup-copy.ps1', 'fabiohfc@pc:~$ '];
  const r = await leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'bash', tela, visto: tela.join('\n') }) }).terminal_ler.roda({ terminal: 'kapp-a' });
  assert.ok(JSON.stringify(r).length <= 3500, `cabe no corte de 3500 do harness (${JSON.stringify(r).length})`);
  assert.match(r.tela, /setup-copy\.ps1/, 'a saída do último comando sobrevive');
  assert.match(r.tela, /^…/, 'o corte do início fica marcado');
});

test('comando rodando com a tela parada por muito tempo vira sem_mudar com saída (missão s_668d seq 2555: pergunta do dnf engolida por | head)', async () => {
  let agora = 1_000_000;
  const tela = ['fabiohfc@pc:~$ dnf info mingw64-gcc 2>&1 | head -15', 'Importing OpenPGP key 0x6C4660E4:'];
  const ler = leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'dnf', tela, visto: tela.join('\n') }) }, { agora: () => agora }).terminal_ler.roda;
  const r1 = await ler({ terminal: 'kapp-a' });
  assert.equal(r1.situacao, 'rodando');
  agora += 30_000;
  assert.equal((await ler({ terminal: 'kapp-a' })).situacao, 'rodando', '30 s parado ainda pode ser tarefa longa');
  agora += 30_000;
  const r3 = await ler({ terminal: 'kapp-a' });
  assert.equal(r3.situacao, 'sem_mudar');
  assert.match(r3.aviso, /C-c/);
  assert.match(r3.aviso, /\| head/);
  tela.push('mais saída');
  agora += 1_000;
  assert.equal((await ler({ terminal: 'kapp-a' })).situacao, 'rodando', 'tela mudou: volta a rodando');
});

test('sudo pedindo senha vira pede_senha: o app não digita senha, manda perguntar ao dono ou instalar sem sudo (missão s_668d, noite 03/12)', async () => {
  const tela = ['fabiohfc@pc:~$ sudo dnf install -y mingw64-gcc', '[sudo] password for fabiohfc: '];
  const r = await leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'sudo', tela, visto: tela.join('\n') }) }).terminal_ler.roda({ terminal: 'kapp-a', esperar_ms: 5000 });
  assert.equal(r.situacao, 'pede_senha');
  assert.match(r.aviso, /C-c/);
  assert.match(r.aviso, /perguntar/);
  assert.match(r.aviso, /~\/\.local/);
});

test('terminal informa o sistema e o gerenciador de pacotes (missão s_668d seq 2478: apt-cache num Fedora)', async () => {
  const sistema = { nome: 'Fedora Linux 45', pacotes: 'dnf' };
  const L = leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'bash', tela: ['fabiohfc@pc:~$ '], visto: 'x' }), listar: async () => [] }, { sistema: () => sistema });
  assert.deepEqual((await L.terminal_ler.roda({ terminal: 'kapp-a' })).sistema, sistema);
  assert.deepEqual((await L.terminal_listar.roda()).sistema, sistema);
});

test('sistema diz como conferir pacote instalado sem rede nem pergunta (missão s_668d seq 2715: dnf info pediu chave de cada repositório)', async () => {
  const io = { readFileSync: () => 'PRETTY_NAME="Fedora Linux 45"\n', statSync: (c) => { if (c === '/usr/bin/dnf') return { isFile: () => true }; throw new Error('não'); } };
  const { sistemaDaMaquina } = await import('../servidor/onda2/terminais_app.mjs');
  assert.deepEqual(sistemaDaMaquina({ io, plataforma: 'linux', caminho: '/usr/bin' }), { nome: 'Fedora Linux 45', pacotes: 'dnf', conferir_instalado: 'rpm -q <pacote>' });
});

test('chamada sem o argumento terminal diz o que falta e lista os terminais (missão s_668d seq 2719: "não existe" confundiu o modelo)', async () => {
  const { criarTerminaisDoApp } = await import('../servidor/onda2/terminais_app.mjs');
  const T = criarTerminaisDoApp({ tmux: async (a) => (a[0] === 'list-sessions' ? 'kapp-0b18cc8c\tshell\tbash\t/home/x\n' : '') });
  await assert.rejects(() => T.ver(undefined), (e) => /falta o argumento terminal/.test(e.message) && /kapp-0b18cc8c/.test(e.message));
  await assert.rejects(() => T.ver('kapp-zzzz9999'), /não existe/);
});

test('texto de várias linhas é recusado com um caminho que funciona fora da pasta de trabalho (missão s_668d seq 2926: heredoc de src/compat.h; gravar_arquivo não grava .h nem fora da pasta)', async () => {
  const { criarTerminaisDoApp } = await import('../servidor/onda2/terminais_app.mjs');
  const T = criarTerminaisDoApp({ tmux: async () => '' });
  assert.throws(() => T.validar("cat > src/compat.h <<'EOF'\n#pragma once\nEOF", ['Enter']), (e) => {
    assert.match(e.message, /printf '[^']*\\n/, 'mostra a forma de uma linha só com \\n');
    assert.match(e.message, />>/, 'mostra como acrescentar em várias chamadas');
    assert.doesNotMatch(e.message, /grave o script num arquivo com gravar_arquivo/, 'gravar_arquivo não serve para .h/.sh nem fora da pasta de trabalho');
    return true;
  });
});

test('saída longa do último comando: a leitura mantém o COMEÇO dela (primeiro erro do compilador) e o prompt final (missão s_668d turnos 56-58: o g++ | head -60 perdia o primeiro erro e o modelo regravava o compat.h em laço)', async () => {
  const tela = ['README velho '.repeat(10), 'fabiohfc@192:~/shadow-of-war-coop$ x86_64-w64-mingw32-g++ -include src/compat.h src/sowguard.cpp 2>&1 | head -60',
    'src/sowguard.cpp:570:3: error: PRIMEIRO ERRO: expected catch', ...Array.from({ length: 120 }, (_, i) => `src/sowguard.cpp:${700 + i}:38: error: a function-definition is not allowed here before '{' token`),
    "src/sowguard.cpp:1245:2: error: expected '}' at end of input", 'fabiohfc@192:~/shadow-of-war-coop$ '];
  const r = await leiturasDeTerminal({ ler: async () => ({ nome: 'kapp-a', comando: 'bash', tela, visto: tela.join('\n') }) }).terminal_ler.roda({ terminal: 'kapp-a' });
  assert.ok(JSON.stringify(r).length <= 3500, `cabe no corte de 3500 do harness (${JSON.stringify(r).length})`);
  assert.match(r.tela, /x86_64-w64-mingw32-g\+\+/, 'o comando aparece');
  assert.match(r.tela, /PRIMEIRO ERRO/, 'o começo da saída sobrevive');
  assert.match(r.tela, /expected '}' at end of input\nfabiohfc@192:~\/shadow-of-war-coop\$ $/, 'o fim e o prompt sobrevivem');
  assert.match(r.tela, /meio da saída cortado/, 'o corte do meio fica marcado');
  assert.doesNotMatch(r.tela, /README velho/);
});
