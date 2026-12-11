// Onda 19e · a primeira conversa: o app sem configuração se apresenta, olha o computador, pede UM motor de IA, testa de ponta a ponta,
// aplica os padrões seguros e oferece a primeira tarefa. Tudo retomável (<dados>/primeira.json) e sem pedir terminal nem edição de arquivo.
// Nada aqui duplica o cadastro de fontes nem o das contas: o motor escolhido é uma FONTE (`fontes/fontes.mjs`, chave no cofre) ou uma
// CONTA (`assinaturas/`), e a conversa usa os mesmos caminhos de sempre. Este módulo só guarda QUAL é o motor padrão de quem começa.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { clienteMensagens } from '../fontes/conversa.mjs';
import { opcoesDeModelo, MODELOS } from './modelos_locais.mjs';
import { mapearComputador, memoriaParaModelos } from './mapeamento.mjs';
import { textoIdentidade, naAssinatura } from '../identidade/identidade.mjs';
import { recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tokenInterno, tenta } from '../onda2/comum.mjs';
import { ID_SESSAO } from '../harness/log.mjs';
import { reterLeiturasReservadas } from '../harness/contexto_reservado.mjs';
import { motorAssinatura } from '../assinaturas/motor.mjs';

// Onda 29b: "memorias" entra entre "computador" e "motor" — depois de ver o que já existe neste computador (inclusive de
// agentes/Koema anteriores), antes de escolher o motor de IA. Pular esse passo nunca trava nada (ver `estado().passo`).
export const PASSOS = Object.freeze(['boas-vindas', 'computador', 'memorias', 'motor', 'teste', 'padroes', 'tarefa', 'pronto']);
// r23 · endereço oficial de instalação do Claude Code. A CONFIRMAR PELO FÁBIO: enquanto for '' a tela mostra só o texto, sem link (nenhum endereço inventado).
export const CLAUDE_CODE_SITE_OFICIAL = '';
export const TEXTO_SEM_CLAUDE = 'O Claude Code não foi encontrado neste computador. Para usar a sua conta Claude, instale pelo site oficial da Anthropic; ou comece agora, grátis e sem cadastro.';
const TEMPO_LOGIN_MS = 5 * 60_000;
// Variável de ambiente com cara de segredo nunca vai para o programa de login (além de tudo que é KOEMA_*).
const PARECE_SEGREDO = /token|secret|passw|api[_-]?key|credential|private[_-]?key|session|auth|cookie|bearer|_key$/i;
export const PAPEIS = Object.freeze({
  financas: { nome: 'Finanças', tarefas: ['Confira este número antes de eu reportar: vou colar a conta e a origem.', 'Explique a planilha que vou anexar: o que cada aba faz e de onde vem o total.', 'Monte o roteiro do fechamento do mês, com dono e prazo de cada passo.'] },
  comercial: { nome: 'Comercial', tarefas: ['Escreva o rascunho de um e-mail de retomada para um cliente que parou de responder.', 'Resuma a proposta que vou anexar em cinco pontos para a reunião.', 'Prepare a reunião com um cliente novo: objetivo, pauta e três perguntas difíceis.'] },
  operacoes: { nome: 'Operações', tarefas: ['Transforme este processo que vou descrever em um passo a passo com dono e prazo.', 'Organize a pasta que vou indicar: proponha a estrutura antes de mover qualquer coisa.', 'Monte uma lista de verificação para a rotina que se repete toda semana.'] },
  juridico: { nome: 'Jurídico', tarefas: ['Resuma o contrato que vou anexar: obrigações, prazos, valores e onde está cada cláusula.', 'Compare as duas versões de documento que vou anexar e liste o que mudou.', 'Escreva o rascunho de uma resposta formal a uma notificação.'] },
  rh: { nome: 'RH', tarefas: ['Escreva o rascunho de um comunicado interno claro e curto sobre uma mudança.', 'Monte o roteiro de uma entrevista para a vaga que vou descrever.', 'Organize as anotações de uma reunião em decisões e tarefas com dono e prazo.'] },
  engenharia: { nome: 'Engenharia', tarefas: ['Explique o que faz o arquivo de código que vou anexar e onde pode haver erro.', 'Planeje esta entrega em passos pequenos, com o critério de pronto de cada um.', 'Revise o texto técnico que vou colar e aponte o que está ambíguo.'] },
});
export const PASSEIO = Object.freeze([
  ['Ler e resumir', 'Anexe um documento ou uma planilha e peça o resumo, a explicação de um número ou as diferenças entre duas versões.'],
  ['Escrever', 'Peça o rascunho de um e-mail, comunicado ou relatório. Eu escrevo; quem envia é você.'],
  ['Conferir', 'Antes de reportar um número, peça para eu conferir a conta, a origem, a unidade e o período.'],
  ['Planejar', 'Descreva um trabalho grande e eu quebro em passos com dono, prazo e critério de pronto.'],
  ['Organizar', 'Indique uma pasta e eu proponho a arrumação. Só movo ou apago depois de você aprovar.'],
  ['Lembrar', 'Peça para eu guardar um fato ou uma decisão. A memória começa vazia e fica só neste computador.'],
]);
// provedor da chave → protocolo e endereço. "outro": a pessoa informa o endereço (precisa ser https, regra do cadastro de fontes).
export const PROVEDORES = Object.freeze({
  anthropic: { nome: 'Anthropic (Claude)', protocolo: 'anthropic', base: 'https://api.anthropic.com/v1' },
  openai: { nome: 'OpenAI', protocolo: 'openai', base: 'https://api.openai.com/v1' },
  outro: { nome: 'Outro serviço compatível com OpenAI', protocolo: 'openai', base: null },
});
// Onda 29b (consertos): nada de nome técnico cru na tela — cada item diz o que PERMITE fazer, em linguagem de gente; o
// nome técnico (ex. "tmux", "Git") só aparece atrás de "Detalhe técnico" na tela, nunca na frase principal.
// [id, nome técnico, o que isto permite]
const PROGRAMAS_VISTOS = [
  ['git', 'Git', 'consigo acompanhar e comparar versões de arquivos de um projeto'],
  ['python', 'Python', 'consigo rodar scripts e automações escritos em Python'],
  ['tmux', 'tmux', 'consigo abrir um terminal completo e deixar uma tarefa rodando'],
  ['chrome', 'Google Chrome', 'consigo abrir páginas da internet pelo Chrome, quando você autorizar'],
  ['edge', 'Microsoft Edge', 'consigo abrir páginas da internet pelo Edge, quando você autorizar'],
  ['firefox', 'Mozilla Firefox', 'consigo abrir páginas da internet pelo Firefox, quando você autorizar'],
  ['ollama', 'Ollama', 'consigo rodar um motor de IA neste computador, sem depender da internet'],
  ['claude', 'Claude Code', 'consigo conversar usando a sua conta do Claude Code já instalada'],
  ['codex', 'Codex', 'consigo conversar usando a sua conta do Codex já instalada'],
  ['gemini', 'Gemini', 'consigo conversar usando a sua conta do Gemini já instalada'],
  ['agy', 'Antigravity', 'consigo conversar usando a sua conta Google pelo Antigravity já instalado'],
];
// Sem conta nenhuma: serviço público gratuito, compatível com OpenAI, sem chave (medido 11/12). Cadastro sem chave = sem cofre (no navegador não há).
// shortcut: serviço de terceiro sem garantia de vida útil; se cair, trocar por outro gratuito aqui.
const GRATIS = Object.freeze({ nome: 'Modelo grátis (Pollinations)', tipo: 'local', base: 'https://text.pollinations.ai/openai', modelo: 'openai-fast' });
const NOMES_CONTA = Object.freeze({ claude: 'Claude', agy: 'Antigravity (conta Google)', codex: 'Codex (conta ChatGPT)', gemini: 'Gemini' });
const NOME_SO = { linux: 'Linux', win32: 'Windows', darwin: 'macOS' };

