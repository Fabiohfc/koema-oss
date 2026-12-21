// Isolamento por tarefa (worktree) · linha "Isolamento por tarefa (worktree)" do tabelão.
// Cada tarefa que escreve arquivos roda numa CÓPIA isolada da raiz de escrita; ao fim o dono
// aplica ou descarta. A área viva NUNCA é tocada diretamente pela ferramenta de escrita quando
// o worktree está ativo para a sessão.
//
// Fluxo:
//   abrir(sessao, { nome }) → copia a raiz para <pasta>/<id>/copia; grava base.json e evento
//   escrever → o harness usa `raizDe(sessao)` como raiz efetiva; se worktree ativo, é a cópia
//   diff(id) → diferença por arquivo contra a raiz-fonte (antes × depois), com linhas
//   aplicar(id, { confirmacao }) → copia só os arquivos do pacote para a fonte; remove os deletados
//   descartar(id, { confirmacao }) → apaga a cópia e marca como descartada
//
// Segurança:
//   - Cópia criada pelo servidor, nunca pelo modelo
//   - Aplicar exige confirmação pelo texto exato do diff
//   - Segredos (nomes .env, token, key) são filtrados da cópia
//   - Fora da raiz-fonte nada é copiado nem aplicado
//
// shortcut: sem git worktree real (usa cópia de pasta como propostas.mjs); sem build/teste
// automático na cópia (o critério é "duas tarefas no mesmo repo rodam cada uma na sua cópia");
// trocar por git worktree quando a raiz for repositório git e houver ganho medido.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { limpa, sha, tenta, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, semLinkDoSistema } from '../onda2/comum.mjs';
import { eSegredo } from '../onda1/arquivos.mjs';
import { diffLinhas } from './diff.mjs';
import { proibido } from './ferramentas.mjs';

// 1.1.28: no perfil do dono os dados moram em ~/.koema (caminho de controle). Cópia ali fazia TODA escrita do laço ser recusada
// ("caminho proibido: caminho de controle") desde a primeira gravação (missão Shadow of War, turno 18). A cópia vai para fora.
export function pastaDasCopias(dados, home) {
  const dentro = path.join(dados, 'worktrees');
  return proibido(path.resolve(dentro), home) ? path.join(home, 'Koema-copias') : dentro;
}

export const TETOS = Object.freeze({ abertas: 5, arquivos: 500, arvore: 20000, texto: 256 * 1024 }); // D1036: 3 → 5 (cópias paradas de conversas antigas travavam tarefa nova; cada uma segue no teto de 500 arquivos)
export const ESTADOS = Object.freeze(['aberta', 'aplicada', 'descartada']);
const RE_ID = /^wt-\d{8}-[0-9a-f]{6}$/;
const FORA_NOME = [/^node_modules$/, /\.antes_/, /\.log$/, /^\.git$/, /\.bak-/, /^__pycache__$/, /^\.next$/, /^dist$/];
const fora = (rel) => { const s = rel.split('/'); return FORA_NOME.some((r) => r.test(s.at(-1))); };

