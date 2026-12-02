// D887 · fatia 2 · onde moram o hub de memórias, o quadro, a política de contatos e o índice: na casa da KOEMA (~/.koema), com o lugar antigo (~/.claude/...) só como compatibilidade.
// Ordem por item: variável de ambiente (caminho absoluto) → lugar novo em ~/.koema SE existir → lugar antigo SE existir → lugar novo (o padrão de quem nunca teve o antigo).
// Nada aqui apaga ou sobrescreve: `migrarParaKoema` só COPIA o que falta (o antigo fica intacto) e só roda quando chamado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const ITENS = {
  hub: { env: 'KOEMA_HUB', novo: ['.koema', 'memoria'], antigo: ['.claude', 'koema-memory'] },
  quadro: { env: 'KOEMA_QUADRO', novo: ['.koema', 'estado', 'quadro.json'], antigo: ['.claude', 'koema-memory', '_estado', 'quadro.json'] },
  politica: { env: 'KOEMA_POLITICA', novo: ['.koema', 'estado', 'whatsapp_politica_contatos.json'], antigo: ['.claude', 'koema-memory', 'whatsapp_politica_contatos.json'] },
  indice: { env: 'KOEMA_INDICE', novo: ['.koema', 'indice', 'KOEMA_INDEX.tsv'], antigo: ['.claude', 'koema-index', 'KOEMA_INDEX.tsv'] },
};

export function caminhosKoema({ casa = os.homedir(), env = process.env, existe = fs.existsSync, p = path } = {}) { // p: path.win32/posix da plataforma pedida (partida.decidir)
  const saida = { origem: {} };
  for (const [k, c] of Object.entries(ITENS)) {
    const forcado = env[c.env], novo = p.join(casa, ...c.novo), antigo = p.join(casa, ...c.antigo);
    if (typeof forcado === 'string' && p.isAbsolute(forcado)) { saida[k] = p.normalize(forcado); saida.origem[k] = 'ambiente'; }
    else if (existe(novo)) { saida[k] = novo; saida.origem[k] = 'koema'; }
    else if (existe(antigo)) { saida[k] = antigo; saida.origem[k] = 'legado'; }
    else { saida[k] = novo; saida.origem[k] = 'novo'; }
  }
  return saida;
}

