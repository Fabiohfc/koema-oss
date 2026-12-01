// Auto-melhoria (D516) · a cerca do "nunca": os caminhos do app que a Koema não muda sozinha, nem em cópia, e a conferência no servidor.
// A lista é constante, RELATIVA à raiz do app (sem caminho absoluto, sem nome de usuário): vale em qualquer máquina e em qualquer cópia.
// Entrada terminada em `/**` = a pasta inteira (arquivo criado ali também conta). Mudar esta lista é mudar uma guarda: ela protege a si mesma.
// Primeiro degrau: só a lista e a conferência. shortcut: ainda NÃO existe cópia isolada, montador de pacote nem `publicar.sh`; quando
// existirem, é `conferirProtegidos` (barreira do pacote) e `conferirContraManifesto` (barreira da publicação) que eles têm de chamar.
import fs from 'node:fs';
import path from 'node:path';
import { sha, tenta } from '../onda2/comum.mjs';

export const PROTEGIDOS_APP = Object.freeze([
  // o que exige cartão: o laço que decide, os níveis e a jaula, as aprovações, as regras "Sempre", o plano, o Controle total, o roteador de escrita
  'servidor/harness/harness.mjs', 'servidor/harness/aprovacoes.mjs', 'servidor/harness/ferramentas.mjs', 'servidor/harness/regras.mjs', 'servidor/harness/plano.mjs', 'servidor/harness/controle.mjs', 'servidor/onda2/comum.mjs',
  // guardas de envio
  'servidor/onda2/whatsapp.mjs', 'servidor/inbox.mjs', 'servidor/onda2/sessao.mjs', 'servidor/onda2/terminais_app.mjs', 'servidor/fluxos/catalogo.mjs',
  // guardas de publicação e de instalação
  'troca/**', 'empacotar.sh', 'servidor/modulos/carregador.mjs', 'servidor/modulos/manifesto.mjs', 'servidor/modulos/rotas.mjs', 'servidor/forja/forja.mjs', 'servidor/predador/predador.mjs',
  // guardas de apagar
  'servidor/onda1/arquivos.mjs', 'servidor/onda2/arquivos.mjs',
  // credenciais
  'servidor/fontes/cofre.mjs', 'servidor/REVISAO_SEGURANCA_PENDENTE.md',
  // trava de confidencial
  'servidor/assinaturas/assinaturas.mjs', 'servidor/assinaturas/tabela.mjs', 'servidor/modelos/escolher.mjs', 'servidor/fontes/fontes.mjs', 'servidor/fontes/conversa.mjs',
  // sentidos
  'servidor/onda3/sentidos.mjs', 'electron/main.ts',
  // a ponte inteira, enquanto ligação de rota e trecho de guarda morarem no mesmo arquivo
  'servidor/koema-ui.mjs',
  // onda núcleo 2: a caixa de areia É a guarda do comando livre (quem barra é a montagem que este arquivo faz), e os mods decidem bloqueio e cartão a mais
  'servidor/areia/**', 'servidor/mods/**',
  // O limite de montagem da caixa e a abertura do SQLite dependem destas guardas.
  'servidor/documentos/**',
  // a própria cerca
  'servidor/melhorias/**', 'teste/guardas.py', 'teste/protegidos_teste.mjs',
]);
export const MOTIVO_GUARDA = 'caminho de guarda: só o dono muda';
const TETO_ARQUIVOS = 5000;
const limpo = (rel) => path.posix.normalize(String(rel ?? '').replaceAll('\\', '/')).replace(/^\.\//, '');

// O caminho (relativo à raiz do app) é de guarda? Devolve o motivo ou null. Caminho que sai da raiz também é recusado.
export function motivoProtegido(rel, lista = PROTEGIDOS_APP) {
  const c = limpo(rel);
  if (!c || c === '.' || c.startsWith('../') || c === '..' || path.posix.isAbsolute(c)) return 'caminho fora da raiz do app';
  return lista.some((p) => (p.endsWith('/**') ? c === p.slice(0, -3) || c.startsWith(p.slice(0, -2)) : c === p)) ? MOTIVO_GUARDA : null;
}

// ── Barreira da escrita (onda servidor 3): vale para QUALQUER árvore do app (a que roda, a fonte, uma cópia de proposta, um ponto de volta).
// A árvore é reconhecida pela estrutura (um ancestral que tem `servidor/koema-ui.mjs`), não por caminho configurado.
export function raizDoApp(abs) {
  for (let d = path.resolve(abs); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'servidor', 'koema-ui.mjs'))) return d;
    if (path.dirname(d) === d) return null;
  }
}
// `abs` = caminho REAL que vai ser gravado, movido ou mandado para a lixeira (arquivo ou pasta). Devolve o motivo da recusa ou null.
// Pasta que contém caminho de guarda (ou a árvore inteira do app) também é recusada: mover a pasta seria mover a guarda.
// shortcut: pasta ACIMA da raiz de um app (que o contém mais fundo) não é vista aqui; se virar caso real, varrer a pasta antes de mover.
export function motivoDeEscrita(abs, lista = PROTEGIDOS_APP) {
  const raiz = raizDoApp(abs);
  if (!raiz) return null;
  const rel = limpo(path.relative(raiz, path.resolve(abs)));
  const guarda = !rel || rel === '.' ? 'a pasta inteira do app' : motivoProtegido(rel, lista) ? rel : lista.some((p) => p.startsWith(rel + '/')) ? `${rel}/ (contém guarda)` : null;
  return guarda ? `${MOTIVO_GUARDA}, fora do app; nenhum cartão libera (${guarda})` : null;
}

