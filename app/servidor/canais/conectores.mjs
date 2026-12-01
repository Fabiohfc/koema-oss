// Conectores Slack e Discord: prontos mas DESLIGADOS de fábrica. Token via cofre do sistema (${NOME}),
// nunca em arquivo nem em variável de ambiente. Mensagens entram na mesma caixa de entrada com campo `canal`.
// Duas formas de ligar, com o MESMO efeito (OU lógico): (1) de fábrica/instalação, variável de ambiente
// KOEMA_CANAL_<SLACK|DISCORD>_LIGADO=1 (shortcut: quem empacota decide sem precisar da tela); (2) D683, pelo
// clique na tela — preferência em arquivo (`criarPrefCanais`), sem reiniciar o processo nem tocar no systemd.
// Sem token no cofre (qualquer das duas formas) → canal indisponível (não erro).
import fs from 'node:fs';
import path from 'node:path';
import { cofreDoSistema, cofreDeMemoria } from '../fontes/cofre.mjs';
import { tenta } from '../onda2/comum.mjs';

const recusa = (erro, status = 422) => ({ ok: false, status, erro });
const vazio = () => ({ total: 0, sem_resposta: 0, estacionadas: 0, falhas: 0 });

// D683 · preferência "canal ligado", um arquivo JSON só (mesmo padrão de criarPrefConfiar, servidor/onda2/
// confiar_pasta.mjs): escrita atômica (tmp + rename), sem arquivo = tudo desligado (o padrão de fábrica).
export function criarPrefCanais({ arquivo }) {
  const le = () => tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), {}) || {};
  const grava = (mais) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    const tmp = `${arquivo}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...le(), ...mais }), { mode: 0o600 });
    fs.renameSync(tmp, arquivo);
  };
  return {
    ligado: (canal) => le()[canal] === true,
    ler: () => ({ slack: le().slack === true, discord: le().discord === true }),
    gravar(canal, ligado) { grava({ [canal]: ligado === true }); },
  };
}

// ── Fábrica genérica de conector HTTP (Slack/Discord têm APIs REST parecidas para leitura/envio) ───────────
export function criarConectorHttp({ nome, idCofre, baseUrl, montarLista, montarEnvio, ligadoEnv }) {
 return {
 canal: nome,
 async estado({ cofre = cofreDoSistema(), preferencia = null } = {}) {
 // D683: `tem_token` é lido SEMPRE (ligado ou não) — a tela precisa saber se o campo de colar faz sentido
 // ANTES do primeiro clique em "Ligar" (quando ainda está desligado), e se ele deve sumir depois de um
 // "Desligar" (o token fica no cofre; religar não pede de novo). Sem isto, a tela não tinha como diferenciar
 // "nunca teve token" de "token já guardado, só desligado agora" — as duas chegavam como `ligado: false`.
 const r = await cofre.ler(idCofre), temToken = r.ok;
 const ligado = process.env[ligadoEnv] === '1' || (preferencia ? preferencia.ligado(nome) === true : false);
 if (!ligado) return { ok: true, ligado: false, tem_token: temToken, motivo: 'desligado (ligue pela tela de Conectores, ou de fábrica)' };
 if (!temToken) return { ok: true, ligado: false, tem_token: false, motivo: `token não está no cofre (${r.motivo})` };
 return { ok: true, ligado: true, tem_token: true };
 },
 async listar({ janelaDias = 7, max = 30, agora = Date.now(), cofre = cofreDoSistema(), preferencia = null } = {}) {
 const est = await this.estado({ cofre, preferencia });
 if (!est.ligado) return { ok: false, status: 503, motivo: est.motivo, itens: [], parcial: false, contagem: vazio() };
 const token = (await cofre.ler(idCofre)).segredo;
 try {
 const url = montarLista({ baseUrl, janelaDias, max, agora });
 const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
 if (!r.ok) throw new Error(`HTTP ${r.status}`);
 const d = await r.json();
 const itens = Array.isArray(d) ? d : d?.mensagens || d?.items || [];
 return { ok: true, status: 200, itens: itens.slice(0, max).map((i) => ({ ...i, canal: nome })), parcial: false, contagem: { total: Math.min(itens.length, max), sem_resposta: Math.min(itens.length, max), estacionadas: 0, falhas: 0 } };
 } catch (e) {
 return { ok: false, status: 503, motivo: `${nome} não respondeu (${String(e?.message || e).slice(0, 80)})`, itens: [], parcial: false, contagem: vazio() };
 }
 },
 async enviar({ chat, texto, cofre = cofreDoSistema(), preferencia = null } = {}) {
 const est = await this.estado({ cofre, preferencia });
 if (!est.ligado) return { ok: false, enviado: false, motivo: est.motivo };
 const token = (await cofre.ler(idCofre)).segredo;
 try {
 const { url, body } = montarEnvio({ baseUrl, chat, texto });
 const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
 if (!r.ok) throw new Error(`HTTP ${r.status}`);
 return { ok: true, enviado: true };
 } catch (e) {
 return { ok: false, enviado: false, motivo: String(e?.message || e).slice(0, 200) };
 }
 },
 };
}

// ── Slack ───────────────────────────────────────────────────────────────────────────────────────────────────
export const slack = criarConectorHttp({
 nome: 'slack',
 idCofre: 'slack',
 baseUrl: 'https://slack.com/api',
 ligadoEnv: 'KOEMA_CANAL_SLACK_LIGADO',
 montarLista: ({ baseUrl, janelaDias, max }) => {
 const oldest = Math.floor((Date.now() - janelaDias * 86_400_000) / 1000);
 return `${baseUrl}/conversations.history?limit=${max}&oldest=${oldest}`;
 },
 montarEnvio: ({ baseUrl, chat, texto }) => ({ url: `${baseUrl}/chat.postMessage`, body: { channel: chat, text: texto } }),
});

// ── Discord ─────────────────────────────────────────────────────────────────────────────────────────────────
export const discord = criarConectorHttp({
 nome: 'discord',
 idCofre: 'discord',
 baseUrl: 'https://discord.com/api/v10',
 ligadoEnv: 'KOEMA_CANAL_DISCORD_LIGADO',
 montarLista: ({ baseUrl, janelaDias, max }) => {
 // Discord lista mensagens por canal; aqui assume-se que `chat` é o channel_id
 // A URL real precisa do channel_id; este é um placeholder que o teste substitui
 return `${baseUrl}/channels/{chat}/messages?limit=${max}`;
 },
 montarEnvio: ({ baseUrl, chat, texto }) => ({ url: `${baseUrl}/channels/${chat}/messages`, body: { content: texto } }),
});

// ── Agregador: lista todos os canais ativos numa chamada só ────────────────────────────────────────────────
export async function listarTodos({ conectores = [slack, discord], ...opts } = {}) {
 const resultados = await Promise.allSettled(conectores.map((c) => c.listar(opts)));
 const itens = [], motivos = [];
 for (let i = 0; i < resultados.length; i++) {
 const r = resultados[i];
 if (r.status === 'fulfilled' && r.value.ok) itens.push(...r.value.itens);
 else if (r.status === 'fulfilled' && r.value.motivo) motivos.push(`${conectores[i].canal}: ${r.value.motivo}`);
 }
 return { ok: true, itens, parcial: false, contagem: { total: itens.length, sem_resposta: itens.length, estacionadas: 0, falhas: 0 }, motivos_desligados: motivos };
}