// TIME-PORTATIL 1.1.4: `criarFonte` = área do portátil ainda não criada; a cópia parte vazia e a pasta real nasce no `aplicar` confirmado.
export function criarWorktree({ fonte, pasta, agora = Date.now, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, aoEstado = null, validarAplicacao = null, criarFonte = null, validarFonte = null } = {}) {
  if (!fonte || !pasta) throw new Error('criarWorktree: informe `fonte` e `pasta`');
  const dirDe = (id) => path.join(pasta, RE_ID.test(String(id)) ? id : recusa(400, 'worktree: id inválido'));
  const copiaDe = (id) => path.join(dirDe(id), 'copia');
  const grava = (arq, dado) => { fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 }); fs.writeFileSync(arq, typeof dado === 'string' ? dado : JSON.stringify(dado, null, 1), { mode: 0o600 }); };
  const le = (arq) => tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')), null);
  const evento = (id, e) => { fs.mkdirSync(dirDe(id), { recursive: true, mode: 0o700 }); fs.appendFileSync(path.join(dirDe(id), 'eventos.jsonl'), JSON.stringify({ em: agora(), ...e }) + '\n', { mode: 0o600 }); };
  const eventos = (id) => tenta(() => fs.readFileSync(path.join(dirDe(id), 'eventos.jsonl'), 'utf8'), '').split('\n').map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean);
  const baseDe = (id) => le(path.join(dirDe(id), 'base.json')) ?? recusa(404, 'worktree não encontrado');
  const estadoDe = (id) => { let e = 'aberta'; for (const x of eventos(id)) if (ESTADOS.includes(x.tipo)) e = x.tipo; return e; };

  // F4: a raiz conferida fica PRESA por identidade (dev:ino) E caminho real (sem link). Retrato, cópia e aplicação exigem os dois antes e
  // depois; a escrita vai pelo caminho REAL gravado, cada pasta que falta é criada uma a uma sob o pai conferido (sem link, sem mkdir
  // recursivo) e arquivo a sobrescrever não pode ter outro link físico. Janela residual entre a conferência e a syscall: limite R15.
  // F4 r7: a raiz autorizada é a da PARTIDA (caminho real quando o módulo nasceu, ou quando a área preguiçosa nasceu no gesto): um
  // ancestral trocado por link depois disso muda o caminho real e a pasta deixa de ser reconhecida, antes de qualquer leitura ou cópia.
  let realPartida = tenta(() => fs.realpathSync(fonte), null);
  const identidade = () => { const st = tenta(() => fs.statSync(fonte), null), real = tenta(() => fs.realpathSync(fonte), null);
    return st?.isDirectory() && real && (!realPartida || real === realPartida) ? { id: `${st.dev}:${st.ino}`, real } : null; };
  const paiIntacto = (v, rel) => { const dir = path.dirname(rel) === '.' ? v.real : path.join(v.real, path.dirname(rel));
    if (tenta(() => fs.realpathSync(dir), null) !== dir) recusa(409, 'uma pasta do caminho foi trocada durante a aplicação; resultado não confirmado'); };
  const mesma = (v) => { const a = identidade(); if (!v?.id || !a || a.id !== v.id || a.real !== v.real) recusa(409, 'a pasta de trabalho foi trocada desde a conferência; nada foi levado'); };
  const semLink = (p, dir) => { const st = tenta(() => fs.lstatSync(p), null); if (!st) return false;
    if (st.isSymbolicLink() || (dir ? !st.isDirectory() : !st.isFile())) recusa(409, 'destino com link ou tipo inesperado: nada foi levado');
    if (!dir && st.nlink > 1) recusa(409, 'destino com outro link físico: nada foi levado'); return true; };
  // F4 r9: cada pasta do caminho fica presa por dev:ino (a existente, antes de criar a filha; a criada, logo depois) e a cadeia inteira é
  // reconferida depois de cada criação; `cadeia` volta para reconferir também depois da escrita.
  const idDe = (p) => { const st = tenta(() => fs.lstatSync(p), null); return st?.isDirectory() && !st.isSymbolicLink() ? `${st.dev}:${st.ino}` : null; };
  const confereCadeia = (cadeia) => { for (const [p, id] of cadeia) if (idDe(p) !== id) recusa(409, 'uma pasta do caminho foi trocada durante a aplicação; resultado não confirmado'); };
  function destino(v, rel) {
    mesma(v); const partes = rel.split('/'), nomeArq = partes.pop(); let cur = v.real; const cadeia = [[v.real, v.id]]; // F4 r12: raiz = a identidade APROVADA
    for (const parte of partes) {
      cur = path.join(cur, parte);
      if (!semLink(cur, true)) { confereCadeia(cadeia); fs.mkdirSync(cur, { mode: 0o700 }); semLink(cur, true); }
      cadeia.push([cur, idDe(cur)]); confereCadeia(cadeia); mesma(v);
    }
    const dst = path.join(cur, nomeArq); semLink(dst, false); return { dst, cadeia };
  }
  // F4 r10: existência sem confundir erro com ausência (ENOENT = não existe; outro erro = não deu para conferir → 409).
  const existe = (p) => { try { fs.lstatSync(p); return true; } catch (e) { if (e?.code === 'ENOENT') return false; return recusa(409, 'não foi possível conferir um arquivo do caminho; nada foi levado'); } };
  // F4 r9/r10: leitura por descritor, sem link (lstat da ENTRADA antes de abrir: no Windows não há O_NOFOLLOW), só arquivo comum, mesmo
  // arquivo antes e depois de abrir (dev:ino), teto 64 MB. Pai sem link no caminho.
  function leSeguro(raiz, rel, motivo) {
    const p = path.join(raiz, rel), dir = path.dirname(p);
    if (tenta(() => fs.realpathSync(dir), null) !== semLinkDoSistema(dir)) recusa(409, motivo); // /var → /private/var do macOS não é link do usuário
    const st = tenta(() => fs.lstatSync(p), null);
    if (!st || st.isSymbolicLink() || !st.isFile()) recusa(409, motivo);
    const fd = tenta(() => fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)), null);
    if (fd === null) recusa(409, motivo);
    try {
      const f = fs.fstatSync(fd); if (!f.isFile() || f.dev !== st.dev || f.ino !== st.ino || f.nlink !== 1) recusa(409, motivo); // F4 r11: sem outro link físico
      const TETO = 64 * 1024 * 1024, buf = Buffer.alloc(Math.min(f.size, TETO) + 1); let lido = 0, n;
      while ((n = fs.readSync(fd, buf, lido, buf.length - lido, lido)) > 0) { lido += n; if (lido > TETO) recusa(409, motivo); if (lido === buf.length) break; }
      // F4 r11: depois de ler, a ENTRADA ainda é o mesmo arquivo (dev:ino, tamanho, mtime): editor que salvou por substituição no meio = 409
      const depois = tenta(() => fs.lstatSync(p), null);
      if (!depois || depois.dev !== st.dev || depois.ino !== st.ino || depois.size !== lido || depois.mtimeMs !== st.mtimeMs) recusa(409, motivo);
      const dados = buf.subarray(0, lido); dados.st = st; return dados; // F4 r12: quem chama usa ESTE arquivo como "visto" (não um lstat novo)
    } finally { fs.closeSync(fd); }
  }
  // F4 r11: a entrada continua sendo exatamente o arquivo conferido (para conferir imediatamente antes do rename/unlink)
  const mesmoArquivo = (p, st) => { const a = tenta(() => fs.lstatSync(p), null); return Boolean(a && !a.isSymbolicLink() && a.dev === st.dev && a.ino === st.ino && a.size === st.size && a.mtimeMs === st.mtimeMs); };
  const leCopia = (raiz, rel) => leSeguro(raiz, rel, `a cópia mudou depois do diff aprovado em ${rel}; nada mais foi levado`);
  // cadeia (sem criar nada) das pastas até o arquivo, presas por dev:ino, para reconferir depois de uma remoção
  function cadeiaAte(v, rel) {
    mesma(v); const partes = rel.split('/'); partes.pop(); let cur = v.real; const cadeia = [[v.real, v.id]];
    for (const parte of partes) { cur = path.join(cur, parte); if (!semLink(cur, true)) recusa(409, 'uma pasta do caminho sumiu; nada foi levado'); cadeia.push([cur, idDe(cur)]); }
    confereCadeia(cadeia); return cadeia;
  }
  const escreveTudo = (fd, buf) => { let feito = 0; while (feito < buf.length) feito += fs.writeSync(fd, buf, feito, buf.length - feito); };

  function retrato(raiz) {
    const r = { arquivos: {}, total: 0 };
    (function anda(dir, rel) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const c = rel ? `${rel}/${e.name}` : e.name;
        if (/[\u0000-\u001f\u007f]/.test(e.name)) continue;
        if (eSegredo(e.name)) continue;
        if (fora(c)) continue;
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) anda(path.join(dir, e.name), c);
        else if (e.isFile()) {
          if (++r.total > TETOS.arvore) recusa(413, `árvore com mais de ${TETOS.arvore} arquivos`);
          r.arquivos[c] = sha(fs.readFileSync(path.join(dir, e.name)));
        }
      }
    })(raiz, '');
    return r;
  }

  const ids = () => tenta(() => fs.readdirSync(pasta), []).filter((n) => RE_ID.test(n) && fs.existsSync(path.join(pasta, n, 'base.json'))).sort().reverse();

  function abrir({ sessao, nome } = {}) {
    if (typeof sessao !== 'string' || !sessao) recusa(400, 'worktree.abrir: falta `sessao`');
    if (typeof nome !== 'string' || !nome.trim() || nome.length > 120) recusa(400, 'worktree.abrir: `nome` de 1 a 120 caracteres');
    const abertas = ids().filter((id) => estadoDe(id) === 'aberta');
    if (abertas.length >= TETOS.abertas) recusa(409, `limite de ${TETOS.abertas} worktrees abertos atingido; aplique ou descarte um antes`);
    const ausente = !fs.existsSync(fonte) && criarFonte;
    if (!ausente && criarFonte && validarFonte) validarFonte(); // F4: área preguiçosa que apareceu sozinha: valida (tipo, link, guardas) SEM criar, antes do retrato
    if (!ausente && !tenta(() => fs.lstatSync(fonte).isDirectory(), false)) recusa(410, 'a raiz-fonte não existe mais');
    const id = `wt-${new Date(agora()).toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
    const copia = copiaDe(id);
    const idFonte = ausente ? null : identidade();
    if (!ausente && !idFonte) recusa(409, 'a pasta de trabalho não é a conferida na partida (ou não existe mais); nada foi copiado');
    const foto = ausente ? { arquivos: {}, total: 0 } : retrato(fonte);
    if (Object.keys(foto.arquivos).length > TETOS.arquivos) recusa(413, `raiz-fonte tem mais de ${TETOS.arquivos} arquivos (${Object.keys(foto.arquivos).length}); reduza antes`);
    // A área portátil recém-preparada pode não ter arquivos, mas a jaula exige uma cópia real.
    fs.mkdirSync(copia, { recursive: true, mode: 0o700 });
    for (const [rel, hash] of Object.entries(foto.arquivos)) {
      const src = path.join(fonte, rel), dst = path.join(copia, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true, mode: 0o700 });
      fs.copyFileSync(src, dst);
      if (sha(fs.readFileSync(dst)) !== hash) recusa(500, `falha ao copiar ${rel}: sha não bate`);
    }
    if (!ausente) { try { mesma(idFonte); } catch (e) { fs.rmSync(dirDe(id), { recursive: true, force: true }); throw e; } } // trocada durante o retrato/cópia: não abre
    const base = { id, sessao, nome: nome.trim(), criado_em: agora(), fonte, arquivos: foto.arquivos, total: foto.total, ...(ausente ? { fonte_ausente: true } : { fonte_id: idFonte.id, fonte_real: idFonte.real }) };
    grava(path.join(dirDe(id), 'base.json'), base);
    evento(id, { tipo: 'aberta', sessao, nome: base.nome, arquivos: foto.total });
    aoEstado?.(sessao, id, true);
    return { feito: `worktree ${id} aberto (${foto.total} arquivos copiados)`, id, sessao, nome: base.nome, copia, arquivos: foto.total };
  }

  function raizDe(sessao, { conferir = false } = {}) {
    if (typeof sessao !== 'string') return null;
    const candidatos = conferir && fs.existsSync(pasta) ? fs.readdirSync(pasta).filter(n=>RE_ID.test(n)) : ids();
    for (const id of candidatos) {
      if (conferir && !['base.json','eventos.jsonl'].every(nome=>tenta(()=>fs.realpathSync(path.join(dirDe(id),nome))===path.resolve(dirDe(id),nome),false))) recusa(409, 'não foi possível conferir o isolamento');
      const b = le(path.join(dirDe(id), 'base.json'));
      if (conferir && !b) recusa(409, 'não foi possível conferir o isolamento');
      if (b && b.sessao === sessao && estadoDe(id) === 'aberta') {
        const copia = copiaDe(id);
        if (conferir && (b.fonte !== fonte || b.id !== id || !tenta(() => fs.statSync(copia).isDirectory() && fs.realpathSync(copia) === path.resolve(copia), false))) recusa(409, 'não foi possível conferir o isolamento');
        return copia;
      }
    }
    return null;
  }

  function diff(id) {
    const b = baseDe(id), est = estadoDe(id);
    if (est !== 'aberta') recusa(409, `worktree ${id} está ${est}; diff só vale para worktree aberto`);
    const copia = copiaDe(id);
    if (!tenta(() => fs.statSync(copia).isDirectory(), false)) recusa(410, 'a cópia deste worktree não existe mais');
    const agoraR = retrato(copia);
    const nomes = [...new Set([...Object.keys(b.arquivos), ...Object.keys(agoraR.arquivos)])].sort();
    const arquivos = [];
    for (const c of nomes) {
      const a = b.arquivos[c], d = agoraR.arquivos[c];
      if (a === d) continue;
      arquivos.push({ caminho: c, tipo: a === undefined ? 'novo' : d === undefined ? 'removido' : 'alterado', antes: a ?? null, depois: d ?? null });
    }
    const comLinhas = arquivos.map((x) => {
      const leArq = (raiz) => tenta(() => fs.readFileSync(path.join(raiz, x.caminho)), null);
      const antes = x.antes ? leArq(fonte) : Buffer.alloc(0);
      const depois = x.depois ? leArq(copia) : Buffer.alloc(0);
      const binario = [antes, depois].some((bf) => bf && (bf.length > TETOS.texto || bf.includes(0)));
      const d = binario ? null : diffLinhas((antes || Buffer.alloc(0)).toString('utf8'), (depois || Buffer.alloc(0)).toString('utf8'));
      return { ...x, linhas: d ? [d.mais, d.menos] : [0, 0], binario, diff: d ? d.linhas : null };
    });
    return { id, estado: est, arquivos: comLinhas, total: comLinhas.length, copia, fonte: b.fonte };
  }

  function aplicar(id, { confirmacao } = {}) {
    const b = baseDe(id), est = estadoDe(id);
    if (est !== 'aberta') recusa(409, `worktree ${id} está ${est}; aplicar só vale para worktree aberto`);
    const privada = validarAplicacao?.(b.sessao, id);
    // F4 r7: isolamento de versão anterior (sem pasta conferida na base) não é descartado: a pasta é conferida AGORA, mostrada no cartão
    // junto com o diff e presa a partir daí; nada é adotado em silêncio e as edições da cópia ficam.
    const legado = !b.fonte_ausente && !(b.fonte_id && b.fonte_real) ? identidade() : null;
    if (!b.fonte_ausente && !(b.fonte_id && b.fonte_real) && !legado) recusa(409, 'a pasta de trabalho deste isolamento não pôde ser conferida; nada foi levado');
    if (!b.fonte_ausente && !legado) mesma({ id: b.fonte_id, real: b.fonte_real });
    const d = diff(id);
    if (!d.arquivos.length) recusa(409, 'nenhuma mudança para aplicar');
    for (const a of d.arquivos) {
      if (a.antes) {
        const atual = tenta(() => sha(fs.readFileSync(path.join(fonte, a.caminho))), null);
        if (atual !== a.antes) recusa(409, `a fonte mudou desde o corte em ${a.caminho}; descarte e abra outro worktree`);
      }
    }
    const resumo = [`Levar para a pasta de trabalho o que a tarefa "${b.nome}" mudou:`, `Detalhe técnico: ${id}`, ...d.arquivos.map((a) =>
      `  ${a.tipo === 'novo' ? '+' : a.tipo === 'removido' ? '-' : '~'} ${a.caminho}${!a.binario ? ` (+${a.linhas[0]} -${a.linhas[1]})` : ''}`)].join('\n');
    // F4 r13: isolamento aberto com a área ausente, mas a área já nasceu (outro isolamento): ela é conferida AGORA e entra no cartão;
    // se nascer entre o cartão e a confirmação, o texto muda e o gesto antigo não vale.
    const jaNasceu = b.fonte_ausente && existe(fonte) ? (validarFonte?.(), identidade() || recusa(409, 'a pasta de trabalho não pôde ser conferida; nada foi levado')) : null;
    exigeConfirmacao({ confirmacao }, resumo + (jaNasceu ? `\nA pasta de trabalho já existe: conferida em ${jaNasceu.real} (identidade ${jaNasceu.id})` : '') + (legado ? `\nIsolamento de versão anterior: destino conferido agora em ${legado.real} (identidade ${legado.id})` : '') + `\nSHA da alteração: ${sha(JSON.stringify(d.arquivos.map(({ caminho, tipo, antes, depois }) => ({ caminho, tipo, antes, depois }))))}`);
    validarAplicacao?.(b.sessao, id);
    if (jaNasceu) mesma(jaNasceu);
    else if (criarFonte && b.fonte_ausente) criarFonte(); // depois da confirmação: cria a área ou, se ela apareceu desde a abertura, REVALIDA pelas mesmas guardas de preparo (F4)
    if (criarFonte && validarFonte) validarFonte(); // pós-condição: a área tem de passar nas guardas antes de receber os arquivos
    if (b.fonte_ausente && !realPartida) realPartida = tenta(() => fs.realpathSync(fonte), null); // nasceu agora (R14): a partida passa a ser esta
    const idAplicar = jaNasceu || (b.fonte_ausente ? identidade() : legado) || { id: b.fonte_id, real: b.fonte_real }; // fixada aqui, antes da primeira escrita
    if (!idAplicar) recusa(410, 'a pasta de trabalho não pôde ser conferida');
    mesma(idAplicar);
    for (const a of d.arquivos) {
      mesma(idAplicar);
      // F4 r8: a pasta que recebe a escrita é presa por dev:ino ANTES e conferida DEPOIS; os bytes levados são os do diff aprovado.
      const idDir = (dir) => { const st = tenta(() => fs.lstatSync(dir), null); return st?.isDirectory() && !st.isSymbolicLink() ? `${st.dev}:${st.ino}` : null; };
      if (a.tipo === 'removido') {
        const dst = path.join(idAplicar.real, a.caminho), dir = path.dirname(dst);
        if (existe(path.join(copiaDe(id), a.caminho))) recusa(409, `a cópia mudou depois do diff aprovado em ${a.caminho} (o arquivo removido voltou); nada mais foi levado`);
        if (existe(dst)) {
          if (tenta(() => fs.realpathSync(dir), null) !== dir) recusa(409, 'destino com link no caminho: nada foi levado');
          const cadeia = cadeiaAte(idAplicar, a.caminho);
          // F4 r10: só apaga o que a pessoa viu no cartão (hash do diff); editado depois da conferência = 409, a edição fica
          const msg = `o arquivo ${a.caminho} da pasta mudou depois do diff aprovado; nada mais foi levado`;
          const lido = leSeguro(idAplicar.real, a.caminho, msg); if (sha(lido) !== a.antes) recusa(409, msg);
          const visto = lido.st; semLink(dst, false); if (!mesmoArquivo(dst, visto)) recusa(409, msg); fs.unlinkSync(dst);
          confereCadeia(cadeia); if (existe(dst)) recusa(409, 'a pasta do destino foi trocada durante a aplicação; resultado não confirmado');
        }
      } else {
        const dados = leCopia(copiaDe(id), a.caminho);
        if (sha(dados) !== a.depois) recusa(409, `a cópia mudou depois do diff aprovado em ${a.caminho}; nada mais foi levado`);
        const { dst, cadeia } = destino(idAplicar, a.caminho), dir = path.dirname(dst), antesDir = idDir(dir);
        if (!antesDir) recusa(409, 'a pasta do destino não pôde ser conferida; nada foi levado');
        // F4 r10: o destino tem de estar como no cartão: novo = ausente; alterado = mesmo hash de antes
        const mudou = `o arquivo ${a.caminho} da pasta mudou depois do diff aprovado; nada mais foi levado`;
        if (a.antes ? sha(leSeguro(idAplicar.real, a.caminho, mudou)) !== a.antes : existe(dst)) recusa(409, mudou);
        // grava num temporário exclusivo e só então substitui: o arquivo atual nunca é truncado antes da conferência
        const tmp = path.join(dir, `.koema-levar-${crypto.randomBytes(6).toString('hex')}`);
        const fd = fs.openSync(tmp, fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
        // limpeza do temporário só se a pasta ainda é a conferida (nunca apagar por um caminho reprovado)
        const idTmp = fs.fstatSync(fd);
        // F4 r11: o temporário é preso pela identidade do descritor; renomear e limpar só se a entrada ainda é ele, sob a cadeia conferida
        const tmpIntacto = () => { const t = tenta(() => fs.lstatSync(tmp), null); return Boolean(t && !t.isSymbolicLink() && t.dev === idTmp.dev && t.ino === idTmp.ino); };
        const limpa = () => { if (tenta(() => { confereCadeia(cadeia); return true; }, false) && tmpIntacto()) tenta(() => fs.unlinkSync(tmp)); };
        try { if (!idTmp.isFile()) recusa(409, 'temporário inesperado: nada foi levado'); escreveTudo(fd, dados); fs.fsyncSync(fd); } catch (e) { fs.closeSync(fd); limpa(); throw e; }
        // F4 r12: o descritor fica aberto até a decisão; antes do rename o temporário tem link único e exatamente os bytes aprovados
        const tmpConfere = () => { const f = fs.fstatSync(fd); if (f.nlink !== 1 || f.size !== dados.length) return false; const b = Buffer.alloc(dados.length); let l = 0, n; while (l < b.length && (n = fs.readSync(fd, b, l, b.length - l, l)) > 0) l += n; return l === dados.length && sha(b) === a.depois; };
        try {
          if (!tmpConfere()) recusa(409, 'temporário alterado antes de entrar na pasta: nada foi levado');
          confereCadeia(cadeia); semLink(dst, false);
          let visto = null;
          if (a.antes) { const lido = leSeguro(idAplicar.real, a.caminho, mudou); if (sha(lido) !== a.antes) recusa(409, mudou); visto = lido.st; } else if (existe(dst)) recusa(409, mudou);
          if (!tmpIntacto() || !tmpConfere() || (visto ? !mesmoArquivo(dst, visto) : existe(dst))) recusa(409, mudou);
          fs.renameSync(tmp, dst);
        } catch (e) { tenta(() => fs.closeSync(fd)); limpa(); throw e; }
        fs.closeSync(fd);
        confereCadeia(cadeia);
        if (idDir(dir) !== antesDir || tenta(() => sha(leSeguro(dir, path.basename(dst), 'x')), null) !== a.depois) recusa(409, 'a pasta do destino foi trocada durante a aplicação; resultado não confirmado');
      }
      mesma(idAplicar); paiIntacto(idAplicar, a.caminho);
    }
    evento(id, { tipo: 'aplicada', arquivos: d.arquivos.length });
    aoEstado?.(b.sessao, id, false);
    return { feito: `worktree ${id} aplicado (${d.arquivos.length} arquivos)`, id, arquivos: d.arquivos.length };
  }

  function descartar(id, { confirmacao } = {}) {
    const b = baseDe(id), est = estadoDe(id);
    if (est !== 'aberta') recusa(409, `worktree ${id} está ${est}; descartar só vale para worktree aberto`);
    const resumo = `Descartar o isolamento da tarefa "${b.nome}": a cópia é apagada e nada do que mudou nela vai para a pasta de trabalho.\nDetalhe técnico: ${id}`; // onda 18f: linguagem simples; o id fica no detalhe técnico
    exigeConfirmacao({ confirmacao }, resumo);
    const copia = copiaDe(id);
    if (fs.existsSync(copia)) fs.rmSync(copia, { recursive: true, force: true });
    evento(id, { tipo: 'descartada' });
    aoEstado?.(b.sessao, id, false);
    return { feito: `worktree ${id} descartado`, id };
  }

  function listar() {
    return ids().map((id) => {
      const b = le(path.join(dirDe(id), 'base.json'));
      if (!b) return null;
      return { id, sessao: b.sessao, nome: b.nome, estado: estadoDe(id), criado_em: b.criado_em, arquivos: b.total };
    }).filter(Boolean);
  }

  return { abrir, raizDe, diff, aplicar, descartar, listar, copiaDe, fonte };
}