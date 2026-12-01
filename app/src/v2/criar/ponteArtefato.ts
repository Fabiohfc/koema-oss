// Ponte do visualizador: a PÁGINA do artefato (iframe sandbox, origem opaca, sem rede) fala com a Koema só por postMessage. Aqui cada pedido vira UMA chamada à API
// com o id do ARTEFATO ABERTO (o id que a página mandar é ignorado), só para métodos conhecidos. Função pura (a API entra por parâmetro): testada em teste/artefatos_c3_ui_teste.mjs.

export interface ApiPonte { ler<T>(rota: string): Promise<T>; enviar<T>(rota: string, corpo: unknown): Promise<T> }
export interface RespostaPonte { id: number; resultado?: unknown; erro?: string }
interface Pedido { koema: 1; id: number; metodo: string; args?: Record<string, unknown> }
/** Pedido de capacidade ainda sem decisão: o visualizador mostra o CARTÃO e devolve true só se o dono permitir. */
export interface PedidoCartao { capacidade: string; spec: unknown; descricao: string }
export interface OpcoesPonte { aprovar?: (c: PedidoCartao) => Promise<boolean>; aindaVale?: () => boolean } // aindaVale: a página ainda espera esta resposta? (o runtime desiste em 8 s)
interface Declarada { capacidade: string; spec: unknown; estado: 'pendente' | 'aprovada' | 'negada'; descricao: string }
// método da página → [capacidade, método no servidor, como desembrulhar o resultado]
const CAPACIDADES: Record<string, [string, string, (r: Record<string, unknown>) => unknown]> = {
    'arquivos.listar': ['arquivos', 'listar', (r) => r.arquivos], 'arquivos.gravar': ['arquivos', 'gravar', (r) => r.arquivo], 'arquivos.ler': ['arquivos', 'ler', (r) => r.arquivo], 'arquivos.apagar': ['arquivos', 'apagar', (r) => r],
    'dados.ler': ['dados', 'ler', (r) => r.registros], 'perguntar': ['perguntar', 'perguntar', (r) => r],
};

const ehPedido = (m: unknown): m is Pedido => !!m && typeof m === 'object' && (m as Pedido).koema === 1 && typeof (m as Pedido).id === 'number' && typeof (m as Pedido).metodo === 'string';
const texto = (v: unknown, nome: string): string => { if (typeof v !== 'string') throw new Error(`argumento inválido: ${nome}`); return v; };
const talvezTexto = (v: unknown, nome: string): string | undefined => (v == null ? undefined : texto(v, nome));
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

/** `null` = a mensagem não é da Koema (ignorar). Senão, a resposta que o visualizador devolve à página. */
export async function tratar(id: string, m: unknown, api: ApiPonte, opcoes: OpcoesPonte = {}): Promise<RespostaPonte | null> {
    if (!ehPedido(m)) return null;
    const a = m.args && typeof m.args === 'object' ? m.args : {};
    try {
        const cap = CAPACIDADES[m.metodo];
        if (cap) {
            const [capacidade, metodo, desembrulha] = cap;
            const d = (await api.ler<{ declaradas: Declarada[] }>(`d/artefatos/capacidades?${q({ id })}`)).declaradas.find((x) => x.capacidade === capacidade);
            if (!d) return { id: m.id, erro: `Esta página não declarou a capacidade "${capacidade}".` };
            if (d.estado === 'negada') return { id: m.id, erro: 'Negada pelo dono: a capacidade foi recusada no cartão.' };
            if (d.estado === 'pendente' && !(opcoes.aprovar && await opcoes.aprovar({ capacidade, spec: d.spec, descricao: d.descricao }))) return { id: m.id, erro: 'O dono não aprovou esta capacidade no cartão.' };
            if (opcoes.aindaVale && !opcoes.aindaVale()) return { id: m.id, erro: 'O pedido expirou (a página já desistiu): a permissão, se houve, ficou registrada; tente de novo.' }; // vale também para capacidade já aprovada
            return { id: m.id, resultado: desembrulha(await api.enviar<Record<string, unknown>>('d/artefatos/usar', { id, capacidade, metodo, args: a })) };
        }
        switch (m.metodo) {
            case 'db.colecoes': return { id: m.id, resultado: (await api.ler<{ colecoes: unknown }>(`d/artefatos/db/colecoes?${q({ id })}`)).colecoes };
            case 'db.listar': return { id: m.id, resultado: (await api.ler<{ registros: unknown }>(`d/artefatos/db/listar?${q({ id, colecao: texto(a.colecao, 'colecao') })}`)).registros };
            case 'db.ler': return { id: m.id, resultado: await api.ler(`d/artefatos/db/ler?${q({ id, colecao: texto(a.colecao, 'colecao'), doc: texto(a.doc, 'doc') })}`) };
            case 'db.gravar': { const r = await api.enviar<{ doc: string; rev: number }>('d/artefatos/db', { id, acao: 'set', colecao: texto(a.colecao, 'colecao'), doc: talvezTexto(a.doc, 'doc'), dados: a.dados, rev: a.rev ?? undefined }); return { id: m.id, resultado: r }; }
            case 'db.mesclar': return { id: m.id, resultado: await api.enviar('d/artefatos/db', { id, acao: 'update', colecao: texto(a.colecao, 'colecao'), doc: texto(a.doc, 'doc'), dados: a.dados }) };
            case 'db.apagar': return { id: m.id, resultado: await api.enviar('d/artefatos/db', { id, acao: 'delete', colecao: texto(a.colecao, 'colecao'), doc: texto(a.doc, 'doc') }) };
            default: return { id: m.id, erro: `método desconhecido: ${m.metodo.slice(0, 40)}` };
        }
    } catch (e) { return { id: m.id, erro: e instanceof Error ? e.message : 'falha' }; }
}
