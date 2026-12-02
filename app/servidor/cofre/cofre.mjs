// Onda 19d (seção 10) · UM cofre para o app inteiro: fontes de modelo, conectores e conexões MCP guardam segredo pelo mesmo módulo.
// Antes havia duas cópias da mesma lógica (fontes/cofre.mjs e conectores/conectores.mjs:20-46); as duas agora são este arquivo.
//
// INTERFACE DE UM COFRE (o que um backend novo precisa entregar; o do Windows entra por aqui na rodada de empacotamento):
//   { nome: string, simulado?: true, indisponivel?: true,
//     guardar(id, segredo) → { ok: true } | { ok: false, motivo },
//     ler(id)              → { ok: true, segredo } | { ok: false, motivo },
//     apagar(id)           → { ok: true } | { ok: false, motivo } }
// Regras de todo backend: nunca lança; `motivo` é a CLASSE da falha, nunca a saída do programa (poderia trazer o segredo); o segredo
// não passa por argumento de linha de comando, variável de ambiente nem arquivo; responde dentro do prazo mesmo com o cofre trancado.
//
// Em volta do backend: `comMetadados` anota, SEM o valor, de quem é cada segredo e quando foi criado, usado e trocado; `criarCofre` é o
// que a tela Cofre consome (listar nomes, trocar, revogar, e o relatório só de leitura dos arquivos de segredo soltos).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta, sha } from '../onda2/comum.mjs';

