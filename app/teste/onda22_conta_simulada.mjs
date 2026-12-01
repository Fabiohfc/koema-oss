#!/usr/bin/env node
// Fixture copiada para <ensaio>/bin/codex; nunca procura credenciais nem faz rede.
if (process.argv.slice(2).join(' ') === 'login status') {
  process.stdout.write('Logged in (conta sintética da onda 22)\n');
} else if (process.argv[2] === 'exec') {
  for await (const _ of process.stdin) { /* consome somente a entrada do ensaio */ }
  process.stdout.write('Resposta do programa sintético da onda 22.\n');
} else {
  process.stderr.write('Comando fora do roteiro sintético\n');
  process.exitCode = 2;
}
