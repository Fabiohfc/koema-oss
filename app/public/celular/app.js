// D1043 · Koema no celular: o celular é o HUB. Memórias e conversas ficam no IndexedDB deste aparelho (armazenamento persistente) e
// funcionam sem rede; cada destino (este computador, criado sozinho; ou um servidor próprio) recebe só as categorias marcadas.
// Nada é perguntado na primeira abertura: o nome do aparelho é gerado aqui e o destino "este computador" é o próprio endereço que abriu a página.
import { criarReplica, sincronizar } from '/celular/nucleo.mjs';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };

// ── IndexedDB ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const abrirBanco = () => new Promise((ok, falha) => {
  const p = indexedDB.open('koema-hub', 1);
  p.onupgradeneeded = () => { p.result.createObjectStore('registros', { keyPath: 'seq' }); p.result.createObjectStore('config', { keyPath: 'chave' }); };
  p.onsuccess = () => ok(p.result); p.onerror = () => falha(p.error);
});
const banco = await abrirBanco();
const tx = (loja, modo, fn) => new Promise((ok, falha) => { const t = banco.transaction(loja, modo); const r = fn(t.objectStore(loja)); t.oncomplete = () => ok(r?.result); t.onerror = () => falha(t.error); });
const lerTudo = (loja) => tx(loja, 'readonly', (s) => s.getAll());
const cfg = async (chave, padrao) => (await tx('config', 'readonly', (s) => s.get(chave)))?.valor ?? padrao;
const gravaCfg = (chave, valor) => tx('config', 'readwrite', (s) => s.put({ chave, valor }));

try { await navigator.storage?.persist?.(); } catch { /* o navegador decide; os dados continuam no aparelho */ }

let aparelho = await cfg('aparelho', null);
if (!aparelho) { aparelho = `cel-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`; await gravaCfg('aparelho', aparelho); }
const replica = criarReplica({ aparelho, iniciais: await lerTudo('registros'), persistir: (r, seq) => { void tx('registros', 'readwrite', (s) => s.put({ seq, r })); } });

const PADRAO = { id: 'computador', nome: 'Este computador', url: `${location.origin}/hub/sync`, categorias: ['memorias', 'conversas'], enviado: 0, cursor: 0 };
let destinos = await cfg('destinos', null);
if (!destinos) { destinos = [PADRAO]; await gravaCfg('destinos', destinos); }
const salvaDestinos = () => gravaCfg('destinos', destinos);

// ── sincronização ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const postar = (d) => async (url, corpo) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(d.chave ? { 'x-koema-hub-chave': d.chave } : {}) }, body: JSON.stringify(corpo), credentials: d.chave ? 'omit' : 'same-origin', signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status === 401 ? 'aparelho não autorizado neste destino' : `destino respondeu ${r.status}`);
  return r.json();
};
let rodando = false;
async function sincronizarTodos() {
  if (rodando || !navigator.onLine) { estado(); return; }
  rodando = true;
  try {
    for (let i = 0; i < destinos.length; i += 1) {
      const d = destinos[i];
      if (d.pausado || !d.categorias.length) continue;
      try { destinos[i] = { ...(await sincronizar(replica, d, postar(d))), erro: null }; }
      catch (e) { destinos[i] = { ...d, erro: String(e.message || e) }; }
    }
    await salvaDestinos();
  } finally { rodando = false; desenhar(); }
}

// ── tela ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let aberta = null;
const hora = (v) => new Date(Number(String(v).slice(0, 15))).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
const mensagensDe = (id) => replica.lista('mensagem').filter((m) => m.dados.conversa === id);
const esperando = () => aberta && mensagensDe(aberta).at(-1)?.dados?.papel === 'user';

