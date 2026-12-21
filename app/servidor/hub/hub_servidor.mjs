// D1043 · este computador como DESTINO do hub do celular, configurado sozinho (sem pergunta na instalação):
// 1. réplica em disco (~/.koema/hub/registros.jsonl, uma linha por versão recebida, com o seq local);
// 2. rede: se a Tailscale está ligada, lê o login do dono e o nome HTTPS da máquina e, se nada ocupa a raiz do `tailscale serve`, aponta
//    a raiz para a entrada local (127.0.0.1:3040); se a raiz já aponta para outra coisa, não mexe e diz por quê;
// 3. resposta: conversa cuja última mensagem é do dono (escrita em qualquer aparelho) ganha uma resposta da Koema, com o histórico dela.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { criarReplica, atenderSync } from './nucleo.mjs';

export const PORTA_ENTRADA = 3040;
const MAX_IDADE_RESPOSTA = 15 * 60_000;

// hostname que é só um IP (DHCP sem nome) não serve de nome: vira computador-<6 hex estáveis> (mesma máquina, mesmo nome)
export const nomeDoAparelho = (h = os.hostname()) => {
  const n = String(h).replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 40);
  return n && !/^\d+(\.\d+){3}$/.test(n) ? n : `computador-${crypto.createHash('sha256').update(`${h}|${os.homedir()}`).digest('hex').slice(0, 6)}`;
};

export function abrirReplica(arquivo, aparelho) {
  const iniciais = [];
  try { for (const l of fs.readFileSync(arquivo, 'utf8').split('\n')) if (l) { try { iniciais.push(JSON.parse(l)); } catch { /* linha cortada no fim: ignora */ } } } catch { /* primeira vez */ }
  let fd = null; // pasta e arquivo nascem na primeira gravação, nunca ao subir
  const abrir = () => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); return fs.openSync(arquivo, 'a', 0o600); };
  return criarReplica({ aparelho, iniciais, persistir: (r, seq) => fs.writeSync(fd ??= abrir(), `${JSON.stringify({ r, seq })}\n`) });
}

const roda = (cmd, args, timeout = 10_000) => new Promise((ok) => {
  let out = '', err = '';
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const t = setTimeout(() => p.kill('SIGKILL'), timeout);
  p.stdout.on('data', (b) => { out += b; }); p.stderr.on('data', (b) => { err += b; });
  p.on('error', (e) => { clearTimeout(t); ok({ code: -1, out, err: String(e.message) }); });
  p.on('close', (code) => { clearTimeout(t); ok({ code, out, err }); });
});

// Lê a Tailscale e configura o serve, sem perguntar nada. Devolve o que achou (para a tela) — nunca token nem chave.
export async function configurarRede({ executar = roda, porta = PORTA_ENTRADA } = {}) {
  const st = await executar('tailscale', ['status', '--json']);
  let d; try { d = JSON.parse(st.out); } catch { return { rede: false, motivo: 'Tailscale não encontrada nesta máquina: o celular sincroniza quando estiver na mesma rede por outro caminho (servidor próprio)' }; }
  if (d.BackendState !== 'Running' || !d.Self?.DNSName) return { rede: false, motivo: 'Tailscale instalada mas desligada ou sem login' };
  const dono = d.User?.[String(d.Self.UserID)]?.LoginName || null;
  const host = d.Self.DNSName.replace(/\.$/, ''), origem = `https://${host}`, alvo = `http://127.0.0.1:${porta}`;
  const sv = await executar('tailscale', ['serve', 'status', '--json']);
  let conf = {}; try { conf = JSON.parse(sv.out || '{}'); } catch { conf = {}; }
  const raiz = conf?.Web?.[`${host}:443`]?.Handlers?.['/']?.Proxy || null;
  if (raiz === alvo) return { rede: true, dono, origem, serve: 'já apontava para a entrada' };
  if (raiz) return { rede: true, dono, origem, serve: null, motivo: `a raiz do tailscale serve já aponta para ${raiz}: não mexi` };
  const r = await executar('tailscale', ['serve', '--bg', '--https=443', alvo]);
  return r.code === 0 ? { rede: true, dono, origem, serve: 'configurado agora' } : { rede: true, dono, origem, serve: null, motivo: `tailscale serve recusou (${String(r.err).trim().slice(0, 160)})` };
}

export function criarHub({ arquivo, aparelho = nomeDoAparelho(), responder = null, agora = Date.now, log = () => {} }) {
  const replica = abrirReplica(arquivo, aparelho);
  const emCurso = new Set();
  const conversa = (id) => replica.lista('mensagem').filter((m) => m.dados.conversa === id);
  async function responderPendentes() {
    if (!responder) return;
    for (const c of replica.lista('conversa')) {
      const msgs = conversa(c.id), ultima = msgs.at(-1);
      if (!ultima || ultima.dados.papel !== 'user' || emCurso.has(ultima.id)) continue;
      if (agora() - Number(ultima.v.slice(0, 15)) > MAX_IDADE_RESPOSTA) continue; // pergunta velha (computador estava desligado): não responde fora de hora
      emCurso.add(ultima.id);
      try {
        const r = await responder({ historico: msgs.slice(-12).map((m) => ({ papel: m.dados.papel, texto: String(m.dados.texto || '') })) });
        const texto = r?.ok ? String(r.texto || '').trim() : `Não consegui responder agora (${r?.erro || 'motor indisponível'}).`;
        replica.escrever('mensagem', { conversa: c.id, papel: 'assistant', texto: texto.slice(0, 16000), por: r?.por || null });
        log({ em: new Date(agora()).toISOString(), conversa: c.id, ok: Boolean(r?.ok), por: r?.por || null });
      } catch (e) { log({ em: new Date(agora()).toISOString(), conversa: c.id, ok: false, erro: String(e?.message || e).slice(0, 160) }); }
      finally { emCurso.delete(ultima.id); }
    }
  }
  return {
    replica,
    sobre: () => ({ hub: true, destino: aparelho, registros: replica.seq, responde: Boolean(responder) }),
    sync(corpo) { const r = atenderSync(replica, corpo); if (r.recebidos) void responderPendentes(); return r; },
    // para a tela do computador: ver e continuar as conversas do hub
    conversas: () => replica.lista('conversa').map((c) => { const m = conversa(c.id); return { id: c.id, titulo: c.dados.titulo || 'Conversa', por: c.por, mensagens: m.length, ultima: m.at(-1)?.dados?.texto?.slice(0, 140) || '' }; }).reverse(),
    mensagens: (id) => conversa(id).map((m) => ({ id: m.id, papel: m.dados.papel, texto: m.dados.texto, por: m.por, v: m.v })),
    memorias: () => replica.lista('memoria').map((m) => ({ id: m.id, texto: m.dados.texto, por: m.por, v: m.v })).reverse(),
    escrever(conversaId, texto) {
      const t = String(texto || '').trim(); if (!t || t.length > 16000) throw Object.assign(new Error('mensagem vazia ou longa demais'), { status: 400 });
      const id = conversaId && replica.ler(conversaId)?.tipo === 'conversa' ? conversaId : replica.escrever('conversa', { titulo: t.slice(0, 60) }).id;
      replica.escrever('mensagem', { conversa: id, papel: 'user', texto: t });
      void responderPendentes();
      return { conversa: id };
    },
    responderPendentes,
  };
}
