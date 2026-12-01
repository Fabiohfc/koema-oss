// Onda 18b · "Confiar nas pastas": antes de abrir o Claude Code num terminal do app, marca a pasta como confiável no ~/.claude.json
// (só projects[<pasta>].hasTrustDialogAccepted = true). Escrita atômica (arquivo temporário na mesma pasta + rename). Nada mais muda.
// Onda 18d (P1-2), o dono QUER a confiança automática, mas quem decide é o servidor, nunca o corpo do pedido:
//   · a preferência é lida pelo próprio servidor (arquivo de preferências do app, `criarPrefConfiar`), não vem do front;
//   · só vale para pasta dentro de uma raiz liberada do Terminal (`raizes`, a lista do PRÓPRIO servidor; onda 18e: antes era um conjunto
//     que o mesmo pedido alimentava, e a checagem não protegia nada), dentro da casa;
//   · recusa a casa inteira, a raiz e as pastas sensíveis (SENSIVEIS) e o que estiver dentro delas;
//   · backup com carimbo de data (.bak-AAAAMMDD-HHMMSS-mmm), guardando os 5 últimos; o anterior nunca é sobrescrito.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, recusa, tenta, roda, exigeConfirmacao } from './comum.mjs';

export const SENSIVEIS = ['.ssh', '.config', '.claude', '.gnupg', '.aws', '.kube', '.koema', '.local', '.docker', '.npmrc', '.netrc',
  '.mozilla', '.password-store', '.pki', '.var', '.cache', '.thunderbird', 'Downloads', '.cargo', '.azure', '.m2', '.gradle']; // onda 18f (P1-2); 18g: cargo, azure, m2, gradle
// Onda 18f (P1-2) · a confiança automática só vale dentro de RAÍZES DE PROJETO explícitas (antes: as raízes do Terminal, que por padrão
// eram a casa inteira). Padrão: ~/work e ~/Documents/Antigravity; o dono troca em Configurações. Fora delas o Claude Code pergunta como antes.
export const raizesProjetoPadrao = (home = HOME) => [path.join(home, 'work'), path.join(home, 'Documents', 'Antigravity')];
const dentroDeSensivel = (casa, p) => SENSIVEIS.includes(path.relative(casa, p).split(path.sep)[0]);
export const BACKUPS_GUARDADOS = 5;

