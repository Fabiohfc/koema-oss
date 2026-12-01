// r24 · "Adicionar modelo" (servidor local do próprio usuário): DETECÇÃO em loopback e TESTE de uma resposta curta.
// Só 127.0.0.1 e ::1, nas portas usuais, com prazo curto; nada varre a rede e nada sai desta máquina. A resposta do modelo é DADO: vira texto
// curto na tela (limpa de chave), nunca instrução do app. Redirecionamento nunca é seguido. Corpo lido com teto de bytes.
// Fontes com chave têm teste próprio, sem detecção.
import { clienteMensagens } from './conversa.mjs';
import { limpa, tenta, recusa as recusaPadrao } from '../onda2/comum.mjs';

// Programas conhecidos e a porta usual de cada um. 4000 = "roteador local" (o mesmo valor que a tela de Fontes já sugeria).
export const PORTAS = Object.freeze([
  { porta: 11434, programa: 'Ollama' }, { porta: 1234, programa: 'LM Studio' }, { porta: 8080, programa: 'llama.cpp' },
  { porta: 8000, programa: 'vLLM' }, { porta: 8091, programa: 'llama-swap' }, { porta: 1337, programa: 'Jan' }, { porta: 4000, programa: 'Roteador de modelos' },
]);
export const HOSTS_LOOPBACK = Object.freeze(['127.0.0.1', '[::1]']);
export const LIMITES = Object.freeze({ deteccaoMs: 700, testeMs: 30_000, listaBytes: 256 << 10, respostaBytes: 64 << 10, textoMax: 200, modelosMax: 50 });
// Tipos de provedor disponíveis em Modelos e contas.
export const TIPOS_DE_PROVEDOR = Object.freeze({
  api_chave: Object.freeze({ nome: 'Provedor por chave de API', tipoFonte: 'api', chave: true, detectar: false, httpsObrigatorio: true }),
  local_openai: Object.freeze({ nome: 'Servidor de modelo neste computador', tipoFonte: 'local', chave: false, detectar: true, loopbackObrigatorio: false /* fora do loopback só com cartão */ }),
});

const loopback = (host) => host === 'localhost' || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host);

/** Lê o corpo até `max` bytes. → { texto } ou { grande: true } (e cancela a leitura). Nunca guarda mais que o teto. */
export async function lerLimitado(resposta, max) {
  if (!resposta.body) return { texto: '' };
  const leitor = resposta.body.getReader(), partes = []; let total = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) { await leitor.cancel().catch(() => {}); return { grande: true }; }
      partes.push(value);
    }
  } catch { return { erro: true }; }
  return { texto: Buffer.concat(partes).toString('utf8') };
}

