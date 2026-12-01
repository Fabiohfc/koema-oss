// Onda 18f (C7) · o webhook (fluxos/webhook.mjs) ligado na ponte: um endereço local que recebe avisos de outros programas DESTE computador
// e dispara as automações com gatilho de evento "webhook". O segredo é gerado pelo app (com confirmação), mostrado UMA vez na tela e
// guardado em <dados>/webhook.json (0600). Sem segredo, o endereço recusa tudo. Só recebe: nunca envia nada para fora.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarWebhook } from './webhook.mjs';
import { exigeConfirmacao, recusa, tenta } from '../onda2/comum.mjs';

// onda 18g (P3-8): o registro de recebidos roda (passou de 1,5 × teto linhas, regrava só as `teto` últimas) e o endereço aceita no máximo
// `porMinuto` chamadas por minuto (contadas antes de conferir o segredo: também segura quem tenta adivinhar); acima, 429.
export function criarWebhookPonte({ dados, endereco, agora = Date.now, teto = 2000, porMinuto = 60 }) {
  const arq = path.join(dados, 'webhook.json'), arqRec = path.join(dados, 'webhook_recebidos.jsonl');
  const le = () => tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')), null);
  const linhasDoArquivo = tenta(() => fs.readFileSync(arqRec, 'utf8').split('\n').filter(Boolean), []);
  let recebidos = linhasDoArquivo.map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean).slice(-teto), linhas = linhasDoArquivo.length;
  const roda = () => { if (linhas <= teto * 1.5) return; fs.writeFileSync(`${arqRec}.tmp`, recebidos.map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 }); fs.renameSync(`${arqRec}.tmp`, arqRec); linhas = recebidos.length; };
  roda();
  let janela = { inicio: 0, n: 0 };
  let atual = null, de = null; // handler montado com o segredo em vigor
  const onEvento = (ev) => {
    const r = { chave: `${agora()}-${crypto.randomBytes(4).toString('hex')}`, em: new Date(agora()).toISOString(), tipo: String(ev.tipo).slice(0, 60), id: ev.id == null ? null : String(ev.id).slice(0, 80) };
    recebidos = [...recebidos, r].slice(-teto);
    fs.mkdirSync(dados, { recursive: true }); fs.appendFileSync(arqRec, JSON.stringify(r) + '\n', { mode: 0o600 }); linhas++; roda();
    return { recebido: r.chave }; // os dados do aviso não são guardados: só tipo, id e hora
  };
  function handler(req, res) {
    const t = agora(); if (t - janela.inicio >= 60e3) janela = { inicio: t, n: 0 };
    if (++janela.n > porMinuto) { res.statusCode = 429; res.setHeader('retry-after', String(Math.ceil((janela.inicio + 60e3 - t) / 1000))); res.end('chamadas demais: espere um minuto'); return; }
    const c = le();
    if (!c?.segredo) { res.statusCode = 403; res.end('webhook desligado: gere o segredo no app'); return; }
    if (de !== c.segredo) { atual = criarWebhook({ token: c.segredo, agora, onEvento }); de = c.segredo; }
    return atual.handler(req, res);
  }
  return {
    handler,
    chaves: () => recebidos.map((r) => r.chave),
    estado: () => { const c = le(); return { ligado: Boolean(c?.segredo), endereco, cabecalho: 'x-koema-token', prefixo: c?.segredo ? `${c.segredo.slice(0, 4)}…` : null, gerado_em: c?.em ?? null, recebidos: recebidos.slice(-10).reverse() }; },
    gerar(corpo = {}) {
      exigeConfirmacao(corpo, `${le()?.segredo ? 'Trocar o segredo do webhook: o segredo antigo para de valer na hora.' : 'Ligar o webhook com um segredo novo.'} Programas deste computador que mandarem o segredo para ${endereco} poderão disparar as automações com gatilho "webhook". O segredo aparece uma vez só.`);
      const segredo = crypto.randomBytes(24).toString('hex');
      fs.mkdirSync(dados, { recursive: true }); fs.writeFileSync(arq, JSON.stringify({ segredo, em: new Date(agora()).toISOString() }), { mode: 0o600 }); fs.chmodSync(arq, 0o600);
      return { feito: 'webhook ligado com segredo novo', segredo, endereco };
    },
    desligar(corpo = {}) {
      if (!le()?.segredo) recusa(409, 'o webhook já está desligado');
      exigeConfirmacao(corpo, 'Desligar o webhook: o segredo é apagado e o endereço passa a recusar tudo.');
      fs.rmSync(arq, { force: true }); de = null; atual = null;
      return { feito: 'webhook desligado' };
    },
  };
}
