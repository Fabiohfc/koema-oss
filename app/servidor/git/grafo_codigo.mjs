// Grafo de código: relações ES explícitas com cache de metadados em blobs do HEAD.
// Não lemos a árvore de trabalho, nem executamos o projeto, nem aceitamos caminhos da tela.
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { recusa } from '../onda2/comum.mjs';
import { git as gitTravado } from './git.mjs';
import { criarCacheGrafo } from './grafo_cache.mjs';

const MAX_ARQUIVOS = 96, MAX_BLOB = 48 * 1024, MAX_BYTES = 320 * 1024, MAX_ARESTAS = 300;
const MAX_INDICES = 4, MAX_ATIVOS = 2, MAX_LINHA = 1024;
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const EH_FONTE = /\.(?:js|jsx|ts|tsx|mjs|mts)$/;
const EXCLUIDAS = new Set(['node_modules', 'build', 'dist', 'coverage']);
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const nome = /^[A-Za-z_$][\w$]*$/;
const IDENT = nome.source.slice(1, -1);
const item = `(?:type\\s+)?${IDENT}(?:\\s+as\\s+${IDENT})?`;
const itens = `\\{\\s*(?:${item}(?:\\s*,\\s*${item})*\\s*,?)?\\s*\\}`;
const ns = `\\*\\s+as\\s+${IDENT}`;
const importados = `(?:${IDENT}(?:\\s*,\\s*(?:${itens}|${ns}))?|${itens}|${ns})`;
const LIT = String.raw`(?:"([^"\\]+)"|'([^'\\]+)')`;
const RESTO = String.raw`\s*;?\s*(?://.*)?$`;
const IMPORTA = new RegExp(`^import\\s+(?:(?:type\\s+)?${importados}\\s+from\\s+)?${LIT}${RESTO}`);
const EXPORTA = new RegExp(`^export\\s+(?:type\\s+)?(?:\\*(?:\\s+as\\s+${IDENT})?|${itens})\\s+from\\s+${LIT}${RESTO}`);
const caminhoFonte = (p) => typeof p === 'string' && p.length <= 300 && EH_FONTE.test(p)
    && !/[\\\u0000-\u001f\u007f]/.test(p) && p.split('/').every((s) => s && !s.startsWith('.') && !EXCLUIDAS.has(s));

function* declaracoes(texto) {
    let comentario = false;
    const linhas = texto.split(/\r?\n/);
    for (let n = 0; n < linhas.length; ++n) {
        // Numeração por linha física, mesmo em arquivos com BOM e CRLF.
        let t = (n === 0 ? linhas[n].replace(/^\uFEFF/, '') : linhas[n]).trimStart();
        if (n === 0 && t.startsWith('#!')) continue;
        while (comentario || t.startsWith('/*')) {
            const fim = t.indexOf('*/', comentario ? 0 : 2);
            comentario = fim < 0;
            t = comentario ? '' : t.slice(fim + 2).trimStart();
            if (comentario) break;
        }
        if (comentario || !t || t.startsWith('//')) continue;
        if (linhas[n].length > MAX_LINHA) return;
        const im = IMPORTA.exec(t), ex = im ? null : EXPORTA.exec(t), m = im || ex;
        if (!m) return; // não varrer corpos, strings, templates ou expressões ambíguas como se fossem declarações.
        yield { tipo: im ? 'importa' : 'reexporta', pedido: m[1] ?? m[2], linha: n + 1, texto: linhas[n] };
    }
}

function erroGrafo() {
    return recusa(422, 'Não foi possível ler o commit local dentro dos limites do grafo.');
}
async function le(git, raiz, args, opcoes) {
    let r;
    try { r = await git(raiz, args, { timeout: 5000, somenteLocal: true, ...opcoes }); }
    catch { return erroGrafo(); }
    return r.code === 0 ? r.out : erroGrafo();
}
async function head(git, raiz) {
    const c = String(await le(git, raiz, ['rev-parse', '--verify', 'HEAD^{commit}'])).trim();
    return OID.test(c) ? c : erroGrafo();
}
function utf8(b) { try { return UTF8.decode(b); } catch { return null; } }
function escolhe(buf) {
    const txt = utf8(buf);
    if (txt === null || (txt && !txt.endsWith('\0'))) return erroGrafo();
    let bytes = 0, parcial = false;
    const fontes = [];
    for (const p of txt.split('\0')) {
        const m = /^(?:100644|100755) blob ([a-f0-9]+) +([0-9]+)\t([^\0]+)$/.exec(p);
        if (!m || !OID.test(m[1]) || !caminhoFonte(m[3])) continue;
        const n = Number(m[2]);
        if (!Number.isSafeInteger(n) || n > MAX_BLOB || bytes + n > MAX_BYTES || fontes.length >= MAX_ARQUIVOS) {
            parcial = true;
            continue;
        }
        fontes.push({ oid: m[1], bytes: n, arquivo: m[3] });
        bytes += n;
    }
    return { fontes, parcial };
}
function extrai(buf, fontes) {
    let i = 0;
    const textos = new Map();
    for (const f of fontes) {
        const k = buf.indexOf(10, i), fim = k + 1 + f.bytes;
        if (k < i || k - i > 120 || fim >= buf.length || buf[fim] !== 10
            || buf.subarray(i, k).toString('ascii') !== `${f.oid} blob ${f.bytes}`) return erroGrafo();
        const t = utf8(buf.subarray(k + 1, fim));
        if (t !== null && !t.includes('\0')) textos.set(f.arquivo, t);
        i = fim + 1;
    }
    if (i !== buf.length) return erroGrafo();
    return textos;
}

