// Onda 19d (seção 10, item 4) · conexão MCP REMOTA (por endereço, HTTP) para a conversa do app. JSON-RPC escrito à mão, sem SDK.
// Regras:
//   · nasce desligada e SEM consentimento: cada servidor pede um "sim" próprio, com o texto que diz que o DADO SAI DA MÁQUINA; o
//     consentimento vale para aquela definição (trocou o endereço, cai);
//   · a mesma trava dos motores de nuvem: conversa com marca de confidencial não chama servidor de fora (`nuvem(sessao)` vem da ponte,
//     com a mesma régua de fontes.mjs › exigeUso), e chamada sem conversa identificada também não;
//   · fora desta máquina só por https; nunca segue redirecionamento (a credencial iria junto); nunca devolve nem registra o corpo de erro;
//   · a credencial mora no cofre: token fixo (Bearer) ou o par do OAuth (código de autorização + PKCE, cliente público).
// Streamable HTTP e SSE legado usam leitura incremental, com limite de bytes e prazo.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta } from '../onda2/comum.mjs';
import { normalizarBase } from '../fontes/fontes.mjs';
import { idDeMcp } from '../cofre/cofre.mjs';
import { criarOAuth } from '../conexoes/oauth.mjs';
import { lerEventos, lerTextoLimitado, transporteSse } from './eventos.mjs';

export const SAI_DA_MAQUINA = 'DADO SAI DA MÁQUINA';
const curto = (s, n) => limpa(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);
const VISIVEL = /^[\x21-\x7e]{1,400}$/;

