import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BWRAP, planoDaCaixa } from '../areia/areia.mjs';

export function protecaoPrograma({ plataforma = process.platform, existe = fs.existsSync, rede = 'sem_rede' } = {}) {
  const isolado = plataforma === 'linux' && existe(BWRAP);
  return { isolado, nota: isolado
    ? `${rede === 'livre' ? 'REDE LIBERADA: qualquer site pode receber dados. Não há filtro por site. Proteção de arquivos ligada' : 'Proteção do sistema ligada: sem internet'}, pasta do programa só para leitura, área temporária própria e sem seus arquivos pessoais.`
    : 'SEM PROTEÇÃO DO SISTEMA: este programa pode ler e alterar seus arquivos e usar a internet com as permissões da sua conta. Casa temporária e ambiente reduzido não impedem isso.' };
}

// Reusa a caixa já existente. Só o pacote declarado fica visível para leitura;
// a casa é vazia, a rede é fechada e não há D-Bus/keyring/arquivos do usuário.
export function programaEmQuarentena(pedido, { tmp = os.tmpdir(), ambiente = process.env, rede = 'sem_rede', protecao = protecaoPrograma({ rede }) } = {}) {
  if (!['sem_rede', 'livre'].includes(rede)) throw new Error('Decisão de rede inválida.');
  const ligada = protecao.isolado; // obrigatório quando disponível; nunca cai para fora da caixa se bwrap falhar
  const casa = fs.mkdtempSync(path.join(tmp, 'koema-mcp-'));
  const apagar = () => fs.rmSync(casa, { recursive: true, force: true });
  if (!ligada) return { comando: pedido.comando, args: pedido.args ?? [], cwd: casa, casa, apagar, nota: protecao.nota };
  try {
    const plano = planoDaCaixa({ pastas: [casa], cwd: casa, home: '/home/mcp' });
    const argv = plano.argv, absolutos = [pedido.comando, ...(pedido.args ?? []).filter((p) => /\.(mjs|cjs|js|py|sh)$/.test(p))].filter((p) => path.isAbsolute(p) && fs.existsSync(p));
    argv.push(rede === 'livre' ? '--share-net' : '--unshare-net');
    // O plano limpa o ambiente. Reintroduz somente os nomes aprovados; HOME
    // continua sendo uma casa vazia, montada pela caixa, nunca a casa do dono.
    argv.push('--setenv', 'HOME', casa);
    for (const nome of pedido.variaveis ?? []) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(nome) && typeof ambiente[nome] === 'string'
      && !/^(HOME|PATH|TMPDIR|NODE_OPTIONS|LD_.*|DYLD_.*|DBUS_.*|SSH_.*)$/.test(nome)) argv.push('--setenv', nome, ambiente[nome]);
    for (const p of absolutos) {
      const real = fs.realpathSync(p); if (real.startsWith('/usr/')) continue;
      // Monta o diretório do programa para imports relativos. Segredos não são montados por nome.
      const dir = fs.statSync(real).isDirectory() ? real : path.dirname(real);
      if (dir === os.homedir() || dir === '/' || /\/(\.koema|\.ssh|\.aws|\.claude)(\/|$)/.test(dir)) throw new Error('O programa fica junto de dados privados. Instale-o numa pasta própria de pacote e tente novamente.');
      argv.push('--ro-bind', dir, dir);
    }
    return { comando: BWRAP, args: [...argv, '--', pedido.comando, ...(pedido.args ?? [])], cwd: casa, casa, apagar, nota: protecao.nota };
  } catch (e) { apagar(); throw e; }
}