const chaveOpaca = () => randomBytes(16).toString('hex');
const ID_NO = /^[a-f0-9]{32}$/;
const digest = dados => createHash('sha256').update(JSON.stringify(dados)).digest('hex');

function destinoDe(origem, pedido) {
    if (!/^(?:\.\.?\/)/.test(pedido) || pedido.includes('\\')) return null;
    const destino = path.posix.normalize(path.posix.join(path.posix.dirname(origem), pedido));
    return caminhoFonte(destino) ? destino : null;
}
function indiceDeCache(itens) {
    if (!Array.isArray(itens) || itens.length > MAX_ARQUIVOS) return new Map();
    const pronto = new Map(), ids = new Set();
    let bytes = 0;
    for (const f of itens) {
        if (!f || !caminhoFonte(f.arquivo) || pronto.has(f.arquivo) || typeof f.oid !== 'string' || !OID.test(f.oid) ||
            !Number.isSafeInteger(f.bytes) || f.bytes < 0 || f.bytes > MAX_BLOB || (bytes += f.bytes) > MAX_BYTES ||
            typeof f.id !== 'string' || !ID_NO.test(f.id) || ids.has(f.id) || typeof f.aceito !== 'boolean' ||
            !Array.isArray(f.decls) || f.decls.length > f.bytes || (!f.aceito && f.decls.length)) return new Map();
        let linha = 0;
        for (const a of f.decls) {
            if (!a || !caminhoFonte(a.destino) || path.posix.normalize(a.destino) !== a.destino ||
                !['importa','reexporta'].includes(a.tipo) || !Number.isSafeInteger(a.linha) ||
                a.linha <= linha || a.linha > f.bytes) return new Map();
            linha = a.linha;
        }
        pronto.set(f.arquivo, { arquivo:f.arquivo, oid:f.oid, bytes:f.bytes, id:f.id, aceito:f.aceito,
            decls:f.decls.map(({tipo,destino,linha})=>({tipo,destino,linha})) });
        ids.add(f.id);
    }
    return pronto;
}
function entradaExtraida(f, texto) {
    const decls = [];
    if (texto !== undefined) {
        for (const d of declaracoes(texto)) {
            const destino = destinoDe(f.arquivo, d.pedido);
            if (destino) decls.push({ tipo:d.tipo, destino, linha:d.linha });
        }
    }
    return { ...f, id:chaveOpaca(), aceito:texto !== undefined, decls };
}

// Só endpoints de relações já aceitas viram nós. ID público não é credencial.
function montarNos(arestas, dados) {
    const porArquivo = new Map();
    const inclui = (arquivo) => {
        let no = porArquivo.get(arquivo);
        if (!no) {
            no = { id: dados.get(arquivo).id, arquivo, pontos: new Map() };
            porArquivo.set(arquivo, no);
        }
        return no;
    };
    const ponto = (no, linha, tipo, aresta = null) => {
        const id = digest([no.id, linha, tipo]).slice(0, 32);
        no.pontos.set(id, { id, linha, tipo, aresta });
    };
    for (const a of arestas) {
        ponto(inclui(a.origem), a.linha, 'declaracao', a);
        inclui(a.destino);
    }
    const nosPorId = new Map();
    for (const no of porArquivo.values()) {
        if (!no.pontos.size) ponto(no, 1, 'inicio');
        nosPorId.set(no.id, no);
    }
    return nosPorId;
}

/** Forma pública do índice. Só recebe metadados, sem acesso ao mapa de blobs. */
export function projetarNosPublicos(nos) {
    return Array.from(nos, ({ id, arquivo, pontos }) => ({
        id, arquivo,
        pontos: Array.from(pontos.values(), ({ id, linha, tipo }) => ({ id, linha, tipo })),
    }));
}

