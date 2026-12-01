const TIPOS_NOTA = ['project', 'feedback', 'reference', 'instinct', 'user', 'hardware', 'episode', 'timeline', 'index', 'skill', 'codex_thread', 'ramo', 'familia'];
// onda 18f (P3-13): cada tipo tem a sua cor (tokens --k-nota-* em tokens.css, claro e escuro); tipo desconhecido = cinza de "sem tipo"
export const tokenNota = (tag?: string) => (tag && TIPOS_NOTA.includes(tag) ? `--k-nota-${tag.replace('_', '-')}` : '--k-nota-nota');
export interface UniversoGrafo { nos: { id: string; grau: number; tag: string }[]; arestas: [string, string][] }
// Fibonacci sphere: O(n), determinístico; nenhuma simulação quadrática a cada quadro.
export function constelacao(g: UniversoGrafo) {
    const ids = new Map(g.nos.map((n, i) => [n.id, i]));
    return { pontos: g.nos.map((n, i) => { const y = 1 - 2 * (i + .5) / Math.max(1, g.nos.length), r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)); return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, raio: 2 + Math.min(6, Math.sqrt(Math.max(0, n.grau))) }; }),
        ligacoes: g.arestas.flatMap(([a, b]) => ids.has(a) && ids.has(b) ? [[ids.get(a)!, ids.get(b)!] as [number, number]] : []) };
}
// Caminhos reais, por BFS: os nós da busca e os caminhos até a primeira ocorrência.
export function caminhoBusca(g: UniversoGrafo, achados: string[]) {
    const alvos = new Set(achados), acesos = new Set<string>(achados.filter(id => g.nos.some(n => n.id === id)));
    const raiz = g.nos.find(n => alvos.has(n.id))?.id;
    if (!raiz) return acesos;
    const adj = new Map(g.nos.map(n => [n.id, [] as string[]]));
    for (const [a, b] of g.arestas) { adj.get(a)?.push(b); adj.get(b)?.push(a); }
    const fila = [raiz], pais = new Map<string, string | null>([[raiz, null]]);
    for (let i = 0; i < fila.length; i++) for (const v of adj.get(fila[i]) || []) if (!pais.has(v)) { pais.set(v, fila[i]); fila.push(v); }
    for (const alvo of acesos) { let v: string | null = alvo; while (v && pais.has(v)) { acesos.add(v); v = pais.get(v) || null; } }
    return acesos;
}
