// R4 — revisão determinística de um diff já commitado, sem execução/persistência.
import { createHash } from 'node:crypto';
import { recusa } from '../onda2/comum.mjs';
import { git as gitTravado, raizPermitida } from './git.mjs';

const ROTA = '/api/k/h/plano/revisar-diff';
const TETO = 160 * 1024, MAX_ACHADOS = 30;
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const MODO = /^(?:100644|100755)$/;
const FONTE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|kts|cs|php|[ch](?:pp|xx)?|cc|swift|lua|sh|vue|svelte|sql|json|ya?ml|toml|css|html)$/i;
const TESTE = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:test|spec)\.[^/]+$/i;
const sha = (b) => createHash('sha256').update(b).digest('hex');
const relativo = (nome) => nome.length <= 260 && nome.split('/').every(p => /^[A-Za-z0-9_.-]{1,100}$/.test(p) && !['.', '..', '.git'].includes(p.toLowerCase()));
const escopo = ['--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative'];

function metadados(raw) {
  const aceitos = new Set();
  let parcial = false;
  const campos = raw.toString('utf8').split('\0');
  campos.pop(); // formato Git -z termina com NUL
  for (let i = 0; i < campos.length; i += 2) {
    const m = /^:(\d{6}) (\d{6}) [a-f0-9]+ [a-f0-9]+ ([A-Z])$/.exec(campos[i]), nome = campos[i + 1] ?? '';
    if (m?.[3] === 'D') continue; // nenhuma linha nova
    if (!m || !['A', 'M'].includes(m[3]) || !MODO.test(m[2]) || !(m[1] === '000000' || MODO.test(m[1])) || !relativo(nome) || !FONTE.test(nome)) {
      parcial = true;
      continue;
    }
    aceitos.add(nome);
  }
  return { aceitos, parcial };
}

function examina(diff, { aceitos, parcial }) {
  let arq = null, linha = 0, faltam = 0, pulados = false;
  const achados = [];
  // Cabeçalho de arquivo pode vir apenas fora do prefixo de linha de hunk.
  for (const marca of diff.toString('utf8').split('\n')) {
    if (marca.startsWith('diff --git ')) {
      pulados ||= faltam !== 0;
      faltam = 0;
      const m = /^diff --git a\/(\S+) b\/\1$/.exec(marca);
      arq = m && aceitos.has(m[1]) ? m[1] : null;
      continue;
    }
    if (!arq) continue;
    if (marca.startsWith('Binary files ') || marca === 'GIT binary patch') { parcial = true; arq = null; continue; }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@(?: |$)/.exec(marca);
    if (hunk) {
      pulados ||= faltam !== 0;
      linha = Number(hunk[1]);
      faltam = hunk[2] === undefined ? 1 : Number(hunk[2]);
      continue;
    }
    if (!faltam) continue;
    if (marca.startsWith(' ')) { linha++; faltam--; continue; }
    if (!marca.startsWith('+')) continue; // remoção ou indicação de final sem LF
    const texto = marca.slice(1), n = linha++;
    faltam--;
    if (/[\u0000\uFFFD]/.test(texto)) { parcial = true; continue; }
    let regra;
    if (/^(?:<{7}(?:\s|$)|={7}\s*$|>{7}(?:\s|$)|\|{7}(?:\s|$))/.test(texto)) regra = 'conflito_textual';
    else {
      const m = TESTE.test(arq) && /\b(?:test|it|describe)\s*\.\s*(only|skip)\s*\(/.exec(texto);
      if (m) regra = m[1] === 'only' ? 'teste_focado' : 'teste_omitido';
    }
    if (!regra) continue;
    if (achados.length === MAX_ACHADOS) { parcial = true; continue; }
    achados.push({ arquivo: arq, linha: n, regra, shaLinha: sha(texto) });
  }
  return { achados, parcial: parcial || pulados || faltam !== 0 };
}

export function criarRevisorDiff({ repos = () => [], git = gitTravado } = {}) {
  let ocupado = false;
  const cadastrados = () => repos().filter(r => typeof r?.nome === 'string' && r.nome.length > 0 && r.nome.length <= 128 && typeof r.caminho === 'string');
  const nomes = () => cadastrados().map(r => r.nome);
  async function revisar(nome) {
    const r = cadastrados().find(r => r.nome === nome) ?? recusa(404, 'repositório fora do cadastro');
    if (ocupado) recusa(409, 'já há uma revisão Git em andamento');
    const raiz = raizPermitida(r.caminho, { repos: [r.caminho] });
    ocupado = true;
    const roda = (args) => git(raiz, args, { timeout: 5000, somenteLocal: true, binario: true }).catch(() => recusa(422, 'Não consegui ler o diff dentro do limite de tempo ou tamanho.'));
    const objeto = async (ref, erro) => {
      const r = await roda(['rev-parse', '--verify', ref]);
      const oid = r.out.toString('utf8').trim();
      return !r.code && OID.test(oid) ? oid : recusa(422, erro);
    };
    const diferenca = async (opcoes, base, commit) => {
      const r = await roda(['diff', ...escopo, ...opcoes, base, commit, '--']);
      if (r.code || !Buffer.isBuffer(r.out)) recusa(422, 'Não consegui ler a diferença Git local.');
      if (r.out.length > TETO) recusa(422, 'O diff excede o limite de 160 KiB e não foi revisado.');
      return r.out;
    };
    try {
      const commit = await objeto('HEAD^{commit}', 'Não há HEAD local para revisar.');
      const base = await objeto(commit + '^1^{commit}', 'O HEAD não tem primeiro pai disponível localmente.');
      const raw = await diferenca(['--raw', '-z', '--no-abbrev'], base, commit);
      const diff = await diferenca(['--patch', '--unified=0', '--inter-hunk-context=0', '--src-prefix=a/', '--dst-prefix=b/', '--output-indicator-new=+', '--output-indicator-old=-', '--output-indicator-context= '], base, commit);
      if (await objeto('HEAD^{commit}', 'O HEAD local ficou indisponível.') !== commit || !cadastrados().some(x => x.nome === nome && x.caminho === r.caminho)) recusa(409, 'O repositório mudou. Selecione-o e revise de novo.');
      return { base, commit, shaDiff: sha(diff), ...examina(diff, metadados(raw)) };
    } finally { ocupado = false; }
  }
  return { nomes, revisar };
}

export function registrarRevisaoDiff(roteador, harness, revisor) {
  roteador.leitura(ROTA + '/repositorios', () => ({ repositorios: revisor.nomes() }));
  roteador.escrita(ROTA, async (c) => {
    const nomes = ['sessao', 'plano', 'repositorio'];
    if (!c || typeof c !== 'object' || Object.keys(c).length !== nomes.length || nomes.some(k => !Object.hasOwn(c, k) || typeof c[k] !== 'string' || c[k].length === 0 || c[k].length > 128)) {
      recusa(400, 'Informe somente sessão, plano e repositório cadastrado.');
    }
    harness.revisaoDoPlano(c.sessao, c.plano);
    const r = await revisor.revisar(c.repositorio);
    harness.revisaoDoPlano(c.sessao, c.plano);
    return r;
  }, { limiteCorpo: 1024 });
}
