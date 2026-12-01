// Onda 18 · Conectores de trabalho (arquivos locais, e-mail IMAP/SMTP, agenda CalDAV/ICS).
// Desligados de fábrica; cada conector nasce com `ligado: false` e `soLeitura: true`.
// Credencial mora no cofre do sistema (`secret-tool`) pelo id `koema-canvas-conector-<nome>`;
// a tela NUNCA vê a senha. Enviar e-mail ou escrever na agenda passa pela confirmação da
// escrita (exigeConfirmacao) — o cartão já existente na ponte. Sem dependência externa:
// IMAP/SMTP/CalDAV são falados direto em TCP/TLS pela stdlib (net/tls); ICS é texto puro.
import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { exigeConfirmacao, Recusa, recusa, sha, limpa } from '../onda2/comum.mjs';
import { cofreDoSistema } from '../cofre/cofre.mjs';
import { analisar, criarVerificacao } from '../conexoes/verificacao.mjs';
import { normalizarBase } from '../fontes/fontes.mjs';

const tenta = (fn, alt) => { try { return fn(); } catch { return alt; } };

// Onda 19d: o cofre é o módulo único (servidor/cofre/cofre.mjs). Mesmo serviço, mesmo atributo e mesmo comportamento de antes: sem a
// leitura de conferência (a credencial é "usuário\nsenha"; a senha pode terminar em espaço e a conferência daria falso negativo).
export const cofreDosConectores = (opc = {}) => cofreDoSistema({ servico: 'koema-canvas-conector', atributo: 'conector', oQue: 'credencial', rotulo: 'credencial do conector', confere: false, ...opc });
const cofre = cofreDosConectores;

// ---------- Estado em memória (reinicia desligado sempre) ----------
// Onda 18d (P1-3): cabeçalho SMTP sem CR/LF (nada de injetar Bcc/To), endereço validado e corpo com dot-stuffing (RFC 5321 4.5.2):
// linha que começa com "." vira "..", senão uma linha "." sozinha encerraria a mensagem e o resto viraria comando SMTP.
export const ENDERECO_EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+$/;
export function mensagemSmtp({ de, para, assunto, corpo }) {
  for (const [nome, v] of [['remetente', de], ['para', para], ['assunto', assunto]]) {
    if (typeof v !== 'string' || /[\r\n\0]/.test(v)) return { erro: `${nome} não pode ter quebra de linha` };
  }
  for (const [nome, v] of [['remetente', de], ['para', para]]) if (!ENDERECO_EMAIL.test(v) || v.length > 254) return { erro: `${nome} não é um endereço de e-mail válido` };
  const linhas = String(corpo ?? '').replace(/\r\n|\r/g, '\n').split('\n').map((l) => (l.startsWith('.') ? `.${l}` : l));
  return { texto: `From: ${de}\r\nTo: ${para}\r\nSubject: ${assunto}\r\n\r\n${linhas.join('\r\n')}\r\n.` };
}

