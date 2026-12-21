import { randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';

const MAX_PREVIEW_BYTES = 20 * 1024 * 1024;
const PREVIEW_TTL_MS = 10 * 60 * 1000;

export function criarArmazenamentoPrevia({ agora = Date.now } = {}) {
    const documentos = new Map();

    function limpar() {
        for (const [chave, item] of documentos) {
            if (item.expira <= agora()) documentos.delete(chave);
        }
        while (documentos.size > 64) {
            documentos.delete(documentos.keys().next().value);
        }
    }

    function guardar(html) {
        if (typeof html !== 'string' || !html.trim()) {
            throw Object.assign(new Error('documento de prévia vazio'), { status: 400 });
        }
        if (Buffer.byteLength(html, 'utf8') > MAX_PREVIEW_BYTES) {
            throw Object.assign(new Error('documento de prévia excede 20 MiB'), { status: 413 });
        }
        limpar();
        const chave = randomBytes(24).toString('base64url');
        documentos.set(chave, { html, expira: agora() + PREVIEW_TTL_MS });
        return `/api/k/estudio/preview-doc/${chave}`;
    }

    function obter(chave) {
        limpar();
        return documentos.get(chave)?.html ?? null;
    }

    return { guardar, obter, limpar };
}

export function politicaPrevia(html) {
    const base = /<base\b[^>]*href=["']([^"']+)["']/i.exec(html)?.[1];
    let origem = "'self'";
    try {
        const url = new URL(base);
        if (url.protocol === 'http:' || url.protocol === 'https:') origem = url.origin;
    } catch {}
    return [
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        `img-src data: blob: ${origem}`,
        `style-src 'unsafe-inline' data: ${origem}`,
        `font-src data: ${origem}`,
        "connect-src 'none'",
        "form-action 'none'",
        `base-uri ${origem}`,
    ].join('; ');
}
