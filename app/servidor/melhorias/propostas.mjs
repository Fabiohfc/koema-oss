// Auto-melhoria (D516) · degrau 2, parte de servidor: mudança no próprio app nasce numa CÓPIA isolada e chega ao dono como PACOTE.
//   abrir     → copia a árvore-fonte do app para <pasta>/<id>/copia (arquivos; sem node_modules, dist, pontos de volta, registros nem segredo)
//   registrar → confere os protegidos, calcula a diferença contra o corte, roda os testes pedidos NA CÓPIA e grava o pacote
//   decidir   → o dono aprova ou recusa o pacote (texto exato). Aprovar NÃO publica: só libera o TEXTO do comando que ele roda no terminal dele.
// Publicar não existe aqui: nenhuma função deste arquivo escreve na fonte nem na produção.
// O estado (corte, pacote, eventos) fica em <estado>/<id>/, fora da pasta onde a cópia vive: quem escreve na cópia não alcança o corte.
// Protegido nunca entra em pacote: um caminho de guarda tocado na cópia = "barrado: tocou em guarda", com o nome, e o pacote não é montado.
// shortcut: sem prévia em porta própria, sem build, sem paridade de tela, sem print e sem revisão por colega (itens 3 a 6 e a revisão da
// seção 3.2 da especificação); node_modules não é ligado na cópia (nada daqui precisa dele). Entram quando a prévia existir.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { limpa, sha, tenta, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao } from '../onda2/comum.mjs';
import { eSegredo } from '../onda1/arquivos.mjs';
import { diffLinhas } from '../harness/diff.mjs';
import { manifestoDe, conferirContraManifesto, shaDoConjunto, motivoProtegido } from './protegidos.mjs';

export const TETOS = Object.freeze({ abertas: 3, arquivos: 40, arvore: 20000, texto: 256 * 1024, testes: 5, teste_ms: 180_000 });
export const ESTADOS_PROPOSTA = Object.freeze(['aberta', 'barrado', 'proposto', 'aprovado', 'recusado']);
// O que não entra na cópia nem na conta: na raiz, build, prints e pontos de volta; em qualquer nível, dependências, git, cópias de antes e registros.
const FORA_RAIZ = /^(prints|dist.*|antes_.*)$/, FORA_NOME = [/^node_modules$/, /\.antes_/, /\.log$/, /^\.git$/, /\.bak-/, /^__pycache__$/];
const fora = (rel) => { const s = rel.split('/'); return FORA_RAIZ.test(s[0]) || FORA_NOME.some((r) => r.test(s.at(-1))); };
const RE_ID = /^m-\d{8}-[0-9a-f]{6}$/, RE_TESTE = /^teste\/[\w.-]+_teste\.mjs$/, DEPS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const aspas = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;

// Roda UM arquivo de teste da cópia, com prioridade baixa e ambiente por lista (nada da ponte chega ao teste). Devolve a contagem do TAP.
export const rodarNode = (copia, rel, { timeout = TETOS.teste_ms } = {}) => new Promise((ok) => {
  execFile('nice', ['-n', '19', process.execPath, '--test', rel], { cwd: copia, timeout, maxBuffer: 8 << 20, env: { PATH: process.env.PATH, LANG: process.env.LANG || 'C.UTF-8', HOME: process.env.HOME } }, (e, out, err) => {
    const n = (nome) => Number(new RegExp(`^# ${nome} (\\d+)`, 'm').exec(out || '')?.[1] ?? NaN);
    ok({ total: n('tests'), passou: n('pass'), falhou: n('fail'), terminou: !e || typeof e.code === 'number', saida: `${out || ''}${err ? `\n--- stderr ---\n${err}` : ''}` });
  });
});

