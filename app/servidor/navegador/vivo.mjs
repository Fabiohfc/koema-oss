// Onda 19c (seção 12) · o navegador do agente AO VIVO: quem está no controle (agente, pausado, dono), a regra de sites (uma vez, sempre,
// nunca), a aprovação de download e de envio de formulário, e a gravação dos passos de cada sessão (ordem, hora, ação, print).
// A regra é aplicada NO SERVIDOR: antes de `navegador_abrir` e, pelo portão do CDP (navegador.mjs), em toda navegação de documento que a
// própria página dispare (clique, redirecionamento, janela nova). Nada aqui confia no modelo nem na página.
// Tudo o que ALARGA permissão (permitir site, download, formulário, desbloquear, devolver o controle ao agente) passa pela confirmação em
// dois tempos do app; o que APERTA (pausar, assumir, negar, bloquear) vale na hora.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as navReal from './navegador.mjs';
import { amostraContexto, compararContexto, filtrarRecibo } from './recibo.mjs';
import { exigeConfirmacao, recusa, tenta, limpa } from '../onda2/comum.mjs';
import { ACAO_REPO_PUBLICO } from '../harness/ferramentas.mjs';
import { ORIGENS_REPO_PUBLICO } from './repositorio_publico.mjs';

const HOST_OK = /^[a-z0-9.\-:[\]]{1,253}$/, ID_SESSAO = /^\d{10,16}$/;
const TETO = Object.freeze({ sites: 200, pedidos: 20, sessoes: 10, prints: 200 });
const GESTOS_AGENTES = new Set(['navegador_abrir', 'navegador_clicar', 'navegador_digitar']);
/** O "site" de um endereço: o nome do servidor (sem porta); arquivo deste computador é um site só. null = não é endereço de página. */
export function hostDe(url) {
  try { const u = new URL(String(url)); return u.protocol === 'file:' ? 'arquivo-local' : u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null; } catch { return null; }
}
const casa = (host, lista) => lista.some((h) => host === h || host.endsWith(`.${h}`));

