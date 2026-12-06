// Assinaturas (D503) · a tabela única: como cada programa de assinatura roda em modo não interativo e como diz se está logado.
// Cada linha foi tirada do `--help` do binário instalado em 12/11/2026 (comando exato e fonte: INTEGRACAO.md, seção 2).
// Só dado e funções puras: nada aqui abre processo. Programa sem modo confirmado fica em FORA, com o motivo.

// Instrução fixa do servidor. Nenhum texto da conversa entra aqui.
export const SISTEMA = 'Você é um assistente numa conversa de texto. Responda em texto, no idioma do usuário. Não há ferramentas nesta conversa.';

// Leitores: recebem uma linha (ou pedaço) da saída padrão e devolvem { texto?, erro? }. `mem` é o estado de uma conversa.
const cru = (pedaco) => ({ texto: pedaco });
// `claude -p --output-format stream-json`: uma linha JSON por evento. Texto vem em `stream_event` (delta); se o programa
// não mandar delta, vale o texto da mensagem `assistant`; se nem isso, o `result`. Linha que não é JSON é ignorada.
function claudeJson(linha, mem) {
  let e; try { e = JSON.parse(linha); } catch { return {}; }
  if (e?.type === 'rate_limit_event') { mem.cota = cotaClaude(e.rate_limit_info) ?? mem.cota; return {}; }
  if (e?.type === 'result') mem.uso = usoClaude(e);
  if (mem.estruturada) {
    if (e?.type !== 'result') return {};
    if (e.is_error) return { erro: String(e.result ?? e.subtype ?? 'o programa devolveu erro') };
    return e.structured_output ? { texto: JSON.stringify(e.structured_output) } : { erro: 'a assinatura não devolveu a saída estruturada solicitada' };
  }
  if (e?.type === 'stream_event' && e.event?.delta?.type === 'text_delta') { mem.delta = true; mem.algo = true; return { texto: String(e.event.delta.text ?? '') }; }
  if (e?.type === 'assistant' && !mem.delta) {
    const t = (e.message?.content || []).filter((p) => p?.type === 'text').map((p) => String(p.text ?? '')).join('');
    if (t) mem.algo = true;
    return { texto: t };
  }
  if (e?.type === 'result') return e.is_error ? { erro: String(e.result ?? e.subtype ?? 'o programa devolveu erro') } : { texto: mem.algo ? '' : String(e.result ?? '') };
  return {};
}

// args(texto) → vetor de argumentos. `entrada: 'stdin'` = o texto vai pela entrada padrão e NÃO aparece nos argumentos.
// Onde o texto vai em argumento, vai colado ao nome da opção (`--opcao=texto`): texto começando com "-" não vira opção.
// O CLI pode preceder o JSON com BOM ou avisos. Aceita o primeiro objeto
// completo, respeitando chaves dentro de strings e objetos aninhados.
function leLoginClaude(saida) {
  for (let inicio = saida.indexOf('{'); inicio !== -1; inicio = saida.indexOf('{', inicio + 1)) {
    let nivel = 1, string = false;
    for (let i = inicio + 1; i < Math.min(saida.length, inicio + 16384); i++) {
      const c = saida[i];
      if (string && c === '\\') { i++; continue; }
      if (c === '"') { string = !string; continue; }
      if (string) continue;
      if (c === '{') nivel++;
      if (c === '}' && --nivel === 0) {
        try {
          const obj = JSON.parse(saida.slice(inicio, i + 1));
          return typeof obj.loggedIn === 'boolean' ? obj.loggedIn : null;
        } catch { break; }
      }
    }
  }
  return null;
}

// D1027 · esforço por assinatura: nível da tela → valor do CLI; e o valor que o programa diz ter usado → nível. Só Claude e Codex aceitam.
export const ESFORCO_CLI = Object.freeze({ baixo: 'low', medio: 'medium', alto: 'high' });
export const FAMILIAS_COM_ESFORCO = new Set(['claude', 'codex']);
export function esforcoObservado(familia, stderrInicio) {
  if (familia !== 'codex') return null;
  const valor = /^reasoning effort:\s*([a-z]+)\s*$/im.exec(String(stderrInicio || ''))?.[1];
  const nivel = Object.keys(ESFORCO_CLI).find((n) => ESFORCO_CLI[n] === valor);
  return nivel ? { nivel, valor } : null;
}