export function criarLocais({ fontes, cofre, buscar = fetch, agora = Date.now, portas = PORTAS, hosts = HOSTS_LOOPBACK, exceto = [], limites = {}, recusa = recusaPadrao } = {}) {
  if (!fontes) throw new Error('criarLocais: informe as fontes');
  const L = { ...LIMITES, ...limites };
  // Uma consulta de detecção. Qualquer coisa fora do esperado (3xx, erro, lista torta, corpo grande) = "nada aqui".
  async function sonda(host, porta) {
    const base = `http://${host}:${porta}/v1`;
    try {
      const r = await buscar(`${base}/models`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(L.deteccaoMs), headers: { accept: 'application/json' } });
      if (!r.ok) return null; // 3xx, 401 (pede chave: fora desta fatia), 404...
      const c = await lerLimitado(r, L.listaBytes); if (!c.texto) return null;
      const j = tenta(() => JSON.parse(c.texto), null), lista = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : null;
      if (!lista) return null;
      const modelos = [...new Set(lista.map((m) => String(m?.id ?? m?.name ?? '')).filter((m) => /^[\w.:\/@+-]{1,120}$/.test(m)))].slice(0, L.modelosMax);
      return { base, modelos };
    } catch { return null; }
  }
  return {
    limites: L,
    /** → { achados: [{ programa, base, modelos, total, cadastrado }], varridos }. Paralelo, prazo curto, só loopback. */
    async detectar() {
      const alvos = portas.filter((p) => !exceto.includes(p.porta)).flatMap((p) => hosts.map((h) => ({ ...p, host: h })));
      const res = await Promise.all(alvos.map(async (a) => ({ a, r: await sonda(a.host, a.porta) })));
      const ja = fontes.bases(), vistos = new Set(), achados = [];
      for (const { a, r } of res) {
        if (!r || vistos.has(a.porta)) continue; // 127.0.0.1 e ::1 na mesma porta = um achado só
        vistos.add(a.porta);
        achados.push({ programa: a.programa, base: r.base, modelos: r.modelos, total: r.modelos.length, cadastrado: ja.find((x) => x.base === r.base)?.id ?? null });
      }
      return { achados, varridos: alvos.length };
    },
    /** Teste de UMA resposta curta. A fonte precisa estar cadastrada (nunca testa endereço solto: não vira varredura). */
    async testarApi(c = {}) {
      const f = fontes.paraTeste({ id: c.id });
      if (f.tipo !== 'api') recusa(400, 'fonte sem chave: use o teste do modelo local');
      return testaApi(f, c);
    },
    async testar(c = {}) {
      const f = fontes.paraTeste({ id: c.id });
      if (f.tipo === 'api') recusa(400, 'use o teste da fonte por chave');
      const r = await teste(f, c);
      return { feito: `Fontes: teste de resposta curta de "${limpa(f.nome)}" (${r.teste.ok ? 'respondeu' : r.teste.classe})`, ...r };
    },
  };
  async function testaApi(f, c) {
    const modelo = c.modelo ?? f.modelos[0];
    if (!f.modelos.includes(modelo)) recusa(400, 'escolha um modelo cadastrado nesta fonte');
    const segredo = await cofre?.ler(f.id);
    if (!segredo?.ok) recusa(503, 'chave indisponível no cofre do Electron');
    fontes.paraTeste({ id: f.id });
    const t0 = agora();
    let respondeu = false;
    try {
      for await (const evento of clienteMensagens({ protocolo: f.protocolo, base: f.base, chave: segredo.segredo, modelo,
        mensagens: [{ role: 'user', content: 'Responda apenas: ok' }], buscar, sinal: AbortSignal.timeout(L.testeMs), maxTokens: 16 })) {
        if (evento.tipo === 'texto') respondeu = true;
      }
    } catch { respondeu = false; }
    return { feito: respondeu ? 'Fontes: teste por chave respondeu' : 'Fontes: teste por chave falhou',
      teste: { ok: respondeu, classe: respondeu ? 'ok' : 'outro', ms: agora() - t0,
        explicacao: respondeu ? 'O modelo respondeu à pergunta de teste.' : 'O modelo não respondeu. Confira o endereço, o modelo e a chave.' } };
  }
  async function teste(f, c) {
    {
      const modelo = typeof c.modelo === 'string' && c.modelo.trim() ? c.modelo.trim() : f.modelos[0];
      if (!modelo || !/^[\w.:\/@+-]{1,120}$/.test(modelo)) return { teste: { ok: false, classe: 'modelo', explicacao: 'Escolha ou digite o nome do modelo antes de testar.' } };
      const onde = tenta(() => new URL(f.base).host, 'o endereço'), t0 = agora();
      const fim = (ok, classe, explicacao, extra = {}) => ({ teste: { ok, classe, explicacao, ms: agora() - t0, ...extra } });
      let r;
      try {
        r = await buscar(`${f.base}/chat/completions`, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(L.testeMs), headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ model: modelo, stream: false, max_tokens: 16, temperature: 0, messages: [{ role: 'user', content: 'Responda apenas: ok' }] }) });
      } catch (e) {
        if (e?.name === 'TimeoutError') return fim(false, 'sem_resposta', `Sem resposta em ${Math.round(L.testeMs / 1000)} s: o modelo pode estar carregando ou o servidor está ocupado. Tente de novo em um instante.`);
        const cod = String(e?.cause?.code ?? e?.cause?.errors?.[0]?.code ?? '');
        return fim(false, cod === 'ECONNREFUSED' ? 'sem_resposta' : 'endereco', cod === 'ECONNREFUSED' ? `Não há nada escutando em ${onde}. O programa de modelos está aberto?` : `Não consegui chegar a ${onde}. Confira o endereço e a porta.`);
      }
      if (r.status >= 300 && r.status < 400) return fim(false, 'endereco', `${onde} mandou o app para outro lugar. Por segurança nada foi seguido; use o endereço final.`);
      if (r.status === 401 || r.status === 403) return fim(false, 'chave', `${onde} pede uma chave. Servidor com chave ainda não é aceito aqui.`);
      if (r.status === 404) return fim(false, 'modelo', `O servidor respondeu, mas não conhece o modelo "${limpa(modelo)}". Escolha um da lista ou confira o nome.`);
      if (!r.ok) return fim(false, 'outro', `O servidor em ${onde} está com problema (respondeu ${r.status}). Tente de novo mais tarde.`);
      const corpo = await lerLimitado(r, L.respostaBytes);
      if (corpo.grande) return fim(false, 'grande', 'A resposta veio grande demais e o app parou de ler por segurança. O servidor não está se comportando como um modelo de conversa comum.');
      const j = tenta(() => JSON.parse(corpo.texto ?? ''), null), txt = j?.choices?.[0]?.message?.content ?? j?.choices?.[0]?.text;
      if (typeof txt !== 'string') return fim(false, 'formato', `O servidor respondeu, mas não no formato esperado (compatível com OpenAI). Em geral falta o “/v1” no fim do endereço.`);
      const amostra = limpa(txt.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, L.textoMax);
      return fim(true, 'ok', `Funcionou: ${onde} respondeu em ${((agora() - t0) / 1000).toFixed(1)} s${f.local ? '' : ' (fora deste computador)'}. Resposta de teste: “${amostra}”.`, { resposta: amostra });
    }
  }
}
