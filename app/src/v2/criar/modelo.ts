export type Tipo = 'lamina' | 'deck' | 'imagem' | 'sistema' | 'quadro' | 'animacao' | 'artefato' | 'roteiro' | 'estudio';
const TIPOS: Tipo[] = ['lamina', 'deck', 'imagem', 'sistema', 'quadro', 'animacao', 'artefato', 'roteiro', 'estudio'];
export const NOME_TIPO: Record<Tipo, string> = { lamina: 'Lâmina', deck: 'Deck', imagem: 'Imagem', sistema: 'Design system', quadro: 'Quadro', animacao: 'Animação', artefato: 'Artefato interativo', roteiro: 'Roteiro de imagens', estudio: 'Estúdio' };
// onda 19a: quadro, animação e design system (servidor/criar); o deck vem pela lista de peças do Design
export interface ProjetoCriar {
    id: string;
    tipo: 'sistema' | 'quadro' | 'animacao' | 'roteiro';
    nome: string;
    criada_em?: string;
    atualizada_em?: string;
}
export interface Elemento {
    id: string;
    tipo: string;
    caixa: [
        number,
        number,
        number,
        number
    ];
    texto?: string;
    elementos?: Elemento[];
    [k: string]: unknown;
}
export interface Peca {
    formato: number;
    tipo: string;
    quadro: {
        largura: number;
        altura: number;
    };
    sistema: string;
    nome?: string;
    paginas: {
        id: string;
        elementos: Elemento[];
    }[];
}
// onda 18d (P2-12): o servidor (design.mjs, resumo) manda `versao` e `criada_em`; os nomes antigos ficam aceitos
export interface Resumo {
    id: string;
    nome?: string;
    tipo: string;
    sistema: string;
    criada?: string;
    criada_em?: string;
    atualizada_em?: string;
    versoes?: number;
    versao?: number;
    compartilhado?: boolean;
}
export interface Ficha {
    id: string;
    criada: string;
    pedido: string;
    [k: string]: unknown;
}
export interface Recente {
    id: string;
    tipo: Tipo;
    titulo: string;
    data: string;
    versoes: number;
    compartilhado?: boolean;
}
export interface Versao {
    n: number;
    em: string;
    origem: string;
}
export interface Diferenca {
    a: number;
    b: number;
    igual: boolean;
    acrescentados: {
        id: string;
        tipo: string;
    }[];
    tirados: {
        id: string;
        tipo: string;
    }[];
    alterados: {
        id: string;
        campos: {
            campo: string;
        }[];
    }[];
    peca: {
        campo: string;
    }[];
}
export interface Sobre {
    sistemas: {
        id: string;
        nome: string;
        disponivel: boolean;
    }[];
    modelos?: {
        local: boolean;
        nuvem?: boolean;
    };
    catalogo?: {
        elementos: string[];
    };
    exportar?: Record<string, {
        ok: boolean;
        motivo?: string;
    }>;
}
// Onda 26e: logo do deck (PNG/JPG), guardado com a peça; aparece na prévia e em toda exportação.
export type CantoLogo = 'sup-esq' | 'sup-dir' | 'inf-esq' | 'inf-dir';
export type TamanhoLogo = 'pequeno' | 'medio';
export interface LogoInfo {
    canto: CantoLogo;
    tamanho: TamanhoLogo;
    mime?: string;
}
export interface EstadoImagem {
    motor: {
        presente: boolean;
        versao?: string;
    };
    gerar?: {
        disponivel: boolean;
        motivo?: string;
    };
    portao?: {
        livre: boolean;
        motivo?: string;
    };
    modelo?: {
        nome: string;
        arquivos: {
            papel: string;
            presente: boolean;
        }[];
    };
    biblioteca?: {
        pasta: string;
    };
    fila?: {
        esperando: number;
        gerando: unknown[];
        teto: number;
    };
    proporcoes: {
        nome: string;
        largura: number;
        altura: number;
    }[];
    limites?: {
        pedido_caracteres?: number;
        quantidade?: number;
    };
}
export interface Trabalho {
    id: string;
    estado: 'na_fila' | 'gerando' | 'pronto' | 'falhou' | 'cancelado';
    pedido: string;
    imagens: string[];
    erro?: string;
    motivo?: string;
    progresso?: number | {
        imagem: number;
        de: number;
        passo: number;
        passos: number;
    } | null;
}
export interface Selecao {
    pagina: string;
    elemento: Elemento;
    grupo?: string;
}
export interface ComentarioPrevia {
    texto: string;
    elemento?: string;
    tipo?: 'text' | 'link' | 'image' | 'container';
}
/** OD129: identidade persistente para mapear elemento visual à fonte; fallback usa o caminho DOM. */
export function manualEditStableIdForElement(el: Element): string {
    if (el instanceof HTMLElement && el.dataset.odId)
        return el.dataset.odId;
    if (el instanceof HTMLElement && el.dataset.odSourcePath)
        return el.dataset.odSourcePath;
    const parts: number[] = [];
    let node: Element | null = el;
    while (node && node !== document.body) {
        let index = 0;
        for (let p = node.previousElementSibling; p; p = p.previousElementSibling)
            index++;
        parts.unshift(index);
        node = node.parentElement;
    }
    const id = `path-${parts.join('-')}`;
    if (el instanceof HTMLElement)
        el.dataset.odSourcePath = id;
    return id;
}
/** OD130: classifica o alvo manualmente editado com a regra da prévia OD. */
export function manualEditKindForElement(el: Element): 'text' | 'link' | 'image' | 'container' {
    const explicit = el.getAttribute('data-od-edit');
    if (explicit)
        return explicit as 'text' | 'link' | 'image' | 'container';
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    if (tag === 'a')
        return 'link';
    if (tag === 'img')
        return 'image';
    const text = (el.textContent || '').trim();
    if (text && el.children.length === 0)
        return 'text';
    return 'container';
}
/** OD131: durante edição, os atalhos do artefato não capturam teclado; devolver função de limpeza. */
export function buildManualEditKeyboardGuard(doc: Document, enabled: () => boolean) {
    const guard = (event: KeyboardEvent) => { if (enabled())
        event.stopImmediatePropagation(); };
    doc.addEventListener('keydown', guard, true);
    return () => doc.removeEventListener('keydown', guard, true);
}
export const arquivoImagem = (id: string) => `/api/k/imagens/arquivo/${encodeURIComponent(id)}`;
export const endereco = (tipo: Tipo, id = '') => `#/criar/${tipo}${id ? `/${encodeURIComponent(id)}` : ''}`;
export function destinoAntigo(hash: string) {
    const [, tipo, ...resto] = hash.split('/');
    return tipo === 'design' || tipo === 'imagens' ? `#/criar/${tipo === 'design' ? 'lamina' : 'imagem'}${resto.length ? '/' + resto.join('/') : ''}` : hash;
}
export function lerEndereco(hash: string): {
    tipo: Tipo;
    id: string | null;
} {
    const partes = destinoAntigo(hash).split('/');
    let id = null;
    try {
        id = partes[3] ? decodeURIComponent(partes[3]) : null;
    }
    catch { /* endereço malformado abre a galeria */ }
    const t = partes[2] as Tipo;
    return { tipo: TIPOS.includes(t) ? t : 'lamina', id };
}
export function recentes(pecas: Resumo[], imagens: Ficha[], projetos: ProjetoCriar[] = []): Recente[] {
    return [...pecas.map((p): Recente => ({ id: p.id, tipo: p.tipo === 'deck' ? 'deck' : 'lamina', titulo: p.nome || p.id, data: p.atualizada_em || p.criada_em || p.criada || '', versoes: (p.versoes ?? p.versao) as number, ...(p.compartilhado === true ? { compartilhado: true } : {}) })),
        ...imagens.map((p): Recente => ({ id: p.id, tipo: 'imagem', titulo: p.pedido || p.id, data: p.criada, versoes: 1, ...(p.compartilhado === true ? { compartilhado: true } : {}) })),
        ...projetos.map((p): Recente => ({ id: p.id, tipo: p.tipo, titulo: p.nome || p.id, data: p.atualizada_em || p.criada_em || '', versoes: 1 }))]
        .sort((a, b) => (Date.parse(b.data) || 0) - (Date.parse(a.data) || 0));
}
export const ocupado = (t: Trabalho | null) => t?.estado === 'na_fila' || t?.estado === 'gerando';
export function progresso(t: Trabalho) {
    if (typeof t.progresso === 'number')
        return `${Math.round(t.progresso * 100)}%`;
    const p = t.progresso;
    return p ? `Imagem ${p.imagem} de ${p.de} · passo ${p.passo} de ${p.passos}` : t.motivo || 'Aguardando o motor local';
}
export function pontoNoQuadro(x: number, y: number, rect: {
    left: number;
    top: number;
    width: number;
    height: number;
}, quadro: Peca['quadro']) {
    return { x: (x - rect.left) * quadro.largura / rect.width, y: (y - rect.top) * quadro.altura / rect.height };
}
export function elementos(peca: Peca): Selecao[] {
    return peca.paginas.flatMap((p) => p.elementos.flatMap((e): Selecao[] => [{ pagina: p.id, elemento: e }, ...(e.elementos || []).map((f) => ({ pagina: p.id, grupo: e.id, elemento: f }))]));
}
export function editar(peca: Peca, selecao: Selecao, novo: Partial<Elemento>): Peca {
    return { ...peca, paginas: peca.paginas.map((p) => p.id !== selecao.pagina ? p : { ...p, elementos: p.elementos.map((e) => selecao.grupo === e.id ? { ...e, elementos: e.elementos?.map((f) => f.id === selecao.elemento.id ? { ...f, ...novo } : f) } : !selecao.grupo && e.id === selecao.elemento.id ? { ...e, ...novo } : e) }) };
}
/** O que o guia do topo deixou para o módulo que ele abriu (lido uma vez, na abertura). `bruto` (onda 31k) é a frase
 *  inteira que a pessoa digitou no guia, sem o recorte de "assunto": o Deck usa ela como pedido para o motor gerar o
 *  roteiro de verdade, em vez de só um rótulo curto virar título de molde. */
export const preenchimento: {
    atual: {
        formato: string;
        assunto: string;
        para: string;
        bruto?: string;
    } | null;
} = { atual: null };
// ler na renderização (pura: um render descartado pelo Suspense não perde o dado) e limpar depois de montar
export function pegarPreenchimento(formato: string) { const p = preenchimento.atual; return p && p.formato === formato ? p : null; }
export function limparPreenchimento(formato: string) { if (preenchimento.atual?.formato === formato)
    preenchimento.atual = null; }
export const mensagemErro = (e: unknown) => e instanceof Error ? e.message : String(e);
export type FiltroProjetos = 'Todos' | 'Seus' | 'Compartilhados';
export function filtrarProjetos(itens: Recente[], busca: string, filtro: FiltroProjetos): Recente[] {
    const normalizar = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    const termo = normalizar(busca.trim());
    return itens.filter((p) => (filtro === 'Todos' || (filtro === 'Compartilhados' ? p.compartilhado === true : p.compartilhado !== true)) && normalizar(p.titulo).includes(termo));
}