export function criarPropostas({ fonte, pasta, estado, agora = Date.now, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao, rodarTeste = rodarNode, filas = () => [] } = {}) {
  if (!fonte || !pasta || !estado) throw new Error('criarPropostas: informe `fonte`, `pasta` e `estado`');
  const dirDe = (id) => path.join(estado, RE_ID.test(String(id)) ? id : recusa(400, 'proposta: id inválido')), copiaDe = (id) => path.join(pasta, id, 'copia');
  const grava = (arq, dado) => { fs.mkdirSync(path.dirname(arq), { recursive: true, mode: 0o700 }); fs.writeFileSync(arq, typeof dado === 'string' ? dado : JSON.stringify(dado, null, 1), { mode: 0o600 }); };
  const evento = (id, e) => { fs.mkdirSync(dirDe(id), { recursive: true, mode: 0o700 }); fs.appendFileSync(path.join(dirDe(id), 'eventos.jsonl'), JSON.stringify({ em: agora(), ...e }) + '\n', { mode: 0o600 }); };
  const eventos = (id) => tenta(() => fs.readFileSync(path.join(dirDe(id), 'eventos.jsonl'), 'utf8'), '').split('\n').map((l) => tenta(() => JSON.parse(l), null)).filter(Boolean);
  const base = (id) => tenta(() => JSON.parse(fs.readFileSync(path.join(dirDe(id), 'base.json'), 'utf8')), null) ?? recusa(404, 'proposta não encontrada');
  const pacoteDe = (id) => tenta(() => JSON.parse(fs.readFileSync(path.join(dirDe(id), 'pacote.json'), 'utf8')), null);
  const texto = (v, nome, min, max) => (typeof v === 'string' && v.trim().length >= min && v.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v) && limpa(v) === v ? v.trim()
    : recusa(400, `proposta.${nome}: texto de ${min} a ${max} caracteres, sem chave nem token`));

  // Retrato de uma árvore: { arquivos: { rel → sha256 }, links: [rel], segredos: [rel], estranhos: [rel] }. Link nunca é seguido.
  function retrato(raiz) {
    const r = { arquivos: {}, links: [], segredos: [], estranhos: [] }; let n = 0;
    (function anda(dir, rel) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const c = rel ? `${rel}/${e.name}` : e.name;
        if (/[\u0000-\u001f\u007f]/.test(e.name)) { r.estranhos.push(JSON.stringify(c)); continue; }
        if (eSegredo(e.name)) { r.segredos.push(c); continue; }
        if (fora(c)) continue;
        if (e.isSymbolicLink()) r.links.push(c);
        else if (e.isDirectory()) anda(path.join(dir, e.name), c);
        else if (e.isFile()) { if (++n > TETOS.arvore) recusa(413, `árvore com mais de ${TETOS.arvore} arquivos`); r.arquivos[c] = sha(fs.readFileSync(path.join(dir, e.name))); }
        else r.estranhos.push(c);
      }
    })(raiz, '');
    return r;
  }
  function estadoDe(id) {
    let e = 'aberta';
    for (const x of eventos(id)) if (ESTADOS_PROPOSTA.includes(x.tipo)) e = x.tipo;
    return e;
  }
  const ids = () => tenta(() => fs.readdirSync(estado), []).filter((n) => RE_ID.test(n) && fs.existsSync(path.join(estado, n, 'base.json'))).sort().reverse();
  const resumoDe = (id) => { const b = base(id), p = pacoteDe(id), ev = eventos(id), est = estadoDe(id), ult = ev.findLast((x) => x.tipo === est);
    return { id, titulo: b.titulo, por_que: b.por_que, criado_em: b.criado_em, estado: est, estado_em: ult?.em ?? b.criado_em, motivo: ult?.motivo ?? null, tocados: est === 'barrado' ? ult?.tocados ?? [] : [],
      copia: copiaDe(id), pacote: p && est !== 'aberta' && est !== 'barrado' ? { sha: p.sha, arquivos: p.arquivos.length, mais: p.arquivos.reduce((s, a) => s + a.linhas[0], 0), menos: p.arquivos.reduce((s, a) => s + a.linhas[1], 0), testes: p.testes.map(({ comando, passou, total, ok }) => ({ comando, passou, total, ok })), sem_teste: p.sem_teste } : null }; };

  // O que mudou na cópia em relação ao corte, com as barreiras do pacote. Devolve { barrado: [{ caminho, motivo }] } ou { arquivos: [...] }.
  function diferenca(id) {
    const b = base(id), copia = copiaDe(id);
    if (!tenta(() => fs.statSync(copia).isDirectory(), false)) recusa(410, 'a cópia desta proposta não existe mais');
    const conf = conferirContraManifesto(copia, b.protegidos), agoraR = retrato(copia);
    const barrado = [...conf.tocados, ...agoraR.links.map((c) => ({ caminho: c, motivo: 'ligação simbólica na cópia' })), ...agoraR.segredos.map((c) => ({ caminho: c, motivo: 'arquivo com nome de segredo' })), ...agoraR.estranhos.map((c) => ({ caminho: c, motivo: 'nome ou tipo de arquivo que não entra em pacote' }))];
    const nomes = [...new Set([...Object.keys(b.arquivos), ...Object.keys(agoraR.arquivos)])].sort(), arquivos = [];
    for (const c of nomes) {
      const a = b.arquivos[c], d = agoraR.arquivos[c];
      if (a === d) continue;
      if (motivoProtegido(c)) { if (!barrado.some((x) => x.caminho === c)) barrado.push({ caminho: c, motivo: 'caminho de guarda' }); continue; } // cinto e suspensório: a conferência acima já pega
      arquivos.push({ caminho: c, tipo: a === undefined ? 'novo' : d === undefined ? 'removido' : 'alterado', antes: a ?? null, depois: d ?? null });
    }
    // dependência nova é decisão própria: não entra por pacote
    if (arquivos.some((x) => x.caminho === 'package.json')) {
      const le = (arq) => tenta(() => JSON.parse(fs.readFileSync(arq, 'utf8')), null), antes = le(path.join(fonte, 'package.json')), depois = le(path.join(copia, 'package.json'));
      const novas = depois ? DEPS.flatMap((k) => Object.keys(depois[k] || {}).filter((n) => !Object.hasOwn(antes?.[k] || {}, n))) : ['(package.json ilegível)'];
      if (novas.length) barrado.push({ caminho: 'package.json', motivo: `dependência nova (${novas.join(', ').slice(0, 200)})` });
    }
    return { barrado, arquivos, conferidos: conf.conferidos, sha_conjunto: conf.sha_conjunto, copia, base: b };
  }
  // A diferença por linha de cada arquivo, lendo o "antes" da fonte (que tem de ser ainda a do corte).
  function comLinhas(arquivos, copia) {
    return arquivos.map((x) => {
      const le = (raiz) => fs.readFileSync(path.join(raiz, x.caminho));
      const antes = x.antes ? le(fonte) : Buffer.alloc(0), depois = x.depois ? le(copia) : Buffer.alloc(0);
      if (x.antes && sha(antes) !== x.antes) recusa(409, `a fonte mudou depois do corte (${x.caminho}): abra outra proposta a partir da fonte de hoje`);
      const binario = [antes, depois].some((bf) => bf.length > TETOS.texto || bf.includes(0));
      const d = binario ? null : diffLinhas(antes.toString('utf8'), depois.toString('utf8'));
      return { ...x, linhas: d ? [d.mais, d.menos] : [0, 0], binario, diff: d ? d.linhas : null };
    });
  }
  // O texto do comando que o DONO roda: confere que a cópia ainda é a do pacote, guarda o que existe hoje e copia só os arquivos do pacote.
  function comando(id, p) {
    const d = dirDe(id), copia = copiaDe(id), volta = `antes_${id}`, novos = p.arquivos.filter((a) => a.tipo === 'novo').map((a) => a.caminho), removidos = p.arquivos.filter((a) => a.tipo === 'removido').map((a) => a.caminho);
    const rm = (l) => (l.length ? `rm -- ${l.map(aspas).join(' ')}` : null);
    return {
      aplicar: [`# Pacote ${id}: aplica ${p.arquivos.length} arquivo(s) da cópia na fonte do app. Rode no SEU terminal: o app não roda isto.`, 'set -euo pipefail',
        `cd ${aspas(copia)} && sha256sum --quiet -c ${aspas(path.join(d, 'depois.sha256'))}`,
        `cd ${aspas(fonte)} && mkdir ${aspas(volta)} && rsync -a --files-from=${aspas(path.join(d, 'existentes.txt'))} ./ ${aspas(volta + '/')}`,
        `rsync -a --files-from=${aspas(path.join(d, 'aplicar.txt'))} ${aspas(copia + '/')} ./`, rm(removidos),
        '# depois disto, os testes, o build e a publicação (script de troca/) são passos seus'].filter(Boolean).join('\n'),
      voltar: [`# Desfaz o pacote ${id} na fonte do app, a partir da pasta ${volta}/ que o comando de aplicar criou.`, 'set -euo pipefail', `cd ${aspas(fonte)} && rsync -a ${aspas(volta + '/')} ./`, rm(novos)].filter(Boolean).join('\n'),
    };
  }
  // A cópia ainda é a do pacote? (os mesmos arquivos, com os mesmos sha, e nenhuma guarda tocada)
  function aindaVale(id, p) {
    const d = diferenca(id);
    return d.barrado.length === 0 && JSON.stringify(d.arquivos.map((a) => [a.caminho, a.depois])) === JSON.stringify(p.arquivos.map((a) => [a.caminho, a.depois]));
  }

  return {
    fonte, pasta, estado,
    listar() { const propostas = ids().map(resumoDe); return { propostas, tetos: TETOS, abertas: propostas.filter((p) => ['aberta', 'barrado', 'proposto'].includes(p.estado)).length, fonte, publicar: 'não existe no app: o pacote aprovado só entrega o texto do comando' }; },
    ver({ id } = {}) {
      const r = resumoDe(id), p = pacoteDe(id), tem = p && r.pacote;
      return { ...r, eventos: eventos(id), pacote: tem ? p : null, diferenca: tem ? tenta(() => fs.readFileSync(path.join(dirDe(id), 'diferenca.txt'), 'utf8'), null) : null,
        // o texto do comando só existe para pacote aprovado e enquanto a cópia for a que foi aprovada
        comando: tem && r.estado === 'aprovado' ? (aindaVale(id, p) ? comando(id, p) : { invalido: 'a cópia mudou depois da aprovação: registre o pacote de novo' }) : null };
    },
    abrir(c = {}) {
      const titulo = texto(c.titulo, 'titulo', 3, 120), porque = texto(c.por_que, 'por_que', 3, 600);
      if (!fs.existsSync(path.join(fonte, 'servidor', 'koema-ui.mjs'))) recusa(503, 'a árvore-fonte do app não está onde a ponte espera: nada é copiado');
      const dentro = (a, b) => a === b || a.startsWith(b + path.sep);
      if (dentro(path.resolve(pasta), path.resolve(fonte))) recusa(409, 'a pasta das propostas fica dentro da fonte do app: a cópia copiaria a si mesma');
      if (this.listar().abertas >= TETOS.abertas) recusa(409, `já há ${TETOS.abertas} propostas abertas: decida ou recuse uma antes de abrir outra`);
      const resumo = `Abrir uma cópia isolada do app para a proposta "${titulo}".\nPor quê: ${porque}\nA cópia é só de arquivos (sem node_modules, sem build, sem pontos de volta, sem arquivo de segredo) e fica em ${pasta}.\nNada muda na fonte nem na produção.`;
      exigeConfirmacao(c, resumo);
      const id = `m-${new Date(agora()).toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex')}`, copia = copiaDe(id);
      fs.mkdirSync(path.dirname(copia), { recursive: true, mode: 0o700 });
      // reflink quando o disco permite (a cópia não ocupa espaço até mudar); link simbólico não é copiado
      fs.cpSync(fonte, copia, { recursive: true, mode: fs.constants.COPYFILE_FICLONE, filter: (de) => de === fonte || (!fora(path.relative(fonte, de).split(path.sep).join('/')) && !eSegredo(path.basename(de)) && !fs.lstatSync(de).isSymbolicLink()) });
      const r = retrato(copia), protegidos = manifestoDe(copia);
      grava(path.join(dirDe(id), 'base.json'), { formato: 1, id, titulo, por_que: porque, criado_em: agora(), fonte, arquivos: r.arquivos, protegidos, sha_conjunto: shaDoConjunto(protegidos) });
      evento(id, { tipo: 'aberta' });
      return { feito: `melhorias: cópia isolada aberta para "${titulo}" (${Object.keys(r.arquivos).length} arquivos)`, id, copia, arquivos: Object.keys(r.arquivos).length, protegidos: Object.keys(protegidos).length };
    },
    async registrar(c = {}) {
      const id = c.id, est = estadoDe(id), b = base(id);
      if (est === 'recusado') recusa(409, 'proposta recusada não reabre: abra outra');
      const oQue = Array.isArray(c.o_que_muda) && c.o_que_muda.length >= 1 && c.o_que_muda.length <= 10 ? c.o_que_muda.map((t) => texto(t, 'o_que_muda', 3, 300)) : recusa(400, 'proposta.o_que_muda: de 1 a 10 frases');
      const testes = Array.isArray(c.testes) ? c.testes : [], semTeste = testes.length ? null : texto(c.sem_teste, 'sem_teste (por que nenhum teste foi rodado)', 10, 400);
      if (testes.length > TETOS.testes || !testes.every((t) => typeof t === 'string' && RE_TESTE.test(t))) recusa(400, `proposta.testes: até ${TETOS.testes} arquivos no formato teste/<nome>_teste.mjs`);
      const d = diferenca(id);
      if (d.barrado.length) { evento(id, { tipo: 'barrado', tocados: d.barrado }); recusa(409, `barrado: tocou em guarda (${d.barrado.map((x) => `${x.caminho}: ${x.motivo}`).join('; ').slice(0, 400)})`, { estado: 'barrado', tocados: d.barrado }); }
      if (!d.arquivos.length) recusa(409, 'nada mudou na cópia: não há o que registrar');
      if (d.arquivos.length > TETOS.arquivos) recusa(409, `${d.arquivos.length} arquivos mudados: o teto por pacote é ${TETOS.arquivos}`);
      for (const t of testes) if (!d.copia || !tenta(() => fs.lstatSync(path.join(d.copia, t)).isFile(), false)) recusa(400, `proposta.testes: ${t} não existe na cópia`);
      const f = testes.length ? filas() : [];
      if (f.length) recusa(423, `há teste de modelos em fila (${f.join(', ')}): rodar os testes da proposta mexeria na máquina no meio da medição`, { filas: f });
      // rodar teste = executar código que está na cópia: só com o texto exato confirmado
      // mesma classe do B2 (resumo não pode cortar o que será registrado sem avisar): d.arquivos é no máximo TETOS.arquivos
      // (40), então lista TODOS os nomes, sem cortar em 600 caracteres — o que não aparecesse aqui não seria coberto pelo sha do token.
      const resumo = [`Registrar o pacote da proposta ${id} "${b.titulo}": ${d.arquivos.length} arquivo(s) mudado(s) (${d.arquivos.map((a) => a.caminho).join(', ')}).`,
        testes.length ? `O app vai EXECUTAR estes arquivos de teste que estão na cópia, um por vez: ${testes.join(', ')}.` : `Nenhum teste será rodado. Motivo declarado: ${semTeste}`, 'Registrar não publica nada.'].join('\n');
      exigeConfirmacao(c, resumo);
      const arquivos = comLinhas(d.arquivos, d.copia), rodados = []; let registro = '';
      for (const t of testes) {
        const r = await rodarTeste(d.copia, t);
        const total = Number.isFinite(r.total) ? r.total : 0, passou = Number.isFinite(r.passou) ? r.passou : 0, falhou = Number.isFinite(r.falhou) ? r.falhou : 0;
        rodados.push({ comando: `node --test ${t}`, total, passou, falhou, ok: Boolean(r.terminou) && total > 0 && falhou === 0 && passou === total });
        registro += `===== node --test ${t} =====\n${limpa(String(r.saida ?? '')).slice(0, 200_000)}\n`;
      }
      // o teste pode ter escrito na cópia: o pacote vale para a cópia de DEPOIS dos testes, e ela tem de ser a mesma
      if (testes.length) { const de = diferenca(id); if (de.barrado.length || JSON.stringify(de.arquivos) !== JSON.stringify(d.arquivos)) { evento(id, { tipo: 'barrado', tocados: de.barrado.length ? de.barrado : [{ caminho: '(cópia)', motivo: 'os testes mudaram a cópia' }] }); recusa(409, 'barrado: os testes mudaram a cópia', { estado: 'barrado' }); } }
      const dir = dirDe(id), semDiff = arquivos.map(({ diff, ...a }) => a), lista = (tipos) => arquivos.filter((a) => tipos.includes(a.tipo)).map((a) => a.caminho).join('\n') + '\n';
      const corpo = { formato: 1, id, titulo: b.titulo, por_que: b.por_que, o_que_muda: oQue, criado_em: agora(), base: { fonte, sha_conjunto: b.sha_conjunto }, arquivos: semDiff, diff: 'diferenca.txt',
        protegidos_tocados: 0, protegidos_conferidos: d.conferidos, testes: rodados, sem_teste: semTeste, registro_dos_testes: testes.length ? 'testes.log' : null,
        desfazer: `antes de aplicar, o comando guarda os arquivos de hoje em antes_${id}/ dentro da fonte; o comando de voltar os devolve e tira os arquivos novos` };
      const pacote = { ...corpo, sha: sha(JSON.stringify(corpo)) };
      grava(path.join(dir, 'diferenca.txt'), arquivos.map((a) => `=== ${a.caminho} (${a.tipo}, +${a.linhas[0]} −${a.linhas[1]})\n${a.binario ? '(binário ou grande demais: sem diferença por linha)\n' : a.diff.map((l) => `${l.t} ${l.s}`).join('\n') + '\n'}`).join('\n'));
      grava(path.join(dir, 'depois.sha256'), arquivos.filter((a) => a.depois).map((a) => `${a.depois}  ${a.caminho}\n`).join(''));
      grava(path.join(dir, 'aplicar.txt'), lista(['novo', 'alterado'])); grava(path.join(dir, 'existentes.txt'), lista(['alterado', 'removido']));
      if (testes.length) grava(path.join(dir, 'testes.log'), registro);
      grava(path.join(dir, 'pacote.json'), pacote);
      evento(id, { tipo: 'proposto', sha: pacote.sha });
      return { feito: `melhorias: pacote da proposta ${id} registrado (${arquivos.length} arquivo(s); ${rodados.length ? `testes ${rodados.reduce((s, t) => s + t.passou, 0)} de ${rodados.reduce((s, t) => s + t.total, 0)}` : 'sem teste'})`, id, estado: 'proposto', pacote };
    },
    decidir(c = {}) {
      const id = c.id, p = pacoteDe(id), est = estadoDe(id);
      if (!['aprovar', 'recusar'].includes(c.decisao)) recusa(400, 'proposta.decisao: aprovar ou recusar');
      if (est !== 'proposto' || !p) recusa(409, `só se decide pacote proposto (esta proposta está: ${est})`);
      const motivo = c.decisao === 'recusar' ? texto(c.motivo, 'motivo', 3, 300) : null, t = p.testes.length ? `testes ${p.testes.reduce((s, x) => s + x.passou, 0)} de ${p.testes.reduce((s, x) => s + x.total, 0)}${p.testes.every((x) => x.ok) ? '' : ' (HÁ TESTE QUE NÃO PASSOU)'}` : `sem teste (${p.sem_teste})`;
      const resumo = c.decisao === 'aprovar' ? `Aprovar o pacote ${id} "${p.titulo}" (sha ${p.sha.slice(0, 12)}): ${p.arquivos.length} arquivo(s), ${t}.\nAprovar NÃO publica: só libera o texto do comando que você roda no seu terminal.`
        : `Recusar o pacote ${id} "${p.titulo}". Motivo: ${motivo}\nA proposta não reabre sozinha; a cópia fica onde está.`;
      if (c.decisao === 'aprovar') {
        const construcao = tenta(() => JSON.parse(fs.readFileSync(path.join(dirDe(id), 'construcao.json'), 'utf8')), null);
        if (construcao && (construcao.fase !== 'revisada' || construcao.pacote_sha !== p.sha)) recusa(409, 'Esta construção automática ainda aguarda prints e revisão visual. Nada pode ser publicado.');
      }
      exigeConfirmacao(c, resumo);
      if (c.decisao === 'recusar') { evento(id, { tipo: 'recusado', motivo }); return { feito: `melhorias: pacote ${id} recusado`, id, estado: 'recusado' }; }
      if (!aindaVale(id, p)) recusa(409, 'a cópia mudou depois do pacote: registre de novo antes de aprovar');
      evento(id, { tipo: 'aprovado', sha: p.sha });
      return { feito: `melhorias: pacote ${id} aprovado pelo dono (nada foi publicado)`, id, estado: 'aprovado', comando: comando(id, p) };
    },
  };
}

export const P = '/api/k/melhorias';
export function registrarPropostas(roteador, propostas) {
  roteador.leitura(`${P}/propostas`, () => propostas.listar());
  roteador.leitura(`${P}/proposta`, (q) => propostas.ver({ id: q.get('id') }));
  roteador.escrita(`${P}/proposta/abrir`, (c) => propostas.abrir(c));
  roteador.escrita(`${P}/proposta/registrar`, (c) => propostas.registrar(c));
  roteador.escrita(`${P}/proposta/decidir`, (c) => propostas.decidir(c));
  return propostas;
}
