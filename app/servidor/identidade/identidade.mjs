// Onda 19e · identidade e habilidades de quem começa. O pacote (`pacote/`) é genérico: nenhum nome, caminho ou fato de pessoa ou empresa
// (o teste `onda19e_portatil_teste.mjs` confere contra uma lista de termos proibidos). Vale quando o computador não tem o kernel da
// Koema OU quando os documentos canônicos do dono (abaixo) não estão legíveis — nunca falha para "sem identidade nenhuma".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACOTE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pacote');
const ler = (p) => fs.readFileSync(p, 'utf8');
const semCapa = (t) => t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');

/** A identidade inteira (constituição, voz, princípios), para motor com janela grande. */
// D947: o piso de qualidade (aprendizados destilados, sem dado real) vai junto em TODA fala de quem não tem o kernel
export const textoIdentidade = (pacote = PACOTE) => {
  const id = ler(path.join(pacote, 'IDENTIDADE.md')).trim();
  let piso = ''; try { piso = semCapa(ler(path.join(pacote, 'PISO_DE_QUALIDADE.md'))).trim(); } catch {}
  return piso ? `${id}\n\n${piso}` : id;
};

// Onda 34m (achado da auditoria de identidade: Koema falava sem identidade para o dono, só `motorVisto`/assinatura
// pura quando o kernel estava presente) · fonte canônica para QUEM TEM o kernel: `<casaKoema>/identity/` (CONSTITUICAO,
// PERSONA, PRINCIPIOS — ~39 KB juntos). Injetar os três inteiros a cada turno estoura o orçamento; em vez de resumir por
// modelo (não determinístico, custa uma chamada a mais por turno), a régua é extrair, sempre das MESMAS seções (a voz
// inteira de PERSONA.md — é curta — e só as seções de PRINCIPIOS.md que valem para uma CONVERSA, não as de git/tier que
// só fazem sentido para um agente de código), e cortar no MESMO teto do pacote do time (`TETO_RESUMO_DONO`, do tamanho
// de IDENTIDADE.md). `HOSTS/claude.md` fica de fora: é infra desta superfície de código (hooks, índice), não identidade.
// shortcut: lista fixa de seções de PRINCIPIOS.md por título; seção nova lá exige adicionar o título aqui também.
export const TETO_RESUMO_DONO = 6049; // igual a textoIdentidade().length (IDENTIDADE.md do pacote do time)
// 18/11 (teste do Fábio): "Effort Ladder" saiu do recorte de conversa: é regra de agente de código, cheia de termo em inglês
// (think, ultrathink, thinking budget) que fazia o modelo local escorregar para o inglês no meio da resposta.
const SECOES_PRINCIPIOS_PARA_CONVERSA = ['## 1. Desafiar, não bajular (dissent obrigatório com alternativa)', '## Metaregra: honestidade epistêmica'];
function extrairSecoes(texto, titulos) {
  const linhas = texto.split('\n'), out = [], usadas = new Set(); // `usadas`: uma seção listada DEPOIS que já saiu dentro de outra (subseção sem título-irmão entre elas) não duplica
  for (const titulo of titulos) {
    const ini = linhas.findIndex((l) => l.trim() === titulo);
    if (ini < 0 || usadas.has(ini)) continue;
    const nivel = (titulo.match(/^#+/) || ['#'])[0].length;
    let fim = linhas.length;
    for (let i = ini + 1; i < linhas.length; i++) { const m = /^#+/.exec(linhas[i]); if (m && m[0].length <= nivel) { fim = i; break; } }
    for (let i = ini; i < fim; i++) usadas.add(i);
    out.push(linhas.slice(ini, fim).join('\n').trim());
  }
  return out.join('\n\n');
}
/** Resumo condensado da identidade canônica do DONO (não do time), para quem tem o kernel. Lê ao vivo de `<casaKoema>/identity/`
 *  (reflete edição do dono sem precisar mudar código); se algo faltar ou não puder ler, devolve `null` (quem chama cai no pacote
 *  do time — nunca uma conversa sem identidade nenhuma). Cortado em `TETO_RESUMO_DONO` caracteres, igual ao pacote do time. */
const CACHE_RESUMO_MS = 30_000; // shortcut: 3 arquivos pequenos por chamada é barato, mas não lê a cada mensagem; sobe se a prova medir custo
const cacheResumo = new Map(); // casaKoema → { texto, em }
export function resumoIdentidadeDono(casaKoema) {
  if (!casaKoema) return null;
  const c = cacheResumo.get(casaKoema);
  if (c && Date.now() - c.em < CACHE_RESUMO_MS) return c.texto;
  let texto = null;
  try {
    const dir = path.join(casaKoema, 'identity');
    // 18/11: a PERSONA começa com uma nota de canonização ("Fundido de…", motor antigo, boot) que não é voz: entra só a partir da 1ª seção
    const personaToda = semCapa(ler(path.join(dir, 'PERSONA.md'))).trim(), iniVoz = personaToda.search(/^## /m);
    const persona = (iniVoz > 0 ? personaToda.slice(iniVoz) : personaToda).trim();
    // forma de escrever em chat: fonte canônica do canal (~/koema/brain/prompts/canal_chat.md, seção "Forma de escrever aqui"); sem ela, só a regra do app
    let canal = ''; try { canal = extrairSecoes(ler(path.join(path.dirname(casaKoema), 'koema/brain/prompts/canal_chat.md')), ['## Forma de escrever aqui']); } catch { canal = ''; }
    const constituicao = semCapa(ler(path.join(dir, 'CONSTITUICAO.md'))).trim();
    const principios = extrairSecoes(semCapa(ler(path.join(dir, 'PRINCIPIOS.md'))), SECOES_PRINCIPIOS_PARA_CONVERSA);
    // ordem por prioridade dentro do teto: a voz (persona) e o "desafiar, não bajular" (principios) não têm substituto;
    // a constituição overlapa bastante com o mínimo que já está em SISTEMA (harness.mjs) e com a metaregra de principios,
    // então entra por último e é o que corta se faltar espaço.
    texto = ['# Koema (identidade canônica do dono, resumida)', persona, canal, principios, constituicao].filter(Boolean).join('\n\n---\n\n').slice(0, TETO_RESUMO_DONO).trim() || null;
  } catch { texto = null; }
  cacheResumo.set(casaKoema, { texto, em: Date.now() });
  return texto;
}
/** UMA função decide a fonte: com o kernel do dono presente, tenta o resumo canônico dele; sem kernel, ou se a leitura falhar,
 *  o pacote do time (`textoIdentidade`). Usar em TODO ponto onde a Koema fala — pelos dois motores (local e assinatura). */
// 18/11 (teste do Fábio no instalado): regra de CONVERSA do app, para os dois motores (local e assinatura), dono e time. Vai NA FRENTE
// da identidade (o teto de caracteres corta pelo fim). Não é frase pronta de resposta: é a forma de falar.
export const FORMA_CONVERSA = ['# Como falar nesta conversa',
  'Responda inteiro no idioma de quem escreveu (português do Brasil quando a mensagem for em português). Nunca troque de idioma no meio da resposta.',
  'Fale como gente numa conversa: frases corridas, parágrafos curtos. Nunca use travessão; use vírgula, ponto ou dois-pontos. Sem negrito e sem lista, a não ser que peçam.',
  'Quando perguntarem quem você é: uma ou duas frases, tiradas da sua identidade abaixo (de quem você é sócia e parceira). Ao dizer quem você é, não cite empresa nem cargo. Não descreva sua arquitetura (memória, skills, superfícies, MCPs) a não ser que perguntem.',
  'Quando perguntarem o que foi feito num período: conte o fio do dia em 2 a 4 frases, o mais importante primeiro; depois, se ajudar, no máximo 5 pontos. Número de decisão (Dnn) só se pedirem.',
  'Motor: só diga qual modelo responde se perguntarem, e use o nome que está em "Motor desta conversa"; não invente.'].join('\n');
const REGRA_DE_ENTREGA = [
  '# Execução e entrega',
  'Quando pedirem para executar ou retomar uma tarefa, preserve o objetivo, as restrições já acordadas e o trabalho verificado. Use as ferramentas disponíveis para fazer os próximos passos autorizados.',
  'Resolva decisões reversíveis e diagnostique falhas recuperáveis. Continue até entregar todos os itens solicitados e verificar o resultado no fluxo normal de uso. Um plano, uma alteração de código ou um teste intermediário não encerra a tarefa.',
  'Se houver uma dependência indispensável ou autorização pendente, avance no restante e informe o bloqueio concreto. Na resposta final, diga o que foi entregue, o que você verificou e o que ficou pendente. Só declare conclusão com evidência.',
].join('\n');

export function identidadeParaFalar({ casaKoema = null, pacote = PACOTE, motor = null } = {}) {
  const id = (casaKoema && resumoIdentidadeDono(casaKoema)) || textoIdentidade(pacote);
  // o texto canônico usa travessão; o modelo copia o estilo, e na conversa a regra do Fábio é sem travessão (o arquivo canônico não muda)
  return [FORMA_CONVERSA, REGRA_DE_ENTREGA, ...(motor ? [`Motor desta conversa: ${motor}`] : []), id.replace(/\s+—\s+/g, ', ')].join('\n\n');
}

/** Tira o nome do dono de um texto de sistema escrito para ele (`nome` vem de quem chama; este arquivo não conhece nome nenhum). */
export function semDono(texto, nome) {
  if (!nome) return texto;
  const n = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(texto).replace(new RegExp(`\\bdo ${n}\\b`, 'g'), 'da pessoa').replace(new RegExp(`\\bao ${n}\\b`, 'g'), 'à pessoa').replace(new RegExp(`\\bpelo ${n}\\b`, 'g'), 'pela pessoa')
    .replace(new RegExp(`\\bo ${n}\\b`, 'g'), 'a pessoa').replace(new RegExp(`\\bO ${n}\\b`, 'g'), 'A pessoa').replace(new RegExp(`\\b${n}\\b`, 'g'), 'a pessoa');
}

// Onda 29b (conserto 3): o NOME DE QUEM USA (digitado por ela mesma no guia de primeiro acesso) é dado, não instrução — por
// isso só uma linha fixa entra no texto, com nada além do nome. `linhaDoNome` corta a uma linha, sem caractere de controle,
// até 40 bytes de texto visível: mesmo que `pessoa` chegue com instrução embutida, só o pedaço limpo é usado.
const linhaDoNome = (pessoa) => { const limpo = typeof pessoa === 'string' ? pessoa.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 40) : ''; return limpo || null; };
const comNomeDeQuemUsa = (texto, pessoa) => { const nome = linhaDoNome(pessoa); return nome ? `${texto}\n\nQuem usa este computador pediu para ser chamado de ${nome}.` : texto; };

/** Embrulha o motor da conversa: a mensagem de sistema passa a abrir com a identidade do pacote, e o texto operacional que vem do harness
 *  (ferramentas, aprovação, plano) segue logo depois, sem o nome do dono. Mensagens que não são de sistema não mudam.
 *  `pessoa`: nome de quem usa (string) ou uma função que devolve o nome quando chamada — função porque este embrulho às vezes é
 *  montado ANTES de existir onde ler o nome (ver koema-ui.mjs); resolvida a cada turno, nunca uma vez só na montagem.
 *  `identidade`: texto OU função (onda 34m: `identidadeParaFalar` lê `<casaKoema>/identity/` ao vivo — função para resolver a
 *  cada turno, não só na montagem do motor, senão uma edição do dono nos documentos só valeria depois de reiniciar a ponte). */
export function comIdentidade(motor, { identidade = textoIdentidade(), dono = null, pessoa = null } = {}) {
  return async function* motorComIdentidade(a) {
    const identidadeComNome = comNomeDeQuemUsa(typeof identidade === 'function' ? identidade() : identidade, typeof pessoa === 'function' ? pessoa() : pessoa);
    const [primeira, ...resto] = a.mensagens || [];
    const mensagens = primeira?.role === 'system' && typeof primeira.content === 'string'
      ? [{ ...primeira, content: `${identidadeComNome}\n\n---\n\n# Como este app funciona\n\n${semDono(primeira.content, dono)}` }, ...resto]
      : [{ role: 'system', content: identidadeComNome }, ...(a.mensagens || [])];
    yield* motor({ ...a, mensagens });
  };
}

/** Para programa de conta (Claude Code, Codex, Gemini): o pacote vai colado na PRIMEIRA mensagem do usuário (eles só aceitam os papéis
 *  de usuário e assistente). Devolve um corpo novo; o original não muda. `pessoa`: ver `comIdentidade` (string ou função). */
export function naAssinatura(corpo = {}, resumo = textoIdentidade(), pessoa = null) {
  const resumoComNome = comNomeDeQuemUsa(resumo, typeof pessoa === 'function' ? pessoa() : pessoa);
  const m = Array.isArray(corpo.mensagens) ? corpo.mensagens : null, i = m ? m.findIndex((x) => x?.role === 'user' && typeof x.content === 'string') : -1;
  if (i < 0) return corpo;
  return { ...corpo, sistema: resumoComNome /* programa que aceita prompt de sistema (Claude Code) recebe a identidade lá também (tabela.mjs) */, mensagens: m.map((x, j) => (j === i ? { ...x, content: `[Instruções fixas do app, valem para a conversa inteira]\n${resumoComNome}\n[Fim das instruções]\n\n${x.content}` } : x)) };
}

// ── habilidades do pacote e o índice ────────────────────────────────────────────────────────────────────────────────────────────────
const capa = (texto) => { const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto)?.[1] || '', campo = (k) => (new RegExp(`^${k}:\\s*["']?(.*?)["']?\\s*$`, 'm').exec(fm)?.[1] || '').trim(); return { nome: campo('name'), descricao: campo('description'), categoria: campo('category') }; };
export function habilidadesDoPacote(pacote = PACOTE) {
  const raiz = path.join(pacote, 'habilidades');
  return fs.readdirSync(raiz, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => {
    const arquivo = path.join(raiz, e.name, 'SKILL.md'), texto = ler(arquivo), c = capa(texto);
    return { nome: c.nome || e.name, pasta: e.name, descricao: c.descricao, categoria: c.categoria || 'geral', arquivo, corpo: semCapa(texto).trim() };
  }).sort((a, b) => a.nome.localeCompare(b.nome));
}

/** O índice no formato que o catálogo do app já lê (#TYPE NAME SCOPE CATEGORY DESC PATH, separado por tabulação). `caminho(h)` diz o que
 *  vai na coluna PATH: no arquivo que acompanha o pacote, o caminho relativo; no índice instalado nos dados, o absoluto desta instalação. */
export function gerarIndice(habilidades = habilidadesDoPacote(), caminho = (h) => `habilidades/${h.pasta}/SKILL.md`) {
  const sem = (s) => String(s).replace(/[\t\r\n]+/g, ' ').trim();
  return ['#TYPE\tNAME\tSCOPE\tCATEGORY\tDESC\tPATH', ...habilidades.map((h) => ['skill', h.nome, h.escopo || 'pacote-inicial', h.categoria, sem(h.descricao), caminho(h)].map(sem).join('\t'))].join('\n') + '\n';
}

/** D944 · skills que a pessoa já tem na máquina (`<raiz>/<nome>/SKILL.md`). Só lê a capa; pasta ausente, link simbólico ou arquivo ilegível ficam de fora. */
export function habilidadesDaMaquina(raizes = []) {
  const saida = [];
  for (const raiz of raizes) {
    let itens = []; try { itens = fs.readdirSync(raiz, { withFileTypes: true }); } catch { continue; }
    for (const e of itens) {
      if (!e.isDirectory()) continue;
      const arquivo = path.join(raiz, e.name, 'SKILL.md');
      let texto; try { if (!fs.lstatSync(arquivo).isFile()) continue; texto = ler(arquivo); } catch { continue; }
      const c = capa(texto);
      saida.push({ nome: c.nome || e.name, pasta: e.name, descricao: c.descricao, categoria: c.categoria || 'geral', arquivo, escopo: 'maquina' });
    }
  }
  return saida;
}

/** Grava o índice nos dados do app (só quando mudou). Chamado na partida do modo portátil: o catálogo deixa de estar vazio.
 *  `extras`: pastas de skills da máquina (D944); nome repetido fica com a primeira ocorrência, e o pacote vem antes. */
export function instalarIndice(destino, pacote = PACOTE, extras = []) {
  const vistos = new Set(), todas = [...habilidadesDoPacote(pacote), ...habilidadesDaMaquina(extras)].filter((h) => !vistos.has(h.nome) && vistos.add(h.nome));
  const texto = gerarIndice(todas, (h) => h.arquivo);
  let atual = null; try { atual = ler(destino); } catch { /* ainda não existe */ }
  if (atual !== texto) { fs.mkdirSync(path.dirname(destino), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${destino}.tmp`, texto, { mode: 0o600 }); fs.renameSync(`${destino}.tmp`, destino); }
  return destino;
}

/** As habilidades do pacote como leituras do harness: a conversa lista e lê cada uma (são do app: não passam por auditoria de fora). */
export function leiturasDoPacote(pacote = PACOTE, extras = []) {
  // D944: as skills da máquina (as mesmas do índice) também se listam e se leem; o pacote vence em nome repetido, e a resposta diz a origem.
  const todas = () => { const vistos = new Set(); return [...habilidadesDoPacote(pacote), ...habilidadesDaMaquina(extras).map((h) => ({ ...h, corpo: semCapa(ler(h.arquivo)).trim() }))].filter((h) => !vistos.has(h.nome) && vistos.add(h.nome)); };
  return {
    habilidades_iniciais: { descricao: 'Lista as habilidades que vêm com o app e as que já estão instaladas neste computador (nome e para que serve). Use antes de uma tarefa para ver se alguma se aplica.', parametros: {},
      roda: () => todas().map((h) => ({ nome: h.nome, para_que: h.descricao, origem: h.escopo === 'maquina' ? 'deste computador' : 'do app' })), resumo: (r) => `${r.length} habilidades do app`, linhas: (r) => r.map((h) => `${h.nome}: ${h.para_que}`) },
    habilidade_inicial_ler: { descricao: 'Lê o passo a passo de uma habilidade que vem com o app, pelo nome.', parametros: { nome: { type: 'string', description: 'nome da habilidade, como na lista' } }, obrigatorios: ['nome'],
      roda: ({ nome }) => { const h = todas().find((x) => x.nome === String(nome)); return h ? { nome: h.nome, passos: h.corpo } : { erro: 'habilidade não encontrada: veja a lista em habilidades_iniciais' }; },
      resumo: (r) => (r.erro ? r.erro : `habilidade ${r.nome}`), linhas: (r) => (r.erro ? [] : [r.passos]) },
  };
}