// Copia do lugar antigo para o novo SÓ o que falta. Arquivo existente no novo nunca é tocado; o antigo nunca é apagado. `hub:true` copia a pasta inteira (sem .git: o versionamento continua no lugar antigo).
export function migrarParaKoema({ casa = os.homedir(), hub = false, _antesDePublicar = null } = {}) { // _antesDePublicar: só para o teste simular a corrida
  const relatorio = { copiados: [], ja_existia: [], sem_origem: [] };
  for (const k of hub ? ['quadro', 'politica', 'indice', 'hub'] : ['quadro', 'politica', 'indice']) {
    const c = ITENS[k], novo = path.join(casa, ...c.novo), antigo = path.join(casa, ...c.antigo);
    if (!fs.existsSync(antigo)) { relatorio.sem_origem.push(k); continue; }
    if (fs.existsSync(novo)) { relatorio.ja_existia.push(k); continue; }
    fs.mkdirSync(path.dirname(novo), { recursive: true, mode: 0o700 });
    // Nunca se escreve direto no destino: copia para um temporário PRIVADO (0700/0600 desde a criação) ao lado e só então publica (rename de pasta / link de arquivo: não sobrescrevem). Falha no meio = temporário removido, destino não existe, o resolvedor segue no antigo.
    const tmp = `${novo}.migrando-${process.pid}-${crypto.randomBytes(6).toString('hex')}`; // nome único: órfão de processo morto nunca colide nem é apagado por outra chamada
    let perdeu = false;
    try {
      if (k === 'hub') {
        fs.mkdirSync(tmp, { mode: 0o700 }); fs.chmodSync(tmp, 0o700); fs.cpSync(antigo, tmp, { recursive: true, force: false, errorOnExist: false, filter: (o) => path.basename(o) !== '.git' }); fs.chmodSync(tmp, 0o700);
        _antesDePublicar?.(k, novo);
        if (WIN) perdeu = !publicaSemReserva(tmp, novo); // Windows: rename de pasta nunca substitui pasta existente; a própria troca é a reserva
        else {
          try { fs.mkdirSync(novo, { mode: 0o700 }); } catch (e) { if (e.code === 'EEXIST') perdeu = true; else throw e; } // reserva atômica do nome: quem criou antes vence, nada é substituído
          if (!perdeu) { try { fs.renameSync(tmp, novo); } catch (e) { fs.rmSync(novo, { recursive: true, force: true }); throw e; } }
        }
      } else {
        fs.writeFileSync(tmp, fs.readFileSync(antigo), { mode: 0o600, flag: 'wx' }); _antesDePublicar?.(k, novo);
        try { fs.linkSync(tmp, novo); } catch (e) { if (e.code === 'EEXIST') perdeu = true; else throw e; }
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    if (perdeu) { relatorio.ja_existia.push(k); continue; }
    relatorio.copiados.push(k);
  }
  return relatorio;
}

// D887 · fatia 6 · skills da Koema: ~/.koema/skills/<nome>/ (lugar novo) com ~/.claude/skills/<nome>/ só como compatibilidade.
// Ordem: KOEMA_SKILLS (pasta ABSOLUTA, como raiz das skills) → lugar novo SE o arquivo existir → lugar antigo SE existir → lugar novo (padrão de quem nunca teve o antigo).
const NOME_SKILL = /^[a-z0-9][a-z0-9-]{0,60}$/, ARQ_SKILL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
export function caminhoSkill({ nome, arquivo = 'SKILL.md', casa = os.homedir(), env = process.env, existe = fs.existsSync } = {}) {
  if (!NOME_SKILL.test(nome ?? '') || !ARQ_SKILL.test(arquivo)) throw new Error('nome de skill ou de arquivo inválido');
  const forcada = env.KOEMA_SKILLS;
  if (typeof forcada === 'string' && path.isAbsolute(forcada)) return { caminho: path.join(path.normalize(forcada), nome, arquivo), origem: 'ambiente' };
  const novo = path.join(casa, '.koema', 'skills', nome, arquivo), antigo = path.join(casa, '.claude', 'skills', nome, arquivo);
  if (existe(novo)) return { caminho: novo, origem: 'koema' };
  if (existe(antigo)) return { caminho: antigo, origem: 'legado' };
  return { caminho: novo, origem: 'novo' };
}

// Copia UMA skill do lugar antigo para o novo (só copia: o antigo nunca é tocado; destino existente nunca é tocado). Pasta inteira sem .git e SEM link simbólico.
// Temporário privado (0700) ao lado + reserva atômica do nome (mkdir) + rename; falha remove o temporário.
// O verificador de cópia (cleanroom): UM resolvedor para o Predador e para a Forja.
export const cleanroomCheck = (opcoes = {}) => caminhoSkill({ nome: 'koema-cleanroom', arquivo: 'cleanroom_check.py', ...opcoes });

// Windows: o rename de pasta não substitui destino existente (nem pasta vazia: EPERM), então a reserva por mkdir + rename por cima,
// que é o caminho POSIX, não funciona lá. A troca direta já garante "quem criou antes vence": destino existente = perdeu, nada substituído.
const WIN = process.platform === 'win32';
export function publicaSemReserva(tmp, novo) {
  try { fs.renameSync(tmp, novo); return true; }
  catch (e) { try { fs.lstatSync(novo); } catch { throw e; } return false; } // o destino existe (de quem for): perdeu; senão, a falha é outra
}

export function migrarSkillParaKoema({ nome, casa = os.homedir(), _antesDePublicar = null, _depoisDeReservar = null } = {}) {
  if (!NOME_SKILL.test(nome ?? '')) throw new Error('nome de skill inválido');
  const antigo = path.join(casa, '.claude', 'skills', nome), novo = path.join(casa, '.koema', 'skills', nome);
  const st = (() => { try { return fs.lstatSync(antigo); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; } })(); // só "não existe" é sem_origem; permissão negada é falha
  if (!st || !st.isDirectory()) return { skill: nome, estado: 'sem_origem' }; // inexistente, arquivo ou link simbólico: não se copia
  if (fs.existsSync(novo)) return { skill: nome, estado: 'ja_existia' };
  fs.mkdirSync(path.dirname(novo), { recursive: true, mode: 0o700 });
  const tmp = `${novo}.migrando-${process.pid}-${crypto.randomBytes(6).toString('hex')}`; let perdeu = false;
  try {
    fs.mkdirSync(tmp, { mode: 0o700 }); fs.chmodSync(tmp, 0o700);
    fs.cpSync(antigo, tmp, { recursive: true, force: false, errorOnExist: false, filter: (o) => path.basename(o) !== '.git' && !fs.lstatSync(o).isSymbolicLink() });
    fs.chmodSync(tmp, 0o700); _antesDePublicar?.(nome, novo);
    if (WIN) { _depoisDeReservar?.(nome, novo); perdeu = !publicaSemReserva(tmp, novo); } // ver publicaSemReserva
    else try { fs.mkdirSync(novo, { mode: 0o700 }); } catch (e) { if (e.code === 'EEXIST') perdeu = true; else throw e; }
    if (!perdeu && !WIN) {
      const reserva = fs.lstatSync(novo), nossa = () => { try { const a = fs.lstatSync(novo); return a.isDirectory() && a.ino === reserva.ino && a.dev === reserva.dev; } catch { return false; } }; // identidade da reserva: o nome pode ter sido trocado por OUTRO diretório
      _depoisDeReservar?.(nome, novo);
      if (!nossa()) perdeu = true; // outro ocupou o nome: não se publica por cima nem se apaga o que não é nosso
      else { try { fs.renameSync(tmp, novo); } catch (e) { if (nossa()) { try { fs.rmdirSync(novo); } catch { /* não vazio: alguém instalou ali */ } } throw e; } }
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { skill: nome, estado: perdeu ? 'ja_existia' : 'copiada' };
}