// D1027: o modelo que o codex diz estar usando ("model: <id>" no mesmo cabeçalho). Só id curto e sem espaço; o resto não é lido.
// D1028 · uso, custo e cota como a fonte informa. Nada estimado: campo que a fonte não manda fica null.
const n0 = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
const pct = (v) => (n0(v) == null ? null : Math.round(Number(v) * 1000) / 10);
const quando = (s) => (n0(s) ? new Date(Number(s) * 1000).toISOString() : null);
// claude: evento `result` traz total_cost_usd e usage; `rate_limit_event` traz as janelas (utilização 0..1).
export function usoClaude(e) {
  const u = e?.usage || {}, ent = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'].map((k) => n0(u[k]) ?? 0).reduce((a, b) => a + b, 0);
  return { entrada: ent || null, saida: n0(u.output_tokens), custo_usd: n0(e?.total_cost_usd) };
}
const JANELA = { five_hour: '5 horas', seven_day: '7 dias', seven_day_opus: '7 dias (Opus)', seven_day_sonnet: '7 dias (Sonnet)' };
export function cotaClaude(info) {
  const w = info?.unifiedWindows;
  if (!w || typeof w !== 'object') return null;
  const l = Object.entries(w).map(([k, v]) => ({ janela: JANELA[k] ?? k, usado_pct: pct(v?.utilization), renova_em: quando(v?.resetsAt) })).filter((x) => x.usado_pct != null);
  return l.length ? l : null;
}
// codex (texto): o stderr termina com "tokens used\n16,098"; o cabeçalho traz "session id: <uuid>".
export function usoCodex(stderr) {
  const t = /tokens used\s*\n\s*([\d.,]+)/i.exec(String(stderr || ''))?.[1];
  return t ? { tokens: Number(t.replace(/[.,]/g, '')) } : null;
}
export const sessaoCodex = (stderrInicio) => /^session id:\s*([0-9a-f-]{36})\s*$/im.exec(String(stderrInicio || ''))?.[1] ?? null;
// rate_limits do arquivo da sessão do codex (rollout): used_percent e janela em minutos.
export function cotaCodex(rl) {
  const l = ['primary', 'secondary'].map((k) => rl?.[k]).filter(Boolean).map((v) => ({ janela: n0(v.window_minutes) ? (v.window_minutes % 1440 === 0 ? `${v.window_minutes / 1440} dias` : `${Math.round(v.window_minutes / 60)} horas`) : 'janela', usado_pct: n0(v.used_percent), renova_em: quando(v.resets_at) })).filter((x) => x.usado_pct != null);
  return l.length ? l : null;
}
export function modeloObservado(familia, stderrInicio) {
  if (familia !== 'codex') return null;
  return /^model:\s*([\w.:/-]{1,80})\s*$/im.exec(String(stderrInicio || ''))?.[1] ?? null;
}

export const FAMILIAS = Object.freeze({
  claude: {
    nome: 'Claude Code', entrada: 'stdin', porLinha: true, le: claudeJson,
    // 18/11 (bancada): o sistema dizia só "Você é um assistente" e a identidade ia colada na mensagem da pessoa; o modelo dava razão ao
    // sistema e às instruções da organização e largava a Koema ("eu sou o Claude"). Com `sistema` (a identidade do app), ela vai no sistema também.
    args: (_texto, sistema, { imagens = [], esquema = null, esforco = null } = {}) => ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--input-format', imagens.length ? 'stream-json' : 'text',
      ...(esforco ? ['--effort', esforco] : []), // D1027: o claude aceita, mas não devolve o esforço usado (observado fica "não informado")
      '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--disable-slash-commands', '--no-session-persistence',
      ...(esquema ? ['--json-schema', JSON.stringify(esquema)] : []),
      '--system-prompt', esquema ? sistema : typeof sistema === 'string' && sistema.trim() ? `${SISTEMA}\n\n${sistema.slice(0, 20000)}` : SISTEMA],
    // `claude auth status` devolve JSON; só o campo `loggedIn` é lido (a saída tem e-mail e organização: nunca é guardada).
    estado: { args: ['auth', 'status'], le: leLoginClaude },
  },
  codex: {
    nome: 'Codex', entrada: 'stdin', le: cru,
    args: (_texto, _sistema, { modo = 'leitura', pastas = [], imagens = [], esquemaArquivo = null, esforco = null } = {}) => ['exec', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config',
      ...(esforco ? ['-c', `model_reasoning_effort=${esforco}`] : []), // D1027: o codex devolve no cabeçalho do stderr "reasoning effort: <valor>"
      ...(esquemaArquivo ? ['--output-schema', esquemaArquivo] : []), // D887-3: saída estruturada pelo Codex (o arquivo do esquema nasce na pasta do pedido)
      '-s', !esquemaArquivo && modo === 'controle_total' && pastas.length ? 'workspace-write' : 'read-only', // saída estruturada (esquema) é SEMPRE read-only: só planeja, quem executa é o harness
      ...(!esquemaArquivo && modo === 'controle_total' ? pastas.flatMap((p) => ['--add-dir', p]) : []),
      ...imagens.flatMap((i) => ['--image', i.caminho]), '--color', 'never', '-'],
    estado: { args: ['login', 'status'], le: (saida) => (/^not logged in/im.test(saida) ? false : /^logged in/im.test(saida) ? true : null) },
  },
  gemini: {
    nome: 'Gemini', entrada: 'argumento', le: cru,
    args: (texto) => [`--prompt=${texto}`, '--output-format=text', '--approval-mode=plan', '--allowed-mcp-server-names=nenhum', '--skip-trust'],
    estado: null, semEstado: 'o gemini não tem subcomando de estado; só se sabe ao conversar',
  },
  // 24/11: ~/.local/bin/koema-gemini (Antigravity, licença Workspace). Uso: koema-gemini [@ga|@fc] [pro|flash|lite] "pedido" < contexto.
  // O lançador roda numa pasta temporária, sem shell; a conversa vai pela entrada padrão (vira o CONTEXTO), nunca em argumento.
  koemaGemini: {
    nome: 'Gemini · Antigravity', entrada: 'stdin', le: cru,
    args: () => ['@ga', 'flash', 'Responda em texto, no idioma do usuário, só à última mensagem do usuário da conversa no contexto.'],
    estado: null, semEstado: 'o koema-gemini não tem subcomando de estado; só se sabe ao conversar',
  },
});

