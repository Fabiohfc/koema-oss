// Onda 18c (P0-1) · Personalizar › Descobrir: os três catálogos e o "Instalar" de cada um.
//   habilidades  o índice local da máquina (o mesmo da tela Habilidades); só o que ainda não é seu (aba "descobrir" de `criarPersonalizar`).
//   conexões     o registro oficial MCP (registry.modelcontextprotocol.io): GET só de leitura, sem nada de quem usa (só limit, version e
//                cursor na consulta). A resposta fica em cache em disco; sem rede, o catálogo vem do cache e diz de quando é.
//   plugins      os marketplaces do Claude Code já configurados nesta máquina (<claude>/plugins/known_marketplaces.json): só leitura de disco.
// Instalar reaproveita as cargas em massa (auditoria, cópia de antes, desfazer): habilidade entra DESLIGADA e não confiável na pasta do app;
// conexão entra DESLIGADA no arquivo de conexões do app. Plugin liga a chave `enabledPlugins` na configuração do Claude Code, com cópia
// byte a byte do arquivo de antes e desfazer. Todo resumo de confirmação traz o texto exato que vai ser gravado.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { limpa, sha, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta } from '../onda2/comum.mjs';

export const REGISTRO_PADRAO = 'https://registry.modelcontextprotocol.io';
const DIA = 24 * 3600e3, PAGINAS = 10, POR_PAGINA = 100, CARGA = /^p\d{8}T\d{9}Z[a-f0-9]{4}$/, VAR = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const lerJson = (arq) => JSON.parse(fs.readFileSync(arq, 'utf8'));
const grava = (alvo, texto) => { fs.mkdirSync(path.dirname(alvo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${alvo}.tmp`, texto, { mode: 0o600 }); fs.renameSync(`${alvo}.tmp`, alvo); };

// Um servidor do registro → { item da tela, bloco mcpServers para a carga } ou o motivo de não dar para instalar.
// onda 18d (P2-13): data à vista sempre dd/mm/aaaa, como no resto do app
const diaBr = (iso) => `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}/${String(iso).slice(0, 4)}`;
export function doRegistro(s) {
  const nome = String(s?.name ?? ''), curto = (nome.split('/').pop() || nome).replace(/[^\w.@-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 80);
  const base = { id: limpa(nome).slice(0, 200), nome: limpa(s?.title || curto).slice(0, 120), descricao: limpa(String(s?.description ?? '')).slice(0, 300), autor: limpa(nome.split('/')[0]).slice(0, 80), versao: limpa(String(s?.version ?? '')).slice(0, 40), fonte: 'registry' };
  const envs = (lista) => (Array.isArray(lista) ? lista.map((v) => v?.name).filter((n) => typeof n === 'string' && VAR.test(n)).slice(0, 16) : []);
  const pac = (Array.isArray(s?.packages) ? s.packages : []).find((p) => ['npm', 'pypi', 'oci'].includes(p?.registryType) && typeof p.identifier === 'string' && (!p.transport || p.transport.type === 'stdio'));
  const remoto = (Array.isArray(s?.remotes) ? s.remotes : []).find((r) => typeof r?.url === 'string' && /^https:\/\//.test(r.url) && !/[{}]/.test(r.url));
  let entrada = null, motivo = null;
  if (!curto) motivo = 'nome fora do padrão';
  else if (pac) {
    const v = pac.version && pac.version !== 'latest' ? pac.version : null, env = envs(pac.environmentVariables);
    const obrig = (Array.isArray(pac.packageArguments) ? pac.packageArguments : []).filter((a) => a?.isRequired && a.value == null && a.default == null);
    if (obrig.length) motivo = `pede argumento(s) que só você sabe (${obrig.map((a) => limpa(a.name ?? a.valueHint ?? '?')).join(', ')}): use "Adicionar" em Seus`;
    else entrada = pac.registryType === 'npm' ? { command: 'npx', args: ['-y', v ? `${pac.identifier}@${v}` : pac.identifier] }
      : pac.registryType === 'pypi' ? { command: 'uvx', args: [v ? `${pac.identifier}==${v}` : pac.identifier] }
        : { command: 'docker', args: ['run', '-i', '--rm', ...env.flatMap((e) => ['-e', e]), pac.identifier] };
    if (entrada && env.length) entrada.env = Object.fromEntries(env.map((e) => [e, `\${${e}}`]));
  } else if (remoto) entrada = { url: remoto.url };
  else motivo = 'o registro não traz um jeito de instalar que o app saiba montar';
  return { ...base, categoria: entrada?.url ? 'na internet' : entrada ? 'neste computador' : 'sem instalação automática', instalavel: Boolean(entrada), motivo, chave: curto, bloco: entrada ? { mcpServers: { [curto]: entrada } } : null };
}

export function criarCatalogo({ personalizar, linhas, habilidades, cargaMcp, dados, claudeDir, pluginsDir = path.join(os.homedir(), '.koema', 'plugins'), registro = REGISTRO_PADRAO, rede = true, _antesDaCopia = null, _aposCopia = null, buscar = (...a) => fetch(...a), agora = Date.now, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao } = {}) {
  const CACHE = path.join(dados, 'catalogo', 'mcp_registro.json'), CARGAS = path.join(dados, 'cargas');
  const SETTINGS = path.join(claudeDir, 'settings.json'), MERCADOS = path.join(claudeDir, 'plugins', 'known_marketplaces.json'), INSTALADOS = path.join(claudeDir, 'plugins', 'installed_plugins.json');

  // ── Habilidades: o índice local (o que ainda não é seu). A busca roda aqui: o índice tem milhares de linhas.
  function skills({ q = '' } = {}) {
    const l = personalizar.lista({ aba: 'descobrir', tipo: 'skill', q, por: 200 });
    return { itens: l.itens.map((i) => ({ id: `${i.escopo ?? ''}|${i.nome}`, nome: i.nome, descricao: i.desc, autor: i.escopo ?? undefined, categoria: i.categoria ?? undefined, fonte: 'local' })),
      total: l.por_tipo.skill ?? 0, achados: l.achados, mostrando: Math.min(l.achados, 200), offline: true, fonte: 'índice de habilidades desta máquina (nada vem da internet)', atualizado_em: tenta(() => fs.statSync(l.fonte.indice).mtime.toISOString(), null) };
  }
  function skillInstalar(c = {}) {
    const [escopo, nome] = typeof c.id === 'string' && c.id.includes('|') ? c.id.split('|') : [null, null];
    const r = nome && (linhas() ?? []).find((x) => x.tipo === 'skill' && x.nome === nome && (x.escopo || '') === escopo);
    if (!r?.caminho || path.basename(r.caminho) !== 'SKILL.md') recusa(404, 'essa habilidade não está no índice desta máquina');
    const pasta = path.dirname(r.caminho), texto = tenta(() => fs.readFileSync(r.caminho, 'utf8'), null);
    if (texto === null) recusa(409, 'o SKILL.md desta habilidade não pôde ser lido');
    const outros = tenta(() => fs.readdirSync(pasta, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !(e.name === 'SKILL.md' && e.parentPath === pasta)).map((e) => path.relative(pasta, path.join(e.parentPath, e.name))), []);
    const anexo = `Texto exato do SKILL.md que será gravado:\n────────\n${limpa(texto)}\n────────${outros.length ? `\nOutros arquivos copiados junto, sem mudança: ${outros.slice(0, 40).join(', ')}${outros.length > 40 ? ` e mais ${outros.length - 40}` : ''}.` : ''}`;
    return habilidades.carregar({ pasta, escolhidos: [path.basename(pasta)], confirmacao: c.confirmacao, __anexo: anexo });
  }

  // ── Conexões: registro oficial com cache em disco.
  const doCache = () => tenta(() => lerJson(CACHE), null);
  async function baixar() {
    const itens = []; let cursor = null;
    for (let p = 0; p < PAGINAS; p++) {
      const u = new URL('/v0/servers', registro); u.searchParams.set('limit', String(POR_PAGINA)); u.searchParams.set('version', 'latest'); if (cursor) u.searchParams.set('cursor', cursor);
      const r = await buscar(u.href, { headers: { accept: 'application/json', 'user-agent': 'koema-canvas' }, signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!r.ok) throw new Error(`o registro respondeu ${r.status}`);
      const j = await r.json(); for (const s of Array.isArray(j?.servers) ? j.servers : []) itens.push(doRegistro(s?.server ?? s));
      cursor = typeof j?.metadata?.nextCursor === 'string' ? j.metadata.nextCursor : null; if (!cursor) break;
    }
    const unicos = [...new Map(itens.map((i) => [i.id, i])).values()];
    const c = { em: new Date(agora()).toISOString(), de: registro, itens: unicos }; grava(CACHE, JSON.stringify(c)); return c;
  }
  async function mcp({ atualizar = false } = {}) {
    let c = doCache(), erro = null;
    const velho = !c || agora() - Date.parse(c.em) > DIA;
    // M2: abrir a tela (atualizar=false) nunca sai para a rede sozinho, mesmo sem cache ou com cache velho — só busca
    // com o clique explícito ("Buscar no catálogo público"). Sem cache, a tela mostra que está vazia e convida a buscar.
    if (rede && atualizar) { try { c = await baixar(); } catch (e) { erro = limpa(e?.message || String(e)).slice(0, 200); } }
    const daRede = Boolean(c) && !erro && rede && atualizar;
    return { itens: (c?.itens ?? []).map(({ bloco: _b, chave: _k, ...i }) => i), total: c?.itens?.length ?? 0, atualizado_em: c?.em ?? null, fonte: `${registro} (registro oficial MCP)`,
      offline: !daRede, aviso: !c ? (rede ? 'catálogo vazio: clique em "Buscar no catálogo público" para consultar o registro oficial' : 'sem cache e a leitura da internet está desligada nesta instância')
        : erro ? `sem rede agora (${erro}): mostrando o cache de ${diaBr(c.em)}` : !daRede ? `do cache de ${diaBr(c.em)}${velho ? ' (desatualizado: clique em atualizar)' : ''}` : null };
  }
  function mcpInstalar(c = {}) {
    const it = (doCache()?.itens ?? []).find((i) => i.id === c.id);
    if (!it) recusa(404, 'essa conexão não está no catálogo guardado: atualize o catálogo');
    if (!it.instalavel) recusa(409, `não dá para instalar daqui: ${it.motivo}`);
    const bloco = JSON.stringify(it.bloco, null, 2);
    // onda 18e (P2-9): o bloco (JSON com comando e argumentos) fica atrás de "Ver texto exato"; a origem, em "Detalhe técnico"
    const anexo = `Senhas e chaves não passam pelo app: ficam por referência.\n────────\n${bloco}\n────────\nDetalhe técnico: veio do registro oficial de conexões, ${it.id}${it.versao ? ` v${it.versao}` : ''}.`;
    return cargaMcp.carregar({ bloco, escolhidos: [it.chave], confirmacao: c.confirmacao, __anexo: anexo });
  }

  // ── Plugins (D904): catálogo PRÓPRIO da Koema em ~/.koema/plugins (0700/0600). O app NUNCA executa plugin e NUNCA escreve em ~/.claude.
  //   catalogo.json  os plugins que a pessoa trouxe (importar) · pacotes/<nome>/  a cópia dos arquivos (só texto/dado: nunca vira executável)
  //   ligados.json   quais estão ligados (marca da Koema; o app não carrega nem roda nada por causa dela)
  //   ~/.claude (marketplaces do Claude Code) é só LEITURA e opcional: sem a pasta o catálogo próprio funciona igual; "Importar do Claude" = cópia confirmada para cá.
  // Nada nasce em disco ao listar: a pasta só é criada pela primeira ação confirmada.
  const PLUGINS = path.join(pluginsDir, ''), CAT_PROPRIO = path.join(pluginsDir, 'catalogo.json'), LIGADOS = path.join(pluginsDir, 'ligados.json'), PACOTES = path.join(pluginsDir, 'pacotes');
  const NOME_PLUGIN = /^[A-Za-z0-9][\w.-]{0,63}$/, TETO_ARQS = 500, TETO_BYTES = 5 * 1024 * 1024, TETO_PROF = 8;
  // Arquivo ausente = vazio; arquivo que existe mas não é o JSON esperado = ILEGÍVEL (nunca tratado como vazio: não se sobrescreve o que não se entende).
  const lerCatalogo = () => { if (!tenta(() => fs.lstatSync(CAT_PROPRIO), null)) return { ok: true, plugins: [] }; const j = tenta(() => lerJson(CAT_PROPRIO), null); return Array.isArray(j?.plugins) ? { ok: true, plugins: j.plugins.filter((p) => NOME_PLUGIN.test(String(p?.name ?? ''))), todos: j } : { ok: false, plugins: [] }; };
  const proprios = () => lerCatalogo().plugins;
  const lerLigados = () => { if (!tenta(() => fs.lstatSync(LIGADOS), null)) return { ok: true, j: {} }; const j = tenta(() => lerJson(LIGADOS), undefined); return j && typeof j === 'object' && !Array.isArray(j) ? { ok: true, j } : { ok: false, j: {} }; };
  const ligadosProprios = () => lerLigados().j;
  const ehLink = (x) => tenta(() => fs.lstatSync(x).isSymbolicLink(), false);
  const garantePasta = () => { if (ehLink(pluginsDir) || ehLink(PACOTES) || ehLink(path.join(pluginsDir, 'removidos'))) recusa(409, 'uma pasta do catálogo da Koema em ~/.koema/plugins é um link: não uso'); };
  // temporário com nome aleatório e criação exclusiva (O_EXCL): nunca segue um .tmp que já existia (nem link)
  const gravaPrivado = (alvo, texto) => { garantePasta(); fs.mkdirSync(path.dirname(alvo), { recursive: true, mode: 0o700 }); const tmp = `${alvo}.${crypto.randomBytes(5).toString('hex')}.tmp`; fs.writeFileSync(tmp, texto, { mode: 0o600, flag: 'wx' }); fs.renameSync(tmp, alvo); };
  // Lista os arquivos de uma pasta de plugin SEM seguir link: recusa link simbólico, nome estranho, excesso de arquivos, tamanho e profundidade.
  function inventario(raiz) {
    const arqs = []; let bytes = 0;
    const anda = (dir, prof) => {
      if (prof > TETO_PROF) throw new Error('pasta funda demais');
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === '.git') continue;
        const cam = path.join(dir, e.name);
        if (e.isSymbolicLink()) throw new Error(`link simbólico no plugin (${path.relative(raiz, cam)})`);
        if (/[\u0000-\u001f\u007f]/.test(e.name)) throw new Error('nome de arquivo com caractere de controle');
        if (e.isDirectory()) anda(cam, prof + 1);
        else if (e.isFile()) { const st = fs.lstatSync(cam); bytes += st.size; arqs.push({ rel: path.relative(raiz, cam), tam: st.size }); if (arqs.length > TETO_ARQS) throw new Error(`mais de ${TETO_ARQS} arquivos`); if (bytes > TETO_BYTES) throw new Error('maior que 5 MB'); }
        else throw new Error(`arquivo especial no plugin (${path.relative(raiz, cam)})`);
      }
    };
    anda(raiz, 0); if (!arqs.length) throw new Error('plugin vazio (nenhum arquivo para copiar)'); return { arqs: arqs.sort((a, b) => a.rel.localeCompare(b.rel)), bytes };
  }
  const shaPacote = (raiz, arqs) => sha(arqs.map((a) => `${a.rel}\0${sha(fs.readFileSync(path.join(raiz, a.rel)))}`).join('\n'));
  // Plugins do Claude Code (só leitura): { item, pasta } onde pasta é a origem LOCAL importável (dentro do marketplace) ou null com o motivo.
  // texto vindo de JSON de fora: só string vira texto (objeto/array/null não derrubam a listagem)
  const txt = (v, n) => limpa(typeof v === 'string' ? v : '').slice(0, n);
  function doClaude() {
    const mercados = tenta(() => lerJson(MERCADOS), null), cfg = tenta(() => lerJson(SETTINGS), {}), inst = tenta(() => lerJson(INSTALADOS).plugins, {}) ?? {}, lidos = [], itens = [];
    if (!mercados || typeof mercados !== 'object') return { itens, lidos, tem: false };
    for (const [mk, m] of Object.entries(mercados)) {
      const raizMk = tenta(() => fs.realpathSync(String(m?.installLocation ?? '')), null), man = raizMk && tenta(() => lerJson(path.join(raizMk, '.claude-plugin', 'marketplace.json')), null);
      if (!Array.isArray(man?.plugins)) continue;
      lidos.push(mk);
      for (const p of man.plugins) if (typeof p?.name === 'string' && /^[\w.@-]{1,80}$/.test(p.name)) {
        const id = `${p.name}@${mk}`; let pasta = null, motivo = null;
        if (typeof p.source === 'string' && /^\.\.?\//.test(p.source)) { pasta = tenta(() => fs.realpathSync(path.join(raizMk, p.source)), null); if (!pasta || !(pasta === raizMk || pasta.startsWith(raizMk + path.sep)) || pasta === raizMk) { pasta = null; motivo = 'a pasta do plugin está fora do marketplace ou não existe'; } }
        else motivo = 'o plugin vem de um endereço na internet: o app não baixa nada; só plugin com pasta local no marketplace pode ser importado';
        if (!NOME_PLUGIN.test(p.name)) { pasta = null; motivo = 'nome de plugin fora do padrão para a pasta da Koema'; }
        itens.push({ item: { id, nome: limpa(p.name), descricao: txt(p.description, 300), autor: txt(typeof p.author === 'object' ? p.author?.name : p.author, 80) || mk, categoria: txt(p.category, 40) || mk, fonte: 'marketplace', marketplace: mk,
          instalado: Object.hasOwn(inst, id), ligado: cfg?.enabledPlugins?.[id] === true, importavel: Boolean(pasta), ...(motivo ? { motivo } : {}) }, pasta });
      }
    }
    return { itens, lidos, tem: true };
  }
  function plugins() {
    const cp = lerCatalogo(), meus = cp.plugins, lig = ligadosProprios(), c = doClaude(), nomes = new Set(meus.map((x) => x.name));
    const doMeu = meus.map((x) => ({ id: `${x.name}@koema`, nome: limpa(x.name), descricao: txt(x.description, 300), autor: txt(x.author, 80) || 'koema', categoria: txt(x.category, 40) || 'koema', fonte: 'koema', marketplace: 'koema', instalado: true, ligado: lig[`${x.name}@koema`] === true, origem: x.origem?.tipo === 'claude' ? `importado do Claude (${txt(x.origem.marketplace, 80)})` : 'catálogo da Koema' }));
    const doOutro = c.itens.map((x) => ({ ...x.item, na_koema: nomes.has(x.item.nome) })).filter((x) => !x.na_koema);
    const itens = [...doMeu, ...doOutro];
    return { itens, total: itens.length, offline: true, fonte: `catálogo da Koema em ${PLUGINS.replace(os.homedir(), '~')}${c.tem ? `; leitura (só leitura) dos marketplaces do Claude Code: ${c.lidos.join(', ') || 'nenhum legível'}` : '; sem pasta do Claude Code (opcional)'}`,
      atualizado_em: tenta(() => fs.statSync(CAT_PROPRIO).mtime.toISOString(), null), ...(!cp.ok ? { aviso: 'o catálogo da Koema (catalogo.json) está ilegível: nada é importado nem mudado até você consertar o arquivo' } : itens.length ? {} : { aviso: 'nenhum plugin no catálogo da Koema e nenhum marketplace do Claude Code para importar' }) };
  }
  const idCarga = (t, nome) => `p${new Date(t).toISOString().replace(/[-:.]/g, '')}${sha(`${t}${nome}`).slice(0, 4)}`;
  // Instalar: item do Claude Code = IMPORTAR (copia a pasta para ~/.koema/plugins, sem ligar nada e sem tocar no ~/.claude); item da Koema = LIGAR (marca própria).
  function pluginInstalar(c = {}) {
    const it = plugins().itens.find((i) => i.id === c.id);
    if (!it) recusa(404, 'esse plugin não está no catálogo da Koema nem em marketplace configurado nesta máquina');
    return it.fonte === 'koema' ? pluginLigar(it, c) : pluginImportar(it, c);
  }
  function pluginImportar(it, c) {
    if (!it.importavel) recusa(409, `não dá para importar: ${it.motivo ?? 'sem pasta local'}`);
    if (!lerCatalogo().ok) recusa(409, 'o catálogo da Koema está ilegível (catalogo.json): não mexo nele; conserte ou mova o arquivo');
    garantePasta();
    const pasta = doClaude().itens.find((x) => x.item.id === it.id)?.pasta; if (!pasta) recusa(409, 'a pasta do plugin sumiu: nada importado');
    let inv, shaCartao; try { inv = inventario(pasta); shaCartao = shaPacote(pasta, inv.arqs); } catch (e) { recusa(409, `não importo: ${limpa(String(e?.message ?? e)).slice(0, 160)}`); } // shaCartao = o conteúdo que o cartão mostra
    const antes = tenta(() => fs.readFileSync(CAT_PROPRIO, 'utf8'), null), destino = path.join(PACOTES, it.nome);
    if (tenta(() => fs.lstatSync(destino), null)) recusa(409, 'já existe uma pasta com esse nome em ~/.koema/plugins/pacotes: não sobrescrevo');
    const lista = inv.arqs.slice(0, 40).map((a) => a.rel).join(', ') + (inv.arqs.length > 40 ? ` e mais ${inv.arqs.length - 40}` : '');
    const resumo = `Importar o plugin "${it.nome}" do Claude Code (marketplace "${it.marketplace}") para o catálogo da Koema: cópia de ${inv.arqs.length} arquivo(s), ${inv.bytes} bytes.\nO app só COPIA: não liga, não carrega e não executa nada do plugin, e não escreve na pasta do Claude Code. Dá para desfazer.\n`
      + `Detalhe técnico: de ${pasta.replace(os.homedir(), '~')} para ${destino.replace(os.homedir(), '~')} (pasta 0700, arquivos 0600, sem link e sem permissão de execução). Arquivos: ${lista}. Conteúdo (sha256 dos arquivos): ${shaCartao.slice(0, 16)}.`;
    exigeConfirmacao(c, resumo);
    // revalida o que foi confirmado: o inventário não pode ter mudado entre o cartão e a cópia
    let inv2, mudou = false; try { inv2 = inventario(pasta); mudou = shaPacote(pasta, inv2.arqs) !== shaCartao || inv2.arqs.length !== inv.arqs.length; } catch (e) { mudou = true; }
    if (mudou) recusa(409, 'a pasta do plugin mudou depois do cartão (ou ficou ilegível): nada importado');
    const t = agora(), id = idCarga(t, it.id), cdir = path.join(CARGAS, id);
    fs.mkdirSync(PACOTES, { recursive: true, mode: 0o700 }); fs.chmodSync(pluginsDir, 0o700); fs.chmodSync(PACOTES, 0o700);
    const limpaTudo = () => { fs.rmSync(destino, { recursive: true, force: true }); };   // só a cópia que ESTA chamada acabou de criar (o destino não existia antes)
    let novo, shaDest;
    try {
      if (typeof _antesDaCopia === 'function') _antesDaCopia(pasta);
      // abre SEM bloquear (um FIFO no lugar do arquivo não trava o servidor) e sem seguir link; só copia o que, aberto, é arquivo comum
      for (const a of inv2.arqs) { const d = path.join(destino, a.rel); fs.mkdirSync(path.dirname(d), { recursive: true, mode: 0o700 }); const fd = fs.openSync(path.join(pasta, a.rel), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); try { if (!fs.fstatSync(fd).isFile()) throw new Error(`${a.rel} deixou de ser arquivo comum durante a cópia`); fs.writeFileSync(d, fs.readFileSync(fd), { mode: 0o600, flag: 'wx' }); } finally { fs.closeSync(fd); } }
      if (typeof _aposCopia === 'function') _aposCopia(destino);
      // o que foi COPIADO tem de ser exatamente o que o cartão mostrou (a origem pode mudar durante a cópia; o bit de cada diretório/arquivo é o que escrevemos)
      shaDest = shaPacote(destino, inv2.arqs); const inv3 = inventario(destino);
      if (shaDest !== shaCartao || inv3.arqs.length !== inv.arqs.length || inv3.bytes !== inv.bytes) { limpaTudo(); recusa(409, 'a cópia ficou diferente do que o cartão mostrou (a origem mudou durante a cópia): nada importado'); }
      novo = `${JSON.stringify({ plugins: [...proprios(), { name: it.nome, description: it.descricao, author: it.autor, category: it.categoria, origem: { tipo: 'claude', marketplace: it.marketplace }, importado_em: new Date(t).toISOString(), sha_pacote: shaDest, arquivos: inv2.arqs.length }] }, null, 2)}\n`;
      fs.mkdirSync(cdir, { recursive: true, mode: 0o700 }); if (antes !== null) fs.writeFileSync(path.join(cdir, 'antes.json'), antes, { mode: 0o600, flag: 'wx' });
      fs.writeFileSync(path.join(cdir, 'meta.json'), JSON.stringify({ carga: id, tipo: 'plugin', acao: 'importar', em: new Date(t).toISOString(), origem: { tipo: 'marketplace', valor: it.marketplace }, nomes: [`${it.nome}@koema`], plugin: it.nome, existia: antes !== null, sha_depois: sha(novo), sha_pacote: shaDest, arquivo: CAT_PROPRIO, pacote: destino }), { mode: 0o600 });
      gravaPrivado(CAT_PROPRIO, novo);
    } catch (e) { if (e?.status) throw e; limpaTudo(); tenta(() => fs.rmSync(cdir, { recursive: true, force: true })); recusa(500, `a importação falhou e foi desfeita (nada ficou no catálogo): ${limpa(String(e?.message ?? e)).slice(0, 120)}`); }
    return { feito: `Plugins: "${it.nome}" importado do Claude Code para o catálogo da Koema (carga ${id}); nada foi ligado nem executado`, carga: id, nomes: [`${it.nome}@koema`], desfazer: { carga: id } };
  }
  function pluginLigar(it, c) {
    garantePasta();
    if (it.ligado) recusa(409, 'esse plugin já está ligado na Koema');
    const bruto = tenta(() => fs.readFileSync(LIGADOS, 'utf8'), null), j = bruto === null ? {} : tenta(() => JSON.parse(bruto), undefined);
    if (j === undefined || j === null || typeof j !== 'object' || Array.isArray(j)) recusa(409, 'o arquivo ligados.json da Koema não é um JSON legível: não mexo nele');
    const novo = `${JSON.stringify({ ...j, [it.id]: true }, null, 2)}\n`;
    const resumo = `Ligar o plugin "${it.nome}" na Koema (catálogo da Koema).\nÉ só uma marca da Koema: o app não carrega nem executa o plugin, e não mexe na pasta do Claude Code. Dá para desfazer: o arquivo de antes fica guardado.\nDetalhe técnico: arquivo ${LIGADOS.replace(os.homedir(), '~')}, entra ${JSON.stringify(it.id)}: true; o resto do arquivo fica igual.`;
    exigeConfirmacao(c, resumo);
    const t = agora(), id = idCarga(t, it.id), pasta = path.join(CARGAS, id);
    fs.mkdirSync(pluginsDir, { recursive: true, mode: 0o700 }); fs.chmodSync(pluginsDir, 0o700);
    fs.mkdirSync(pasta, { recursive: true, mode: 0o700 }); if (bruto !== null) fs.writeFileSync(path.join(pasta, 'antes.json'), bruto, { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(path.join(pasta, 'meta.json'), JSON.stringify({ carga: id, tipo: 'plugin', acao: 'ligar', em: new Date(t).toISOString(), origem: { tipo: 'koema', valor: 'koema' }, nomes: [it.id], existia: bruto !== null, sha_depois: sha(novo), arquivo: LIGADOS }), { mode: 0o600 });
    gravaPrivado(LIGADOS, novo);
    return { feito: `Plugins: "${it.nome}" ligado na Koema (carga ${id})`, carga: id, nomes: [it.id], desfazer: { carga: id } };
  }
  function pluginDesfazer(c = {}) {
    if (typeof c.carga !== 'string' || !CARGA.test(c.carga)) recusa(400, 'carga inválida');
    const pasta = path.join(CARGAS, c.carga), meta = tenta(() => lerJson(path.join(pasta, 'meta.json')), null);
    if (!meta || meta.tipo !== 'plugin') recusa(404, 'não achei essa carga: nada a desfazer');
    if (meta.desfeita) recusa(409, 'essa carga já foi desfeita');
    if (meta.carga !== c.carga) recusa(409, 'o recibo desta carga não bate com o nome dela: não desfaço daqui');
    if (meta.arquivo !== CAT_PROPRIO && meta.arquivo !== LIGADOS) recusa(409, 'essa carga é de outra versão do app (mexia fora do catálogo da Koema): não desfaço daqui');
    return meta.acao === 'importar' ? desfazerImportar(c, pasta, meta) : desfazerLigar(c, pasta, meta);
  }
  function desfazerImportar(c, pasta, meta) {
    const bruto = tenta(() => fs.readFileSync(CAT_PROPRIO, 'utf8'), null), intacto = bruto !== null && sha(bruto) === meta.sha_depois, nome = meta.plugin;
    if (!NOME_PLUGIN.test(String(nome ?? '')) || meta.pacote !== path.join(PACOTES, nome)) recusa(409, 'a carga não bate com o catálogo da Koema: nada a desfazer');
    const j = bruto === null ? null : tenta(() => JSON.parse(bruto), null);
    if (!Array.isArray(j?.plugins) || !j.plugins.some((p) => p.name === nome)) recusa(409, 'o plugin já não está no catálogo da Koema: nada a desfazer');
    const ll = lerLigados(); if (!ll.ok) recusa(409, 'o arquivo ligados.json da Koema está ilegível: não sei se o plugin está ligado; conserte antes de desfazer');
    const lig = ll.j; if (lig[`${nome}@koema`] === true) recusa(409, 'o plugin está ligado: desligue (desfaça o ligar) antes de desfazer a importação');
    const removidos = path.join(pluginsDir, 'removidos', c.carga), mexido = tenta(() => { const inv = inventario(meta.pacote); return shaPacote(meta.pacote, inv.arqs) !== meta.sha_pacote; }, true);
    garantePasta(); if (ehLink(removidos)) recusa(409, 'a pasta removidos/<carga> é um link: não uso');
    const resumo = `Desfazer a importação ${meta.carga}: o plugin "${nome}" sai do catálogo da Koema${intacto ? ' e o catálogo volta, byte a byte, ao que era' : ' (só a linha dele; o catálogo mudou depois)'}. A cópia em ${meta.pacote.replace(os.homedir(), '~')} ${mexido ? 'foi alterada depois da importação' : 'está como foi importada'}: ela é MOVIDA (nunca apagada) para ${removidos.replace(os.homedir(), '~')}/. Nada do Claude Code é tocado.`;
    exigeConfirmacao(c, resumo);
    fs.mkdirSync(removidos, { recursive: true, mode: 0o700 }); fs.renameSync(meta.pacote, path.join(removidos, nome));
    if (intacto && meta.existia) gravaPrivado(CAT_PROPRIO, fs.readFileSync(path.join(pasta, 'antes.json'), 'utf8'));
    else if (intacto) fs.renameSync(CAT_PROPRIO, path.join(pasta, 'criado_pela_carga.json'));
    else gravaPrivado(CAT_PROPRIO, `${JSON.stringify({ ...j, plugins: j.plugins.filter((p) => p.name !== nome) }, null, 2)}\n`);
    fs.writeFileSync(path.join(pasta, 'meta.json'), JSON.stringify({ ...meta, desfeita: new Date(agora()).toISOString(), modo: intacto ? 'byte a byte' : 'só a linha desta carga' }), { mode: 0o600 });
    return { feito: `Plugins: importação ${meta.carga} desfeita (${nome} saiu do catálogo da Koema)`, carga: meta.carga, saiu: [`${nome}@koema`], byte_a_byte: intacto };
  }
  function desfazerLigar(c, pasta, meta) {
    garantePasta();
    const bruto = tenta(() => fs.readFileSync(LIGADOS, 'utf8'), null), intacto = bruto !== null && sha(bruto) === meta.sha_depois, id = meta.nomes[0];
    const j = intacto ? null : tenta(() => JSON.parse(bruto), null);
    if (!intacto && j?.[id] !== true) recusa(409, 'o plugin já não está ligado: nada a desfazer');
    const resumo = intacto ? `Desfazer a carga ${meta.carga}: ${LIGADOS.replace(os.homedir(), '~')} volta, byte a byte, ao que era antes (o plugin ${id} sai). O arquivo não mudou desde a carga.`
      : `Desfazer a carga ${meta.carga}: o arquivo mudou depois dela, então NÃO volta por cima. Sai só a linha ${JSON.stringify(id)}: true.`;
    exigeConfirmacao(c, resumo);
    if (intacto && meta.existia) gravaPrivado(LIGADOS, fs.readFileSync(path.join(pasta, 'antes.json'), 'utf8'));
    else if (intacto) fs.renameSync(LIGADOS, path.join(pasta, 'criado_pela_carga.json'));
    else { const { [id]: _fora, ...resto } = j; gravaPrivado(LIGADOS, `${JSON.stringify(resto, null, 2)}\n`); }
    fs.writeFileSync(path.join(pasta, 'meta.json'), JSON.stringify({ ...meta, desfeita: new Date(agora()).toISOString(), modo: intacto ? 'byte a byte' : 'só a linha desta carga' }), { mode: 0o600 });
    return { feito: `Plugins: carga ${meta.carga} desfeita (${intacto ? 'arquivo restaurado byte a byte' : 'saiu só a linha do plugin'})`, carga: meta.carga, saiu: [id], byte_a_byte: intacto };
  }
  return { skills, skillInstalar, mcp, mcpInstalar, plugins, pluginInstalar, pluginDesfazer, CACHE, SETTINGS, PLUGINS_DIR: pluginsDir };
}

// O resumo exato de confirmação de quem instala do catálogo = o da carga + o texto exato a gravar (`__anexo`, posto pelo servidor, nunca pela tela).
export const confirmaComAnexo = (base = confirmaPadrao) => (c, resumo) => base(c, c.__anexo ? `${resumo}\n\n${c.__anexo}` : resumo);

export function registrar(roteador, catalogo) {
  roteador.leitura('/api/k/pz/catalogo/skills', (q) => catalogo.skills({ q: q.get('q') ?? '' }));
  roteador.leitura('/api/k/pz/catalogo/mcp', (q) => catalogo.mcp({ atualizar: q.get('atualizar') === '1' }));
  roteador.leitura('/api/k/pz/catalogo/plugins', () => catalogo.plugins());
  // __anexo só o servidor põe: o que vier da tela é descartado
  const sem = ({ __anexo: _a, ...c }) => c;
  roteador.escrita('/api/k/pz/habilidades/instalar', (c) => catalogo.skillInstalar(sem(c)));
  roteador.escrita('/api/k/o2/mcp/instalar', (c) => catalogo.mcpInstalar(sem(c)));
  roteador.escrita('/api/k/pz/plugins/instalar', (c) => catalogo.pluginInstalar(sem(c)));
  roteador.escrita('/api/k/pz/plugins/desfazer', (c) => catalogo.pluginDesfazer(sem(c)));
}
