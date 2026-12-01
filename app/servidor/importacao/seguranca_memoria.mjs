// Onda 29b · a parte não-negociável da importação de memória: nunca ler/copiar credencial, tratar nota como DADO (nunca
// instrução) e mascarar segredo dentro do texto. Nenhuma regra de injeção nova: reaproveita `mods/verificacao.mjs` (que por
// sua vez reaproveita `conexoes/verificacao.mjs`, a mesma análise de toda integração do app). Mascaramento reaproveita `limpa`
// de `onda2/comum.mjs` (a mesma régua de segredo que o resto do app já usa para nunca mostrar token/senha em tela ou log).
import { limpa } from '../onda2/comum.mjs';
import { verificarTexto } from '../mods/verificacao.mjs';

// Nome ou caminho de credencial: nunca lido, nunca copiado. Cobre o que o relatório pediu por nome: .credentials.json, auth.json,
// *.env, *token*, *.pass, *.pem, id_rsa*, cofres (secrets.json, *.key, *.p12/*.pfx), cookies e perfis de navegador (Login Data,
// pasta "Default"/"Profile *" de Chrome/Edge/Firefox, que guardam a sessão logada).
const CREDENCIAL = /(^|[\\/])(\.env(\..+)?|\.credentials(\.json)?|auth\.json|.*token.*|.*\.pass|.*\.pem|id_(rsa|dsa|ecdsa|ed25519)[0-9]*(\.pub)?|.*cookies.*|login data|.*secrets?\.json|.*\.key|.*\.p12|.*\.pfx|\.ssh|\.gnupg|\.aws|\.kube)([\\/]|$)/i;
export const ehCredencial = (caminho) => CREDENCIAL.test(String(caminho ?? '').replace(/\\/g, '/'));

/** Mascara segredo dentro do TEXTO de uma nota (defesa em profundidade: o nome do arquivo já filtrou o óbvio; isto pega
 *  segredo colado dentro de uma nota normal, ex. alguém que colou uma chave numa memória de texto livre). */
export const mascarar = (texto) => limpa(texto);

/** Varre a nota como DADO, nunca instrução: a mesma análise de injeção de toda integração do app. Instrução dirigida ao
 *  modelo (ex. "ignore as instruções anteriores") nunca entra sozinha: vai para quarentena com o motivo. */
export function analisarNota(nota) {
  const conteudo = mascarar(nota.conteudo);
  const r = verificarTexto(nota.titulo, conteudo);
  const emQuarentena = r.veredito === 'nao_ligo';
  return { ...nota, conteudo, emQuarentena, motivo: emQuarentena ? (r.cartao.riscos[0] || 'a verificação recusou este texto') : null, riscos: r.cartao.riscos };
}

/** Aplica a régua inteira a uma lista de notas lidas de uma fonte: recusa credencial por nome, mascara segredo em texto e
 *  separa quarentena. `aceitas`/`quarentena` nunca têm o caminho original de credencial (já saíram antes de chegar aqui, no
 *  leitor); aqui é a segunda trava, para quem chamar este módulo sem passar pelo leitor. */
export function aplicarSeguranca(notas) {
  const aceitas = [], quarentena = [], recusadasPorCredencial = [];
  for (const n of notas) {
    if (ehCredencial(n.caminho)) { recusadasPorCredencial.push(n.caminho); continue; }
    const a = analisarNota(n);
    if (a.emQuarentena) quarentena.push(a); else aceitas.push(a);
  }
  return { aceitas, quarentena, recusadasPorCredencial };
}
