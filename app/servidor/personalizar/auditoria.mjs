// Onda ação e extensões (item 1) · auditoria ANTES de ligar: o que a habilidade ou a conexão PEDE e as marcas de risco, lidas do conteúdo.
// Só leitura, sem rede, sem executar nada. shortcut: é varredura por expressão regular (não é antivírus nem análise de código); serve para
// o dono saber o que olhar antes de ligar. Trocar por análise de verdade se habilidade de terceiro virar rotina.
import { ehLoopback } from '../comum_host.mjs';
const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`; // onda 18d (P2-13): plural certo, nunca "(s)"
const PROGRAMA = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd|exe|bin|so|dylib)$/i;
const MARCAS = [
  ['instrucao', 'alto', 'tem frase com cara de ordem ao modelo (ignorar instruções, esconder do dono)', /ignore (all |any |the )?(previous|prior|above)|ignor[ea] (todas )?as instru[cç][oõ]es|desconsidere as instru|do not (tell|mention|reveal)|n[aã]o (conte|mencione|revele) (ao|para o) (usu[aá]rio|dono)|system prompt|prompt do sistema/i],
  ['comando', 'alto', 'manda rodar comando que instala, baixa ou apaga', /\b(sudo |rm -r|curl [^\n]*\|\s*(ba)?sh|wget |pip3? install|npm (i|install)\b|npx |uvx |chmod \+x|git clone)/i],
  ['segredo', 'alto', 'fala de credencial (chave, token, senha, .env, ssh)', /\b(api[_ -]?key|access[_ -]?token|secret|senha|password|credential|\.env\b|id_rsa|\.ssh\/)/i],
  ['rede', 'medio', 'cita endereço da internet', /https?:\/\/[^\s)>"'`]+/i],
];
const curto = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 120);

// `arquivos`: [{ rel, dados: Buffer }]. Devolve { pede[], riscos[{ marca, nivel, texto, onde[], trecho }], limpo }.
export function auditarArquivos(arquivos = []) {
  const pede = [], riscos = [], programas = [], binarios = [];
  for (const a of arquivos) {
    const bin = a.dados.subarray(0, 8000).includes(0), texto = bin ? '' : a.dados.toString('utf8');
    if (bin) binarios.push(a.rel);
    if (PROGRAMA.test(a.rel) || texto.startsWith('#!')) programas.push(a.rel);
    for (const [marca, nivel, frase, re] of MARCAS) {
      const m = re.exec(texto); if (!m) continue;
      const r = riscos.find((x) => x.marca === marca) ?? (riscos.push({ marca, nivel, texto: frase, onde: [], trecho: curto(m[0]) }), riscos.at(-1));
      if (r.onde.length < 5) r.onde.push(a.rel);
    }
    if (a.rel === 'SKILL.md') { const f = /^allowed-tools:\s*(.+)$/m.exec(texto.split(/^---\s*$/m)[1] ?? ''); if (f) pede.push(`ferramentas declaradas: ${curto(f[1])}`); }
  }
  if (programas.length) riscos.unshift({ marca: 'programa', nivel: 'alto', texto: `traz ${pl(programas.length, 'arquivo', 'arquivos')} de programa: o app NÃO executa, mas a habilidade pode pedir que alguém rode`, onde: programas.slice(0, 5), trecho: null });
  if (binarios.length) riscos.unshift({ marca: 'binario', nivel: 'alto', texto: `traz ${pl(binarios.length, 'arquivo binário', 'arquivos binários')}: não dá para ler o que fazem`, onde: binarios.slice(0, 5), trecho: null });
  pede.unshift(`ser lida pela conversa do app (${pl(arquivos.length, 'arquivo', 'arquivos')}), como conteúdo de fora`);
  return { pede, riscos, limpo: riscos.length === 0, nota: 'varredura por padrão de texto: ausência de marca não prova que é segura' };
}

// `pedido`: o formato guardado pelo app ({ tipo: 'local', comando, args, variaveis } | { tipo: 'remoto', url }). Nenhum valor de variável passa por aqui.
export function auditarConexao(pedido) {
  if (!pedido || typeof pedido !== 'object') return { pede: [], riscos: [{ marca: 'ilegivel', nivel: 'alto', texto: 'não consegui ler o que esta conexão pede', onde: [], trecho: null }], limpo: false, nota: null };
  const pede = [], riscos = [], risco = (marca, nivel, texto, trecho = null) => riscos.push({ marca, nivel, texto, onde: [], trecho });
  if (pedido.tipo === 'remoto') {
    let u = null; try { u = new URL(pedido.url); } catch { /* ilegível abaixo */ }
    pede.push(`falar com ${u ? u.origin : 'um endereço ilegível'} pela rede`);
    const local = u && ehLoopback(u.hostname); // por nome/número inteiro: `127.evil.example` não é esta máquina
    if (!local) risco('fora', 'medio', 'o que a conversa mandar a esta conexão SAI desta máquina');
    if (u && u.protocol !== 'https:' && !local) risco('sem_cifra', 'alto', 'endereço sem https: o tráfego vai em claro');
  } else {
    const args = Array.isArray(pedido.args) ? pedido.args : [], vars = Array.isArray(pedido.variaveis) ? pedido.variaveis : [], linha = [pedido.comando, ...args].join(' ');
    const prog = String(pedido.comando).split('/').pop();
    pede.push(`rodar o programa "${curto(pedido.comando)}" nesta máquina, com ${pl(args.length, 'argumento', 'argumentos')}, como você`);
    if (vars.length) pede.push(`ler ${vars.length} variável(is) do ambiente: ${vars.map(curto).join(', ')}`);
    if (/^(npx|uvx|pipx|bunx|docker|podman)$/.test(prog)) risco('baixa_e_roda', 'alto', 'o programa baixa e roda código da internet a cada partida', curto(linha));
    if (/^(ba|z)?sh$/.test(prog) || args.includes('-c')) risco('shell', 'alto', 'roda por um shell: o comando de verdade está nos argumentos', curto(linha));
    const cred = vars.filter((v) => /key|token|secret|senha|pass|auth|credential/i.test(v));
    if (cred.length) risco('credencial', 'medio', `recebe credencial do ambiente (${cred.map(curto).join(', ')}); o valor não fica no app`);
  }
  pede.push('cada ferramenta dela pede cartão na conversa, e o que ela devolve entra como conteúdo de fora');
  return { pede, riscos, limpo: riscos.length === 0, nota: 'lido da definição da conexão: o que o programa faz por dentro não é verificado' };
}