// id do lançador (lista do terminal) → família. `local: true` = não é nuvem (D502: tudo que não é claude-local é nuvem).
export const LANCADOR = Object.freeze({
  claude: { familia: 'claude' },
  'claude-8': { familia: 'claude' },
  'claude-astra': { familia: 'claude' },
  'claude-local': { familia: 'claude', local: true, semEstado: 'modelo local: depende do motor local estar de pé' },
  codex: { familia: 'codex' },
  gemini: { familia: 'gemini' },
  // 24/11: claudep = CLAUDE_CONFIG_DIR=~/.claude-pessoal (perfil pessoal); codex-kotas = CODEX_HOME=~/.codex-kotas + proxy Tailscale.
  claudep: { familia: 'claude' },
  'codex-kotas': { familia: 'codex' },
  'koema-gemini': { familia: 'koemaGemini' },
});

// Instalado, mas fora do motor por enquanto. O motivo vai para a tela como está.
export const FORA = Object.freeze({
  'claude-p': 'abre sessão tmux numa máquina remota por ssh e ignora os argumentos: não tem modo não interativo',
  'codex-p': 'abre sessão tmux numa máquina remota por ssh e ignora os argumentos: não tem modo não interativo',
  'opencode-p': 'abre sessão tmux numa máquina remota por ssh e ignora os argumentos: não tem modo não interativo',
  opencode: '`opencode run` existe, mas não achei opção para rodar sem ferramentas (o agente `plan` permite tudo menos edição)',
  // Medido na chamada real de 12/11: `hermes -z` sobe sozinho um serviço em segundo plano (`gateway run --idle-exit`) que fica 10 min
  // de pé, roda as tarefas agendadas do Hermes e grava o texto da conversa no log dele. Fica fora até decisão do Fábio.
  hermes: 'o modo de uma pergunta só (`hermes -z`) sobe um serviço do Hermes em segundo plano e grava o texto da conversa no log dele',
  'hermes-agent': 'executor antigo do Hermes: não tem opção para deixar memória e regras de fora',
  dsh: 'modo não interativo não conferido',
  kimi: 'precisa de login; `kimi -p` existe, mas não achei opção para rodar sem ferramentas (conferido no --help em 24/11)',
});

// Erro do programa que significa "falta login". Só classifica; o texto do erro nunca vai para o registro.
export const FALTA_LOGIN = /not logged in|please (?:log ?in|run .*login)|\/login|authenticat|unauthori[sz]ed|\b401\b|invalid api key|credentials? (?:unavailable|not found|expired)|no .*authentication found|not connected to any .*provider/i;

// D887-3: famílias que o executor de tarefas (laço do harness com passo estruturado) aceita.
export const EXECUTA_AGENTE = new Set(['claude', 'codex']);