/** Preferência "Confiar automaticamente nas pastas", guardada pelo servidor. Sem arquivo = ligada (padrão pedido pelo dono). */
export function criarPrefConfiar({ arquivo, home = HOME, padrao = raizesProjetoPadrao(home) }) {
  const le = () => tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), {}) || {};
  const grava = (mais) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    const tmp = `${arquivo}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...le(), ...mais }), { mode: 0o600 });
    fs.renameSync(tmp, arquivo);
  };
  const raizes = () => { const r = le().raizesProjeto; return Array.isArray(r) && r.every((x) => typeof x === 'string') ? r : padrao; };
  const casa = () => tenta(() => fs.realpathSync(home), path.resolve(home));
  return {
    ligada: () => le().confiarPastasAutomaticamente !== false,
    raizes,
    ler: () => ({ ligada: le().confiarPastasAutomaticamente !== false, raizes: raizes().map((r) => ({ caminho: r, curto: r.startsWith(casa() + path.sep) ? path.relative(casa(), r) : r, existe: tenta(() => fs.statSync(r).isDirectory(), false) })), padrao: !Array.isArray(le().raizesProjeto) }),
    gravar(corpo = {}) {
      if (corpo.raizes !== undefined) {
        if (!Array.isArray(corpo.raizes) || corpo.raizes.length > 20) recusa(400, '"raizes" é uma lista de até 20 pastas');
        const c = casa(), limpas = [];
        for (const r of corpo.raizes) {
          if (typeof r !== 'string' || !r || r.includes('\0')) recusa(400, 'cada raiz é o caminho de uma pasta');
          const abs = path.resolve(c, r.replace(/^~(?=$|\/)/, c));
          if (abs === c || !abs.startsWith(c + path.sep)) recusa(400, `"${r}": a raiz de projeto tem de ser uma pasta dentro da sua casa, nunca a casa inteira`);
          if (dentroDeSensivel(c, abs)) recusa(400, `"${r}": pasta sensível não pode ser raiz de projeto`);
          if (!limpas.includes(abs)) limpas.push(abs);
        }
        exigeConfirmacao(corpo, `Raízes de projeto onde a Koema confia sozinha ao abrir o Claude Code: ${limpas.length ? limpas.map((x) => path.relative(c, x)).join(', ') : 'nenhuma'}. Fora delas o Claude Code pergunta antes.`);
        grava({ raizesProjeto: limpas });
        return { feito: `raízes de projeto: ${limpas.length ? limpas.map((x) => path.relative(c, x)).join(', ') : 'nenhuma (a confiança automática não vale em pasta nenhuma)'}`, raizes: limpas };
      }
      if (typeof corpo.ligada !== 'boolean') recusa(400, '"ligada" tem de ser verdadeiro ou falso');
      // onda 18g (P2-4): LIGAR passa a valer sem perguntar ao Claude Code nas raízes de projeto: pede confirmação na tela. Desligar é livre.
      if (corpo.ligada) exigeConfirmacao(corpo, `Ligar "Confiar automaticamente nas pastas": ao abrir o Claude Code pelo app numa pasta dentro das raízes de projeto (${raizes().map((x) => path.relative(casa(), x) || x).join(', ') || 'nenhuma'}), a Koema marca a pasta como confiável sem perguntar.`);
      grava({ confiarPastasAutomaticamente: corpo.ligada });
      return { feito: `preferência "Confiar automaticamente nas pastas" ${corpo.ligada ? 'ligada' : 'desligada'}`, ligada: corpo.ligada };
    },
  };
}

const carimbo = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/\.(\d{3})Z$/, '-$1');

export function criarConfiarPasta({ home = HOME, arquivo = path.join(home, '.claude.json'), preferencia = () => false, raizes = () => [] } = {}) {
  return function confiar({ pasta } = {}) {
    if (preferencia() !== true) recusa(409, 'a preferência "Confiar automaticamente nas pastas" está desligada: nada mudou');
    if (typeof pasta !== 'string' || !pasta || pasta.includes('\0') || !path.isAbsolute(pasta)) recusa(400, 'a pasta tem de vir com caminho absoluto');
    const real = tenta(() => fs.realpathSync(pasta), null);
    if (!real || !tenta(() => fs.statSync(real).isDirectory(), false)) recusa(404, 'essa pasta não existe');
    const casa = tenta(() => fs.realpathSync(home), path.resolve(home));
    if (real === path.parse(real).root) recusa(403, 'a raiz do sistema nunca é marcada como confiável');
    if (real === casa) recusa(403, 'a casa inteira nunca é marcada como confiável: abra uma pasta de projeto');
    if (!real.startsWith(casa + path.sep)) recusa(403, 'só pasta dentro da sua casa pode ser marcada como confiável');
    const primeira = path.relative(casa, real).split(path.sep)[0];
    if (SENSIVEIS.includes(primeira)) recusa(403, `pasta sensível (~/${primeira}) nunca é marcada como confiável`);
    const liberadas = [...(raizes() || [])].map((r) => tenta(() => fs.realpathSync(r), null)).filter((r) => r && r !== casa && !dentroDeSensivel(casa, r));
    if (!liberadas.some((r) => real === r || real.startsWith(r + path.sep))) recusa(403, 'fora das raízes de projeto (Configurações): a pasta não é marcada como confiável sozinha; o Claude Code pergunta');

    const bruto = tenta(() => fs.readFileSync(arquivo, 'utf8'), null);
    const dado = bruto == null ? {} : tenta(() => JSON.parse(bruto), undefined);
    if (dado === undefined || typeof dado !== 'object' || Array.isArray(dado) || dado === null) recusa(409, 'o ~/.claude.json não é um JSON válido: nada foi gravado');
    if (dado.projects != null && (typeof dado.projects !== 'object' || Array.isArray(dado.projects))) recusa(409, 'o ~/.claude.json tem "projects" num formato inesperado: nada foi gravado');
    const projetos = dado.projects ?? {}, atual = projetos[real];
    if (atual != null && (typeof atual !== 'object' || Array.isArray(atual))) recusa(409, 'a entrada desta pasta no ~/.claude.json tem formato inesperado: nada foi gravado');
    if (atual?.hasTrustDialogAccepted === true) return { feito: 'terminal: a pasta já era confiável', pasta: real, mudou: false };

    const novo = { ...dado, projects: { ...projetos, [real]: { ...(atual ?? {}), hasTrustDialogAccepted: true } } };
    const modo = tenta(() => fs.statSync(arquivo).mode & 0o777, 0o600);
    let backup = null;
    if (bruto != null) {
      const base = `${arquivo}.bak-${carimbo()}`;
      for (let i = 0; !backup; i++) { const nome = i ? `${base}-${i}` : base; if (!fs.existsSync(nome)) backup = nome; }
      fs.copyFileSync(arquivo, backup, fs.constants.COPYFILE_EXCL);
      const dir = path.dirname(arquivo), prefixo = `${path.basename(arquivo)}.bak-`;
      const velhos = fs.readdirSync(dir).filter((n) => n.startsWith(prefixo)).sort(); // o carimbo ordena por data
      for (const n of velhos.slice(0, Math.max(0, velhos.length - BACKUPS_GUARDADOS))) tenta(() => fs.unlinkSync(path.join(dir, n)));
    }
    const tmp = `${arquivo}.koema-${process.pid}-${Date.now()}.tmp`;
    try {
      const fd = fs.openSync(tmp, 'wx', modo);
      try { fs.writeFileSync(fd, JSON.stringify(novo, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(tmp, arquivo);
    } catch (e) { tenta(() => fs.unlinkSync(tmp)); throw e; }
    return { feito: 'terminal: pasta marcada como confiável no ~/.claude.json', pasta: real, mudou: true, backup: backup ? path.basename(backup) : null };
  };
}

// O terminal (onda2/terminal.mjs, conferido por hash: não é editado) só chama `tmux new-session` DEPOIS da confirmação da pessoa e ANTES
// de o programa subir. Este embrulho do tmux é o gancho: vê a pasta (-c) e o programa (último argumento) e chama `aoAbrir` primeiro.
// Falha ao marcar não impede abrir (fica no registro); o tmux roda igual.
export const tmuxPadrao = async (args) => { const r = await roda('tmux', args, { timeout: 5000 }); return r.ok ? r.saida : null; };
export function tmuxQueConfia(aoAbrir, tmux = tmuxPadrao, nota = () => {}) {
  return async (args) => {
    if (args[0] === 'new-session') {
      const i = args.indexOf('-c'), pasta = i > 0 ? args[i + 1] : null, programa = path.basename(String(args.at(-1) ?? ''));
      if (pasta) { try { const r = aoAbrir(pasta, programa); if (r) nota({ feito: r, pasta }); } catch (e) { nota({ erro: `pasta não marcada como confiável: ${e.message}`, pasta }); } }
    }
    return tmux(args);
  };
}