const AMBIENTE = ['PATH', 'HOME', 'LANG', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR'];
export const ID_COFRE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const invalido = { ok: false, motivo: 'identificador inválido para o cofre' };

// Linux: chaveiro do sistema pelo `secret-tool` (libsecret). O segredo entra pela ENTRADA PADRÃO e sai pela saída, direto para a memória.
// `confere`: lê de volta depois de guardar e de apagar (há cofre que aceita e não persiste). `oQue`: a palavra usada nas mensagens.
export function cofreSecretTool({ servico = 'koema-canvas-fonte', atributo = 'fonte', oQue = 'chave', rotulo = 'chave da fonte', confere = true, programa = 'secret-tool', ambiente = process.env, timeout = 5000 } = {}) {
  const env = Object.fromEntries(AMBIENTE.filter((k) => ambiente[k] != null).map((k) => [k, ambiente[k]]));
  const roda = (args, entrada = '') => new Promise((ok) => {
    const f = execFile(programa, args, { env, timeout, killSignal: 'SIGKILL', maxBuffer: 64 << 10 }, (e, out) => ok({ ok: !e, codigo: e ? e.code ?? null : 0, tempo: Boolean(e?.killed), saida: out || '' }));
    f.stdin?.on('error', () => {}); f.stdin?.end(entrada);
  });
  const attrs = (id) => (ID_COFRE.test(String(id)) ? ['servico', servico, atributo, id] : null);
  const falha = (r) => (r.codigo === 'ENOENT' ? 'o programa secret-tool não está instalado' : r.tempo ? 'o cofre do sistema não respondeu a tempo (pode estar trancado ou pedindo senha)' : 'o cofre do sistema recusou o pedido');
  return {
    nome: 'cofre do sistema (secret-tool)',
    async guardar(id, segredo) {
      const a = attrs(id); if (!a || typeof segredo !== 'string' || !segredo) return invalido;
      const r = await roda(['store', `--label=Koema: ${rotulo} ${id}`, ...a], segredo);
      if (!r.ok) return { ok: false, motivo: falha(r) };
      if (!confere) return { ok: true };
      const de_volta = await roda(['lookup', ...a]);
      return de_volta.ok && de_volta.saida.trim() === segredo ? { ok: true } : { ok: false, motivo: `o cofre aceitou a ${oQue}, mas não a devolveu igual` };
    },
    async ler(id) {
      const a = attrs(id); if (!a) return invalido;
      const r = await roda(['lookup', ...a]);
      return r.ok && r.saida.trim() ? { ok: true, segredo: r.saida.trim() } : { ok: false, motivo: r.ok || r.codigo === 1 ? `a ${oQue} não está no cofre` : falha(r) };
    },
    async apagar(id) {
      const a = attrs(id); if (!a) return invalido;
      const r = await roda(['clear', ...a]);
      if (!r.ok) return { ok: false, motivo: falha(r) };
      if (!confere) return { ok: true };
      return (await roda(['lookup', ...a])).saida.trim() ? { ok: false, motivo: `a ${oQue} continuou no cofre depois de apagar` } : { ok: true };
    },
  };
}

// Windows (Credential Manager / DPAPI): ainda não existe. Falha FECHADA: nada é guardado em lugar nenhum e o motivo diz por quê.
// shortcut: stub até a rodada de empacotamento; implementar com a mesma interface (ex.: `cmdkey`/CredRead por um auxiliar assinado, ou DPAPI).
export const MOTIVO_WINDOWS = 'o cofre do Windows (Gerenciador de Credenciais) ainda não foi implementado nesta versão: nenhuma chave é guardada, nem em arquivo';
export function cofreWindows() {
  const nao = async () => ({ ok: false, motivo: MOTIVO_WINDOWS });
  return { nome: 'cofre do Windows (ainda não implementado)', indisponivel: true, guardar: nao, ler: nao, apagar: nao };
}

/** O cofre desta plataforma. `plataforma` existe para o teste escolher. */
export function cofreDoSistema({ plataforma = process.platform, ...opc } = {}) {
  return plataforma === 'win32' ? cofreWindows() : cofreSecretTool(opc);
}

// Só para a instância de ensaio e para teste: nada chega ao cofre de verdade. O nome diz isso a quem olha a tela.
export function cofreDeMemoria() {
  const m = new Map();
  return { nome: 'SIMULADO: memória do processo (some ao reiniciar)', simulado: true,
    guardar: async (id, segredo) => { m.set(id, segredo); return { ok: true }; },
    ler: async (id) => (m.has(id) ? { ok: true, segredo: m.get(id) } : { ok: false, motivo: 'a chave não está no cofre' }),
    apagar: async (id) => { m.delete(id); return { ok: true }; } };
}

/** Identificador de cofre para uma conexão MCP (o nome dela aceita maiúscula e ponto; o cofre não). */
export const idDeMcp = (nome) => `mcp-${sha(String(nome)).slice(0, 20)}`;

// ── Metadados por segredo, sem o valor: { "<escopo>:<id>": { escopo, id, dono, criado, usado, trocado } } em <dados>/cofre_meta.json.
export function criarMetadados({ arquivo, agora = Date.now } = {}) {
  if (!arquivo) throw new Error('criarMetadados: informe o arquivo');
  const le = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, `${JSON.stringify(d, null, 1)}\n`, { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  const hoje = () => new Date(agora()).toISOString();
  return {
    todos: () => Object.values(le()),
    um: (escopo, id) => le()[`${escopo}:${id}`] ?? null,
    guardado(escopo, id, dono) { const d = le(), k = `${escopo}:${id}`, a = d[k]; d[k] = { escopo, id, dono: dono ?? a?.dono ?? null, criado: a?.criado ?? hoje(), usado: a?.usado ?? null, trocado: a ? hoje() : null }; grava(d); },
    // shortcut: "último uso" com resolução de 1 minuto (não regrava o arquivo a cada leitura); baixar se alguém precisar de mais
    usado(escopo, id) { const d = le(), a = d[`${escopo}:${id}`]; if (!a || (a.usado && agora() - Date.parse(a.usado) < 60e3)) return; a.usado = hoje(); grava(d); },
    apagado(escopo, id) { const d = le(); if (!Object.hasOwn(d, `${escopo}:${id}`)) return; delete d[`${escopo}:${id}`]; grava(d); },
  };
}

/** O mesmo cofre, anotando os metadados do escopo. `dono(id)` → nome de quem usa o segredo (a fonte, o conector, a conexão). */
export function comMetadados(cofre, { meta, escopo, dono = () => null } = {}) {
  const nota = (fn) => tenta(fn); // metadado que não grava nunca derruba a operação do cofre
  return { nome: cofre.nome, ...(cofre.simulado ? { simulado: true } : {}), ...(cofre.indisponivel ? { indisponivel: true } : {}),
    async guardar(id, segredo, quem) { const r = await cofre.guardar(id, segredo); if (r.ok) nota(() => meta.guardado(escopo, id, quem ?? dono(id))); return r; },
    async ler(id) { const r = await cofre.ler(id); if (r.ok) nota(() => meta.usado(escopo, id)); return r; },
    async apagar(id) { const r = await cofre.apagar(id); if (r.ok) nota(() => meta.apagado(escopo, id)); return r; } };
}

// ── Relatório SÓ DE LEITURA dos arquivos de segredo soltos nos lugares que o app conhece. Lê nome, tamanho, permissão e data (lstat);
// nenhum arquivo é aberto e nada é copiado. A lista de lugares é a de REVISAO_SEGURANCA_PENDENTE.md (item 1) mais a pasta de dados do app.
const NOME_DE_SEGREDO = /^\.env(\..+)?$|\.env$|\.pass$|(^|[._-])(token|secret|segredo|credenciais?|credentials?)([._-]|$)/i;
export const PASSOS_REEMITIR = Object.freeze([
  'No serviço dono da chave, emita uma chave NOVA (não copie a do arquivo).',
  'Cadastre a chave nova no app, na tela de quem a usa (Modelos e contas, Conectores ou Conexões MCP): ela vai direto para o cofre.',
  'Use “Testar conexão” para conferir que a chave nova responde.',
  'No serviço, revogue a chave antiga (a que estava no arquivo).',
  'Apague o arquivo solto você mesmo. O app não apaga, não move e não lê arquivo de segredo.',
]);
// onda30e (item 4 da auditoria onda29d): a tela mostra o caminho em claro (risco de print/tela compartilhada). Em vez disso, mostra só
// a que programa/serviço o arquivo PARECE pertencer, pelo nome — o caminho fica atrás de "Detalhe técnico". Chute por nome de arquivo
// (nunca abre o arquivo); sem bater em nenhum padrão, diz isso mesmo em vez de inventar um serviço.
const SERVICO_PELO_NOME = [[/openai/i, 'OpenAI'], [/anthropic|claude/i, 'Claude / Anthropic'], [/google|gemini/i, 'Google'], [/openrouter/i, 'OpenRouter'],
  [/\bxai\b|grok/i, 'xAI'], [/telegram/i, 'Telegram'], [/whatsapp/i, 'WhatsApp'], [/github/i, 'GitHub'], [/\baws\b/i, 'AWS'], [/slack/i, 'Slack'], [/discord/i, 'Discord']];
const servicoPeloNome = (nomeArquivo, motivo) => SERVICO_PELO_NOME.find(([re]) => re.test(nomeArquivo))?.[1] ?? (/whatsapp/i.test(motivo) ? 'WhatsApp' : 'não identificado pelo nome do arquivo');
export function relatorioSoltos({ casa, dados } = {}) {
  const achados = new Map(), til = (p) => (casa && p.startsWith(casa + path.sep) ? `~${p.slice(casa.length).split(path.sep).join('/')}` : p); // ~/ é notação POSIX: barra também no Windows
  const ve = (p, motivo) => { const st = tenta(() => fs.lstatSync(p), null); if (st?.isFile() && !achados.has(p)) achados.set(p, { caminho: til(p), servico: servicoPeloNome(path.basename(p), motivo), motivo, bytes: st.size, permissao: (st.mode & 0o777).toString(8).padStart(3, '0'), outros_leem: (st.mode & 0o077) !== 0, mudado: st.mtime.toISOString() }); };
  const nomes = (d) => tenta(() => fs.readdirSync(d), []);
  const lugares = [];
  if (casa) {
    const seg = path.join(casa, '.koema/secrets'); lugares.push(til(seg)); for (const n of nomes(seg)) ve(path.join(seg, n), 'pasta de segredos em arquivo');
    for (const d of [path.join(casa, '.koema'), path.join(casa, 'koema')]) { lugares.push(til(d)); for (const n of nomes(d)) if (NOME_DE_SEGREDO.test(n)) ve(path.join(d, n), 'arquivo com nome de segredo'); }
    const w = path.join(casa, '.local/share/koema-whatsapp/token'); lugares.push(til(w)); ve(w, 'token do WhatsApp em arquivo');
  }
  if (dados) { lugares.push(til(dados)); for (const n of nomes(dados)) if (NOME_DE_SEGREDO.test(n)) ve(path.join(dados, n), 'arquivo com nome de segredo na pasta de dados do app'); }
  return { lugares, achados: [...achados.values()], passos: PASSOS_REEMITIR,
    nota: 'Só o caminho, o tamanho, a permissão e a data foram lidos. Nenhum arquivo foi aberto e nada é copiado para o cofre: chave em arquivo se reemite, não se converte.' };
}

// ── O que a tela Cofre consome. `escopos`: { fonte: { nome, cofre, troca?(antigo, novo) → valor a guardar } }. `conhecidos()` → segredos que
// o cadastro diz existir mas ainda não têm metadado (guardados antes desta onda): entram na lista como "sem data registrada".
export function criarCofre({ meta, escopos = {}, conhecidos = async () => [], soltos = {}, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao } = {}) {
  if (!meta) throw new Error('criarCofre: informe os metadados');
  const escopoDe = (c) => (typeof c?.escopo === 'string' && Object.hasOwn(escopos, c.escopo) ? escopos[c.escopo] : recusa(400, 'escopo desconhecido'));
  const idDe = (c) => (typeof c?.id === 'string' && ID_COFRE.test(c.id) ? c.id : recusa(400, 'identificador inválido'));
  const nomeDe = (escopo, id) => meta.um(escopo, id)?.dono || id;
  const algum = Object.values(escopos)[0]?.cofre;
  return {
    // Nomes e datas. NUNCA o valor, nem parte dele, nem o tamanho.
    async listar() {
      const linhas = new Map(meta.todos().filter((m) => Object.hasOwn(escopos, m.escopo)).map((m) => [`${m.escopo}:${m.id}`, m]));
      // sem metadado, só entra se o cofre tem mesmo o segredo (o valor lido é descartado aqui): cadastro cuja chave foi revogada não aparece
      for (const c of await Promise.resolve().then(conhecidos).catch(() => [])) if (Object.hasOwn(escopos, c.escopo) && !linhas.has(`${c.escopo}:${c.id}`) && (await escopos[c.escopo].cofre.ler(c.id)).ok) linhas.set(`${c.escopo}:${c.id}`, { escopo: c.escopo, id: c.id, dono: c.dono ?? null, criado: null, usado: null, trocado: null });
      return { cofre: { nome: algum?.nome ?? 'sem cofre', simulado: algum?.simulado === true, indisponivel: algum?.indisponivel === true },
        entradas: [...linhas.values()].map((m) => ({ ...m, escopo_nome: escopos[m.escopo].nome })).sort((a, b) => a.escopo.localeCompare(b.escopo) || String(a.dono ?? a.id).localeCompare(String(b.dono ?? b.id))),
        nota: 'O valor de um segredo nunca volta para a tela: aqui só aparecem o nome, de quem é e as datas.' };
    },
    // Trocar = guardar um valor novo por cima. O antigo deixa de existir no app; revogar no provedor é com a pessoa.
    async trocar(c = {}) {
      const e = escopoDe(c), id = idDe(c);
      if (typeof c.segredo !== 'string' || c.segredo.length < 8 || c.segredo.length > 400 || /\s|[\u0000-\u001f\u007f]/.test(c.segredo)) recusa(400, 'segredo novo: de 8 a 400 caracteres, sem espaço');
      exigeConfirmacao(c, `Trocar o segredo de "${nomeDe(c.escopo, id)}" (${e.nome}) pelo valor novo que você digitou. O valor antigo é sobrescrito no cofre e não volta. Revogue o antigo também no serviço que o emitiu.`);
      let valor = c.segredo;
      if (e.troca) { const a = await e.cofre.ler(id); if (!a.ok) recusa(409, `não há o que trocar: ${a.motivo}`); valor = e.troca(a.segredo, c.segredo); }
      const g = await e.cofre.guardar(id, valor); if (!g.ok) recusa(503, `não disponível: cofre (${g.motivo}). O valor antigo foi mantido`);
      return { feito: `Cofre: segredo de "${nomeDe(c.escopo, id)}" trocado`, escopo: c.escopo, id };
    },
    // Revogar = apagar do cofre. Quem usava passa a falhar com "não está no cofre" até receber outro.
    async revogar(c = {}) {
      const e = escopoDe(c), id = idDe(c), nome = nomeDe(c.escopo, id);
      exigeConfirmacao(c, `Revogar o segredo de "${nome}" (${e.nome}): ele é apagado do cofre. O que dependia dele para de funcionar até você cadastrar outro. Não dá para desfazer. Revogue-o também no serviço que o emitiu.`);
      const a = await e.cofre.apagar(id); if (!a.ok) recusa(502, `o segredo não saiu do cofre (${a.motivo})`);
      tenta(() => meta.apagado(c.escopo, id)); // cobre o segredo "conhecido" que nunca teve metadado
      return { feito: `Cofre: segredo de "${nome}" revogado (apagado do cofre)`, escopo: c.escopo, id };
    },
    soltos: () => relatorioSoltos(soltos),
  };
}

export const P = '/api/k/fontes/cofre'; // sob `fontes/`: o prefixo já é servido pela ponte (nenhuma entrada nova na lista de prefixos)
export function registrarCofre(roteador, cofre) {
  roteador.leitura(`${P}/lista`, () => cofre.listar());
  roteador.leitura(`${P}/soltos`, () => cofre.soltos());
  roteador.escrita(`${P}/trocar`, (c) => cofre.trocar(c));
  roteador.escrita(`${P}/revogar`, (c) => cofre.revogar(c));
  return cofre;
}