// `ligado`: a chave do navegador do agente (Configurações). Desligada, nem o dono abre página por aqui: o navegador fica fechado.
export function criarNavegadorVivo({ dados, nav = navReal, agora = Date.now, prazoMs = 120000, proprios = [], ligado = () => true }) {
  const arqSites = path.join(dados, 'navegador_sites.json'), dirSessoes = path.join(dados, 'navegador-sessoes');
  const naSessao = new Set(), pedidos = new Map();
  let controle = 'agente', grav = null, ultimaSessao = nav.sessaoAtual()?.id ?? null, revisao = 0;
  const sincronizarSessao = () => {
    const atual = nav.sessaoAtual()?.id ?? null;
    if (ultimaSessao && atual !== ultimaSessao) naSessao.clear();
    ultimaSessao = atual;
  };

  const lerSites = () => {
    const d = tenta(() => JSON.parse(fs.readFileSync(arqSites, 'utf8')), null) || {};
    const l = (x) => (Array.isArray(x) ? [...new Set(x.filter((h) => typeof h === 'string' && HOST_OK.test(h)))].slice(0, TETO.sites) : []);
    return { sempre: l(d.sempre), nunca: l(d.nunca) };
  };
  const gravaSites = (s) => { fs.mkdirSync(dados, { recursive: true }); fs.writeFileSync(`${arqSites}.tmp`, JSON.stringify(s, null, 1), { mode: 0o600 }); fs.renameSync(`${arqSites}.tmp`, arqSites); };
  const muda = (host, para) => { const s = lerSites(); s.sempre = s.sempre.filter((h) => h !== host); s.nunca = s.nunca.filter((h) => h !== host); if (para) s[para].push(host); gravaSites(s); };

  /** A regra para um endereço. "nunca" ganha de "sempre"; o próprio app nunca abre no navegador do agente (ele clicaria nos cartões dele). */
  function regra(url) {
    sincronizarSessao();
    const host = hostDe(url);
    if (!host) return { host: null, regra: 'invalido' };
    if (tenta(() => proprios.includes(new URL(url).host), false)) return { host, regra: 'app' };
    const s = lerSites();
    return { host, regra: casa(host, s.nunca) ? 'nunca' : casa(host, s.sempre) ? 'sempre' : naSessao.has(host) ? 'sessao' : 'perguntar' };
  }

  function repoBloqueado() {
    return ORIGENS_REPO_PUBLICO.map(regra).find(x => x.regra === 'nunca' || x.regra === 'app')?.host ?? null;
  }

  // ── gravação de passos: <dados>/navegador-sessoes/<id>/passos.jsonl + NNN.jpg. Nunca o texto da página nem o que foi digitado.
  const podar = () => tenta(() => { for (const velha of fs.readdirSync(dirSessoes).filter((n) => ID_SESSAO.test(n)).sort().slice(0, -TETO.sessoes)) fs.rmSync(path.join(dirSessoes, velha), { recursive: true, force: true }); });
  const antes = []; // passos dados com o navegador fechado, à espera da próxima sessão
  let fila = Promise.resolve(); // um passo por vez: o arquivo sai na ordem em que as coisas aconteceram, sem buraco na numeração
  // Uma decisão resolve o portão antes de Fetch continuar/encerrar o pedido CDP.
  // Não mandar captureScreenshot no meio dessa cadeia: o compositor pode ficar
  // esperando o documento ainda retido. Ceder um ciclo deixa a continuação sair.
  const ceder = () => new Promise((ok) => setImmediate(ok));
  const passo = (p) => (fila = fila.then(async () => { await ceder(); return grava(p); }));
  const observacao = (antes, ok) => {
    if (!antes) return {};
    const depois = amostraContexto(nav), id = tenta(() => nav.sessaoAtual()?.id, null);
    if (!id || (depois.id !== undefined && depois.id !== id)) return {};
    return { recibo: compararContexto(antes, depois, ok), sessaoDoRecibo: id };
  };
  async function grava({ quem, acao, alvo = '', detalhe, ok = true, erro, recibo, sessaoDoRecibo }) {
    try {
      const sa = nav.sessaoAtual();
      // Onda 22: sem navegador aberto não há sessão; o passo espera (até 20) e entra no começo da próxima sessão, sem print. Assumir antes de abrir não some do histórico.
      if (!sa) { if (antes.length < 20) antes.push({ em: new Date(agora()).toISOString(), quem, acao, alvo: limpa(String(alvo)).slice(0, 300), ok }); return; }
      if (!grav || grav.id !== sa.id) {
        grav = { id: sa.id, dir: path.join(dirSessoes, sa.id), n: 0 }; fs.mkdirSync(grav.dir, { recursive: true, mode: 0o700 }); podar();
        for (const a of antes.splice(0)) fs.appendFileSync(path.join(grav.dir, 'passos.jsonl'), JSON.stringify({ n: ++grav.n, ...a, url: '', print: null }) + '\n', { mode: 0o600 });
      }
      const g = grav, n = ++g.n; let print = null;
      const contexto = sessaoDoRecibo === g.id ? filtrarRecibo(recibo) : null;
      if (n <= TETO.prints) {
        let b64 = null;
        // Uma troca de documento/aba pode invalidar a primeira captura. Repetir
        // uma vez, na mesma sessão; nunca usar um print antigo como se fosse novo.
        for (let i = 0; i < 2 && !b64 && nav.sessaoAtual()?.id === g.id; i++) {
          if (i) await ceder();
          b64 = await Promise.resolve().then(() => nav.capturar()).catch(() => null);
        }
        if (b64 && nav.sessaoAtual()?.id === g.id) { print = `${String(n).padStart(3, '0')}.jpg`; fs.writeFileSync(path.join(g.dir, print), Buffer.from(b64, 'base64'), { mode: 0o600 }); }
      }
      const em = new Date(agora()).toISOString();
      fs.appendFileSync(path.join(g.dir, 'passos.jsonl'), JSON.stringify({ n, em, quem, acao, alvo: limpa(String(alvo)).slice(0, 300), ...(detalhe ? { detalhe } : {}),
        url: nav.mascararUrl(nav.urlAtual()), ok, ...(erro ? { erro: limpa(String(erro)).slice(0, 200) } : {}), print, ...(contexto ? { recibo: contexto } : {}) }) + '\n', { mode: 0o600 });
      return { sessao: g.id, n, em, acao, ok };
    } catch { /* gravar nunca derruba a ação */ }
  }
  const dirDe = (id) => (ID_SESSAO.test(String(id)) ? path.join(dirSessoes, String(id)) : recusa(400, 'sessão inválida'));
  const passosDe = (id, dir = dirDe(id)) => tenta(() => fs.readFileSync(path.join(dir, 'passos.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => {
    const { recibo, ...p } = JSON.parse(l), contexto = filtrarRecibo(recibo);
    return contexto ? { ...p, recibo: contexto } : p;
  }).sort((a, b) => a.n - b.n), []);

  // ── pedidos que esperam o dono (site, download, formulário). Sem resposta no prazo = negado.
  function fecha(id, escolha, por = 'dono') {
    const p = pedidos.get(id); if (!p) return false;
    clearTimeout(p.timer); pedidos.delete(id); p.resolve(escolha);
    void passo({ quem: por, acao: `${p.tipo}: ${({ uma_vez: 'permitido uma vez', sempre: 'permitido sempre', nunca: 'bloqueado', permitir: 'permitido', negar: por === 'sistema' ? 'negado (sem resposta no prazo)' : 'negado' })[escolha]}`, alvo: p.nome ? `${p.nome} · ${p.host}` : p.host, ok: !['negar', 'nunca'].includes(escolha) });
    return true;
  }
  function pedir(tipo, dado) {
    const chave = `${tipo}:${dado.host}:${tipo === 'site' ? '' : dado.url}`;
    for (const p of pedidos.values()) if (p.chave === chave) return p.promessa; // o mesmo pedido não empilha
    if (pedidos.size >= TETO.pedidos) return Promise.resolve('negar');
    const id = crypto.randomBytes(8).toString('hex'); let resolve;
    const promessa = new Promise((r) => { resolve = r; });
    const timer = setTimeout(() => fecha(id, 'negar', 'sistema'), prazoMs);
    pedidos.set(id, { id, chave, tipo, ...dado, em: agora(), resolve, timer, promessa });
    return promessa;
  }

  /** Pode navegar para `url`? Espera o dono quando o site é novo ou quando é envio de formulário. */
  async function autorizar(url, { principal = true, metodo = 'GET', formulario = false } = {}) {
    if (!ligado()) return { ok: false, motivo: 'o navegador do agente está desligado' };
    if (controle === 'pausado') return { ok: false, motivo: 'o navegador do agente está pausado' };
    const inicio = revisao;
    const r = regra(url), visto = nav.mascararUrl(url);
    if (r.regra === 'app') return { ok: false, motivo: 'o navegador do agente não abre o próprio app' };
    if (r.regra === 'invalido') return principal ? { ok: false, motivo: 'endereço que não é página (só http, https ou arquivo local)' } : { ok: true };
    if (r.regra === 'nunca') return { ok: false, motivo: `site bloqueado pelo dono: ${r.host}` };
    if (r.regra === 'perguntar' && principal) {
      const e = await pedir('site', { host: r.host, url: visto });
      if (inicio !== revisao || !ligado() || regra(url).regra === 'nunca') return { ok: false, motivo: 'a permissão mudou enquanto o pedido aguardava' };
      if (e === 'uma_vez') naSessao.add(r.host); else if (e === 'sempre') muda(r.host, 'sempre'); else { if (e === 'nunca') muda(r.host, 'nunca'); return { ok: false, motivo: `o dono não permitiu o site ${r.host}` }; }
    }
    if ((formulario || !['GET', 'HEAD', 'OPTIONS'].includes(String(metodo).toUpperCase())) && (await pedir('formulario', { host: r.host, url: visto })) !== 'permitir') return { ok: false, motivo: `o dono não aprovou o envio do formulário para ${r.host}` };
    if (inicio !== revisao || !ligado() || regra(url).regra === 'nunca') return { ok: false, motivo: 'a permissão mudou enquanto o pedido aguardava' };
    return { ok: true };
  }
  const portao = {
    navegacao: async (x) => { const a = await autorizar(x.url, x); if (!a.ok) void passo({ quem: 'sistema', acao: 'navegação barrada', alvo: nav.mascararUrl(x.url), ok: false, erro: a.motivo }); return a.ok ? 'seguir' : 'barrar'; },
    download: async ({ url, nome }) => {
      const r = regra(url), inicio = revisao;
      if (!ligado() || controle === 'pausado' || !r.host || ['nunca', 'app', 'invalido'].includes(r.regra)) return false;
      const escolha = await pedir('download', { host: r.host, url: nav.mascararUrl(url), nome });
      return escolha === 'permitir' && inicio === revisao && ligado() && regra(url).regra !== 'nunca';
    },
    aviso: (tipo, d = {}) => void passo({ quem: 'sistema', acao: ({ aba_nova: 'aba nova', aba_fechada: 'aba fechada (sem portão)', download: 'download iniciado', download_barrado: 'download barrado (sem aprovação)' })[tipo] || tipo, alvo: d.nome || d.url || d.motivo || '', ok: tipo === 'aba_nova' || tipo === 'download' }),
  };

  const TEXTO = {
    site: (p, e) => `${e === 'sempre' ? `Permitir SEMPRE que o navegador do agente abra ${p.host} (e subdomínios), sem perguntar de novo.` : `Permitir que o navegador do agente abra ${p.host} até o navegador fechar.`}\nEndereço pedido: ${p.url}\nO que a página mostrar continua sendo conteúdo de fora.`,
    download: (p) => `Baixar o arquivo "${p.nome}" de ${p.host} para a pasta de downloads do navegador do app.\nEndereço: ${p.url}\nO arquivo não é aberto nem executado pelo app.`,
    formulario: (p) => `Enviar um formulário para ${p.host}.\nEndereço: ${p.url}\nO que foi preenchido na página segue junto.`,
  };
  const PARADO = () => (controle === 'pausado' ? 'o navegador do agente está pausado pelo dono' : 'o dono assumiu o controle do navegador');

  return {
    portao, regra, autorizar, passo,
    estado() {
      sincronizarSessao();
      const sa = nav.sessaoAtual(), lista = sa ? nav.abas() : [], s = lerSites();
      return { controle, aberto: Boolean(sa), aba: lista.find((a) => a.ativa) || null, abas: lista,
        pedidos: [...pedidos.values()].map(({ id, tipo, host, url, nome, em }) => ({ id, tipo, host, url, ...(nome ? { nome } : {}), em, vence_em: em + prazoMs })),
        sites: { sempre: s.sempre, nunca: s.nunca, uma_vez: [...naSessao] }, gravando: sa && grav?.id === sa.id ? { id: grav.id, passos: grav.n } : null };
    },
    async print() { const b = nav.sessaoAtual() ? await Promise.resolve(nav.capturar()).catch(() => null) : null; return { imagem: b ? `data:image/jpeg;base64,${b}` : null }; },
    leituras: () => ({ console: nav.lerConsole(80), rede: nav.lerRede(80) }),
    /** Pausar e assumir valem na hora; devolver ao agente pede confirmação. Pausar nega o que estava esperando resposta. */
    controlar(c = {}) {
      if (!['agente', 'pausado', 'dono'].includes(c.modo)) recusa(400, '"modo" tem de ser agente, pausado ou dono');
      if (c.modo === 'agente' && controle !== 'agente') exigeConfirmacao(c, 'Devolver o controle do navegador ao agente: a conversa volta a poder abrir, ler, clicar e digitar (cada ação com o seu cartão).');
      controle = c.modo;
      revisao++;
      if (controle === 'pausado') for (const id of [...pedidos.keys()]) fecha(id, 'negar');
      void passo({ quem: 'dono', acao: ({ agente: 'devolveu o controle ao agente', pausado: 'pausou o navegador', dono: 'assumiu o controle' })[controle] });
      return { feito: ({ agente: 'controle devolvido ao agente', pausado: 'navegador do agente pausado: nenhuma ação nova roda', dono: 'você assumiu o controle: o agente espera' })[controle], controle };
    },
    fechar() {
      revisao++;
      for (const id of [...pedidos.keys()]) fecha(id, 'negar');
      naSessao.clear();
      nav.fecharSessao?.();
      ultimaSessao = null;
    },
    responder(c = {}) {
      const p = pedidos.get(c.id) || recusa(404, 'este pedido já foi respondido ou venceu');
      const validas = p.tipo === 'site' ? ['uma_vez', 'sempre', 'nunca', 'negar'] : ['permitir', 'negar'];
      if (!validas.includes(c.escolha)) recusa(400, `escolha inválida para ${p.tipo}`);
      if (!['negar', 'nunca'].includes(c.escolha)) exigeConfirmacao(c, TEXTO[p.tipo](p, c.escolha));
      fecha(p.id, c.escolha);
      return { feito: ['negar', 'nunca'].includes(c.escolha) ? (c.escolha === 'nunca' ? `${p.host} bloqueado` : 'negado') : 'permitido' };
    },
    /** Lista de sites: bloquear e tirar de "sempre" valem na hora; desbloquear pede confirmação. */
    sites(c = {}) {
      const host = hostDe(/^[a-z]+:\/\//i.test(String(c.site || '')) ? c.site : `http://${String(c.site || '').trim()}`);
      if (!host || !HOST_OK.test(host)) recusa(400, 'informe o site (ex.: exemplo.com)');
      if (c.acao === 'bloquear') { muda(host, 'nunca'); naSessao.delete(host); return { feito: `${host} bloqueado: o navegador do agente não abre mais este site` }; }
      if (c.acao !== 'tirar') recusa(400, '"acao" tem de ser bloquear ou tirar');
      if (lerSites().nunca.includes(host)) exigeConfirmacao(c, `Desbloquear ${host}: o navegador do agente volta a poder pedir para abrir este site (pergunta antes).`);
      muda(host, null); naSessao.delete(host);
      return { feito: `${host} saiu da lista: volta a perguntar` };
    },
    /** Visualização para a tela autenticada. Não é método do efeito registrado no harness. */
    async lerPainel() {
      if (!ligado()) return recusa(403, 'o navegador do agente está desligado em Configurações');
      if (controle !== 'dono') return recusa(409, 'assuma o controle antes de ler a aba');
      const id = nav.sessaoAtual()?.id, url = nav.urlAtual(), rev = revisao;
      if (!id) return recusa(409, 'o navegador não está aberto');
      const aba = () => nav.abas().find(a => a.ativa)?.id;
      const ativa = aba();
      const permitida = () => !['app', 'nunca', 'invalido', 'perguntar'].includes(regra(url).regra);
      if (!/^https?:\/\//i.test(String(url || '')) || !permitida()) return recusa(403, 'esta aba não está autorizada para leitura');
      const mesma = () => ligado() && controle === 'dono' && revisao === rev && nav.sessaoAtual()?.id === id && nav.urlAtual() === url && aba() === ativa && permitida();
      const resultado = await nav.lerTexto();
      if (!mesma()) return recusa(409, 'a aba ou a permissão mudou durante a leitura');
      if (resultado?.ok === false || typeof resultado?.texto !== 'string') return recusa(409, 'não foi possível ler esta aba');
      const recibo = await passo({ quem: 'dono', acao: 'leu', ok: true });
      if (!mesma()) return recusa(409, 'a aba ou a permissão mudou durante a leitura');
      return { feito: 'leu', ...(recibo ? { recibo } : {}), visualizacao: { tipo: 'texto-externo', texto: resultado.texto.slice(0, 4000) } };
    },
    /** Gestos do dono no navegador do agente; só quando ele assumiu o controle. A regra de sites vale para ele também. */
    async gesto(c = {}) {
      if (!ligado()) recusa(403, 'o navegador do agente está desligado em Configurações');
      if (controle !== 'dono') recusa(409, 'assuma o controle antes de mexer no navegador do agente');
      if (!nav.sessaoAtual() && c.tipo !== 'ir') recusa(409, 'o navegador do agente não está aberto');
      const faz = (executar, acao, alvo) => {
        const antes = amostraContexto(nav);
        const fim = async r => {
          const ok = r?.ok !== false;
          const recibo = await passo({ quem: 'dono', acao, alvo, ok, erro: r?.erro, ...observacao(antes, ok) });
          if (!ok) return recusa(409, r.erro || 'não deu');
          return { feito: acao, ...(recibo ? { recibo } : {}) };
        };
        const r = executar();
        return typeof r?.then === 'function' ? r.then(fim) : fim(r);
      };
      if (c.tipo === 'clique') { const x = Number(c.x), y = Number(c.y); if (!(x >= 0 && y >= 0 && x <= 4000 && y <= 4000)) recusa(400, 'ponto inválido'); return faz(() => nav.cliqueEm(x, y), 'clique', `(${Math.round(x)}, ${Math.round(y)})`); }
      if (c.tipo === 'texto') { if (typeof c.texto !== 'string' || !c.texto || c.texto.length > 2000) recusa(400, 'texto vazio ou longo demais'); return faz(() => nav.inserirTexto(c.texto), 'digitou', `${c.texto.length} caracteres`); }
      if (c.tipo === 'enter') return faz(() => nav.teclaEnter(), 'tecla Enter', '');
      if (c.tipo === 'aba') return faz(() => nav.ativarAba(String(c.id || '')), 'trocou de aba', '');
      if (c.tipo === 'ir') {
        if (!nav.urlSegura(c.url)) recusa(400, 'endereço inválido: só http, https ou arquivo local');
        const r = regra(c.url); if (r.regra === 'app' || r.regra === 'nunca') recusa(403, r.regra === 'app' ? 'o navegador do agente não abre o próprio app' : `site bloqueado: ${r.host}`);
        naSessao.add(r.host); // o dono digitou o endereço: é a permissão dele para este site, nesta sessão
        return faz(() => nav.abrir(String(c.url).slice(0, 2048), { dadosDir: dados, portao }), 'abriu', nav.mascararUrl(c.url));
      }
      return recusa(400, 'gesto desconhecido');
    },
    /** Embrulha o efeito do harness: controle e regra de sites ANTES de rodar; cada ação vira um passo gravado. */
    embrulha(efeito) {
      if (!efeito) return null;
      return {
        confere: (nome, a) => {
          if (controle !== 'agente') recusa(409, PARADO());
          if (nome === ACAO_REPO_PUBLICO && repoBloqueado()) recusa(403, 'GitHub público: site bloqueado no navegador');
          if (nome === 'navegador_abrir') { const r = regra(a?.url); if (r.regra === 'app') recusa(403, 'o navegador do agente não abre o próprio app'); if (r.regra === 'nunca') recusa(403, `site bloqueado pelo dono: ${r.host}`); }
          return efeito.confere(nome, a);
        },
        rodar: async (nome, args = {}) => {
          const acao = nome.replace('navegador_', ''), alvo = nome === 'navegador_abrir' ? nav.mascararUrl(args.url)
            : nome === ACAO_REPO_PUBLICO ? `${args.dono}/${args.repositorio}` : args.seletor || '';
          if (controle !== 'agente') return { ok: false, erro: PARADO() };
          if (nome === ACAO_REPO_PUBLICO && repoBloqueado()) return { ok: false, erro: 'GitHub público: site bloqueado no navegador' };
          if (nome === 'navegador_abrir') {
            // Quem chega aqui já passou pelo cartão do harness, com o endereço à vista: esse sim do dono vale como "uma vez" para o site.
            // (Site bloqueado e o próprio app continuam recusados; o que a PÁGINA abrir sozinha para outro site pergunta no painel.)
            const r = regra(args.url);
            if (r.regra === 'perguntar') naSessao.add(r.host);
            const a = await autorizar(args.url); if (!a.ok) { void passo({ quem: 'sistema', acao: 'navegação barrada', alvo, ok: false, erro: a.motivo }); return { ok: false, erro: a.motivo }; }
          }
          const antes = GESTOS_AGENTES.has(nome) ? amostraContexto(nav) : null;
          const r = await efeito.rodar(nome, args), ok = r?.ok !== false && !r?.erro;
          await passo({ quem: 'agente', acao, alvo, ...(nome === 'navegador_digitar' ? { detalhe: `${String(args.texto ?? '').length} caracteres` } : {}), ok, erro: r?.erro, ...observacao(antes, ok) });
          return r;
        },
      };
    },
    sessoes: () => ({ sessoes: tenta(() => fs.readdirSync(dirSessoes).filter((n) => ID_SESSAO.test(n)).sort().reverse().slice(0, TETO.sessoes), []).map((id) => { const p = passosDe(id); return { id, em: Number(id), passos: p.length, ultimo: p.at(-1)?.em ?? null, em_curso: nav.sessaoAtual()?.id === id }; }) }),
    sessao: (id) => ({ id: String(id), passos: passosDe(id) }),
    passoPrint(id, n) {
      const arq = path.join(dirDe(id), `${String(Math.trunc(Number(n)) || 0).padStart(3, '0')}.jpg`);
      const b = tenta(() => (fs.statSync(arq).size <= 4e6 ? fs.readFileSync(arq) : null), null);
      return { imagem: b ? `data:image/jpeg;base64,${b.toString('base64')}` : null };
    },
  };
}

export function registrarNavegadorVivo(r, v, P = '/api/k/o2/navegador') {
  r.leitura(`${P}/vivo`, () => v.estado());
  r.leitura(`${P}/vivo/print`, () => v.print());
  r.leitura(`${P}/vivo/leituras`, () => v.leituras());
  r.leitura(`${P}/sessoes`, () => v.sessoes());
  r.leitura(`${P}/sessao`, (q) => v.sessao(q.get('id')));
  r.leitura(`${P}/passo`, (q) => v.passoPrint(q.get('id'), q.get('n')));
  r.escrita(`${P}/vivo/controle`, (c) => v.controlar(c));
  r.escrita(`${P}/vivo/responder`, (c) => v.responder(c));
  r.escrita(`${P}/vivo/sites`, (c) => v.sites(c));
  r.escrita(`${P}/vivo/gesto`, (c) => v.gesto(c));
  r.escrita(`${P}/vivo/ler-painel`, () => v.lerPainel());
}
