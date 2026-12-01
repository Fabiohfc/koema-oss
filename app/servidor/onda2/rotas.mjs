// Onda 2 (D484) · liga as funções ao roteador. Toda escrita é POST e passa pelas travas de `criarRoteador` (comum.mjs).
// `efeitos` existe para teste: sem ele, cada módulo usa os efeitos reais.
import { concluirPendencia, reabrirPendencia, decomporMissao, desfazerMissao } from './quadro.mjs';
import { criarArquivos } from './arquivos.mjs';
import * as whatsapp from './whatsapp.mjs';
import * as modelo from './modelo.mjs';
import * as sessao from './sessao.mjs';
import { criarTerminal } from './terminal.mjs';
import { recusa } from './comum.mjs';

const P = '/api/k/o2';
export function registrar(roteador, efeitos = {}) {
  const arq = efeitos.arquivos || criarArquivos();
  roteador.escrita(`${P}/pendencia/concluir`, (c) => concluirPendencia(c, efeitos.quadro));
  roteador.escrita(`${P}/pendencia/reabrir`, (c) => reabrirPendencia(c, efeitos.quadro));
  roteador.escrita(`${P}/missao/decompor`, (c) => decomporMissao(c, efeitos.quadro));
  roteador.escrita(`${P}/missao/desfazer`, (c) => desfazerMissao(c, efeitos.quadro));
  for (const acao of ['editar', 'criar', 'mover', 'lixeira', 'restaurar']) roteador.escrita(`${P}/arquivo/${acao}`, async (c) => arq[acao](c));
  roteador.leitura(`${P}/arquivo/raizes`, () => ({ raizes: arq.raizes }));
  roteador.leitura(`${P}/whatsapp`, () => whatsapp.estado(efeitos.whatsapp));
  roteador.escrita(`${P}/whatsapp/reconectar`, (c) => whatsapp.reconectar(c, efeitos.whatsapp));
  roteador.escrita(`${P}/modelo/carregar`, (c) => modelo.carregar(c, efeitos.modelo));
  roteador.escrita(`${P}/modelo/descarregar`, (c) => modelo.descarregar(c, efeitos.modelo));
  roteador.leitura(`${P}/sessoes`, async () => ({ permitidas: await sessao.permitidas(efeitos.sessao) }));
  roteador.leitura(`${P}/sessao`, (q) => sessao.ler(q.get('nome') ?? recusa(400, 'falta o nome'), efeitos.sessao));
  roteador.escrita(`${P}/sessao/enviar`, (c) => sessao.enviar(c, efeitos.sessao));
  // Terminal embutido: não existe no modo só leitura da ponte (nem catálogo, nem canal).
  if (roteador.soLeitura) return { terminal: null };
  const terminal = efeitos.terminal || criarTerminal({ token: roteador.token, hosts: roteador.hosts, registro: roteador.registro, agora: roteador.agora });
  roteador.leitura(`${P}/terminal/catalogo`, () => terminal.catalogo());
  roteador.leitura(`${P}/terminal/sessoes`, async () => ({ sessoes: await terminal.sessoes() }));
  for (const acao of ['abrir', 'encerrar', 'anexar', 'empurrar', 'escrever', 'despachar']) roteador.escrita(`${P}/terminal/${acao}`, (c) => terminal[acao](c));
  return { terminal }; // a ponte chama terminal.atendeUpgrade(req, soquete) no evento 'upgrade'
}
