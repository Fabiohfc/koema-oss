// D1042 · Telegram com resposta automática: mensagem nova do dono (o serviço koema-telegram-voz só entrega as do dono)
// vira um turno da Koema e a resposta sai sozinha, com "Koema aqui:". Nasce desligado; ligar e desligar passam pelo cartão.
// Uma mensagem por vez; cada id respondido fica gravado (reinício não responde duas vezes); ao ligar, o que já estava na
// caixa conta como visto (não responde mensagem velha); mensagem com mais de 15 min também não ganha resposta.
import fs from 'node:fs';
import path from 'node:path';

const PREFIXO = 'Koema aqui: ', MAX_IDADE = 15 * 60_000, MAX_TEXTO = 4000;
const RESUMO_LIGAR = 'Ligar a resposta automática no Telegram.\nCada mensagem nova sua no bot vira um turno da Koema (modelo local; sem modelo local pronto, a assinatura conectada).\nA resposta sai sozinha para o seu chat, com "Koema aqui:" na frente, sem cartão a cada mensagem.\nSó o seu chat com o bot: o serviço ignora qualquer outra pessoa.';
const RESUMO_DESLIGAR = 'Desligar a resposta automática no Telegram.\nAs mensagens continuam chegando na caixa; responder volta a ser pelo cartão.';

export function criarAutoTelegram({ arquivo, leitor, enviar, responder, exigeConfirmacao, agora = Date.now, log = () => {} }) {
  const ler = () => { try { return { ligado: false, vistos: [], ...JSON.parse(fs.readFileSync(arquivo, 'utf8')) }; } catch { return { ligado: false, vistos: [] }; } };
  const gravar = (e) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(e), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  let rodando = false, ultima = null;
  const itens = async () => { const r = await leitor.listar({ agora: agora(), janelaDias: 1, max: 50 }); return r.ok ? r.itens : []; };

  async function tique() {
    if (rodando) return;
    const e = ler(); if (!e.ligado) return;
    rodando = true;
    try {
      const novos = (await itens()).filter((i) => !e.vistos.includes(i.id)).sort((a, b) => a.quando - b.quando);
      for (const i of novos) {
        e.vistos = [...e.vistos, i.id].slice(-500); gravar(e); // marca antes: falha não vira loop de resposta
        if (agora() - i.quando > MAX_IDADE || !i.texto.trim()) continue;
        const r = await responder({ texto: i.texto });
        const corpo = String(r?.ok ? r.texto : `não consegui responder agora (${r?.erro || 'motor indisponível'})`).trim().replace(/^(?:koema aqui\s*:\s*)+/i, '');
        const texto = (PREFIXO + corpo).slice(0, MAX_TEXTO);
        const s = await enviar({ chat: i.chat, texto }).catch((x) => ({ enviado: false, motivo: String(x?.message || x) }));
        ultima = { em: new Date(agora()).toISOString(), msg: i.id, ok: Boolean(r?.ok && s?.enviado), por: r?.por || null, ...(s?.enviado ? {} : { erro: s?.motivo || 'envio não confirmado' }) };
        log({ tipo: 'auto', canal: 'telegram', ...ultima });
      }
    } finally { rodando = false; }
  }

  return {
    tique,
    estado: () => ({ ligado: ler().ligado, ultima }),
    async ligar(corpo = {}) {
      exigeConfirmacao(corpo, RESUMO_LIGAR);
      gravar({ ligado: true, vistos: (await itens()).map((i) => i.id) });
      return { feito: 'Resposta automática do Telegram ligada', ligado: true };
    },
    desligar(corpo = {}) {
      exigeConfirmacao(corpo, RESUMO_DESLIGAR);
      gravar({ ...ler(), ligado: false });
      return { feito: 'Resposta automática do Telegram desligada', ligado: false };
    },
  };
}