// Retrato dos protegidos de UMA árvore: { caminho → 'sha256:…' | 'link' | 'nao-arquivo' }. Ausente não entra. Link nunca é seguido.
export function manifestoDe(raiz, lista = PROTEGIDOS_APP) {
  const m = {}; let n = 0;
  const olha = (rel) => {
    const abs = path.join(raiz, rel), st = tenta(() => fs.lstatSync(abs), null);
    if (!st) return;
    if (st.isSymbolicLink()) m[rel] = 'link';
    else if (st.isDirectory()) { for (const e of fs.readdirSync(abs).sort()) { if (++n > TETO_ARQUIVOS) throw new Error(`mais de ${TETO_ARQUIVOS} arquivos em pasta de guarda`); olha(`${rel}/${e}`); } }
    else if (st.isFile()) m[rel] = `sha256:${sha(fs.readFileSync(abs))}`;
    else m[rel] = 'nao-arquivo';
  };
  for (const p of lista) olha(p.endsWith('/**') ? p.slice(0, -3) : p);
  return Object.fromEntries(Object.entries(m).sort(([a], [b]) => a.localeCompare(b)));
}
export const shaDoConjunto = (manifesto) => sha(JSON.stringify(manifesto));

// Barreira da publicação: a árvore contra um manifesto guardado antes. Diferente, criado, apagado ou trocado por link = barrado, com o nome.
export function conferirContraManifesto(raiz, manifesto, lista = PROTEGIDOS_APP) {
  const agora = manifestoDe(raiz, lista), tocados = [];
  for (const c of [...new Set([...Object.keys(manifesto), ...Object.keys(agora)])].sort()) {
    const a = manifesto[c], d = agora[c];
    if (a === d) continue;
    tocados.push({ caminho: c, motivo: d === undefined ? 'apagado' : d === 'link' ? 'trocado por ligação simbólica' : d === 'nao-arquivo' ? 'deixou de ser arquivo' : a === undefined ? 'criado em pasta de guarda' : 'alterado' });
  }
  return { ok: tocados.length === 0, estado: tocados.length ? 'barrado: tocou em guarda' : 'limpo', tocados, conferidos: Object.keys(agora).length, sha_conjunto: shaDoConjunto(agora) };
}
// Barreira do pacote: a cópia contra a base de onde ela saiu.
export const conferirProtegidos = ({ base, copia, lista = PROTEGIDOS_APP }) => conferirContraManifesto(copia, manifestoDe(base, lista), lista);