export function criarConectores({ dadosDir = process.env.KOEMA_UI_DADOS, cofreInstancia, verificacao = null, agora = Date.now } = {}) {
  const base = dadosDir ? path.join(dadosDir, 'conectores') : null;
  const estadoPath = base ? path.join(base, 'estado.json') : null;
  const cofreUsado = cofreInstancia || cofre();
  const V = verificacao ?? (base ? criarVerificacao({ arquivo: path.join(base, 'verificacoes.json'), agora }) : null);
  // Estado inicial: tudo desligado e só leitura. Se houver arquivo de estado, lê; senão, começa vazio.
  let estado = {};
  if (estadoPath) {
    try { estado = JSON.parse(fs.readFileSync(estadoPath, 'utf8')); } catch { estado = {}; }
  }
  const salva = () => { if (!estadoPath) return; fs.mkdirSync(path.dirname(estadoPath), { recursive: true }); fs.writeFileSync(estadoPath, JSON.stringify(estado, null, 2), { mode: 0o600 }); };

  // Lista de conectores conhecidos (fixos): arquivos, email, agenda. Cada um tem tipo, nome, descrição.
  const CATALOGO = [
    { id: 'arquivos', tipo: 'arquivos', nome: 'Pastas locais', descricao: 'Lê e busca arquivos nas pastas que você escolher. Só leitura por padrão.' },
    { id: 'email', tipo: 'email', nome: 'E-mail (IMAP/SMTP)', descricao: 'Lê caixa de entrada por IMAP. Enviar passa pelo cartão de aprovação.' },
    { id: 'agenda', tipo: 'agenda', nome: 'Agenda (CalDAV/ICS)', descricao: 'Lê eventos por CalDAV ou arquivo ICS. Criar/editar evento passa pelo cartão.' },
  ];

  const get = (id) => estado[id] || { ligado: false, soLeitura: true, config: {} };
  const set = (id, valor) => { estado[id] = valor; salva(); };

  // ---------- Arquivos locais ----------
  const arquivosListar = () => {
    const cfg = get('arquivos').config || {};
    const raizes = Array.isArray(cfg.raizes) ? cfg.raizes.filter((p) => typeof p === 'string' && path.isAbsolute(p)) : [];
    return { conectado: get('arquivos').ligado, soLeitura: get('arquivos').soLeitura, raizes };
  };
  const arquivosAdicionarRaiz = async (corpo) => {
    const { raiz } = corpo || {};
    if (typeof raiz !== 'string' || !path.isAbsolute(raiz)) recusa(400, 'raiz precisa ser caminho absoluto');
    const resumo = `Adicionar a pasta ${raiz} ao conector de arquivos.`;
    exigeConfirmacao(corpo, resumo);
    const st = get('arquivos');
    const raizes = Array.isArray(st.config.raizes) ? [...st.config.raizes] : [];
    if (!raizes.includes(raiz)) raizes.push(raiz);
    set('arquivos', { ...st, config: { ...st.config, raizes } });
    return { feito: resumo, raizes };
  };
  const arquivosRemoverRaiz = async (corpo) => {
    const { raiz } = corpo || {};
    if (typeof raiz !== 'string') recusa(400, 'raiz ausente');
    const resumo = `Remover a pasta ${raiz} do conector de arquivos.`;
    exigeConfirmacao(corpo, resumo);
    const st = get('arquivos');
    const raizes = (st.config.raizes || []).filter((p) => p !== raiz);
    set('arquivos', { ...st, config: { ...st.config, raizes } });
    return { feito: resumo, raizes };
  };
  const arquivosBuscar = async (q) => {
    const termo = String(q.get('q') || '').trim();
    if (!termo) return { itens: [], aviso: 'termo de busca vazio' };
    const st = get('arquivos');
    if (!st.ligado) return { itens: [], aviso: 'conector de arquivos desligado' };
    const raizes = (st.config.raizes || []).filter((p) => fs.existsSync(p));
    const itens = [];
    const max = 200;
    const re = new RegExp(termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    for (const raiz of raizes) {
      const fila = [raiz];
      while (fila.length && itens.length < max) {
        const dir = fila.pop();
        let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
        for (const ent of entries) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) { if (!ent.name.startsWith('.') && ent.name !== 'node_modules') fila.push(full); continue; }
          if (re.test(ent.name) || re.test(full)) itens.push({ caminho: full, nome: ent.name, tamanho: tenta(() => fs.statSync(full).size, null) });
        }
      }
    }
    return { itens, raizes, termo };
  };
  const arquivosLer = async (q) => {
    const caminho = String(q.get('caminho') || '');
    if (!caminho || !path.isAbsolute(caminho)) recusa(400, 'caminho absoluto obrigatório');
    const st = get('arquivos');
    if (!st.ligado) recusa(403, 'conector de arquivos desligado');
    const raizes = st.config.raizes || [];
    if (!raizes.some((r) => caminho === r || caminho.startsWith(r + path.sep))) recusa(403, 'caminho fora das pastas liberadas');
    try {
      const stat = fs.statSync(caminho);
      if (!stat.isFile()) return { tipo: 'nao-arquivo', caminho };
      if (stat.size > 1024 * 1024) return { tipo: 'grande', caminho, tamanho: stat.size };
      const conteudo = fs.readFileSync(caminho, 'utf8');
      set('arquivos', { ...st, ultimo_uso: new Date(agora()).toISOString() });
      return { tipo: 'texto', caminho, tamanho: stat.size, conteudo };
    } catch (e) { recusa(500, `não deu para ler: ${e.message}`); }
  };

  // ---------- E-mail (IMAP leitura / SMTP envio) ----------
  // P1-3: certificado sempre validado (CA do sistema); texto puro só para este computador (ponte local, ex.: Proton Bridge) e só
  // com `tls: false` explícito. Para servidor de fora, sem TLS é recusado antes de abrir a conexão.
  const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
  const abre = ({ host, port, usaTls }) => {
    if (usaTls) return tls.connect({ host, port, servername: net.isIP(host) ? undefined : host });
    if (!LOOPBACK.has(String(host).toLowerCase())) throw new Error(`conexão sem TLS recusada: ${host} não é este computador (ligue o TLS)`);
    return net.connect({ host, port });
  };
  // LOGIN do IMAP em quoted string (RFC 3501): barra e aspas escapadas; CR, LF e NUL não entram (quebrariam o comando).
  const imapTexto = (v) => { const t = String(v ?? ''); if (/[\r\n\0]/.test(t)) throw new Error('usuário ou senha com quebra de linha ou caractere nulo: recusado'); return `"${t.replace(/[\\"]/g, '\\$&')}"`; };
  const imapConversar = async ({ host, port, usuario, senha, tls: usaTls, comando }) => new Promise((resolve) => {
    const linhas = [];
    let sock, login;
    try { login = `A001 LOGIN ${imapTexto(usuario)} ${imapTexto(senha)}`; sock = abre({ host, port, usaTls }); } catch (e) { resolve({ ok: false, erro: e.message, linhas }); return; }
    let buffer = '';
    const envia = (txt) => sock.write(txt + '\r\n');
    sock.setEncoding('utf8');
    sock.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\r\n')) >= 0) {
        const linha = buffer.slice(0, idx); buffer = buffer.slice(idx + 2);
        linhas.push(linha);
        if (/^\S+ (OK|BAD|NO)/.test(linha) && linhas.length > 3) { sock.end(); resolve({ ok: / OK/.test(linha), linhas }); return; }
      }
    });
    sock.on('error', (e) => { sock.destroy(); resolve({ ok: false, erro: e.message, linhas }); });
    sock.on('close', () => resolve({ ok: false, erro: 'fechado antes do fim', linhas }));
    setTimeout(() => {
      envia(login);
      setTimeout(() => {
        envia('A002 SELECT INBOX');
        setTimeout(() => {
          envia(comando || 'A003 SEARCH UNSEEN');
          setTimeout(() => { envia('A004 LOGOUT'); }, 400);
        }, 400);
      }, 400);
    }, 300);
  });

  // Onda 18e (P1-4): sem TLS direto (`tls: false`), a conexão começa em texto e SOBE para TLS com STARTTLS (certificado validado) antes de
  // qualquer AUTH ou mensagem. Servidor que não oferece STARTTLS: recusado antes do AUTH (a senha nunca sai em texto aberto). Só quem
  // não tem credencial E está neste computador pode seguir sem TLS.
  const smtpEnviar = async ({ host, port, usuario, senha, tls: usaTls, de, para, assunto, corpo }) => new Promise((resolve) => {
    const respostas = [], msg = mensagemSmtp({ de, para, assunto, corpo });
    if (msg.erro) { resolve({ ok: false, erro: msg.erro, respostas }); return; }
    const exigeStarttls = !usaTls && (Boolean(usuario) || !LOOPBACK.has(String(host).toLowerCase()));
    let sock;
    try { sock = exigeStarttls ? net.connect({ host, port }) : abre({ host, port, usaTls }); } catch (e) { resolve({ ok: false, erro: e.message, respostas }); return; }
    let buffer = '', estado = 'init', terminado = false, cifrado = Boolean(usaTls), ehlo = [];
    const envia = (txt) => sock.write(txt + '\r\n');
    const falha = (m) => { if (terminado) return; terminado = true; sock.destroy(); resolve({ ok: false, erro: m, respostas }); };
    const depoisDoEhlo = () => {
      if (!cifrado && exigeStarttls) {
        if (!ehlo.some((l) => /^250[- ]STARTTLS\b/i.test(l))) { falha('o servidor SMTP não oferece STARTTLS: envio recusado (a senha não vai em texto aberto)'); return; }
        estado = 'starttls'; envia('STARTTLS'); return;
      }
      if (usuario) { if (!cifrado) { falha('AUTH sem TLS recusado'); return; } estado = 'auth_user'; envia('AUTH LOGIN'); } else { estado = 'mail'; envia(`MAIL FROM:<${de}>`); }
    };
    const avanca = () => {
      if (terminado) return;
      const last = respostas[respostas.length - 1] || '';
      if (/^\d{3}-/.test(last)) { if (estado === 'ehlo') ehlo.push(last); return; } // resposta de várias linhas: age só na última
      switch (estado) {
        case 'init': if (last.startsWith('220')) { estado = 'ehlo'; ehlo = []; envia('EHLO local'); } else falha(`saudação: ${last}`); break;
        case 'ehlo': if (last.startsWith('250')) { ehlo.push(last); depoisDoEhlo(); } else falha(`EHLO: ${last}`); break;
        case 'starttls': if (last.startsWith('220')) sobe(); else falha(`STARTTLS recusado pelo servidor: ${last}`); break;
        case 'auth_user': if (last.startsWith('334')) { estado = 'auth_pass'; envia(Buffer.from(usuario).toString('base64')); } else falha(`AUTH user: ${last}`); break;
        case 'auth_pass': if (last.startsWith('334')) { estado = 'authed'; envia(Buffer.from(senha).toString('base64')); } else falha(`AUTH pass: ${last}`); break;
        case 'authed': if (last.startsWith('235')) { estado = 'mail'; envia(`MAIL FROM:<${de}>`); } else falha(`AUTH final: ${last}`); break;
        case 'mail': if (last.startsWith('250')) { estado = 'rcpt'; envia(`RCPT TO:<${para}>`); } else falha(`MAIL FROM: ${last}`); break;
        case 'rcpt': if (last.startsWith('250')) { estado = 'data_cmd'; envia('DATA'); } else falha(`RCPT TO: ${last}`); break;
        case 'data_cmd': if (last.startsWith('354')) { estado = 'data_body'; envia(msg.texto); } else falha(`DATA cmd: ${last}`); break;
        case 'data_body': if (last.startsWith('250')) { estado = 'quit'; envia('QUIT'); } else falha(`DATA body: ${last}`); break;
        case 'quit': if (last.startsWith('221')) { terminado = true; sock.end(); resolve({ ok: true, respostas }); } else falha(`QUIT: ${last}`); break;
      }
    };
    const liga = (s) => {
      s.setEncoding('utf8');
      s.on('data', (chunk) => {
        buffer += chunk;
        let idx;
        while ((idx = buffer.indexOf('\r\n')) >= 0) { const linha = buffer.slice(0, idx); buffer = buffer.slice(idx + 2); respostas.push(linha); avanca(); }
      });
      s.on('error', (e) => falha(e.message));
      s.on('close', () => { if (!terminado) { terminado = true; resolve({ ok: false, erro: 'fechado antes do fim', respostas }); } });
    };
    // STARTTLS: o mesmo socket vira TLS (certificado validado pela CA do sistema); o texto que chegou antes do aperto de mão é descartado
    const sobe = () => {
      const cru = sock; cru.removeAllListeners('data'); cru.removeAllListeners('close'); cru.removeAllListeners('error'); buffer = '';
      sock = tls.connect({ socket: cru, host, servername: net.isIP(host) ? undefined : host }); // host: é contra ele que o certificado é conferido
      liga(sock);
      sock.once('secureConnect', () => { cifrado = true; estado = 'ehlo'; ehlo = []; envia('EHLO local'); });
    };
    liga(sock);
  });

  const emailEstado = () => {
    const st = get('email');
    const cfg = st.config || {};
    return { conectado: st.ligado, soLeitura: st.soLeitura, imap: cfg.imap || null, smtp: cfg.smtp || null, temCredencial: false };
  };
  const emailConfigurar = async (corpo) => {
    const { imap, smtp } = corpo || {};
    for (const cfg of [imap, smtp].filter(Boolean)) {
      if (Object.keys(cfg).some((k) => !['host', 'port', 'tls'].includes(k))) recusa(400, 'Configuração de e-mail aceita só host, port e tls. Usuário e senha vão pelo botão de credencial, direto para o cofre.');
      if (typeof cfg.host !== 'string' || !/^[A-Za-z0-9.:[\]-]{1,253}$/.test(cfg.host) || !Number.isInteger(Number(cfg.port)) || Number(cfg.port) < 1 || Number(cfg.port) > 65535) recusa(400, 'Informe um servidor e uma porta válidos para IMAP/SMTP.');
    }
    const resumo = `Configurar e-mail: IMAP ${imap?.host || '?'}:${imap?.port || '?'} · SMTP ${smtp?.host || '?'}:${smtp?.port || '?'}.`;
    exigeConfirmacao(corpo, resumo);
    const st = get('email');
    set('email', { ...st, config: { ...(st.config || {}), ...(imap ? { imap } : {}), ...(smtp ? { smtp } : {}) } });
    return { feito: resumo };
  };
  const emailGuardarCredencial = async (corpo) => {
    const { usuario, senha } = corpo || {};
    if (!usuario || !senha) recusa(400, 'usuario e senha obrigatórios');
    const resumo = `Guardar credencial de e-mail para ${usuario} no cofre do sistema.`;
    exigeConfirmacao(corpo, resumo);
    const r = await cofreUsado.guardar('email', `${usuario}\n${senha}`);
    if (!r.ok) recusa(500, r.motivo);
    return { feito: resumo };
  };
  const emailTestarLeitura = async () => {
    const st = get('email');
    if (!st.ligado) return { ok: false, motivo: 'conector de e-mail desligado' };
    const cfg = st.config?.imap;
    if (!cfg?.host || !cfg?.port) return { ok: false, motivo: 'IMAP não configurado' };
    const cred = await cofreUsado.ler('email');
    if (!cred.ok) return { ok: false, motivo: cred.motivo };
    const [usuario, senha] = cred.segredo.split('\n');
    const r = await imapConversar({ host: cfg.host, port: Number(cfg.port), usuario, senha, tls: cfg.tls !== false, comando: 'A003 SEARCH UNSEEN' });
    if (r.ok) set('email', { ...st, ultimo_uso: new Date(agora()).toISOString() });
    return { ok: r.ok, linhas: (r.linhas || []).slice(0, 20), erro: r.erro };
  };
  const emailEnviar = async (corpo) => {
    const st = get('email');
    if (!st.ligado) recusa(403, 'conector de e-mail desligado');
    if (st.soLeitura) recusa(403, 'conector de e-mail em modo só leitura');
    const { para, assunto, texto } = corpo || {};
    if (!para || !assunto || !texto) recusa(400, 'para, assunto e texto obrigatórios');
    const cfg = st.config?.smtp;
    if (!cfg?.host || !cfg?.port) recusa(400, 'SMTP não configurado');
    const cred = await cofreUsado.ler('email');
    if (!cred.ok) recusa(403, cred.motivo);
    const [usuario] = cred.segredo.split('\n');
    const valida = mensagemSmtp({ de: usuario, para, assunto, corpo: texto });
    if (valida.erro) recusa(400, valida.erro);
    const resumo = `Enviar e-mail para ${para} · Assunto: ${assunto} · Tamanho: ${texto.length} caracteres.`;
    exigeConfirmacao(corpo, resumo);
    const r = await smtpEnviar({ host: cfg.host, port: Number(cfg.port), usuario, senha: cred.segredo.split('\n')[1], tls: cfg.tls !== false, de: usuario, para, assunto, corpo: texto });
    return { ok: r.ok, erro: r.erro, resumo };
  };

  // ---------- Agenda (CalDAV leitura / ICS leitura) ----------
  // Onda 18e (P1-4): Basic auth só vai por https; por http, só se o endereço for este computador escrito por extenso (127.0.0.1, localhost, ::1).
  const caldavPropfind = async ({ url, usuario, senha }) => new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { resolve({ ok: false, erro: 'endereço CalDAV inválido' }); return; }
    const usaTls = u.protocol === 'https:';
    if (!usaTls && (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname.toLowerCase()))) { resolve({ ok: false, erro: `credencial em http recusada (sem TLS recusada): ${u.hostname} não é este computador; use https` }); return; }
    let sock;
    try { sock = abre({ host: u.hostname, port: u.port || (usaTls ? 443 : 80), usaTls }); } catch (e) { resolve({ ok: false, erro: e.message }); return; }
    const body = `<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:getetag/><C:calendar-data/></D:prop></D:propfind>`;
    const req = `PROPFIND ${u.pathname || '/'} HTTP/1.1\r\nHost: ${u.host}\r\nDepth: 1\r\nContent-Type: application/xml; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nAuthorization: Basic ${Buffer.from(`${usuario}:${senha}`).toString('base64')}\r\nConnection: close\r\n\r\n${body}`;
    let buffer = '';
    sock.setEncoding('utf8');
    sock.on('data', (chunk) => { buffer += chunk; });
    sock.on('error', (e) => { sock.destroy(); resolve({ ok: false, erro: e.message }); });
    sock.on('close', () => {
      const idx = buffer.indexOf('\r\n\r\n');
      const head = idx >= 0 ? buffer.slice(0, idx) : buffer;
      const status = (head.match(/HTTP\/1\.[01] (\d+)/) || [])[1];
      resolve({ ok: status && status[0] === '2', status, corpo: idx >= 0 ? buffer.slice(idx + 4) : '', bruto: buffer });
    });
    // uma vez só: com TLS o socket emite 'connect' E 'secureConnect' (antes o PROPFIND saía duas vezes); o pedido espera o aperto de mão
    sock.once(sock.encrypted ? 'secureConnect' : 'connect', () => sock.write(req));
  });

  const icsLerArquivo = (caminho) => {
    if (!fs.existsSync(caminho)) return { ok: false, motivo: 'arquivo ICS não encontrado' };
    const txt = fs.readFileSync(caminho, 'utf8');
    const eventos = [];
    let dentro = false, ev = {};
    for (const linha of txt.split(/\r?\n/)) {
      if (linha === 'BEGIN:VEVENT') { dentro = true; ev = {}; continue; }
      if (linha === 'END:VEVENT') { dentro = false; if (ev.summary) eventos.push(ev); continue; }
      if (!dentro) continue;
      const m = linha.match(/^(SUMMARY|DTSTART|DTEND|UID):(.*)$/);
      if (m) ev[m[1].toLowerCase()] = m[2].trim();
    }
    return { ok: true, eventos, tamanho: txt.length };
  };

  const agendaEstado = () => {
    const st = get('agenda');
    const cfg = st.config || {};
    return { conectado: st.ligado, soLeitura: st.soLeitura, caldav: cfg.caldav || null, ics: cfg.ics || null };
  };
  const agendaConfigurar = async (corpo) => {
    const { caldav, ics } = corpo || {};
    if (caldav) { if (Object.keys(caldav).some((k) => k !== 'url')) recusa(400, 'CalDAV aceita só o endereço. Usuário e senha vão para o cofre pelo botão de credencial.'); normalizarBase(caldav.url, 'api', recusa); }
    if (ics && (Object.keys(ics).some((k) => k !== 'caminho') || typeof ics.caminho !== 'string' || !path.isAbsolute(ics.caminho))) recusa(400, 'ICS: informe somente o caminho absoluto do arquivo de calendário.');
    const resumo = `Configurar agenda: CalDAV ${caldav?.url || '(nenhum)'} · ICS ${ics?.caminho || '(nenhum)'}.`;
    exigeConfirmacao(corpo, resumo);
    const st = get('agenda');
    set('agenda', { ...st, config: { ...(st.config || {}), ...(caldav ? { caldav } : {}), ...(ics ? { ics } : {}) } });
    return { feito: resumo };
  };
  const agendaGuardarCredencial = async (corpo) => {
    const { usuario, senha } = corpo || {};
    if (!usuario || !senha) recusa(400, 'usuario e senha obrigatórios');
    const resumo = `Guardar credencial de agenda para ${usuario} no cofre do sistema.`;
    exigeConfirmacao(corpo, resumo);
    const r = await cofreUsado.guardar('agenda', `${usuario}\n${senha}`);
    if (!r.ok) recusa(500, r.motivo);
    return { feito: resumo };
  };
  const agendaLer = async () => {
    const st = get('agenda');
    if (!st.ligado) return { ok: false, motivo: 'conector de agenda desligado' };
    const cfg = st.config || {};
    const resultados = { caldav: null, ics: null };
    if (cfg.caldav?.url) {
      const cred = await cofreUsado.ler('agenda');
      if (!cred.ok) resultados.caldav = { ok: false, motivo: cred.motivo };
      else {
        const [usuario, senha] = cred.segredo.split('\n');
        resultados.caldav = await caldavPropfind({ url: cfg.caldav.url, usuario, senha });
      }
    }
    if (cfg.ics?.caminho) resultados.ics = icsLerArquivo(cfg.ics.caminho);
    if (resultados.caldav || resultados.ics) set('agenda', { ...st, ultimo_uso: new Date(agora()).toISOString() });
    return resultados;
  };

  // ---------- Liga/desliga e modo ----------
  const analiseNativa = (id) => {
    const cfg = get(id).config || {}, host = cfg.imap?.host || null, url = cfg.caldav?.url || (host ? `https://${host}` : undefined);
    const ferramentas = id === 'email' ? [{ nome: 'ler_email', descricao: 'Ler caixa de entrada por IMAP' }, { nome: 'send_email', descricao: 'Enviar mensagem por SMTP', anotacoes: { readOnlyHint: false } }] : [{ nome: id === 'agenda' ? 'ler_agenda' : 'ler_pasta', descricao: id === 'agenda' ? 'Ler calendário por CalDAV ou ICS' : 'Ler arquivos nas pastas escolhidas' }];
    return analisar({ pedido: { tipo: 'api', base: url, auth: id === 'arquivos' ? 'nenhuma' : 'credencial no cofre' }, ferramentas, quarentena: 'Conector nativo do app. Inspeção sem execução. Use Testar para a primeira leitura real; nenhum servidor ou pacote de terceiro é executado.' });
  };
  const listar = () => CATALOGO.map((c) => ({ ...c, ...(estado[c.id] || { ligado: false, soLeitura: true }), verificacao: V?.ver(`nativo:${c.id}`) ?? null }));
  const ligar = async (corpo) => {
    const { id } = corpo || {};
    if (!CATALOGO.find((c) => c.id === id)) recusa(400, 'conector desconhecido');
    const resumo = `Ligar o conector ${id}. Ele começa em modo só leitura.`;
    exigeConfirmacao(corpo, resumo);
    const st = get(id);
    const a = analiseNativa(id);
    if (a.veredito === 'nao_ligo') recusa(422, `Não ligo: ${a.cartao.riscos.join('; ')}. Corrija a configuração e tente novamente.`);
    V?.registrar(`nativo:${id}`, sha(JSON.stringify(st.config ?? {})), a, 'ligada com leitura; enviar permanece desligado');
    set(id, { ...st, ligado: true, soLeitura: true });
    return { feito: resumo };
  };
  const desligar = async (corpo) => {
    const { id } = corpo || {};
    if (!CATALOGO.find((c) => c.id === id)) recusa(400, 'conector desconhecido');
    const resumo = `Desligar o conector ${id}.`;
    exigeConfirmacao(corpo, resumo);
    const st = get(id);
    set(id, { ...st, ligado: false });
    return { feito: resumo };
  };
  const modo = async (corpo) => {
    const { id, soLeitura } = corpo || {};
    if (!CATALOGO.find((c) => c.id === id)) recusa(400, 'conector desconhecido');
    if (typeof soLeitura !== 'boolean') recusa(400, 'soLeitura precisa ser true/false');
    const resumo = `Mudar conector ${id} para ${soLeitura ? 'só leitura' : 'leitura e escrita'}.`;
    exigeConfirmacao(corpo, resumo);
    const st = get(id);
    set(id, { ...st, soLeitura });
    return { feito: resumo };
  };
  const remover = async (corpo = {}) => {
    const { id } = corpo; if (!CATALOGO.some((c) => c.id === id)) recusa(400, 'Conector desconhecido.');
    exigeConfirmacao(corpo, `Remover a configuração de ${id} e revogar a credencial dele no cofre. O conector volta desligado, só leitura. Arquivos e dados do serviço são preservados.`);
    if (id !== 'arquivos') { const r = await cofreUsado.apagar(id); if (!r.ok) recusa(503, 'Não consegui revogar a credencial. Ative o cofre e tente novamente.'); }
    set(id, { ligado: false, soLeitura: true, config: {} }); V?.esquecer(`nativo:${id}`); return { feito: `Configuração de ${id} removida; conector desligado.` };
  };

  return {
    listar, ligar, desligar, modo, remover,
    arquivos: { estado: arquivosListar, adicionarRaiz: arquivosAdicionarRaiz, removerRaiz: arquivosRemoverRaiz, buscar: arquivosBuscar, ler: arquivosLer },
    email: { estado: emailEstado, configurar: emailConfigurar, guardarCredencial: emailGuardarCredencial, testarLeitura: emailTestarLeitura, enviar: emailEnviar },
    agenda: { estado: agendaEstado, configurar: agendaConfigurar, guardarCredencial: agendaGuardarCredencial, ler: agendaLer },
    _interno: { get, set, cofre: cofreUsado },
  };
}
