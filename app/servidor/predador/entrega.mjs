// Predador P1 (D499) · acompanhamento e entrega. O app lê SÓ a pasta do caso e confere por código o que a sessão deixou lá:
// nomes fixos, tudo dentro da pasta, tipos e tamanhos permitidos, a tabela de ABSORCAO.md, nada executável, nenhum link simbólico.
// O que a sessão DIZ que fez não conta; conta o que está no disco. Tudo o que vem daqui é dado não confiável (texto puro na tela).
import fsReal from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sha, limpa, tenta, roda, abreSemLink } from '../onda2/comum.mjs';
import { EXTENSOES_TEXTO } from '../harness/ferramentas.mjs';
import { assinatura, nomeLimpo } from './reconhecer.mjs';
import { cleanroomCheck } from '../caminhos_koema.mjs';

export const NOMES = Object.freeze({
  doApp: Object.freeze(['caso.json', 'eventos.jsonl', 'NIVEL.md', 'PLANO.md', 'BRIEFING.md']),
  daSessao: Object.freeze(['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md', 'VERIFICACAO.md', 'DESCARTADO.md', 'MEMORIA.md']),
  pastas: Object.freeze(['alvo', 'evidencias', 'saida']),
});
export const TETOS_ENTREGA = Object.freeze({ md: 512 * 1024, registro: 2 * 1024 * 1024, saidaArquivo: 1024 * 1024, saidaTotal: 20 * 1024 * 1024, itens: 2000, fundo: 6, leitura: 256 * 1024 });
export const VEREDITOS = Object.freeze(['ABSORVER', 'ADAPTAR', 'JÁ TEMOS', 'NÃO VALE']);
const EXECUTAVEL = new Set(['elf', 'pe', 'macho', 'script', 'deb', 'rpm']);
const RE_ALVO = /^alvo\/(item-\d{1,2}(\.txt)?|CONTEXTO_NAO_CONFIAVEL\.md)$/;
const plano = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// A tabela esperada: ideia | evidência | já temos? | esforço | veredito, com veredito da lista fechada.
export function tabelaAbsorcao(texto) {
  const linhas = String(texto).split('\n').filter((l) => l.trim().startsWith('|')).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
  const colunas = ['ideia', 'evidencia', 'ja temos', 'esforco', 'veredito'], i = linhas.findIndex((l) => colunas.every((c) => l.some((x) => plano(x).includes(c))));
  if (i < 0) return { ok: false, erro: 'sem o cabeçalho ideia | evidência | já temos? | esforço | veredito' };
  const col = linhas[i].findIndex((x) => plano(x).includes('veredito')), dados = linhas.slice(i + 1).filter((l) => !l.every((c) => /^:?-*:?$/.test(c))).slice(0, 200), por = {};
  if (!dados.length) return { ok: false, erro: 'a tabela não tem nenhuma linha' };
  for (const [n, l] of dados.entries()) {
    // a palavra da lista pode vir seguida de uma ressalva: "ADAPTAR (só se houver necessidade)" ou "NÃO VALE — já temos"
    const cel = plano(l[col] ?? '').replace(/[*_`]/g, '').trim(), v = VEREDITOS.find((x) => cel === plano(x) || new RegExp(`^${plano(x)}\\s*[(—–:;-]`).test(cel));
    if (!v) return { ok: false, erro: `veredito fora da lista (${VEREDITOS.join(', ')}) na linha ${n + 1}` };
    por[v] = (por[v] || 0) + 1;
  }
  return { ok: true, linhas: dados.length, por_veredito: por };
}

// MEMORIA.md: até 3 candidatos, um por título "## ...", cada um com uma linha "Evidência: ...".
export function candidatosMemoria(texto) {
  return String(texto).split(/^## +/m).slice(1, 4).map((bloco) => {
    const [t, ...resto] = bloco.split('\n'), conteudo = limpa(resto.join('\n').trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')).slice(0, 4000);
    const titulo = limpa(nomeLimpo(t).trim()).slice(0, 200);
    return { titulo, conteudo, evidencia: /^\s*evid[eê]ncia\s*:\s*\S/im.test(conteudo), sha: sha(`${titulo}\n${conteudo}`) };
  }).filter((c) => c.titulo && c.conteudo);
}

// Lê texto de um arquivo de nome fixo, sem seguir link, com teto. null = não existe ou não é arquivo comum.
export function lerTexto(fs, arquivo, teto = TETOS_ENTREGA.leitura) {
  const st = tenta(() => fs.lstatSync(arquivo), null);
  if (!st?.isFile()) return null;
  const fd = tenta(() => abreSemLink(arquivo, fs.constants.O_RDONLY), null);
  if (fd == null) return null;
  try { const b = Buffer.alloc(Math.min(st.size, teto)); return { texto: b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)).toString('utf8'), bytes: st.size, cortado: st.size > teto }; } finally { fs.closeSync(fd); }
}

function varre(fs, dir) {
  const itens = [], fila = [['', 0]]; let cortada = false;
  while (fila.length && !cortada) {
    const [rel, fundo] = fila.shift();
    for (const d of tenta(() => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }), [])) {
      if (itens.length >= TETOS_ENTREGA.itens) { cortada = true; break; }
      const filho = rel ? `${rel}/${d.name}` : d.name, st = tenta(() => fs.lstatSync(path.join(dir, filho)), null);
      const tipo = d.isSymbolicLink() ? 'link' : d.isDirectory() ? 'pasta' : d.isFile() ? 'arquivo' : 'outro';
      itens.push({ rel: filho, tipo, bytes: st?.size ?? 0, modo: st?.mode ?? 0 });
      if (tipo === 'pasta') { if (fundo + 1 < TETOS_ENTREGA.fundo) fila.push([filho, fundo + 1]); else cortada = true; }
    }
  }
  return { itens, cortada };
}

// referencias: caminhos relativos dentro do caso que são material do alvo (itens guardados que não são ideia do próprio Fábio).
// copia: interface injetada do portão de cópia, async ({ saida, referencias }) → { ok, resumo }. rodarCopia: false na leitura ao vivo.
export async function conferirEntrega({ fs = fsReal, dir, referencias = [], copia = null, rodarCopia = true }) {
  const { itens, cortada } = varre(fs, dir), motivos = [], avisos = [], n = (s) => nomeLimpo(s);
  const cabeca = (rel) => { const fd = tenta(() => abreSemLink(path.join(dir, rel), fs.constants.O_RDONLY), null); if (fd == null) return Buffer.alloc(0); try { const b = Buffer.alloc(512); return b.subarray(0, fs.readSync(fd, b, 0, 512, 0)); } finally { fs.closeSync(fd); } };
  if (cortada) motivos.push(`itens demais ou pastas fundas demais no caso (teto ${TETOS_ENTREGA.itens} itens, ${TETOS_ENTREGA.fundo} níveis)`);
  let saidaBytes = 0, saidaArquivos = 0;
  for (const it of itens) {
    const topo = it.rel.split('/')[0], noTopo = !it.rel.includes('/');
    if (it.tipo === 'link') { motivos.push(`link simbólico no caso: ${n(it.rel)}`); continue; }
    if (it.tipo === 'outro') { motivos.push(`item que não é arquivo nem pasta: ${n(it.rel)}`); continue; }
    if (noTopo && !(it.tipo === 'pasta' ? NOMES.pastas : [...NOMES.doApp, ...NOMES.daSessao]).includes(it.rel)) { motivos.push(`${it.tipo} fora do lugar: ${n(it.rel)}`); continue; }
    if (it.tipo !== 'arquivo') continue;
    if (it.modo & 0o111) motivos.push(`arquivo com bit de execução: ${n(it.rel)}`);
    if (topo === 'alvo') { if (!RE_ALVO.test(it.rel)) motivos.push(`arquivo fora do lugar em alvo/: ${n(it.rel)}`); continue; } // o alvo guardado pode ser programa: fica onde está, 0600
    const sig = assinatura(cabeca(it.rel));
    if (EXECUTAVEL.has(sig)) motivos.push(`executável (${sig}) em ${n(it.rel)}`);
    if (noTopo) {
      const teto = it.rel.endsWith('.md') ? TETOS_ENTREGA.md : TETOS_ENTREGA.registro;
      if (it.bytes > teto) motivos.push(`${it.rel} acima do teto (${it.bytes} bytes; teto ${teto})`);
      else if (it.rel.endsWith('.md') && sig === 'binario') motivos.push(`${it.rel} não é texto`);
    } else if (topo === 'saida') {
      saidaArquivos++; saidaBytes += it.bytes;
      if (!EXTENSOES_TEXTO.includes(path.extname(it.rel).toLowerCase())) motivos.push(`tipo não permitido em saida/ (só texto: ${EXTENSOES_TEXTO.join(' ')}): ${n(it.rel)}`); // shortcut: saída só de texto nesta onda; código e app entram com as ondas P3 e P4
      else if (sig === 'binario') motivos.push(`arquivo de saida/ não é texto: ${n(it.rel)}`);
      if (it.bytes > TETOS_ENTREGA.saidaArquivo) motivos.push(`arquivo de saida/ acima do teto: ${n(it.rel)}`);
    }
  }
  if (saidaBytes > TETOS_ENTREGA.saidaTotal) motivos.push('saida/ acima do teto total');
  const tem = (nome) => itens.some((i) => i.rel === nome && i.tipo === 'arquivo'), ok = (nome) => tem(nome) && !motivos.some((m) => m.includes(nome));
  const arquivos = NOMES.daSessao.filter(tem).map((nome) => { const t = lerTexto(fs, path.join(dir, nome), TETOS_ENTREGA.md); return { nome, bytes: t?.bytes ?? 0, sha256: t ? sha(t.texto) : null }; });
  const descartou = tem('DESCARTADO.md') && !tem('PROPOSTA.md');
  const faltam = (descartou ? [] : ['ABSORCAO.md', 'ESPEC.md', 'PROPOSTA.md']).filter((x) => !tem(x));
  let absorcao = null;
  if (ok('ABSORCAO.md')) { absorcao = tabelaAbsorcao(lerTexto(fs, path.join(dir, 'ABSORCAO.md'), TETOS_ENTREGA.md)?.texto ?? ''); if (!absorcao.ok) motivos.push(`ABSORCAO.md sem a tabela esperada: ${absorcao.erro}`); }
  const candidatos = ok('MEMORIA.md') ? candidatosMemoria(lerTexto(fs, path.join(dir, 'MEMORIA.md'), TETOS_ENTREGA.md)?.texto ?? '') : [];
  // Portão de cópia: só quando há saída construída E material do alvo para comparar. Sem verificador ligado, fecha negado.
  const refs = [...referencias, ...(itens.some((i) => i.rel.startsWith('evidencias/') && i.tipo === 'arquivo') ? ['evidencias'] : [])].filter((r) => fs.existsSync(path.join(dir, r)));
  let copiaEstado = saidaArquivos && refs.length ? 'nao_rodou' : 'nao_se_aplica';
  if (copiaEstado === 'nao_rodou' && rodarCopia && !motivos.length && !faltam.length) {
    if (!copia) motivos.push('portão de cópia não está ligado: saída construída com alvo de referência não passa sem ele');
    else { const r = await copia({ saida: path.join(dir, 'saida'), referencias: refs.map((x) => path.join(dir, x)) }); copiaEstado = r?.ok ? 'limpo' : 'reprovou'; if (!r?.ok) motivos.push(`portão de cópia reprovou: ${limpa(nomeLimpo(String(r?.resumo ?? 'sem saída').replace(/\s+/g, ' ')))}`); }
  }
  if (!tem('VERIFICACAO.md')) avisos.push('verificação: sem prova (não há VERIFICACAO.md)');
  return { estado: motivos.length ? 'recusada' : faltam.length ? 'esperando' : 'entregue', motivos, faltam, avisos, desfecho: descartou ? 'descartado_pela_sessao' : 'proposta',
    resumo: { arquivos, absorcao: absorcao?.ok ? { linhas: absorcao.linhas, por_veredito: absorcao.por_veredito } : null, saida: { arquivos: saidaArquivos, bytes: saidaBytes }, verificacao: tem('VERIFICACAO.md') ? 'presente' : 'sem prova', copia: copiaEstado, candidatos_memoria: candidatos.length } };
}

// O verificador da casa por trás da interface: `cleanroom_check.py <saida> --reference <pasta>`. Argumentos em lista, sem shell.
// É o único processo filho do Predador, e só nasce na conferência de entrega com saída construída.
export const copiaPorCleanroom = ({ casa = os.homedir(), env = process.env, script = null, rodar = roda } = {}) => async ({ saida, referencias }) => {
  const alvo = script ?? cleanroomCheck({ casa, env }).caminho; // resolvido NA HORA do uso: skill migrada depois da subida vale
  for (const ref of referencias) {
    const r = await rodar('python3', ['-I', alvo, saida, '--reference', ref], { timeout: 60000 });
    if (!r.ok) return { ok: false, resumo: (r.saida || r.erro || 'o verificador não rodou').slice(-400) };
  }
  return { ok: true, resumo: 'limpo' };
};