export function criarGrafoCodigo({ repos, git = gitTravado, cacheDir, somenteLeitura = false }) {
    const atuais = new Map(), ocupados = new Set(), memoria = new Map();
    const disco = criarCacheGrafo({ diretorio:cacheDir, somenteLeitura, limite:MAX_INDICES });
    const raizDe = (repositorio) => {
        if (typeof repositorio !== 'string' || !repositorio || repositorio.length > 128) return recusa(404, 'Escolha um repositório cadastrado.');
        const p = repos().find((r) => r.nome === repositorio)?.caminho;
        if (typeof p !== 'string' || !path.isAbsolute(p)) return recusa(404, 'Escolha um repositório cadastrado.');
        return path.resolve(p);
    };
    const obsoleto = () => {
        return recusa(409, 'O índice mudou ou não está mais disponível. Atualize o grafo.');
    };
    const confere = async (g, repositorio, raiz) => {
        if (await head(git, raiz) !== g.commit || atuais.get(repositorio) !== g || raizDe(repositorio) !== raiz) return obsoleto();
    };
    async function material(g, repositorio, raiz, arquivo) {
        await confere(g, repositorio, raiz);
        const f = g.dados.get(arquivo);
        if (!f?.aceito) return erroGrafo();
        const b = await le(git, raiz, ['cat-file', '--batch', '--buffer'], { binario:true, entrada:f.oid + '\n' });
        const texto = extrai(b, [f]).get(arquivo);
        await confere(g, repositorio, raiz);
        return texto === undefined ? erroGrafo() : texto;
    }
    function declaracaoConferida(texto, a) {
        const d = Array.from(declaracoes(texto)).find(d =>
            d.linha === a.linha && d.tipo === a.tipo && destinoDe(a.origem, d.pedido) === a.destino);
        return d || erroGrafo();
    }
    return {
        async atualiza({ repositorio }) {
            const raiz = raizDe(repositorio);
            if (ocupados.has(repositorio) || ocupados.size >= MAX_ATIVOS) return recusa(409, 'Há uma atualização de grafo em andamento. Tente novamente.');
            ocupados.add(repositorio);
            atuais.delete(repositorio); // aposenta a chave antes de ler qualquer objeto.
            try {
                const commit = await head(git, raiz);
                const { fontes, parcial } = escolhe(await le(git, raiz, ['ls-tree', '-rlz', '--full-tree', commit], { binario: true }));
                const chave = digest([repositorio, raiz]);
                const anterior = memoria.get(chave) ?? indiceDeCache(disco.carregar(chave));
                const iguais = new Map();
                const faltas = fontes.filter(f => {
                    const old = anterior.get(f.arquivo);
                    if (old && old.oid === f.oid && old.bytes === f.bytes) {
                        iguais.set(f.arquivo, old);
                        return false;
                    }
                    return true;
                });
                const extraidos = faltas.length ? extrai(await le(git, raiz, ['cat-file', '--batch', '--buffer'], {
                    binario: true, entrada: faltas.map(f => f.oid + '\n').join(''),
                }), faltas) : new Map();
                const dados = new Map(fontes.map(f => [f.arquivo, iguais.get(f.arquivo) ?? entradaExtraida(f, extraidos.get(f.arquivo))]));
                const arestas = [], fontesAresta = new Map();
                const arquivos = Array.from(dados.values()).filter(f => f.aceito).length;
                let cortado = parcial || arquivos < fontes.length;
                busca: for (const [origem, f] of dados) {
                    for (const { destino, linha, tipo } of f.decls) {
                        if (!dados.get(destino)?.aceito) continue;
                        if (arestas.length >= MAX_ARESTAS) { cortado = true; break busca; }
                        const id = digest([origem, linha, tipo, destino]).slice(0, 24);
                        const a = { id, origem, destino, linha, tipo };
                        arestas.push(a);
                        fontesAresta.set(id, a);
                    }
                }
                if (await head(git, raiz) !== commit || raizDe(repositorio) !== raiz) return obsoleto();
                const indice = chaveOpaca(), nosPorId = montarNos(arestas, dados);
                const nosPublicos = projetarNosPublicos(nosPorId.values());
                if (atuais.size >= MAX_INDICES) atuais.delete(atuais.keys().next().value);
                atuais.set(repositorio, { indice, commit, raiz, fontesAresta, nosPorId, dados, parcial: cortado });
                memoria.delete(chave);
                if (memoria.size >= MAX_INDICES) memoria.delete(memoria.keys().next().value);
                memoria.set(chave, dados);
                const persistido = disco.gravar(chave, [...dados.values()]);
                return { indice, commit, arquivos, arestas, nos: nosPublicos, parcial: cortado,
                    atualizacao: { reextraidos:faltas.length, reaproveitados:iguais.size, persistido } };
            } finally { ocupados.delete(repositorio); }
        },
        async atualidade({ repositorio, indice }) {
            const raiz = raizDe(repositorio), g = atuais.get(repositorio);
            if (!g || indice !== g.indice || raiz !== g.raiz) return obsoleto();
            if (ocupados.has(repositorio) || ocupados.size >= MAX_ATIVOS)
                return recusa(409, 'Já há uma consulta de grafo em andamento. Tente novamente.');
            ocupados.add(repositorio);
            try {
                const observado = await head(git, raiz);
                const atual = observado === g.commit;
                const arquivos = { adicionados:0, alterados:0, removidos:0 };
                let parcial = g.parcial;
                let distancia = atual ? { soNaCaptura:0, soNoHead:0 } : null;
                if (!atual) {
                    const recorte = escolhe(await le(git, raiz, ['ls-tree', '-rlz', '--full-tree', observado], { binario:true }));
                    parcial ||= recorte.parcial;
                    const nomes = new Set();
                    for (const f of recorte.fontes) {
                        nomes.add(f.arquivo);
                        const antigo = g.dados.get(f.arquivo);
                        if (!antigo) ++arquivos.adicionados;
                        else if (antigo.oid !== f.oid || antigo.bytes !== f.bytes) ++arquivos.alterados;
                    }
                    for (const nome of g.dados.keys()) if (!nomes.has(nome)) ++arquivos.removidos;
                    try {
                        const bruto = await le(git, raiz, ['rev-list', '--left-right', '--count', '--max-count=1001', g.commit + '...' + observado]);
                        const m = /^(\d+)\s+(\d+)$/.exec(String(bruto).trim());
                        const a = m ? Number(m[1]) : NaN, b = m ? Number(m[2]) : NaN;
                        if (Number.isSafeInteger(a) && Number.isSafeInteger(b) && a + b <= 1000)
                            distancia = { soNaCaptura:a, soNoHead:b };
                    } catch { /* Revisão histórica indisponível: não transformar ausência em zero. */ }
                }
                if (await head(git, raiz) !== observado || atuais.get(repositorio) !== g || raizDe(repositorio) !== raiz)
                    return obsoleto();
                return { atual, captura:g.commit, head:observado, arquivos, distancia, parcial };
            } finally { ocupados.delete(repositorio); }
        },
        async origem({ repositorio, indice, aresta }) {
            const raiz = raizDe(repositorio), g = atuais.get(repositorio);
            if (!g || indice !== g.indice || raiz !== g.raiz) return obsoleto();
            const fonte = g.fontesAresta.get(aresta);
            if (!fonte) return recusa(404, 'Relação não encontrada neste índice.');
            const texto = await material(g, repositorio, raiz, fonte.origem);
            const d = declaracaoConferida(texto, fonte);
            return { arquivo:fonte.origem, linha:d.linha, texto:d.texto, commit:g.commit };
        },
        async arquivo({ repositorio, indice, no, ponto }) {
            const raiz = raizDe(repositorio), g = atuais.get(repositorio);
            if (!g || indice !== g.indice || raiz !== g.raiz) return obsoleto();
            const n = g.nosPorId.get(no), p = n?.pontos.get(ponto);
            if (!n || !p) return recusa(404, 'Arquivo ou ponto não encontrado neste índice.');
            const texto = await material(g, repositorio, raiz, n.arquivo);
            if (p.aresta) declaracaoConferida(texto, p.aresta);
            return { arquivo: n.arquivo, linha: p.linha, commit: g.commit, texto };
        },
    };
}

function somente(q, chaves) {
    const usadas = [...q.keys()];
    if (new Set(usadas).size !== usadas.length || usadas.some((k) => !chaves.includes(k) && k !== 'kt')) return recusa(400, 'Parâmetro de consulta não aceito.');
    return Object.fromEntries(chaves.map((k) => [k, q.get(k)]));
}
export function registrarGrafoCodigo(rotas, grafo) {
    rotas.leitura('/api/k/git/grafo', (q) => grafo.atualiza(somente(q, ['repositorio'])));
    rotas.leitura('/api/k/git/grafo/atualidade', (q) => grafo.atualidade(somente(q, ['repositorio', 'indice'])));
    rotas.leitura('/api/k/git/grafo/origem', (q) => grafo.origem(somente(q, ['repositorio', 'indice', 'aresta'])));
    rotas.leitura('/api/k/git/grafo/arquivo', (q) => grafo.arquivo(somente(q, ['repositorio', 'indice', 'no', 'ponto'])));
}