export function criarPrimeira({ arquivo, fontes, cofre, conversaFonte, assinaturas = null, novaSessao, lerMaquina, achar, terminal = () => null, llm = null, precisaPorModo = false, dados, raizTrabalho, areaTrabalho = null,
  resumoDoDia = null, atualizarContas = () => {}, prepararPasta = null, reconhecer = null, casa = os.homedir(), env = process.env, buscar = fetch, criarProcesso = spawn, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, agora = Date.now } = {}) {
  const ler = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; };
  const grava = (mais) => { const d = { ...ler(), ...mais }; fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); return d; };
  const forcada = env.KOEMA_UI_PRIMEIRA === '1'; // ensaio: mostra a primeira conversa mesmo com pasta de dados de teste
  const precisa = () => (precisaPorModo || forcada) && ler().concluida !== true;

  // ── (b) o computador ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Motores locais procurados: só nesta máquina (127.0.0.1). KOEMA_PRIMEIRA_MOTORES (JSON) troca a lista, para teste e para porta fora do padrão.
  const candidatos = () => tenta(() => { const l = JSON.parse(env.KOEMA_PRIMEIRA_MOTORES); return Array.isArray(l) ? l : null; }, null) || [
    { id: 'ollama', nome: 'Ollama', base: `http://${/^[\w.:-]+$/.test(env.OLLAMA_HOST || '') && /^(127\.|localhost)/.test(env.OLLAMA_HOST) ? env.OLLAMA_HOST : '127.0.0.1:11434'}/v1` },
    { id: 'lmstudio', nome: 'LM Studio', base: 'http://127.0.0.1:1234/v1' }, { id: 'llamacpp', nome: 'llama.cpp', base: 'http://127.0.0.1:8080/v1' },
    ...(llm ? [{ id: 'motor-do-app', nome: 'Motor local já configurado', base: `${llm}/v1` }] : []) ];
  // Defeito 3 (onda26a) · endereço digitado à mão: só http://127.0.0.1:<porta> ou http://localhost:<porta>, com ou sem /v1 no fim.
  const ENDERECO_LOCAL = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})\/?(?:v1\/?)?$/i;
  const enderecoLocalOuRecusa = (s) => { const t = String(s ?? '').trim(); if (!ENDERECO_LOCAL.test(t)) recusa(400, 'endereço inválido: use http://127.0.0.1:<porta> ou http://localhost:<porta>, com ou sem /v1 no fim; outro endereço não é aceito aqui'); return /\/v1\/?$/i.test(t) ? t.replace(/\/+$/, '') : `${t.replace(/\/+$/, '')}/v1`; };
  async function sondar(c) {
    try {
      const r = await buscar(`${c.base}/models`, { signal: AbortSignal.timeout(1500), redirect: 'manual', headers: { accept: 'application/json' } });
      if (!r.ok) return null;
      const j = await r.json(), lista = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
      return { id: c.id, nome: c.nome, base: c.base, modelos: lista.map((m) => String(m?.id ?? m?.name ?? '')).filter(Boolean).slice(0, 50) };
    } catch { return null; }
  }
  async function computador() {
    const [m, locais, lista] = await Promise.all([lerMaquina().catch(() => null), Promise.all(candidatos().map(sondar)), fontes.listar().catch(() => null)]);
    const t = terminal();
    const plataforma = m?.plataforma || process.platform;
    // Onda 29b: mapeamento ampliado (só leitura, sem rede) — pastas de trabalho, suíte de escritório, modelos locais já
    // baixados e as fontes de memória de agentes/Koema anteriores. Nunca lança: falha vira lista vazia, a tela não quebra.
    // `origemGpu`: melhor esforço SEM reabrir a leitura da placa (o mesmo `lerMaquina` já tentou nvidia-smi antes de
    // cair em /sys/class/drm no Linux; nvidia-smi instalado + placa achada é tratado como a origem "nvidia-smi").
    const origemGpu = plataforma === 'win32' ? null : Boolean(achar('nvidia-smi').caminho) && (m?.gpus?.length ?? 0) > 0 ? 'nvidia-smi' : null;
    const mapa = tenta(() => mapearComputador({ casa, plataforma, env, achar, vram_gib: m?.vram_gib ?? null, origemGpu }),
      { pastas_trabalho: [], suite_escritorio: [], modelos_locais_baixados: null, fontes_memoria: [], memoria_para_modelos: { gib: m?.vram_gib ?? null, medido: false, motivo: 'o mapeamento falhou' } });
    const memoriaModelos = mapa.memoria_para_modelos;
    const motorLocalPronto = locais.filter(Boolean).find((x) => x.modelos.length) || null;
    const contaPronta = (lista?.contas || []).find((c) => c.instalado && c.suportado !== false && c.estado === 'logado') || null;
    return {
      sistema: NOME_SO[m?.plataforma] || m?.plataforma || 'não identificado',
      versao_sistema: tenta(() => os.release(), null),
      maquina: m && { memoria_gib: m.ram?.total_gib ?? null, memoria_livre_gib: m.ram?.livre_gib ?? null, processador: m.cpu?.modelo ?? null, nucleos: m.cpu?.nucleos ?? null,
        placa: m.gpus?.[0]?.nome ?? null, placa_gib: m.vram_gib ?? null, placa_incerta: m.gpus?.some((g) => g.vram_incerta) || false },
      instalados: PROGRAMAS_VISTOS.map(([id, nome_tecnico, capacidade]) => ({ id, nome_tecnico, capacidade, achado: Boolean(achar(id).caminho) })),
      terminal: t && { nome: t.nome, completo: t.completo, limite: t.limite ?? null },
      motores: { locais: locais.filter(Boolean), contas: (lista?.contas || []).filter((c) => c.instalado && c.suportado !== false).map((c) => ({ id: c.id, nome: c.nome, logado: c.estado === 'logado', estado: c.estado, local: c.local === true })) },
      cofre: lista?.cofre?.nome ?? null,
      modelos: opcoesDeModelo({ ram_gib: m?.ram?.total_gib ?? null, vram_gib: memoriaModelos.gib }),
      ollama: Boolean(achar('ollama').caminho),
      ...mapa,
      // Onda 29b (conserto 2): o que a Koema PROPÕE a partir do que achou — motor sugerido (com o porquê) e as pastas que
      // ela poderia ler, se a pessoa deixar (nada é concedido sozinho; "pode ler" é só a lista de candidatas).
      proposta: {
        motor: motorLocalPronto ? { tipo: 'local', id: motorLocalPronto.id, nome: motorLocalPronto.nome, razao: `já está aberto neste computador, com ${motorLocalPronto.modelos.length} ${motorLocalPronto.modelos.length === 1 ? 'modelo pronto' : 'modelos prontos'} — não precisa de chave nem de internet depois de configurado.` }
          : contaPronta ? { tipo: 'conta', id: contaPronta.id, nome: contaPronta.nome, razao: 'você já está logado nessa conta neste computador — uso ela, sem pedir chave nova.' }
          : null,
        pastas_leitura: mapa.pastas_trabalho.filter((x) => x.existe).map((x) => x.caminho),
      },
    };
  }

  // ── (c) um motor ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const nomeLivre = async (base) => { const tem = new Set(((await fontes.listar()).fontes || []).map((f) => f.nome.toLowerCase())); let n = base; for (let i = 2; tem.has(n.toLowerCase()); i++) n = `${base} ${i}`; return n; };
  // Cadastra (ou reaproveita, se o endereço já está cadastrado), lê os modelos, liga e marca como o motor de quem começa.
  async function ligarFonte({ nome, tipo, protocolo, base, chave, modelo, confirmacao }) {
    const ja = (await fontes.listar()).fontes.find((f) => f.base === String(base).replace(/\/+$/, '') && f.tipo === tipo && tipo === 'local');
    const f = ja || (await fontes.adicionar({ nome: await nomeLivre(nome), tipo, base, ...(tipo === 'api' ? { protocolo, chave, modelo, confirmacao } : { confirmacao }) })).fonte;
    let modelos;
    // shortcut: fonte que não respondeu fica cadastrada e DESLIGADA (remover pede confirmação na tela de fontes); limpar sozinho quando o cadastro ganhar "testar antes de gravar".
    try { modelos = (await fontes.buscarModelos({ id: f.id })).modelos; }
    catch (e) { recusa(e?.status || 502, `${e?.message || 'o motor não respondeu'}. Nada foi ligado${tipo === 'api' ? '; o cadastro ficou desligado em Configurações › Modelos e contas, e você pode removê-lo lá' : ''}.`); }
    if (!modelos.length) recusa(502, 'o motor respondeu, mas não tem nenhum modelo pronto para conversar');
    const escolhido = modelo && modelos.includes(modelo) ? modelo : modelos[0];
    await fontes.ligar({ id: f.id, ligada: true });
    grava({ motor: { tipo: 'fonte', fonte: f.id, modelo: escolhido, nome: f.nome, local: f.local === true }, teste: null });
    return { feito: `Primeira conversa: motor definido (${f.nome}, modelo ${escolhido})`, motor: ler().motor, modelos };
  }
  async function usarLocal(c = {}) {
    const alvo = candidatos().find((x) => x.id === c.id) || (typeof c.base === 'string' ? { nome: 'Motor local', base: enderecoLocalOuRecusa(c.base) } : null) || recusa(400, 'diga qual motor local usar');
    return ligarFonte({ nome: alvo.nome, tipo: 'local', base: alvo.base, modelo: c.modelo });
  }
  // Defeito 3 (onda26a) · endereço de servidor local digitado pela pessoa: só http://127.0.0.1:<porta> ou http://localhost:<porta>, com ou
  // sem /v1 no fim. Vale tanto para a sondagem (botão "Procurar") quanto para ligar de fato (`usarLocal` com `base` em vez de `id`); a tela
  // só repete esta régua para avisar cedo, quem decide é sempre o servidor.
  async function sondarEndereco(endereco) {
    const base = enderecoLocalOuRecusa(endereco);
    const achado = await sondar({ id: 'endereco', nome: 'Endereço informado', base });
    return achado ? { feito: `Primeira conversa: achei ${achado.modelos.length} ${achado.modelos.length === 1 ? 'modelo' : 'modelos'} em ${base}`, achado: true, motor: achado }
      : { feito: 'Primeira conversa: nada respondeu nesse endereço', achado: false, motivo: 'não encontrei nenhum modelo pronto nesse endereço. Confira se o programa está aberto e com o servidor ligado.' };
  }
  async function usarChave(c = {}) {
    const p = Object.hasOwn(PROVEDORES, c.provedor ?? '') ? PROVEDORES[c.provedor] : recusa(400, `provedor: ${Object.keys(PROVEDORES).join(', ')}`);
    return ligarFonte({ nome: p.base ? p.nome : 'Serviço com chave', tipo: 'api', protocolo: p.protocolo, base: p.base || c.base, chave: c.chave, modelo: c.modelo, confirmacao: c.confirmacao });
  }
  async function usarConta(c = {}) {
    const conta = ((await fontes.listar()).contas || []).find((x) => x.id === c.id && x.instalado && x.suportado !== false) || recusa(404, 'esse programa de conta não está instalado neste computador');
    if (conta.estado === 'nao_logado') recusa(409, `${conta.nome} está instalado, mas sem login. Clique em "Entrar com a conta Claude" (ou entre pelo programa) e volte aqui.`);
    grava({ motor: { tipo: 'conta', conta: conta.id, nome: conta.nome, modelo: conta.nome, local: conta.local === true }, teste: null });
    return { feito: `Primeira conversa: motor definido (${conta.nome}, pela conta já logada)`, motor: ler().motor };
  }
  // Baixar um modelo local: só depois do clique de confirmação com o texto exato. Um por vez. O progresso fica na memória do processo.
  let baixando = null; // { modelo, estado: 'baixando' | 'pronto' | 'erro', pct, linha, inicio }
  function baixar(c = {}) {
    const m = MODELOS.find((x) => x.id === c.modelo) || recusa(400, 'modelo fora da lista do app');
    const ollama = achar('ollama').caminho || recusa(409, 'para baixar um modelo local é preciso o Ollama instalado neste computador (instalador em ollama.com/download). Depois de instalar, volte aqui.', { precisa_ollama: true });
    if (baixando?.estado === 'baixando') recusa(409, `já há um modelo sendo baixado (${baixando.modelo})`);
    exigeConfirmacao(c, `Baixar o modelo "${m.nome}" (${m.id}), de aproximadamente ${String(m.gb).replace('.', ',')} GB, pelo Ollama. O arquivo vem da internet e fica neste computador. O tempo depende da sua conexão.`);
    const b = baixando = { modelo: m.id, estado: 'baixando', pct: null, linha: 'começando…', inicio: agora() };
    const f = criarProcesso(ollama, ['pull', m.id], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const le = (d) => { const t = String(d).split(/[\r\n]+/).map((x) => x.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trim()).filter(Boolean).at(-1); if (!t) return; b.linha = t.slice(0, 160); const p = /(\d{1,3})%/.exec(t); if (p) b.pct = Math.min(100, Number(p[1])); };
    f.stdout?.on('data', le); f.stderr?.on('data', le);
    f.on('error', (e) => { b.estado = 'erro'; b.linha = `o Ollama não abriu: ${e.message}`; });
    f.on('exit', (cod) => { if (b.estado !== 'baixando') return; if (cod === 0) { b.estado = 'pronto'; b.pct = 100; } else { b.estado = 'erro'; b.linha = b.linha || `o Ollama saiu com código ${cod}`; } });
    return { feito: `Primeira conversa: baixando o modelo ${m.id} pelo Ollama`, baixando: { ...b } };
  }

  // ── (d) o teste de ponta a ponta: uma pergunta de verdade, uma resposta de verdade ─────────────────────────────────────────────────
  const PERGUNTA = 'Responda só com a palavra: pronto';
  async function testar() {
    const m = ler().motor || recusa(409, 'escolha um motor antes de testar');
    const t0 = agora(); let texto = '', pensou = '';
    try {
      const sinal = AbortSignal.timeout(90_000);
      if (m.tipo === 'conta') { for await (const p of assinaturas.fluxo(naAssinatura({ assinatura: m.conta, mensagens: [{ role: 'user', content: PERGUNTA }] }), { sinal })) texto += p; }
      else {
        const f = fontes.paraUso({ fonte: m.fonte }); let chave = null;
        if (f.tipo === 'api') { const c = await cofre.ler(f.id); if (!c.ok) throw new Error(`cofre: ${c.motivo}`); chave = c.segredo; }
        for await (const p of clienteMensagens({ protocolo: f.protocolo, base: f.base, chave, modelo: m.modelo, mensagens: [{ role: 'system', content: textoIdentidade() }, { role: 'user', content: PERGUNTA }], sinal, buscar, maxTokens: 512 })) { if (p.tipo === 'texto') texto += p.delta; else if (p.tipo === 'raciocinio') pensou += p.delta; } // TIME-PORTATIL 1.1.4: modelo que raciocina antes (Qwen3) gastava os 64 tokens pensando
      }
    } catch (e) {
      // F4 r6: motor que raciocinou e não chegou ao texto no teto do teste está VIVO, mas não é apresentado como resposta: estado próprio.
      if (pensou.trim() && /resposta vazia/.test(String(e?.message))) {
        const teste = { ok: true, so_raciocinio: true, em: new Date(agora()).toISOString(), ms: agora() - t0, resposta: '',
          frase: `O motor ${m.nome} está respondendo: raciocinou sobre a pergunta e não chegou ao texto dentro do limite do teste. Ele pensa antes de falar, então as respostas podem demorar mais.` };
        grava({ teste }); return { feito: 'Primeira conversa: motor vivo (só raciocínio no limite do teste)', teste };
      }
      {
      const teste = { ok: false, em: new Date(agora()).toISOString(), ms: agora() - t0, frase: `O motor não respondeu ao teste: ${String(e?.message || e).slice(0, 200)}. Confira se ele está aberto e tente de novo, ou escolha outro motor.` };
      grava({ teste }); return { feito: 'Primeira conversa: o teste do motor falhou', teste };
      }
    }
    const ok = texto.trim().length > 0, seg = ((agora() - t0) / 1000).toFixed(1).replace('.', ',');
    const teste = { ok, em: new Date(agora()).toISOString(), ms: agora() - t0, resposta: texto.trim().slice(0, 200),
      frase: ok ? `Funcionou: perguntei e o motor ${m.nome} respondeu "${texto.trim().slice(0, 60)}" em ${seg} s.` : `O motor ${m.nome} aceitou a pergunta, mas devolveu resposta vazia. Tente de novo ou escolha outro motor.` };
    grava({ teste }); return { feito: `Primeira conversa: teste do motor ${ok ? 'passou' : 'voltou vazio'}`, teste };
  }

  // ── (e) padrões seguros: gravados aqui e LIDOS de volta dos arquivos (o que a tela mostra é o que está valendo) ────────────────────
  const lerChave = (arq, campo) => tenta(() => JSON.parse(fs.readFileSync(path.join(dados, arq), 'utf8'))[campo], undefined);
  function padroes({ aplicar = false } = {}) {
    if (aplicar) {
      const arq = path.join(dados, 'prefs_servidor.json'), atual = tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')), {}) || {};
      fs.mkdirSync(dados, { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${arq}.tmp`, JSON.stringify({ ...atual, confiarPastasAutomaticamente: false, raizesProjeto: [] }), { mode: 0o600 }); fs.renameSync(`${arq}.tmp`, arq);
      if (raizTrabalho && !areaTrabalho) tenta(() => fs.mkdirSync(raizTrabalho, { recursive: true }));
      grava({ padroes_em: new Date(agora()).toISOString() });
    }
    const raizes = lerChave('prefs_servidor.json', 'raizesProjeto'), area = areaTrabalho?.();
    return { itens: [
      { id: 'nuvem', nome: 'Serviços de fora', valor: 'caso a caso', ok: true, frase: 'Nada sai deste computador sem você ter escolhido o serviço para aquela conversa. Conversa marcada como confidencial só usa motor local.' },
      // D622: `resumoDoDia` = { ligado(), definir(bool) } dado pela ponte; sem ele (teste, só leitura) o item não aparece
      ...(resumoDoDia ? [{ id: 'resumo_dia', nome: 'Resumo do dia', valor: resumoDoDia.ligado() ? 'ligado' : 'desligado', ok: true, alterna: true, frase: 'Quando você pergunta o que foi feito no dia a um serviço de fora que você escolheu, eu envio uma linha por conversa do dia. Assunto confidencial fica de fora. Trechos inteiros de outras conversas só vão se você ligar isso na conversa.' }] : []),
      { id: 'confiar', nome: 'Confiar sozinha em pastas', valor: lerChave('prefs_servidor.json', 'confiarPastasAutomaticamente') === false && Array.isArray(raizes) && !raizes.length ? 'desligado' : 'ligado', ok: lerChave('prefs_servidor.json', 'confiarPastasAutomaticamente') === false && Array.isArray(raizes) && !raizes.length, frase: 'Nenhuma pasta é marcada como confiável sem você pedir.' },
      { id: 'navegador', nome: 'Navegador controlado por mim', valor: lerChave('navegador.json', 'ligada') === true ? 'ligado' : 'desligado', ok: lerChave('navegador.json', 'ligada') !== true, frase: 'Eu não abro nem preencho páginas da internet.' },
      { id: 'mods', nome: 'Extensões com código', valor: lerChave('mods.json', 'ligada') === true ? 'ligado' : 'desligado', ok: lerChave('mods.json', 'ligada') !== true, frase: 'Nenhuma extensão de terceiros roda dentro do app.' },
      ...(area ? [{ id: 'pasta', nome: 'Pasta de trabalho', valor: area.pronta ? 'conferida' : 'preparo pendente', ok: area.pronta, caminho: area.raiz, frase: 'Prepare pela permissão junto ao compositor. ' + area.motivos.join('; ') }] : [{ id: 'pasta', nome: 'Pasta de trabalho', valor: raizTrabalho && fs.existsSync(raizTrabalho) ? 'criada' : 'ainda não existe', ok: Boolean(raizTrabalho && fs.existsSync(raizTrabalho)), frase: 'Só gravo arquivos nesta pasta, e cada gravação pede a sua aprovação.', caminho: raizTrabalho || null }]),
    ] };
  }

  function resumoDia(c = {}) {
    if (!resumoDoDia) recusa(503, 'esta opção não está disponível nesta instância');
    if (typeof c.ligado !== 'boolean') recusa(400, 'ligado: true ou false');
    resumoDoDia.definir(c.ligado);
    return { feito: `Resumo do dia para serviços de fora: ${c.ligado ? 'ligado' : 'desligado'}`, ...padroes() };
  }

  // r23 · a pasta de trabalho nasce sozinha no primeiro uso: sem ela o app rebaixaria a conversa para só leitura. Falha não derruba o primeiro uso; o resultado diz se ficou pronta.
  const pastaDeTrabalho = () => { if (!prepararPasta) return null; try { const r = prepararPasta(); return { pronta: r?.pronta !== false }; } catch (e) { return { pronta: false, motivo: String(e?.message || e).slice(0, 160) }; } };

  // ── (f) primeira tarefa: nasce uma conversa de verdade, já ligada ao motor escolhido ───────────────────────────────────────────────
  function concluir(c = {}) {
    const d = ler();
    if (!d.motor) recusa(409, 'falta escolher um motor');
    if (d.teste?.ok !== true) recusa(409, 'falta o teste do motor passar');
    if (c.papel != null && !Object.hasOwn(PAPEIS, c.papel)) recusa(400, `área: ${Object.keys(PAPEIS).join(', ')}`);
    padroes({ aplicar: true });
    // D944: todo caminho de conclusão (conta, chave ou modelo local) passa pelo reconhecimento, sempre depois da cópia de segurança
    // (as duas só agem uma vez). Falha aqui nunca impede concluir: a importação manual continua na tela de memórias anteriores.
    if (reconhecer) try { copiaDeSeguranca(); Promise.resolve(reconhecer({ casa, copia: ler().copia_seguranca })).catch(() => {}); } catch { /* sem cópia, sem importação */ }
    const pasta = pastaDeTrabalho();
    const sessao = novaSessao();
    grava({ concluida: true, passo: 'pronto', papel: c.papel ?? d.papel ?? null, concluida_em: new Date(agora()).toISOString(), consentidas: d.motor.local ? d.consentidas || [] : [...new Set([...(d.consentidas || []), sessao])].slice(-1000) });
    padraoPara(sessao);
    return { feito: 'Primeira conversa concluída: o app está configurado', sessao, pasta, sugestoes: c.papel ? PAPEIS[c.papel].tarefas : [] };
  }

  // ── r23 · primeiro uso SEM guia: o motor é a conta Claude do próprio usuário (Claude Code), decidido sozinho ──────────────────────────
  // Estados: pronto (instalado e logado) · precisa_entrar (instalado, sem login) · esperando (login em andamento) · sem_claude (não instalado) · erro.
  // Só o RESULTADO de `claude auth status` (booleano) é usado; nenhum arquivo de credencial é aberto; o app não instala nada.
  let login = null; // { p, inicio, fim: null | 'saiu' | 'erro' | 'tempo', timer }
  // Uma coisa de cada vez: dois cliques, duas abas ou duas chamadas diretas nunca criam duas sessões nem dois logins.
  let fila = Promise.resolve();
  const umPorVez = (fn) => { const r = fila.then(fn, fn); fila = r.catch(() => {}); return r; };
  async function contaClaude() {
    tenta(() => atualizarContas());
    if (assinaturas?.testar) await Promise.resolve(assinaturas.testar({ id: 'claude' })).catch(() => {}); // força `auth status` de novo (o catálogo guarda 60 s)
    const lista = await fontes.listar().catch(() => null);
    return (lista?.contas || []).find((c) => c.id === 'claude' && c.instalado && c.suportado !== false) || null;
  }
  const semClaude = () => ({ estado: 'sem_claude', texto: TEXTO_SEM_CLAUDE, ...(CLAUDE_CODE_SITE_OFICIAL ? { endereco: CLAUDE_CODE_SITE_OFICIAL } : {}) });
  function encerraLogin() { try { login?.p?.kill?.(); } catch { /* já tinha saído */ } clearTimeout(login?.timer); }
  // Primeira tela: TUDO que dá para usar nesta máquina, não só Claude (pedido 11/12): conta instalada, motor local respondendo e o grátis.
  async function opcoes() {
    const [contas, locais] = await Promise.all([fontes.listar().then((l) => l?.contas || []).catch(() => []), Promise.all(candidatos().map(sondar))]);
    return [
      ...contas.filter((k) => k.instalado && k.suportado !== false && Object.hasOwn(NOMES_CONTA, k.id)).map((k) => ({ id: `conta:${k.id}`, nome: NOMES_CONTA[k.id], tipo: 'conta', logado: k.estado === 'logado' })),
      ...locais.filter((l) => l?.modelos?.length).map((l) => ({ id: `local:${l.id}`, nome: l.nome, tipo: 'local' })),
      { id: 'gratis', nome: GRATIS.nome, tipo: 'gratis' },
    ];
  }
  const automatico = () => umPorVez(async () => { const r = await automaticoSemFila(); return r?.estado === 'precisa_entrar' || r?.estado === 'sem_claude' ? { ...r, opcoes: await opcoes() } : r; });
  // A pessoa escolheu uma opção da lista. Conta sem login: o teste falha e a frase diz como entrar pelo próprio programa.
  async function escolher(c = {}) {
    const id = String(c.id ?? '');
    if (ler().concluida) recusa(409, 'O primeiro uso já foi concluído: troque o modelo em Configurações › Modelos e contas.');
    if (id === 'gratis') return gratis();
    if (id === 'conta:claude') return entrar();
    const m = /^conta:(agy|codex|gemini)$/.exec(id);
    if (m) { const r = await umPorVez(() => configurar(m[1], NOMES_CONTA[m[1]])); return r.estado === 'pronto' ? r : { ...r, frase: `${NOMES_CONTA[m[1]]} não respondeu. Se ainda não entrou na conta, abra o terminal, digite ${m[1]}, entre e clique de novo aqui. (${r.frase || 'sem detalhe'})` }; }
    const l = /^local:([\w-]{1,40})$/.exec(id);
    if (l) return umPorVez(() => configurar('local', 'motor local', () => usarLocal({ id: l[1] })));
    recusa(400, 'opção desconhecida');
  }
  // r23 · cópia de segurança datada de um ~/.koema que já exista, ANTES de qualquer alteração do primeiro uso. Fica ao lado (nunca dentro) e nunca é apagada.
  // Só roda uma vez (registrada em primeira.json). Se não der para copiar, o primeiro uso PARA com erro claro: nada foi alterado.
  function copiaDeSeguranca() {
    if (ler().copia_seguranca) return null;
    const origem = path.join(casa, '.koema');
    if (!fs.existsSync(origem)) { grava({ copia_seguranca: { feita: false, motivo: 'não havia ~/.koema' } }); return null; }
    const d = new Date(agora()), z = (n) => String(n).padStart(2, '0');
    const destino = `${origem}-copia-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
    if (fs.existsSync(destino)) { const e = new Error('a cópia datada já existe'); e.code = 'EEXIST'; throw e; } // nunca mistura nem sobrescreve uma cópia
    // espaço: a cópia só começa se couber com folga (o dobro do tamanho); senão para, sem alterar nada
    const tam = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => { const f = path.join(d, e.name); return n + (e.isDirectory() ? tam(f) : e.isSymbolicLink() ? 0 : fs.statSync(f).size); }, 0);
    const livre = (() => { try { const v = fs.statfsSync(casa); return v.bavail * v.bsize; } catch { return Infinity; } })();
    if (tam(origem) * 2 > livre) { const e = new Error('sem espaço em disco'); e.code = 'ENOSPC'; throw e; }
    fs.cpSync(origem, destino, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
    grava({ copia_seguranca: { feita: true, destino: path.basename(destino), em: d.toISOString() } });
    return destino;
  }
  async function automaticoSemFila() {
    if (ler().concluida === true) return { estado: 'pronto' };
    const c = await contaClaude();
    if (c?.estado !== 'logado' && !(login && !login.fim)) { const r = await outraConta(); if (r) return r; }
    if (!c) return semClaude();
    if (login && !login.fim && agora() - login.inicio > TEMPO_LOGIN_MS) { encerraLogin(); login.fim = 'tempo'; }
    if (c.estado !== 'logado') {
      if (login && !login.fim) return { estado: 'esperando' };
      const erro = !login ? null : login.fim === 'tempo' ? 'O login demorou mais de 5 minutos e foi encerrado. Tente de novo.' : 'Não consegui confirmar o login. Se o navegador abriu, termine o login nele e tente de novo.';
      login = null;
      return { estado: 'precisa_entrar', ...(c.estado === 'desconhecido' && c.motivo ? { texto: c.motivo } : {}), ...(erro ? { erro } : {}) };
    }
    if (login && !login.fim) encerraLogin();
    login = null;
    return configurar('claude', 'Claude');
  }
  // Conta pronta → cópia de segurança, motor, teste de ponta a ponta e conclusão.
  async function configurar(id, nome, ligar = () => usarConta({ id })) {
    try {
      try { copiaDeSeguranca(); } catch (e) { return { estado: 'erro', frase: `Não consegui fazer a cópia de segurança dos seus dados antes de configurar (${String(e?.code || e?.message || e).slice(0, 80)}). Nada foi alterado. Libere espaço em disco e tente de novo.` }; }
      // GANCHO r24: aqui o primeiro uso chamará o reconhecimento completo do que a pessoa já tem (agentes, memórias, skills e MCP de outros harness, com IA). Não entra na r23.
      if (reconhecer) await reconhecer({ casa, copia: ler().copia_seguranca });
      await ligar();
      const { teste } = await testar();
      if (!teste?.ok) return { estado: 'erro', frase: teste?.frase || `O teste da conta ${nome} não passou.` };
      const r = concluir({});
      return { estado: 'pronto', sessao: r.sessao, pasta: r.pasta };
    } catch (e) { return { estado: 'erro', frase: String(e?.message || e).slice(0, 240) }; }
  }
  // Botão "Usar grátis, sem conta": quem não tem conta de IA nenhuma entra pelo serviço gratuito (a tela confirma que a conversa sai da máquina).
  // A confirmação forte só se libera no app desktop; o instalador do Windows abre no navegador e o botão travava (11/12). Aqui o endereço é fixo
  // no servidor (nada vem do pedido) e só vale antes de concluir o primeiro uso: a tela pede o sim e o servidor emite o token interno do resumo.
  const ligarGratis = async () => {
    try { return await ligarFonte(GRATIS); } catch (e) { if (e?.status !== 428 || typeof e.extra?.resumo !== 'string') throw e; return ligarFonte({ ...GRATIS, confirmacao: tokenInterno(e.extra.resumo) }); }
  };
  const gratis = async () => { if (ler().concluida) recusa(409, 'O primeiro uso já foi concluído: troque o modelo em Configurações › Modelos e contas.'); return umPorVez(() => configurar('gratis', 'grátis', ligarGratis)); };
  // Sem Claude logado: quem só tem Gemini (ou Codex) já instalado e logado entra sozinho, sem tela de login do Claude.
  // shortcut: cada conta alternativa é testada uma vez por processo (o teste abre o programa); reabrir o app tenta de novo.
  const tentadas = new Set();
  async function outraConta() {
    const contas = (await fontes.listar().catch(() => null))?.contas || [];
    for (const [id, nome] of [['agy', 'Antigravity'], ['gemini', 'Gemini'], ['codex', 'Codex']]) {
      if (tentadas.has(id) || !contas.some((k) => k.id === id && k.instalado && k.suportado !== false && k.estado !== 'nao_logado')) continue;
      tentadas.add(id);
      const r = await configurar(id, nome);
      if (r.estado === 'pronto') return r;
      grava({ motor: null, teste: null }); // não passou: nada fica escolhido, segue para a próxima ou para o Claude
    }
    return null;
  }
  /** O botão "Entrar com a conta Claude": roda `claude auth login` (o próprio programa abre o navegador). Sem shell; a saída nunca é lida. */
  const entrar = () => umPorVez(entrarSemFila);
  async function entrarSemFila() {
    const c = await contaClaude();
    if (!c) recusa(404, TEXTO_SEM_CLAUDE);
    if (c.estado === 'logado') return automaticoSemFila();
    if (login && !login.fim) return { estado: 'esperando' };
    const ambiente = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('KOEMA_') && !PARECE_SEGREDO.test(k)));
    const l = login = { p: null, inicio: agora(), fim: null };
    try {
      l.p = criarProcesso(c.caminho, ['auth', 'login'], { stdio: 'ignore', windowsHide: true, env: ambiente });
      const aoSair = () => encerraLogin(); process.once('exit', aoSair); // servidor fechando: o login não fica órfão
      l.timer = setTimeout(() => { if (!l.fim) { encerraLogin(); l.fim = 'tempo'; } }, TEMPO_LOGIN_MS); l.timer.unref?.(); // o prazo vale mesmo sem ninguém consultando
      l.p.on('error', () => { if (!l.fim) l.fim = 'erro'; clearTimeout(l.timer); process.off('exit', aoSair); });
      l.p.on('exit', () => { if (!l.fim) l.fim = 'saiu'; clearTimeout(l.timer); process.off('exit', aoSair); });
    } catch { l.fim = 'erro'; }
    return { estado: l.fim ? 'precisa_entrar' : 'esperando', ...(l.fim ? { erro: 'Não consegui abrir o login do Claude. Tente de novo.' } : {}) };
  }

  // ── o motor padrão nas conversas seguintes ────────────────────────────────────────────────────────────────────────────────────────
  // Conversa sem motor escolhido ganha o motor de quem começou. Quem voltar de propósito ao "modelo local de sempre" fica fora (lista `sem_padrao`).
  function padraoPara(sessao) {
    const d = ler(), m = d.motor;
    if (!m || m.tipo !== 'fonte' || typeof sessao !== 'string' || (d.sem_padrao || []).includes(sessao)) return null;
    exigirConsentimento(sessao);
    return tenta(() => { conversaFonte.escolher({ sessao, fonte: m.fonte, modelo: m.modelo }); return conversaFonte.escolha(sessao); }, null);
  }
  /** Embrulha `criarConversaPorFonte`: ler a escolha de uma conversa que ainda não tem nenhuma grava o motor padrão nela. */
  function comPadrao(cf) {
    const escolha = (sessao) => cf.escolha(sessao) ?? padraoPara(sessao);
    return { ...cf, escolha,
      ver: (q) => { escolha(q?.sessao); return cf.ver(q); },
      escolher: (c = {}) => { const r = cf.escolher(c); if (c.fonte == null && ler().motor) grava({ sem_padrao: [...new Set([...(ler().sem_padrao || []), c.sessao])].slice(-500) }); return r; } };
  }
  /** Motor padrão do tipo conta, como motor do harness. null = o padrão não é conta.
   *  Achado Windows real (28/11): só texto deixava quem usa assinatura sem memória/capacidade ("não tenho a ferramenta de memória").
   *  Com ferramenta no turno, usa o protocolo dos agentes (motorAssinatura): a CLI devolve {texto, chamadas} em JSON validado e SÓ o
   *  harness executa, com política e cartão — a CLI segue com --tools "" e --strict-mcp-config. Sem ferramenta, só texto como antes. */
  function motorDaConta(sessao) {
    const m = ler().motor;
    if (!m || m.tipo !== 'conta' || !assinaturas) return null;
    exigirConsentimento(sessao);
    const comFerramentas = motorAssinatura({ assinaturas, assinatura: m.conta, sessao, identidade: textoIdentidade(), foraDaMaquina: m.local !== true });
    return async function* contaComoMotor(a = {}) {
      if (Array.isArray(a.ferramentas) && a.ferramentas.length) { yield* comFerramentas(a); return; }
      let { mensagens = [], sinal } = a;
      if (m.local !== true) {
        const retencao = reterLeiturasReservadas(mensagens);
        mensagens = retencao.mensagens;
        if (retencao.retidos.length) yield { tipo: 'retencao', retidos: retencao.retidos };
      }
      const texto = (x) => (typeof x.content === 'string' ? x.content : Array.isArray(x.content) ? x.content.filter((p) => p?.type === 'text').map((p) => String(p.text ?? '')).join('\n') : '');
      const msgs = mensagens.filter((x) => (x.role === 'user' || x.role === 'assistant') && texto(x).trim()).map((x) => ({ role: x.role, content: texto(x) }));
      while (msgs.length && msgs.at(-1).role !== 'user') msgs.pop();
      yield { tipo: 'oferta', nomes: [] };
      const sistema = mensagens.filter((x) => x.role === 'system').map(texto).join('\n\n');
      for await (const p of assinaturas.fluxo(naAssinatura({ assinatura: m.conta, mensagens: msgs, conversa: sessao }, `${textoIdentidade()}\n\n${sistema}`), { sinal })) yield { tipo: 'texto', delta: p };
      yield { tipo: 'fim', motivo: 'stop' };
    };
  }
  /** O que a barra do app mostra como "modelo em uso" quando o motor local de sempre não existe: o motor padrão de quem começou. */
  const ativoPadrao = () => { const m = ler().motor; return m && ler().concluida ? [{ id: m.modelo, nome: m.nome, estado: 'ready', contexto: null, ocupado: null, tps_geracao: null, tps_leitura: null, tokens_gerados: null }] : null; };

  // ── (a) nome da pessoa — conserto 3: opcional, pulável, usado SÓ nas falas do guia de primeiro acesso ────────────────────────────
  // Não existe hoje um lugar pronto no app para "como a pessoa quer ser chamada" fora do dono (visto em identidade.mjs:
  // `semDono`/`NOME_NO_SISTEMA`, que faz o oposto — TIRA o nome do dono de textos de sistema; não insere o nome de quem
  // começou numa conversa de verdade). Por isso este nome fica só aqui (`primeira.json`) e só personaliza o PRÓPRIO guia;
  // ligar isso às mensagens de sistema da conversa real depende de editar `servidor/identidade/identidade.mjs` e a chamada
  // em `servidor/koema-ui.mjs` (fora do que esta rodada pode tocar) — dito explicitamente no relatório desta onda.
  function definirNome(c = {}) {
    const nome = typeof c.nome === 'string' ? c.nome.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
    if (c.pular === true) { grava({ nome: null }); return { feito: 'Primeira conversa: sem nome, sem problema', nome: null }; }
    if (!nome) recusa(400, 'diga um nome ou pule este passo');
    grava({ nome });
    return { feito: 'Primeira conversa: nome guardado só para o guia de primeiro acesso', nome };
  }
  const consentimento = (sessao) => { const d = ler(); return { precisa: Boolean(d.motor && !d.motor.local && !(d.consentidas || []).includes(sessao)), nome: d.motor?.nome || null }; };
  function exigirConsentimento(sessao) { if (consentimento(sessao).precisa) recusa(409, 'Autorize o motor de fora para esta conversa antes de enviar qualquer mensagem.', { precisa_consentimento: true }); }
  function consentir(c = {}) {
    if (!ID_SESSAO.test(String(c.sessao || '')) || c.aceito !== true) recusa(400, 'escolha explicitamente usar o motor nesta conversa');
    grava({ consentidas: [...new Set([...(ler().consentidas || []), c.sessao])].slice(-1000) });
    return { feito: 'Motor de fora autorizado só nesta conversa', ...consentimento(c.sessao) };
  }

  return {
    precisa, automatico, entrar, gratis, escolher, padraoPara, comPadrao, motorDaConta, ativoPadrao, computador, usarLocal, usarChave, usarConta, baixar, testar, padroes, resumoDia, concluir, consentimento, consentir, sondarEndereco, definirNome,
    motor: () => ler().motor ?? null,
    /** Onda 29b (conserto 3): o nome que a pessoa pediu no guia, para `identidade.mjs` colar na conversa de verdade. */
    nome: () => ler().nome ?? null,
    estado: () => { const d = ler(); return { precisa: precisa(), passo: PASSOS.includes(d.passo) ? d.passo : PASSOS[0], passos: PASSOS, motor: d.motor ?? null, teste: d.teste ?? null, papel: d.papel ?? null, concluida: d.concluida === true, nome: d.nome ?? null,
      papeis: Object.entries(PAPEIS).map(([id, p]) => ({ id, nome: p.nome, tarefas: p.tarefas })), passeio: PASSEIO.map(([titulo, texto]) => ({ titulo, texto })), provedores: Object.entries(PROVEDORES).map(([id, p]) => ({ id, nome: p.nome, pede_endereco: !p.base })) }; },
    passo: (c = {}) => { if (!PASSOS.includes(c.passo)) recusa(400, 'passo desconhecido'); grava({ passo: c.passo, ...(Object.hasOwn(PAPEIS, c.papel ?? '') ? { papel: c.papel } : {}) }); return { feito: `Primeira conversa: passo ${c.passo}`, passo: c.passo }; },
    baixando: () => (baixando ? { ...baixando } : null),
    /** Recomeça a primeira conversa (pela tela Saúde): o motor e as conversas ficam; só o roteiro volta ao começo. */
    reabrir: () => { grava({ concluida: false, passo: PASSOS[0] }); return { feito: 'Primeira conversa reaberta' }; },
  };
}

export const P = '/api/k/o2/primeira';
export function registrar(roteador, primeira) {
  roteador.leitura(`${P}/estado`, () => primeira.estado());
  roteador.leitura(`${P}/computador`, () => primeira.computador());
  roteador.escrita(`${P}/automatico`, () => primeira.automatico()); // escreve (configura o app e consente): nunca por GET
  roteador.escrita(`${P}/motor/conta/entrar`, () => primeira.entrar());
  roteador.escrita(`${P}/motor/gratis`, (c) => primeira.gratis(c));
  roteador.escrita(`${P}/motor/escolher`, (c) => primeira.escolher(c));
  roteador.leitura(`${P}/padroes`, () => primeira.padroes());
  roteador.leitura(`${P}/baixando`, () => ({ baixando: primeira.baixando() }));
  roteador.leitura(`${P}/consentimento`, (q) => primeira.consentimento(q.get('sessao')));
  roteador.leitura(`${P}/motor/sondar`, (q) => primeira.sondarEndereco(q.get('endereco')));
  roteador.escrita(`${P}/consentir`, (c) => primeira.consentir(c));
  roteador.escrita(`${P}/nome`, (c) => primeira.definirNome(c));
  roteador.escrita(`${P}/passo`, (c) => primeira.passo(c));
  roteador.escrita(`${P}/motor/local`, (c) => primeira.usarLocal(c));
  roteador.escrita(`${P}/motor/chave`, (c) => primeira.usarChave(c));
  roteador.escrita(`${P}/motor/conta`, (c) => primeira.usarConta(c));
  roteador.escrita(`${P}/motor/baixar`, (c) => primeira.baixar(c));
  roteador.escrita(`${P}/testar`, () => primeira.testar());
  roteador.escrita(`${P}/padroes/aplicar`, () => ({ feito: 'Primeira conversa: padrões seguros aplicados', ...primeira.padroes({ aplicar: true }) }));
  roteador.escrita(`${P}/resumo-dia`, (c) => primeira.resumoDia(c));
  roteador.escrita(`${P}/concluir`, (c) => primeira.concluir(c));
  roteador.escrita(`${P}/reabrir`, () => primeira.reabrir());
  return primeira;
}
