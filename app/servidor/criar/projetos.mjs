import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { recusa, limpa, sha } from '../onda2/comum.mjs';

const ID = /^kp-[0-9a-f-]{36}$/;
const CHAVE = /^[0-9a-f-]{36}$/;
const PERFIS = new Set(['prototype', 'ppt', 'marketing', 'hyperframes', 'motion-design']);
const TERMINAIS = new Set(['succeeded', 'failed', 'cancelled', 'canceled', 'interrupted']);
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_EXPORTACAO = 2 * 1024 * 1024;
const TETO_HISTORICO = 1024 * 1024;
const REV_OD = /^[a-z0-9_-]{1,80}$/i;
const htmlMime = mime => typeof mime === 'string' && mime.split(';')[0].trim().toLowerCase() === 'text/html';

function versaoPublica(v, nome) {
  if (!v || typeof v.id !== 'string' || !REV_OD.test(v.id) || v.fileName !== nome || !htmlMime(v.mime) ||
      !Number.isSafeInteger(v.version) || v.version < 1 ||
      !Number.isSafeInteger(v.createdAt) || v.createdAt < 0 || v.createdAt > 8_640_000_000_000_000 ||
      !Number.isSafeInteger(v.size) || v.size < 0 || typeof v.current !== 'boolean' ||
      typeof v.contentDigest !== 'string' || !/^[a-f0-9]{64}$/.test(v.contentDigest))
    recusa(502, 'O motor devolveu metadados de revisão incompatíveis.');
  return { id: v.id, versao: v.version, em: v.createdAt, sha256: v.contentDigest, atual: v.current };
}
const CSP_EXPORTACAO = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const terminou = execucao => typeof execucao?.strategyTask?.terminal === 'boolean' ? execucao.strategyTask.terminal : TERMINAIS.has(execucao?.status);

