// Porta de apps/web/src/comments.ts:249.
export type AnexoComentario = {
    id: string;
    order: number;
    filePath: string;
    elementId?: string;
    selector?: string;
    label?: string;
    comment: string;
    currentText: string;
    pagePosition: { x: number; y: number; width: number; height: number };
    htmlHint: string;
    style?: Record<string, string>;
    selectionKind: 'element' | 'pod';
    memberCount?: number;
    podMembers?: Record<string, unknown>[];
    slideIndex?: number;
    imageAttachments?: { path: string; name: string }[];
    source: 'saved-comment';
};

type Comentario = {
    id: string;
    filePath: string;
    elementId?: string;
    selector?: string;
    label?: string;
    note: string;
    text?: string;
    position?: { x?: number; y?: number; width?: number; height?: number };
    htmlHint?: string;
    style?: unknown;
    selectionKind?: string;
    memberCount?: number;
    podMembers?: Record<string, unknown>[];
    slideIndex?: number;
    attachments?: { path?: string; name?: string }[];
};

const finite = (value: number | undefined) => Number.isFinite(value) ? Math.round(value as number) : 0;
const compact = (value: unknown, max: number) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 3)}...` : text;
};

function mergeImages(items: Comentario['attachments']) {
    const seen = new Set<string>();
    return (items || []).flatMap((item) => {
        const file = String(item.path || '').trim();
        if (!file || seen.has(file)) return [];
        seen.add(file);
        return [{ path: file, name: String(item.name || '').trim() || file.split('/').pop() || file }];
    });
}

export function commentToAttachment(comment: Comentario, order: number): AnexoComentario {
    const podMembers = (comment.podMembers || []).filter((member) =>
        String(member.elementId || '').trim() && String(member.selector || '').trim());
    const imageAttachments = mergeImages(comment.attachments);
    const note = comment.note.trim();
    return {
        id: comment.id,
        order,
        filePath: comment.filePath,
        elementId: comment.elementId,
        selector: comment.selector,
        label: comment.label,
        comment: note || (imageAttachments.length === 1
            ? 'Use the attached image as the comment reference.'
            : imageAttachments.length > 1
                ? `Use the ${imageAttachments.length} attached images as the comment reference.`
                : ''),
        currentText: compact(comment.text, 160),
        pagePosition: {
            x: finite(comment.position?.x),
            y: finite(comment.position?.y),
            width: finite(comment.position?.width),
            height: finite(comment.position?.height),
        },
        htmlHint: compact(comment.htmlHint, 180),
        style: normalizeStyle(comment.style),
        selectionKind: comment.selectionKind === 'pod' ? 'pod' : 'element',
        memberCount: comment.selectionKind === 'pod'
            ? podMembers.length || finite(comment.memberCount)
            : undefined,
        podMembers: podMembers.length ? podMembers : undefined,
        ...(typeof comment.slideIndex === 'number' ? { slideIndex: comment.slideIndex } : {}),
        imageAttachments: imageAttachments.length ? imageAttachments : undefined,
        source: 'saved-comment',
    };
}

function normalizeStyle(input: unknown): Record<string, string> | undefined {
    if (!input || typeof input !== 'object') return undefined;
    const output: Record<string, string> = {};
    for (const [key, value] of Object.entries(input)) {
        if (typeof value !== 'string') continue;
        const clean = value.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (clean) output[key] = clean;
    }
    return Object.keys(output).length ? output : undefined;
}

export function commentsToAttachments(comments: Comentario[]): AnexoComentario[] {
    return comments.map((comment, index) => commentToAttachment(comment, index + 1));
}

export function commentAttachmentsContext(items: AnexoComentario[]): string {
    if (!items.length) return '';
    const rows = ['[Comentários anexados à prévia]'];
    for (const item of items) {
        rows.push(`${item.order}. ${item.elementId || '(alvo visual)'}`);
        rows.push(`arquivo: ${item.filePath}`);
        if (item.selector) rows.push(`seletor: ${item.selector}`);
        if (item.label) rows.push(`alvo: ${item.label}`);
        rows.push(`posição: x${item.pagePosition.x} y${item.pagePosition.y}`);
        if (item.currentText) rows.push(`texto atual: ${item.currentText}`);
        if (item.htmlHint) rows.push(`HTML: ${item.htmlHint}`);
        if (item.comment) rows.push(`comentário: ${item.comment}`);
        for (const image of item.imageAttachments || []) {
            rows.push(`imagem anexada: ${image.name} (${image.path})`);
        }
    }
    return rows.join('\n');
}

// Porta de apps/web/src/comments.ts:394. Anexa o escopo visual à mensagem
// seguinte sem perder a instrução textual original.
export function messageContentWithCommentAttachments(
    content: string,
    items: AnexoComentario[],
): string {
    if (!items.length)
        return content;
    const instruction = content.trim() || '(Sem instrução textual adicional.)';
    const escopo = [
        'Escopo estrito: altere somente os elementos identificados por seletor ou posição.',
        'Não altere elementos irmãos, páginas, layout global, tokens ou regras sem relação.',
        'Se o pedido exigir sair deste escopo, pergunte antes de editar.',
    ].join(' ');
    return `${instruction}\n\n<attached-preview-comments>\n${escopo}\n${commentAttachmentsContext(items)}\n</attached-preview-comments>`;
}