function estado() {
  const s = $('#estado'), d = destinos.find((x) => x.id === 'computador');
  s.classList.toggle('erro', Boolean(!navigator.onLine || d?.erro));
  s.textContent = !navigator.onLine ? 'sem rede · tudo salvo aqui' : d?.erro ? `computador fora (${d.erro})` : esperando() ? 'Koema está respondendo…' : d?.ultima ? `sincronizado ${new Date(d.ultima.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'sincronizando…';
}

function desenhar() {
  estado();
  const conversas = replica.lista('conversa').reverse();
  $('#lista-conversas').replaceChildren(...conversas.map((c) => {
    const m = mensagensDe(c.id), u = m.at(-1);
    return el('li', {}, el('button', { className: 'abrir', onclick: () => { aberta = c.id; desenhar(); } }, el('strong', { textContent: c.dados.titulo || 'Conversa' }), el('br'), el('small', { textContent: `${u ? hora(u.v) : ''} · ${(u?.dados?.texto || '').slice(0, 90)}` })));
  }));
  $('#lista-conversas').hidden = Boolean(aberta);
  $('#conversa').hidden = !aberta;
  if (aberta) {
    const ol = $('#mensagens'), noFim = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 40;
    ol.replaceChildren(...mensagensDe(aberta).map((m) => el('li', { className: m.dados.papel === 'user' ? 'user' : '' }, m.dados.texto, el('small', { textContent: `${hora(m.v)}${m.por !== aparelho ? ` · ${m.dados.papel === 'user' ? 'escrita em' : 'por'} ${m.dados.por || m.por}` : ''}` }))));
    if (noFim) ol.scrollTop = ol.scrollHeight;
  }
  $('#lista-memorias').replaceChildren(...replica.lista('memoria').reverse().map((m) => el('li', {}, m.dados.texto, el('br'), el('small', { textContent: `${hora(m.v)} · ${m.por === aparelho ? 'este celular' : m.por} ` }), el('button', { className: 'pequeno', textContent: 'Apagar', onclick: () => { replica.apagar(m.id); desenhar(); void sincronizarTodos(); } }))));
  $('#lista-destinos').replaceChildren(...destinos.map((d, i) => el('li', {},
    el('strong', { textContent: d.nome }), el('br'),
    el('small', { textContent: d.erro ? `não respondeu: ${d.erro}` : d.ultima ? `última vez ${new Date(d.ultima.em).toLocaleTimeString('pt-BR')} · ${d.ultima.enviados} enviados, ${d.ultima.recebidos} recebidos` : 'ainda não sincronizou' }),
    el('div', { className: 'categorias' }, ...['memorias', 'conversas'].map((c) => el('label', {}, el('input', { type: 'checkbox', checked: d.categorias.includes(c), onchange: async (e) => {
      destinos[i] = { ...d, categorias: e.target.checked ? [...d.categorias, c] : d.categorias.filter((x) => x !== c), enviado: 0 }; await salvaDestinos(); desenhar(); void sincronizarTodos();
    } }), c === 'memorias' ? 'Memórias' : 'Conversas'))),
    d.id !== 'computador' ? el('button', { className: 'pequeno', textContent: 'Remover', onclick: async () => { destinos.splice(i, 1); await salvaDestinos(); desenhar(); } }) : '')));
  $('#sobre').textContent = `Este aparelho: ${aparelho} · ${replica.lista('memoria').length} memórias · ${replica.lista('conversa').length} conversas guardadas aqui.`;
}

for (const b of document.querySelectorAll('nav button')) b.onclick = () => {
  for (const x of document.querySelectorAll('nav button')) x.toggleAttribute('aria-current', x === b);
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== b.dataset.aba;
};
$('#voltar').onclick = () => { aberta = null; desenhar(); };
$('#escrever').onsubmit = (e) => {
  e.preventDefault();
  const t = $('#texto').value.trim(); if (!t) return;
  if (!aberta) aberta = replica.escrever('conversa', { titulo: t.slice(0, 60) }).id;
  replica.escrever('mensagem', { conversa: aberta, papel: 'user', texto: t, por: 'celular' });
  $('#texto').value = ''; desenhar(); void sincronizarTodos();
};
$('#nova-memoria').onsubmit = (e) => {
  e.preventDefault();
  const t = $('#memoria-texto').value.trim(); if (!t) return;
  replica.escrever('memoria', { texto: t }); $('#memoria-texto').value = ''; desenhar(); void sincronizarTodos();
};
$('#novo-destino').onsubmit = async (e) => {
  e.preventDefault();
  const url = $('#destino-url').value.trim();
  if (!/^https:\/\//.test(url)) return;
  destinos.push({ id: `srv-${Date.now().toString(36)}`, nome: new URL(url).host, url, chave: $('#destino-chave').value, categorias: ['memorias', 'conversas'], enviado: 0, cursor: 0 });
  await salvaDestinos(); e.target.reset(); desenhar(); void sincronizarTodos();
};
addEventListener('online', () => void sincronizarTodos());
addEventListener('offline', estado);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void sincronizarTodos(); });
setInterval(() => { if (!document.hidden) void sincronizarTodos(); }, 3000);
navigator.serviceWorker?.register('/celular/sw.js', { scope: '/celular/' }).catch(() => {});
desenhar();
void sincronizarTodos();
