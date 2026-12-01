export interface ArestaGrafo { id: string; origem: string; destino: string; linha: number; tipo: 'importa' | 'reexporta' }
export interface PontoGrafo { id: string; linha: number; tipo: 'declaracao' | 'inicio' }
export interface NoGrafo { id: string; arquivo: string; pontos: PontoGrafo[] }
export interface ProjecaoGrafo {
    commit: string;
    arquivos: number;
    parcial: boolean;
    nos: NoGrafo[];
    arestas: ArestaGrafo[];
}

export interface CapturaGrafo extends ProjecaoGrafo {
    formato: 'koema-grafo-codigo';
    versao: 1;
}

export const MAX_BYTES_CAPTURA_GRAFO = 1024 * 1024;
const maxNos = 96, maxArestas = 300;
const idHex = (x: unknown, tamanho: number): x is string =>
    typeof x === 'string' && x.length === tamanho && !/[^a-f0-9]/.test(x);
const inteiro = (x: unknown, min: number, max = Number.MAX_SAFE_INTEGER): x is number =>
    typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const excluidos = new Set(['node_modules', 'dist', 'build', 'coverage']);
const caminho = (x: unknown): x is string => typeof x === 'string' && x.length <= 300
    && /\.(?:js|jsx|ts|tsx|mjs|mts)$/.test(x) && !/[\\\u0000-\u001f\u007f]/.test(x)
    && !/^[A-Za-z]:/.test(x) && x.split('/').every(s => s && !s.startsWith('.') && !excluidos.has(s));
const forma = (x: unknown, ...chaves: string[]): x is Record<string, unknown> =>
    !!x && typeof x === 'object' && !Array.isArray(x)
    && Object.keys(x).length === chaves.length && chaves.every(k => Object.hasOwn(x, k));

function invalida(): never { throw new Error('Formato de grafo não reconhecido.'); }

export function validarCapturaGrafo(x: unknown): CapturaGrafo {
    if (!forma(x, 'formato', 'versao', 'commit', 'arquivos', 'parcial', 'nos', 'arestas')
        || x.formato !== 'koema-grafo-codigo' || x.versao !== 1
        || (!idHex(x.commit, 40) && !idHex(x.commit, 64)) || !inteiro(x.arquivos, 0, maxNos)
        || typeof x.parcial !== 'boolean' || !Array.isArray(x.nos) || x.nos.length > x.arquivos
        || !Array.isArray(x.arestas) || x.arestas.length > maxArestas) return invalida();
    const ids = new Set<string>(), pontosIds = new Set<string>(), porNome = new Map<string, NoGrafo>();
    for (const item of x.nos as unknown[]) {
        if (!forma(item, 'id', 'arquivo', 'pontos') || !idHex(item.id, 32) || !caminho(item.arquivo)
            || ids.has(item.id) || porNome.has(item.arquivo) || !Array.isArray(item.pontos)
            || item.pontos.length < 1 || item.pontos.length > maxArestas) return invalida();
        if (pontosIds.size + item.pontos.length > maxNos + maxArestas) return invalida();
        const pontos: PontoGrafo[] = [], linhas = new Set<number>();
        for (const p of item.pontos as unknown[]) {
            if (!forma(p, 'id', 'linha', 'tipo') || !idHex(p.id, 32) || !inteiro(p.linha, 1)
                || (p.tipo !== 'declaracao' && p.tipo !== 'inicio') || pontosIds.has(p.id)
                || linhas.has(p.linha) || (p.tipo === 'inicio' && (p.linha !== 1 || item.pontos.length !== 1)))
                return invalida();
            pontosIds.add(p.id);
            linhas.add(p.linha);
            pontos.push({ id: p.id, linha: p.linha, tipo: p.tipo });
        }
        ids.add(item.id);
        porNome.set(item.arquivo, { id: item.id, arquivo: item.arquivo, pontos });
    }
    const arestas: ArestaGrafo[] = [], arestaIds = new Set<string>(), incidentes = new Set<string>();
    const declaracoes = new Map<string, Set<number>>();
    for (const a of x.arestas as unknown[]) {
        if (!forma(a, 'id', 'origem', 'destino', 'linha', 'tipo') || !idHex(a.id, 24)
            || !caminho(a.origem) || !caminho(a.destino) || !inteiro(a.linha, 1)
            || (a.tipo !== 'importa' && a.tipo !== 'reexporta') || arestaIds.has(a.id)
            || !porNome.has(a.origem) || !porNome.has(a.destino)) return invalida();
        arestaIds.add(a.id);
        incidentes.add(a.origem);
        incidentes.add(a.destino);
        let linhas = declaracoes.get(a.origem);
        if (!linhas) { linhas = new Set(); declaracoes.set(a.origem, linhas); }
        linhas.add(a.linha);
        arestas.push({ id: a.id, origem: a.origem, destino: a.destino, linha: a.linha, tipo: a.tipo });
    }
    for (const n of porNome.values()) {
        const esperadas = declaracoes.get(n.arquivo);
        if (!incidentes.has(n.arquivo)) return invalida();
        if (esperadas) {
            if (n.pontos.length !== esperadas.size || n.pontos.some(p => p.tipo !== 'declaracao' || !esperadas.has(p.linha)))
                return invalida();
        } else if (n.pontos.length !== 1 || n.pontos[0].tipo !== 'inicio') return invalida();
    }
    return { formato: 'koema-grafo-codigo', versao: 1, commit: x.commit, arquivos: x.arquivos,
        parcial: x.parcial, nos: Array.from(porNome.values()), arestas };
}

export function projetarCapturaGrafo(g: ProjecaoGrafo): CapturaGrafo {
    return validarCapturaGrafo({
        formato: 'koema-grafo-codigo', versao: 1, commit: g.commit, arquivos: g.arquivos, parcial: g.parcial,
        nos: g.nos.map(({ id, arquivo, pontos }) => ({ id, arquivo,
            pontos: pontos.map(({ id, linha, tipo }) => ({ id, linha, tipo })) })),
        arestas: g.arestas.map(({ id, origem, destino, linha, tipo }) => ({ id, origem, destino, linha, tipo })),
    });
}

export function gerarCapturaGrafo(g: ProjecaoGrafo): Blob {
    const blob = new Blob([JSON.stringify(projetarCapturaGrafo(g)) + '\n'], { type: 'application/json' });
    testarTamanho(blob.size);
    return blob;
}

function testarTamanho(bytes: number) {
    if (bytes > MAX_BYTES_CAPTURA_GRAFO) throw new Error('A captura excede 1 MiB.');
}

export async function lerCapturaGrafo(arquivo: File): Promise<CapturaGrafo> {
    testarTamanho(arquivo.size);
    try {
        const dados = new TextDecoder('utf-8', { fatal: true }).decode(await arquivo.arrayBuffer());
        return validarCapturaGrafo(JSON.parse(dados));
    } catch {
        return invalida();
    }
}