export function criarRemoto({ arquivo, cofre, buscar = fetch, agora = Date.now, nuvem = () => null, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, limites = {} } = {}) {
  if (!arquivo || !cofre) throw new Error('criarRemoto: informe o arquivo dos consentimentos e o cofre');
  const L = { resposta: 4 << 20, oauthMs: 5 * 60e3, descobertaMs: 8000, ...limites };
  const oauthComum = criarOAuth({ cofre, id: idDeMcp, buscar, agora, timeout: L.descobertaMs, loginMs: L.oauthMs }), transportes = new Set();
  const le = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  const shaDe = (pedido) => sha(JSON.stringify(pedido)).slice(0, 16);
  const destino = (pedido) => { const { base, local } = normalizarBase(pedido?.url, 'api', recusa); return { url: base, local, host: new URL(base).host, origem: new URL(base).origin }; };
  const consentida = (nome, pedido) => le()[nome]?.sha === shaDe(pedido);
  const credencial = async (nome) => { const c = await cofre.ler(idDeMcp(nome)); if (!c.ok) return null; const j = c.segredo.startsWith('{') ? tenta(() => JSON.parse(c.segredo), null) : null; return j?.t === 'oauth' ? j : { t: 'token', access: c.segredo }; };
  const semRedirecionar = (r) => { if (r.status >= 300 && r.status < 400) throw new Error('o endereço redirecionou para outro lugar: nada foi seguido'); return r; };
  const renova = (nome, c) => oauthComum.renovar(nome, c);

  return {
    limites: L,
    destino, consentida,
    /** O que a tela mostra de uma conexão por endereço (nunca a credencial). */
    async vista(nome, pedido) {
      const d = tenta(() => destino(pedido), null);
      if (!d) return { nome, endereco: null, invalida: 'endereço recusado: fora desta máquina só por https, sem usuário, senha nem parâmetros' };
      const c = await credencial(nome).catch(() => null);
      return { nome, endereco: limpa(d.url), host: d.host, local: d.local, rotulo: d.local ? 'nesta máquina' : SAI_DA_MAQUINA, consentida: consentida(nome, pedido), credencial: c ? (c.t === 'oauth' ? 'oauth' : 'token') : 'nenhuma', login_em_curso: oauthComum.ativo(nome) };
    },
    // Consentimento por servidor: o texto exato diz para onde o dado vai. Tirar o consentimento não pede confirmação.
    consentir(c = {}, pedido) {
      const d = destino(pedido), sim = c.consentida === true ? true : c.consentida === false ? false : recusa(400, 'consentida: verdadeiro ou falso');
      if (sim) exigeConfirmacao(c, [`Consentir que a conversa do app use a conexão MCP "${c.nome}", que fica em ${limpa(d.url)}.`,
        d.local ? 'O endereço é desta máquina: o dado não sai dela por esta conexão (o app não sabe o que o servidor faz depois).'
          : `${SAI_DA_MAQUINA}: os argumentos de cada chamada (o que a Koema escrever neles, tirado da conversa) são enviados a ${d.host}, fora deste computador.`,
        'Conversa confidencial nunca usa esta conexão. Cada ferramenta continua pedindo cartão. O consentimento vale só para este endereço: se ele mudar, cai.'].join('\n'));
      const e = le(); if (sim) e[c.nome] = { sha: shaDe(pedido), em: new Date(agora()).toISOString() }; else delete e[c.nome];
      grava(e);
      return { feito: `MCP: ${sim ? 'consentimento dado para' : 'consentimento retirado de'} "${c.nome}" (${d.local ? 'nesta máquina' : `fora desta máquina, ${d.host}`})`, nome: c.nome, consentida: sim };
    },
    exigeConsentida(nome, pedido) { if (!consentida(nome, pedido)) recusa(409, `a conexão "${nome}" é por endereço e ainda não tem o seu consentimento: consinta primeiro em Conexões (MCP)`); return destino(pedido); },
    /** A trava de nuvem para UMA chamada: conversa fechada para a nuvem (confidencial) ou sem conversa → motivo; senão null. */
    barra(sessao) { return typeof sessao !== 'string' || !sessao ? 'chamada sem conversa identificada' : tenta(() => nuvem(sessao) || null, 'não deu para conferir a conversa'); },
    // Token fixo (Bearer): vai direto para o cofre. `token: null` apaga a credencial (token ou OAuth).
    async token(c = {}, pedido) {
      destino(pedido);
      if (c.token === null) { const a = await cofre.apagar(idDeMcp(c.nome)); if (!a.ok) recusa(502, `a credencial não saiu do cofre (${a.motivo})`); return { feito: `MCP: credencial de "${c.nome}" apagada do cofre`, nome: c.nome }; }
      if (typeof c.token !== 'string' || c.token.length < 8 || c.token.length > 400 || !VISIVEL.test(c.token)) recusa(400, 'token: de 8 a 400 caracteres, sem espaço');
      const g = await cofre.guardar(idDeMcp(c.nome), c.token, c.nome); if (!g.ok) recusa(503, `não disponível: cofre (${g.motivo}). O token não foi guardado em lugar nenhum`);
      return { feito: `MCP: token de "${c.nome}" guardado no cofre (não fica no app)`, nome: c.nome };
    },
    // OAuth 2.1 para cliente público: descoberta (RFC 8414), registro dinâmico quando o servidor oferece (RFC 7591), código de autorização
    // com PKCE S256 e volta por um ouvinte próprio em 127.0.0.1 (RFC 8252). A resposta traz o endereço que a pessoa abre no navegador.
    async oauth(c = {}, pedido) {
      const d = this.exigeConsentida(c.nome, pedido), config = c.config ?? await oauthComum.descobrir(d.url);
      return oauthComum.iniciar({ ...c, config: { ...config, ...(c.client_id ? { client_id: c.client_id } : {}) } });
    },
    /** O transporte de uma conexão ligada: `pede(método, parâmetros, prazo, notificação?)` → o `result` do JSON-RPC, ou lança. */
    transporte(nome, pedido) {
      const d = destino(pedido); let seq = 0, sessaoMcp = null;
      const semCredencial = async (resultado) => {
        const c = await credencial(nome), segredos = [c?.access, c?.refresh, c?.client_secret].filter((s) => typeof s === 'string' && s.length >= 4);
        return JSON.parse(JSON.stringify(resultado ?? null, (_k, v) => typeof v === 'string' ? segredos.reduce((s, segredo) => s.split(segredo).join('•••'), v) : v));
      };
      const legado = transporteSse({ url: d.url, buscar, teto: L.resposta, cabecalhos: async () => { const c = await oauthComum.acesso(nome) ?? await credencial(nome); return c ? { authorization: `Bearer ${c.access}` } : {}; } });
      transportes.add(legado);
      const manda = async (corpo, prazo, c) => buscar(d.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(prazo), body: JSON.stringify(corpo),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(sessaoMcp ? { 'mcp-session-id': sessaoMcp } : {}), ...(c ? { authorization: `Bearer ${c.access}` } : {}) } });
      const chama = async (method, params, prazo, notificacao = false) => {
        const corpo = { jsonrpc: '2.0', ...(notificacao ? {} : { id: ++seq }), method, ...(params ? { params } : {}) };
        if (pedido.transporte === 'sse' || /\/sse\/?$/.test(new URL(d.url).pathname)) {
          const m = await legado(corpo, prazo); if (notificacao) return null;
          if (m.error) throw new Error('a conexão SSE devolveu erro'); return semCredencial(m.result);
        }
        let c = await credencial(nome);
        if (c?.t === 'oauth' && c.expira && c.expira - agora() < 30e3) c = await renova(nome, c).catch(() => c);
        let r;
        try { r = await manda(corpo, prazo, c); if (r.status === 401 && c?.t === 'oauth') { const n = await renova(nome, c).catch(() => null); if (n) r = await manda(corpo, prazo, n); } }
        catch (e) { throw new Error(e?.name === 'TimeoutError' ? `tempo limite (${Math.round(prazo / 1000)} s) em ${method}` : 'não consegui falar com o endereço'); }
        semRedirecionar(r);
        if (r.status === 401 || r.status === 403) throw new Error(c ? 'o endereço recusou a credencial' : 'o endereço pede uma credencial: guarde um token ou entre com OAuth');
        if (!r.ok) throw new Error(`o endereço respondeu ${r.status}`);
        const s = r.headers.get('mcp-session-id'); if (s && VISIVEL.test(s)) sessaoMcp = s;
        if (notificacao) return null;
        if (/text\/event-stream/i.test(r.headers.get('content-type') || '')) {
          const m = await lerEventos(r.body, ({ dados }) => { const x = tenta(() => JSON.parse(dados), null); return x?.id === corpo.id ? x : undefined; }, L.resposta);
          if (m.error) throw new Error('a conexão devolveu erro'); return semCredencial(m.result);
        }
        const texto = await lerTextoLimitado(r.body, L.resposta);
        if (texto.length > L.resposta) throw new Error('a resposta veio grande demais');
        const m = /text\/event-stream/i.test(r.headers.get('content-type') || '')
          ? texto.split(/\r?\n\r?\n/).map((ev) => tenta(() => JSON.parse(ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')), null)).find((x) => x?.id === corpo.id)
          : tenta(() => JSON.parse(texto), null);
        if (!m || m.id !== corpo.id) throw new Error('a resposta não é JSON-RPC deste pedido');
        if (m.error) throw new Error('a conexão devolveu erro');
        return semCredencial(m.result);
      };
      chama.encerrar = () => { legado.encerrar(); transportes.delete(legado); };
      return chama;
    },
    encerrar() { oauthComum.encerrar(); for (const t of transportes) t.encerrar(); transportes.clear(); },
  };
}
