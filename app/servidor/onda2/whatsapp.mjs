// F58a · reconectar o WhatsApp. O canal vivo é o daemon `koema-whatsapp.service` em 127.0.0.1:8797 (whatsapp-web.js, sessão
// salva em ~/.local/share/koema-whatsapp/sessao). O `/api/whatsapp/reset` do gateway :3000 é OUTRO cliente (Baileys): parearia
// um segundo aparelho, então este módulo nunca o chama. O daemon não tem rota de reconexão: reconectar = reiniciar o serviço,
// que é o que o vigia (`koema-whatsapp-vigia`, a cada 5 min) já faz sozinho quando a busca falha.
// O estado sai do log do daemon, sem usar o token dele (segredo fica fora deste módulo).
import fs from 'node:fs';
import path from 'node:path';
import { HOME, recusa, exigeConfirmacao, roda, tenta } from './comum.mjs';

const DIR = path.join(HOME, '.local/share/koema-whatsapp');
const UNIDADE = 'koema-whatsapp.service';
const MARCAS = [[/ pronto$/, 'pronto'], [/ qr: código novo/, 'qr'], [/ falha de autenticação/, 'falha_auth'], [/ desconectado:/, 'desconectado'], [/ não iniciou:/, 'falhou'], [/ ouvindo em /, 'iniciando'], [/ autenticado$/, 'iniciando']];
const REAL = {
  ativo: async () => (await roda('systemctl', ['--user', 'is-active', UNIDADE])).saida.trim() || 'desconhecido',
  cauda: () => tenta(() => fs.readFileSync(path.join(DIR, 'daemon.log'), 'utf8').split('\n').slice(-60).join('\n'), ''),
  reiniciar: async () => (await roda('systemctl', ['--user', 'restart', UNIDADE], { timeout: 30000 })).ok,
};

// Devolve só estado e hora: a linha do log não vai para a tela.
export async function estado(ef = REAL) {
  let est = 'desconhecido', desde = null;
  for (const linha of ef.cauda().split('\n')) {
    const m = MARCAS.find(([re]) => re.test(linha));
    if (m) { est = m[1]; desde = Date.parse(linha.slice(0, 24)) || null; }
  }
  const servico = await ef.ativo();
  if (servico !== 'active') est = 'parado';
  const pareamento = est === 'qr' || est === 'falha_auth';
  return { servico, estado: est, desde, precisa_pareamento: pareamento, qr_pagina: pareamento ? path.join(DIR, 'qr.html') : null, fonte: `${UNIDADE} + daemon.log` };
}

export async function reconectar(corpo, ef = REAL) {
  const e = await estado(ef);
  // Com QR na tela não há o que reiniciar: falta escanear, e isso é do Fábio.
  if (e.estado === 'qr') recusa(409, 'o WhatsApp da Caixa de entrada já está esperando o pareamento: abra a página do código e leia pelo celular', { precisa_pareamento: true, qr_pagina: e.qr_pagina });
  // Nome de serviço e porta ficam na linha "Detalhe técnico: " (a tela dobra; continua parte do texto confirmado).
  const resumo = `Reiniciar o WhatsApp da Caixa de entrada: o programa que lê e envia as mensagens neste computador. A sessão salva é reaproveitada; se ela tiver caído, aparece um código para parear e o pareamento fica com você. Estado agora: ${e.estado}.\nDetalhe técnico: serviço ${UNIDADE}, em 127.0.0.1:8797`;
  exigeConfirmacao(corpo, resumo);
  if (!await ef.reiniciar()) recusa(502, 'o sistema não reiniciou o programa do WhatsApp');
  return { feito: resumo, acompanhar: '/api/k/o2/whatsapp', nota: 'leva cerca de 40 s até "pronto"; não há como desfazer um reinício' };
}