export function caminhoProjeto(valor) {
  if (typeof valor !== 'string' || !valor || valor.length > 240 || valor.includes('\\') || /[\x00-\x1f?#%]/.test(valor)) recusa(400, 'caminho de arquivo inválido');
  const partes = valor.split('/');
  if (partes.some(parte => !parte || parte === '.' || parte === '..' || parte.startsWith('.'))) recusa(400, 'caminho de arquivo inválido');
  return partes.map(encodeURIComponent).join('/');
}

export function criarClienteOpenDesign({ origem = 'http://127.0.0.1:7456', fetchImpl = fetch, prazo = 30000 } = {}) {
  const base = new URL(origem);
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('OpenDesign deve ser um serviço HTTP no loopback 127.0.0.1');
  async function pedir(rota, { method = 'GET', corpo, texto = false, htmlExportacao = false } = {}) {
    const endereco = new URL(rota, base);
    if (endereco.origin !== base.origin || endereco.username || endereco.password) recusa(400, 'A chamada deve permanecer no motor local configurado.');
    let resposta;
    try {
      resposta = await fetchImpl(endereco, {
        method, redirect: 'error', signal: AbortSignal.timeout(prazo),
        headers: { 'content-type': 'application/json' },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
      });
    } catch {
      recusa(503, method === 'GET' ? 'O motor OpenDesign não respondeu.' : 'O motor não confirmou o pedido. Não repita a operação antes de conferir seu estado.', { resultado_incerto: method !== 'GET' });
    }
    if (htmlExportacao && resposta.ok) {
      const tipo = (resposta.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (tipo !== 'text/html') {
        await resposta.body?.cancel().catch(() => {});
        recusa(415, 'O motor não devolveu um documento HTML.');
      }
      if (resposta.headers.get('x-open-design-external-dependencies') !== '0') {
        await resposta.body?.cancel().catch(() => {});
        recusa(409, 'Não foi possível confirmar que todas as dependências estão no HTML. Nada foi baixado.');
      }
    }
    const leitor = resposta.body?.getReader();
    const partes = [];
    let bytes = 0;
    if (leitor) {
      try {
        while (true) {
          const proxima = await leitor.read();
          if (proxima.done) break;
          bytes += proxima.value.byteLength;
          if (bytes > (htmlExportacao ? MAX_EXPORTACAO : MAX_BYTES)) {
            await leitor.cancel();
            recusa(413, 'Resposta do projeto maior que o limite de leitura.', { resultado_incerto: method !== 'GET' });
          }
          partes.push(Buffer.from(proxima.value));
        }
      } catch (erro) {
        if (erro.status) throw erro;
        recusa(503, 'A resposta do motor foi interrompida. Confira o estado antes de repetir.', { resultado_incerto: method !== 'GET' });
      } finally { leitor.releaseLock(); }
    }
    const bruto = Buffer.concat(partes).toString('utf8');
    let dado;
    try { dado = JSON.parse(bruto); } catch { dado = null; }
    if (!resposta.ok) recusa(resposta.status >= 400 && resposta.status < 500 ? resposta.status : 502,
      limpa(dado?.error?.message || dado?.erro || `Motor OpenDesign: HTTP ${resposta.status}`), { resultado_incerto: method !== 'GET' && resposta.status >= 500 });
    if (texto || htmlExportacao) return bruto;
    if (!dado || typeof dado !== 'object') recusa(502, 'O motor devolveu uma resposta inválida.', { resultado_incerto: method !== 'GET' });
    return dado;
  }
  return { pedir, origem: base.origin };
}

export function criarProjetos({ raiz, cliente = criarClienteOpenDesign(), iniciarMotor = null, agora = () => new Date().toISOString() }) {
  const travas = new Map();
  const pasta = id => {
    if (!ID.test(id || '')) recusa(400, 'projeto inválido');
    return path.join(raiz, id);
  };
  const ler = id => {
    try { return JSON.parse(fs.readFileSync(path.join(pasta(id), 'projeto.json'), 'utf8')); }
    catch (erro) { if (erro.status) throw erro; recusa(404, 'projeto não encontrado nesta Koema'); }
  };
  const gravar = projeto => {
    const dir = pasta(projeto.id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const destino = path.join(dir, 'projeto.json'), temporario = destino + '.' + crypto.randomUUID();
    fs.writeFileSync(temporario, JSON.stringify(projeto, null, 2), { mode: 0o600 });
    fs.renameSync(temporario, destino);
  };
  async function exclusivo(id, executar) {
    if (travas.has(id)) recusa(409, 'Há uma operação neste projeto. Aguarde a conclusão.');
    travas.set(id, true);
    try { return await executar(); } finally { travas.delete(id); }
  }
  const listar = () => {
    if (!fs.existsSync(raiz)) return [];
    return fs.readdirSync(raiz).filter(id => ID.test(id)).map(ler).sort((primeiro, segundo) => segundo.atualizado.localeCompare(primeiro.atualizado));
  };
  async function criar({ chave, nome, perfil = 'prototype', confidencial = false }) {
    if (!CHAVE.test(chave || '') || typeof nome !== 'string' || !nome.trim() || nome.length > 120 || !PERFIS.has(perfil)) recusa(400, 'Informe nome, perfil e chave válida para o projeto.');
    const id = 'kp-' + chave;
    return exclusivo(id, async () => {
      if (fs.existsSync(path.join(pasta(id), 'projeto.json'))) {
        const anterior = ler(id);
        if (anterior.nome !== nome.trim() || anterior.perfil !== perfil || anterior.confidencial !== (confidencial === true)) recusa(409, 'Esta chave pertence a outro pedido de projeto.');
        if (anterior.estado === 'criando' || anterior.estado === 'incerto') recusa(409, 'A criação ainda precisa ser reconciliada; não será criado outro projeto.');
        return anterior;
      }
      const projeto = { id, nome: nome.trim(), perfil, confidencial: confidencial === true, motor: 'opendesign', remoto: id, conversa: null, estado: 'criando', criado: agora(), atualizado: agora(), fontes: [], execucoes: [] };
      gravar(projeto);
      try {
        const resultado = await cliente.pedir('/api/projects', { method: 'POST', corpo: {
          id, name: projeto.nome, automaticStrategyTaskProfile: perfil,
          metadata: { kind: perfil === 'ppt' ? 'deck' : perfil, koemaProjectId: id },
        } });
        if (resultado.project?.id !== id || typeof resultado.conversationId !== 'string') recusa(502, 'O motor não confirmou a identidade do projeto.', { resultado_incerto: true });
        projeto.conversa = resultado.conversationId;
        projeto.estado = 'pronto';
        gravar(projeto);
        return projeto;
      } catch (erro) {
        projeto.estado = erro.extra?.resultado_incerto ? 'incerto' : 'falhou';
        projeto.erro = erro.message;
        gravar(projeto);
        throw erro;
      }
    });
  }
  const prefixo = projeto => '/api/projects/' + encodeURIComponent(projeto.remoto);
  async function estado(id) {
    const projeto = ler(id);
    if (projeto.estado !== 'pronto') return { projeto, execucao: null, arquivos: [] };
    let execucao = null;
    const ultima = projeto.execucoes.at(-1);
    if (ultima?.runId) {
      execucao = await cliente.pedir('/api/runs/' + encodeURIComponent(ultima.runId));
      if (execucao.projectId !== projeto.remoto) recusa(502, 'O motor retornou uma execução de outro projeto.');
    }
    const resultado = await cliente.pedir(prefixo(projeto) + '/files');
    return { projeto, execucao, arquivos: (resultado.files || []).map(arquivo => ({
      nome: arquivo.path || arquivo.name, tipo: arquivo.kind, bytes: arquivo.size,
      artefato: arquivo.artifactKind || null, manifesto: arquivo.artifactManifest || null,
    })) };
  }
  async function mensagens(id) {
    const projeto = ler(id);
    if (!projeto.conversa) return { mensagens: [] };
    const resultado = await cliente.pedir(prefixo(projeto) + '/conversations/' + encodeURIComponent(projeto.conversa) + '/messages');
    return { mensagens: (resultado.messages || []).filter(item => item.role === 'user' || item.role === 'assistant').map(item => ({
      id: item.id, papel: item.role === 'assistant' ? 'koema' : 'voce',
      texto: typeof item.content === 'string' ? item.content : '', estado: item.runStatus || null,
      em: item.createdAt,
    })) };
  }
  async function fonte({ id, nome, texto }) {
    const seguro = caminhoProjeto(nome);
    if (typeof texto !== 'string' || Buffer.byteLength(texto) > 1024 * 1024 || !texto.trim()) recusa(400, 'Fonte textual vazia ou maior que 1 MB.');
    return exclusivo(id, async () => {
      const projeto = ler(id);
      if (projeto.estado !== 'pronto' || projeto.pendente) recusa(409, 'O projeto não está pronto para receber fontes.');
      if (projeto.execucoes.at(-1)?.runId) {
        const atual = await estado(id);
        if (!terminou(atual.execucao)) recusa(409, 'Aguarde a execução terminar antes de trocar fontes.');
      }
      const caminho = 'fontes/' + nome;
      await cliente.pedir(prefixo(projeto) + '/files', { method: 'POST', corpo: { name: 'fontes/' + decodeURIComponent(seguro), content: texto, overwrite: true } });
      projeto.fontes = projeto.fontes.filter(item => item.nome !== caminho);
      projeto.fontes.push({ nome: caminho, sha256: sha(texto), bytes: Buffer.byteLength(texto), em: agora() });
      projeto.atualizado = agora();
      gravar(projeto);
      return { fontes: projeto.fontes };
    });
  }
  async function criarHtml(entrada) {
    if (!entrada || Object.getPrototypeOf(entrada) !== Object.prototype || Object.keys(entrada).length !== 3 ||
        !['id', 'nome', 'titulo'].every(campo => Object.hasOwn(entrada, campo))) recusa(400, 'Informe só projeto, nome e título.');
    const { id, nome } = entrada;
    const titulo = typeof entrada.titulo === 'string' ? entrada.titulo.trim() : '';
    if (typeof id !== 'string' || !ID.test(id) || typeof nome !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?\.html$/.test(nome) ||
        !titulo || Buffer.byteLength(titulo, 'utf8') > 120 || /[\p{Cc}\p{Cs}\u2028\u2029]/u.test(entrada.titulo))
      recusa(400, 'Use um nome .html minúsculo e um título válido em uma linha.');
    const tituloHtml = titulo.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
    const html = '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>' + tituloHtml +
      '</title></head><body><main><h1>' + tituloHtml + '</h1></main></body></html>\n';
    const bytes = Buffer.byteLength(html, 'utf8'), sha256 = sha(html);
    return exclusivo(id, async () => {
      const projeto = ler(id);
      if (projeto.id !== id || projeto.remoto !== id) recusa(502, 'O vínculo local do projeto não confere.');
      if (projeto.estado !== 'pronto' || projeto.pendente) recusa(409, 'O projeto não está pronto para criar um arquivo.');
      const atual = await estado(id);
      if (atual.execucao && !terminou(atual.execucao)) recusa(409, 'Aguarde a execução terminar antes de criar o HTML.');
      if (atual.arquivos.some(a => a.nome === nome)) recusa(409, 'Já existe um arquivo com esse nome. Nada foi sobrescrito.');
      let resultado;
      try {
        resultado = await cliente.pedir(prefixo(projeto) + '/files', {
          method:'POST', corpo:{ name:nome, content:html, encoding:'utf8', artifact:true, overwrite:false },
        });
      } catch (erro) {
        if (erro.extra?.resultado_incerto)
          recusa(erro.status === 503 ? 503 : 502, 'Não confirmei a criação. Atualize a lista antes de tentar novamente.', { resultado_incerto:true });
        throw erro;
      }
      const arquivoCriado = resultado?.file;
      const manifesto = arquivoCriado?.artifactManifest;
      const incerto = () => recusa(502, 'Não confirmei a criação. Atualize a lista antes de tentar novamente.', { resultado_incerto:true });
      if (arquivoCriado?.name !== nome || arquivoCriado.path !== nome || arquivoCriado.artifactKind !== 'html' ||
          manifesto?.kind !== 'html' || manifesto.entry !== nome || arquivoCriado.size !== bytes) incerto();
      let salvo;
      try { salvo = await arquivo({ id, nome }); } catch { incerto(); }
      if (salvo.texto !== html) incerto();
      return { nome, bytes, sha256 };
    });
  }
  function resumoExecucao({ id, pedido, agente, modelo, chave }) {
    const projeto = ler(id);
    if (projeto.estado !== 'pronto') recusa(409, 'O projeto ainda não está pronto.');
    if (!CHAVE.test(chave || '') || typeof pedido !== 'string' || pedido.trim().length < 3 || pedido.length > 12000 || !/^[a-z][a-z0-9_-]{1,60}$/.test(agente || '')) recusa(400, 'Informe o pedido, o runtime e uma chave válida.');
    if (typeof modelo !== 'string' || !modelo.trim() || modelo === 'default' || modelo.length > 120 || /[\x00-\x1f]/.test(modelo)) recusa(400, 'Escolha um modelo explícito do runtime.');
    if (projeto.confidencial) recusa(403, 'Este projeto é confidencial. O executor integrado ainda não tem uma rota local verificada para ele.');
    return `Executar ${agente} com ${modelo} no projeto "${projeto.nome}", usando a conta e o provedor configurados nesse runtime.\nO agente poderá criar e editar arquivos e usar as ferramentas permitidas pelo runtime. Não é um sandbox de sistema operacional.\nPedido: ${pedido.trim()}\nFontes: ${projeto.fontes.map(item => item.nome).join(', ') || 'nenhuma anexada'}\nIdentidade: ${sha(JSON.stringify({ id, chave, pedido, agente, modelo, fontes: projeto.fontes }))}`;
  }
  async function executar(entrada) {
    resumoExecucao(entrada);
    return exclusivo(entrada.id, async () => {
      const projeto = ler(entrada.id);
      const existente = projeto.execucoes.find(item => item.chave === entrada.chave);
      if (existente) {
        if (existente.pedido !== entrada.pedido || existente.agente !== entrada.agente || existente.modelo !== entrada.modelo) recusa(409, 'Chave de execução já usada com outro pedido.');
        return existente;
      }
      if (projeto.pendente) recusa(409, 'Resultado da execução anterior incerto. Confira o motor antes de reenviar.');
      const ultima = projeto.execucoes.at(-1);
      if (ultima?.runId) {
        const atual = await estado(entrada.id);
        if (!terminou(atual.execucao)) recusa(409, 'Já há uma execução ativa neste projeto.');
      }
      projeto.pendente = { chave: entrada.chave, agente: entrada.agente, modelo: entrada.modelo, pedido: entrada.pedido, em: agora() };
      gravar(projeto);
      try {
        const resultado = await cliente.pedir('/api/runs', { method: 'POST', corpo: {
          projectId: projeto.remoto, conversationId: projeto.conversa, agentId: entrada.agente, model: entrada.modelo,
          clientRequestId: entrada.chave,
          message: entrada.pedido,
        } });
        if (typeof resultado.runId !== 'string' || resultado.conversationId !== projeto.conversa) recusa(502, 'O motor não confirmou a execução nesta conversa.', { resultado_incerto: true });
        const registro = { ...projeto.pendente, runId: resultado.runId, taskExecutionId: resultado.taskExecutionId || null };
        projeto.execucoes.push(registro);
        projeto.pendente = null;
        projeto.atualizado = agora();
        gravar(projeto);
        return registro;
      } catch (erro) {
        if (!erro.extra?.resultado_incerto) projeto.pendente = null;
        projeto.erro = erro.message;
        gravar(projeto);
        throw erro;
      }
    });
  }
  async function cancelar({ id }) {
    const atual = await estado(id);
    if (!atual.execucao || terminou(atual.execucao)) recusa(409, 'Não há execução ativa para cancelar.');
    return cliente.pedir('/api/runs/' + encodeURIComponent(atual.execucao.id) + '/cancel', { method: 'POST', corpo: {} });
  }
  async function reconciliar({ id }) {
    return exclusivo(id, async () => {
      const projeto = ler(id);
      if (projeto.estado !== 'pronto') {
        const remoto = await cliente.pedir(prefixo(projeto));
        if (remoto.project?.id !== projeto.remoto) recusa(502, 'A identidade do projeto não confere.');
        const resultado = await cliente.pedir(prefixo(projeto) + '/conversations');
        if (resultado.conversations?.length !== 1 || typeof resultado.conversations[0].id !== 'string') recusa(409, 'Não foi possível identificar uma única conversa para a criação interrompida.');
        projeto.conversa = resultado.conversations[0].id;
        projeto.estado = 'pronto';
      }
      if (projeto.pendente) {
        const resultado = await cliente.pedir('/api/runs?projectId=' + encodeURIComponent(projeto.remoto) + '&conversationId=' + encodeURIComponent(projeto.conversa));
        const encontrados = (resultado.runs || []).filter(run => run.projectId === projeto.remoto
          && run.conversationId === projeto.conversa && run.clientRequestId === projeto.pendente.chave
          && run.agentId === projeto.pendente.agente);
        if (encontrados.length !== 1 || typeof encontrados[0].id !== 'string') {
          gravar(projeto);
          return { reconciliado: false, motivo: 'O motor ainda não confirmou uma única execução correspondente. Nenhum pedido foi reenviado.', projeto };
        }
        projeto.execucoes.push({ ...projeto.pendente, runId: encontrados[0].id,
          taskExecutionId: encontrados[0].strategyTask?.taskExecutionId || null });
        projeto.pendente = null;
      }
      projeto.erro = null;
      projeto.atualizado = agora();
      gravar(projeto);
      return { reconciliado: true, projeto };
    });
  }
  async function arquivo({ id, nome }) {
    const projeto = ler(id), seguro = caminhoProjeto(nome);
    if (!/\.(?:html?|css|[cm]?js|json|txt|md|csv|svg|xml|ya?ml|toml)$/i.test(nome)) recusa(415, 'Esta rota lê arquivos textuais; a transferência binária ainda não está disponível.');
    const arquivos = await cliente.pedir(prefixo(projeto) + '/files');
    if (!arquivos.files?.some(item => (item.path || item.name) === nome && item.type === 'file')) recusa(404, 'Arquivo não encontrado no projeto.');
    return { nome, texto: await cliente.pedir(prefixo(projeto) + '/files/' + seguro, { texto: true }) };
  }
  function rotaVersoesHtml(id, nome) {
    const seguro = caminhoProjeto(nome);
    if (!/\.html?$/i.test(nome)) recusa(400, 'Escolha um arquivo HTML do projeto.');
    const projeto = ler(id);
    if (projeto.estado !== 'pronto') recusa(409, 'O projeto ainda não está pronto.');
    if (projeto.id !== id || projeto.remoto !== id) recusa(502, 'O vínculo local do projeto não confere.');
    return prefixo(projeto) + '/files/' + seguro + '/versions';
  }
  async function listarVersoesHtml({ id, nome }) {
    const r = await cliente.pedir(rotaVersoesHtml(id, nome) + '?bootstrap=0');
    if ((r?.file?.path || r?.file?.name) !== nome || !htmlMime(r?.file?.mime) || !Array.isArray(r.versions))
      recusa(502, 'O motor devolveu histórico incompatível para este arquivo.');
    const ids = new Set(), numeros = new Set();
    const itens = r.versions.map(v => {
      const m = versaoPublica(v, nome);
      if (ids.has(m.id) || numeros.has(m.versao)) recusa(502, 'O motor devolveu versões duplicadas.');
      ids.add(m.id); numeros.add(m.versao);
      return m;
    }).sort((a, b) => b.versao - a.versao);
    return { versoes: itens.slice(0, 40), truncado: itens.length > 40 };
  }
  async function lerVersaoHtml({ id, nome, revId }) {
    if (typeof revId !== 'string' || !REV_OD.test(revId)) recusa(400, 'Identidade de revisão inválida.');
    const r = await cliente.pedir(rotaVersoesHtml(id, nome) + '/' + encodeURIComponent(revId) + '?bootstrap=0');
    const versao = versaoPublica(r?.version, nome);
    if (versao.id !== revId || typeof r.content !== 'string') recusa(502, 'O motor devolveu outra revisão.');
    const bytes = Buffer.byteLength(r.content, 'utf8');
    if (bytes > TETO_HISTORICO) recusa(413, 'A fonte histórica ultrapassa 1 MiB.');
    if (bytes !== r.version.size || sha(r.content) !== versao.sha256) recusa(502, 'A fonte histórica não confere com a revisão.');
    return { versao, html: r.content };
  }
  async function previa({ id, nome }) {
    if (!/\.html?$/i.test(nome || '')) recusa(400, 'Selecione a entrada HTML para abrir a prévia.');
    return exclusivo(id, async () => {
      const conteudo = await arquivo({ id, nome }), projeto = ler(id);
      const hash = sha(conteudo.texto);
      projeto.previas ||= [];
      let item = projeto.previas.find(versao => versao.sha256 === hash && versao.nome === nome);
      if (!item) {
        if (projeto.previas.length >= 9999) recusa(409, 'Limite de versões de prévia atingido.');
        item = { versao: projeto.previas.length + 1, sha256: hash, nome, em: agora() };
        const dir = path.join(pasta(id), 'previas');
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(dir, `${item.versao}.html`), conteudo.texto, { mode: 0o600, flag: 'wx' });
        projeto.previas.push(item);
        gravar(projeto);
      }
      return item;
    });
  }
  function lerPrevia(id, versao) {
    const projeto = ler(id), item = projeto.previas?.find(entrada => entrada.versao === versao);
    if (!item) recusa(404, 'Versão de prévia não encontrada.');
    const html = fs.readFileSync(path.join(pasta(id), 'previas', `${versao}.html`), 'utf8');
    if (sha(html) !== item.sha256) recusa(409, 'A prévia mudou fora do histórico.');
    return { html, nome: item.nome };
  }
  async function exportarHtml(entrada) {
    if (!entrada || Object.getPrototypeOf(entrada) !== Object.prototype || Object.keys(entrada).length !== 2 ||
        !Object.hasOwn(entrada, 'id') || !Object.hasOwn(entrada, 'versao')) recusa(400, 'Informe apenas projeto e versão de prévia.');
    const { id, versao } = entrada;
    if (typeof id !== 'string' || !ID.test(id)) recusa(400, 'Projeto inválido.');
    if (!Number.isSafeInteger(versao) || versao < 1 || versao > 9999) recusa(400, 'Versão de prévia inválida.');
    return exclusivo(id, async () => {
      const projeto = ler(id), atual = projeto.previas?.at(-1);
      if (projeto.estado !== 'pronto' || projeto.pendente || atual?.versao !== versao) {
        recusa(409, 'Abra uma prévia atual antes de exportar este projeto.');
      }
      const registrada = lerPrevia(id, versao);
      if (!/\.html?$/i.test(registrada.nome)) recusa(415, 'Selecione uma entrada HTML.');
      const confereEntrada = async () => {
        const fonte = await arquivo({ id, nome: registrada.nome });
        if (sha(fonte.texto) !== atual.sha256) recusa(409, 'O HTML mudou no projeto. Abra a nova prévia antes de exportar.');
      };
      await confereEntrada();
      const bundle = await cliente.pedir(prefixo(projeto) + '/export/html', {
        method: 'POST', corpo: { fileName: registrada.nome }, htmlExportacao: true,
      });
      await confereEntrada();
      if (typeof bundle !== 'string' || !bundle.trim() || /http-equiv/i.test(bundle)) {
        recusa(415, 'O HTML tem uma diretiva que não é aceita no download estático.');
      }
      const inicial = bundle.replace(/^\s*<!doctype\s+html\s*>\s*/i, '');
      // A primeira meta é interpretada antes de conteúdo vindo do projeto.
      const html = '<!doctype html>\n<meta http-equiv="Content-Security-Policy" content="' + CSP_EXPORTACAO + '">\n' + inicial;
      if (Buffer.byteLength(html, 'utf8') > MAX_EXPORTACAO) recusa(413, 'O HTML exportado ultrapassa o limite de 2 MiB.');
      return { html, nome: 'projeto-v' + versao + '.html', mime: 'text/html; charset=utf-8' };
    });
  }
  return { criar, listar, ler, estado, mensagens, fonte, resumoExecucao, executar, cancelar, reconciliar, arquivo, previa, lerPrevia, exportarHtml, listarVersoesHtml, lerVersaoHtml,
    async ligar() {
      try { await cliente.pedir('/api/projects'); return { ligado: true, ja_ativo: true }; } catch (erro) { if (erro.status !== 503) throw erro; }
      if (typeof iniciarMotor !== 'function') recusa(503, 'O inicializador do OpenDesign não está configurado neste computador.');
      try { await iniciarMotor(); } catch { recusa(503, 'Não foi possível iniciar o OpenDesign neste computador.'); }
      await cliente.pedir('/api/projects');
      return { ligado: true, ja_ativo: false };
    },
    criarHtml,
    async motores() {
      const resultado = await cliente.pedir('/api/agents');
      return { motores: (resultado.agents || []).map(agente => ({
        id: agente.id, nome: agente.label || agente.name || agente.id, disponivel: agente.available === true,
        modelos: (agente.models || []).filter(modelo => modelo.id !== 'default').map(modelo => ({ id: modelo.id, nome: modelo.label || modelo.id })),
      })) };
    } };
}
