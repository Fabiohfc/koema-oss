// F13, F30, F31 (parte "responder") · ler a tela de uma sessão tmux e mandar texto ou teclas a ela.
// Só sessão do manifesto ~/.koema/sessoes.tsv que esteja viva; alvo sempre `=nome:` (casamento exato) por lista de argumentos.
// Tecla enviada a um agente autoriza ação: por isso o envio só vale se a tela da sessão ainda for a que a pessoa leu.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, limpa, sha, recusa, exigeConfirmacao, roda, tenta } from './comum.mjs';

export const NOME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const TECLAS = new Set(['Enter', 'Escape', 'Tab', 'Up', 'Down', 'Left', 'Right', 'BSpace', 'C-c']);
const ESPERA_TECLA = /Enter to continue|Press Enter|Esc to cancel|Do you want to proceed|\(y\/n\)|\[y\/n\]|Allow once/i; // igual à ponte
export const REAL = {
  tmux: async (args) => { const r = await roda('tmux', args, { timeout: 4000 }); return r.ok ? r.saida : null; },
  manifesto: () => tenta(() => fs.readFileSync(path.join(HOME, '.koema/sessoes.tsv'), 'utf8'), '').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0]),
};

export async function permitidas(ef = REAL) {
  const vivas = new Set(((await ef.tmux(['list-sessions', '-F', '#{session_name}'])) || '').split('\n').filter(Boolean));
  return ef.manifesto().filter((n) => NOME.test(n) && vivas.has(n));
}
async function alvo(nome, ef) {
  if (typeof nome !== 'string' || !NOME.test(nome)) recusa(400, 'nome de sessão inválido');
  if (!(await permitidas(ef)).includes(nome)) recusa(403, 'sessão fora da lista permitida ou encerrada');
  return `=${nome}:`;
}

export async function ler(nome, ef = REAL) {
  const t = await alvo(nome, ef), bruto = await ef.tmux(['capture-pane', '-p', '-t', t]);
  if (bruto === null) recusa(502, 'o tmux não respondeu');
  const linhas = limpa(bruto).split('\n').map((s) => s.trimEnd());
  while (linhas.length && !linhas.at(-1)) linhas.pop();
  return { nome, tela: linhas.slice(-60), visto: sha(linhas.join('\n')), precisa: ESPERA_TECLA.exec(linhas.slice(-6).join('\n'))?.[0] || null, lida_em: Date.now() };
}

export async function enviar(corpo, ef = REAL) {
  const t = await alvo(corpo.nome, ef);
  const texto = corpo.texto ?? '', teclas = corpo.teclas ?? [];
  if (typeof texto !== 'string' || texto.length > 2000 || /[\u0000-\u001f\u007f]/.test(texto)) recusa(400, 'texto: até 2.000 caracteres, sem quebra de linha nem caractere de controle (Enter vai como tecla)');
  if (!Array.isArray(teclas) || teclas.length > 8 || !teclas.every((k) => TECLAS.has(k))) recusa(400, `teclas permitidas: ${[...TECLAS].join(', ')}`);
  if (!texto && !teclas.length) recusa(400, 'nada a enviar');
  const agora = await ler(corpo.nome, ef);
  if (agora.visto !== corpo.visto) recusa(409, 'a tela da sessão mudou desde que você leu; leia de novo antes de responder', { tela: agora.tela, visto: agora.visto });
  const resumo = `Enviar à sessão ${corpo.nome}: ${texto ? `texto ${JSON.stringify(limpa(texto))}` : 'nenhum texto'}${teclas.length ? `, depois as teclas ${teclas.join(' ')}` : ''}`;
  exigeConfirmacao(corpo, resumo);
  if (texto && await ef.tmux(['send-keys', '-t', t, '-l', '--', texto]) === null) recusa(502, 'o tmux recusou o texto');
  if (teclas.length && await ef.tmux(['send-keys', '-t', t, ...teclas]) === null) recusa(502, 'o tmux recusou as teclas');
  return { feito: resumo, nota: 'tecla enviada não se desfaz' };
}
