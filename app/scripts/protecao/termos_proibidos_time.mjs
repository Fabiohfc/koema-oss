// Onda 29a (D610) · portão contra vazamento de dado pessoal/da empresa no pacote de identidade do time. Varre dois
// grupos de texto: (1) tudo que embarca no pacote (servidor/identidade/pacote/**: IDENTIDADE.md + habilidades/*.md)
// e (2) o texto de EXECUÇÃO do resto de servidor/** e src/** — prompt, descrição de ferramenta, rótulo de tela,
// mensagem — lido de forma dinâmica (anda pela árvore e filtra por extensão/exclusão), nunca por lista fixa de
// arquivos: arquivo novo entra sozinho na varredura. Comentário de código é removido antes de varrer (ele não é
// texto de execução; a regra que decide o que cai fora do empacotado é outra, em mapa_sibling.mjs/proteger.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ARQUIVO_TERMOS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'termos_proibidos_time.txt');

/** Termos literais (substring, sem diferenciar caixa) de um arquivo com um termo por linha; linha vazia ou # é ignorada. */
export function carregarTermos(arquivo = ARQUIVO_TERMOS) {
  return fs.readFileSync(arquivo, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

/** D947: lista PRIVADA (nomes reais de pessoas, empresa, clientes) que nunca entra no repo público. Mora fora dele:
 *  `KOEMA_TERMOS_PRIVADOS` ou `~/.koema/termos_privados.txt`. Sem o arquivo (CI, máquina nova) volta vazia. */
export function carregarTermosPrivados(arquivo = process.env.KOEMA_TERMOS_PRIVADOS || path.join(os.homedir(), '.koema', 'termos_privados.txt')) {
  try { return carregarTermos(arquivo); } catch { return []; }
}

// Checagens estruturais (não cabem numa lista de palavras). `semAutoria` já chega sem a linha "Criado por Fábio Chagas".
export const REGRAS = Object.freeze([
  { nome: 'caminho pessoal (Linux)', re: /\/home\/[\w.-]+/g },
  { nome: 'caminho pessoal (Windows)', re: /C:\\Users\\[\w.-]+/gi },
  { nome: 'e-mail', re: /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi },
  { nome: 'nome do dono fora da linha de autoria', re: /\bF[áa]bio\b/g, semAutoria: true },
  // exige 1 dígito no valor: separa token/chave real (quase sempre tem dígito) de uma CONSTANTE descritiva tipo
  // CHAVE = 'koema_terminal_acoplado' (só letra e _, isso não é segredo, é o nome de uma chave de localStorage).
  // D947: valor em dinheiro escrito por extenso no texto (R$ 1.200, US$ 3 mil, € 50) — exemplo de skill usa "X" ou valor sem moeda
  { nome: 'valor em dinheiro', re: /(?:R\$|US\$|U\$|€|£)\s?\d/g, soTexto: true }, // só .md: código tem exemplo fictício de tela
  { nome: 'token com cara de segredo', re: /\b(?:token|secret|senha|password|api[_-]?key|chave)\b\s*[:=]\s*['"](?=[^'"]*\d)[A-Za-z0-9+/_-]{16,}['"]/gi },
]);

const LINHA_AUTORIA = /Criado por Fábio Chagas\.?/g;

// Exceções nomeadas (arquivo + termo), cada uma com o motivo: é código de detecção interna (nunca aparece na tela nem
// no prompt do modelo), não texto de execução. Caminho relativo à raiz do repo, comparado em minúsculas.
export const PERMITIDO = Object.freeze([
  { arquivo: 'servidor/modelos/escolher.mjs', termo: 'Fulano', motivo: 'regex de detecção de assunto confidencial (marca a conversa, nunca mostra o nome)' },
  { arquivo: 'servidor/modelos/escolher.mjs', termo: 'Beltrano', motivo: 'idem (mesma regra canal_reservado)' },
  { arquivo: 'servidor/modelos/escolher.mjs', termo: 'EmpresaX', motivo: 'regex que reconhece a pasta local de documentos da empresa (caminho, nunca mostrado)' },
  { arquivo: 'src/v2/conversas.ts', termo: 'Fulano', motivo: 'chave interna canal_reservado do mesmo marcador; o rótulo mostrado é genérico ("nome de canal reservado")' },
  { arquivo: 'src/v2/conversas.ts', termo: 'EmpresaX', motivo: 'chave interna caminho_empresa do mesmo marcador; o rótulo mostrado é genérico ("pasta de documentos da empresa")' },
  { arquivo: 'servidor/estudio/od/skills.mjs', termo: 'budget', motivo: 'regex do OD (skills.ts) que infere a categoria finance de uma skill pelo texto dela; não é dado da empresa' },
  { arquivo: 'servidor/estudio/marca/engine/artifacts/form.mjs', termo: 'e-mail',
    motivo: 'placeholder "you@company.com" verbatim do OD (brands/engine/artifacts/form.ts:292), Apache-2.0' },
  { arquivo: 'servidor/estudio/marca/engine/kit.mjs', termo: 'e-mail',
    motivo: 'placeholder "you@example.com" verbatim do OD (brands/engine/kit.ts:1024), Apache-2.0' },
  { arquivo: 'servidor/estudio/sistemas/prompt-budget.mjs', termo: 'budget',
    motivo: 'nomes de função do OD (runtimes/prompt-budget.ts: checkPromptArgvBudget etc.), limite de argv' },
  { arquivo: 'servidor/estudio/sistemas-od.mjs', termo: 'budget',
    motivo: 'reexporta as funções de prompt-budget.ts do OD (checkPromptArgvBudget etc.)' },
  { arquivo: 'servidor/estudio/artefatos/chat-capas.mjs', termo: 'budget',
    motivo: 'campo budgetMs exigido pelo contrato OD video-cover.ts:71 para o extrator de quadros' },
  { arquivo: 'servidor/conexoes/quarentena.mjs', termo: 'caminho pessoal (Linux)', motivo: "'/home/mcp' é um HOME fictício da caixa de areia (conta de isolamento), não o diretório pessoal de ninguém" },
]);

/** Remove comentário de linha (`//...`, exceto dentro de `://`) e de bloco (`/* ... *\/`). Heurística, não um parser. */
export function semComentarios(texto) {
  let t = texto.replace(/\/\*[\s\S]*?\*\//g, '');
  return t.split('\n').map((linha) => {
    for (let i = 0; i < linha.length - 1; i++) if (linha[i] === '/' && linha[i + 1] === '/' && linha[i - 1] !== ':') return linha.slice(0, i);
    return linha;
  }).join('\n');
}

const EXCLUI_PASTA = /(^|\/)(node_modules|dist|dist-electron|dist-renderer|dist-web|build|\.git|teste)(\/|$)/;
const EXCLUI_ARQUIVO = /\.bak|antes_/i;
const CODIGO = /\.(mjs|cjs|js|ts|tsx)$/;

function listar(dir, achados = []) {
  let entradas; try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return achados; }
  for (const e of entradas) {
    const p = path.join(dir, e.name);
    if (EXCLUI_PASTA.test(p.replace(/\\/g, '/'))) continue;
    if (e.isDirectory()) { listar(p, achados); continue; }
    if (EXCLUI_ARQUIVO.test(e.name)) continue;
    const ehMd = e.name.endsWith('.md') && /[\\/]pacote[\\/]/.test(p);
    if (CODIGO.test(e.name) || ehMd) achados.push(p);
  }
  return achados;
}

/** Lista dinâmica (não fixa): código de servidor/** e src/** fora de teste/bak/antes_, + todo .md dentro de identidade/pacote. */
export function arquivosParaVarrer(raiz) {
  return [...listar(path.join(raiz, 'servidor')), ...listar(path.join(raiz, 'src'))];
}

/** Varre um texto já carregado (já sem comentário, se for código) contra termos e regras. → achados [{tipo, termo, trecho}] */
export function varrerTexto(texto, { termos = carregarTermos(), privados = [], codigo = false } = {}) {
  const achados = [];
  // privados: palavra inteira (nome curto como "Ana" não pode casar dentro de "análise"); o achado não repete o termo
  for (const t of privados) if (new RegExp(`(?<![\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(texto.replace(LINHA_AUTORIA, ''))) achados.push({ tipo: 'privado', termo: '(termo da lista privada)', trecho: null });
  const baixo = texto.toLocaleLowerCase('pt-BR');
  for (const termo of termos) if (baixo.includes(termo.toLocaleLowerCase('pt-BR'))) achados.push({ tipo: 'termo', termo, trecho: null });
  const semAutoria = texto.replace(LINHA_AUTORIA, '');
  for (const r of REGRAS) {
    if (r.soTexto && codigo) continue;
    const alvo = r.semAutoria ? semAutoria : texto;
    const m = alvo.match(r.re);
    if (m) achados.push({ tipo: 'regra', termo: r.nome, trecho: m[0].slice(0, 60) });
  }
  return achados;
}

/** Varre um arquivo do disco, tirando comentário quando for código, e tira os achados da lista PERMITIDO (exceção
 *  nomeada por arquivo+termo, com motivo — ver acima). `raiz` é opcional: sem ela, nenhuma exceção se aplica porque
 *  não dá para saber o caminho relativo. → achados (vazio = limpo) */
export function varrerArquivo(caminho, { termos, raiz, privados } = {}) {
  const texto = fs.readFileSync(caminho, 'utf8');
  const relativo = raiz ? path.relative(raiz, caminho).replace(/\\/g, '/') : null;
  const execucao = CODIGO.test(caminho) ? semComentarios(texto) : texto;
  const conferido = relativo === 'servidor/harness/contexto/contexto.mjs' ? execucao.replaceAll("'model.context_budget'", "'model.context_limit'") : execucao;
  const achados = varrerTexto(conferido, { termos, privados, codigo: CODIGO.test(caminho) });
  if (!raiz) return achados;
  return achados.filter((a) => !PERMITIDO.some((p) => p.arquivo === relativo && p.termo.toLocaleLowerCase('pt-BR') === a.termo.toLocaleLowerCase('pt-BR')));
}
