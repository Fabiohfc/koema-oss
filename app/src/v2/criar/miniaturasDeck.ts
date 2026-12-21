// Porta de apps/web/src/runtime/deck-thumbnail-parser.ts:106
// Renderiza um slide isolado, sem executar scripts do artefato.
export function buildDeckSlideThumbnail(html: string, index: number): string | null {
    if (typeof DOMParser === 'undefined' || !html.trim()) return null;
    let doc: Document;
    try {
        doc = new DOMParser().parseFromString(html, 'text/html');
    } catch {
        return null;
    }
    const slides = Array.from(doc.querySelectorAll('[data-slide], .slide'));
    const slide = slides[index];
    if (!slide || !doc.querySelector('style')) return null;

    const ancestors: Element[] = [];
    let parent = slide.parentElement;
    while (parent && parent !== doc.body && parent !== doc.documentElement) {
        ancestors.unshift(parent);
        parent = parent.parentElement;
    }
    let markup = slide.cloneNode(true) as Element;
    markup.classList.add('active', 'is-active', 'current', 'visible');
    markup.removeAttribute('hidden');
    markup.setAttribute('aria-hidden', 'false');
    for (const ancestor of ancestors) {
        const wrapper = ancestor.cloneNode(false) as Element;
        wrapper.appendChild(markup);
        markup = wrapper;
    }
    markup.querySelectorAll('script, iframe, object, embed, form').forEach((node) => node.remove());
    for (const element of [markup, ...Array.from(markup.querySelectorAll('*'))]) {
        for (const attribute of Array.from(element.attributes)) {
            if (/^on/i.test(attribute.name)) element.removeAttribute(attribute.name);
        }
    }
    const styles = Array.from(doc.querySelectorAll('style'))
        .map((style) => style.textContent || '')
        .join('\n');
    const base = doc.querySelector('base[href]')?.getAttribute('href') || '';
    const safeBase = /^https?:\/\//i.test(base)
        ? `<base href="${base.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`
        : '';
    const csp = doc.querySelector('meta#koema-estudio-csp')?.outerHTML || '';
    const body = new XMLSerializer().serializeToString(markup);
    return `<!doctype html><html><head><meta charset="utf-8">${safeBase}${csp}<style>${styles}`
        + 'html,body{margin:0;width:100%;height:100%;overflow:hidden}'
        + '</style></head><body>' + body + '</body></html>';
}

// Porta de apps/web/src/components/DeckThumbnailRail.tsx:124
export function nextMountedThumbnails(
    previous: readonly number[],
    visible: ReadonlySet<number>,
    activeIndex: number,
    count: number,
    cap = 16,
): readonly number[] {
    const pinned = new Set<number>();
    for (const index of visible) {
        if (index >= 0 && index < count) pinned.add(index);
    }
    if (activeIndex >= 0 && activeIndex < count) pinned.add(activeIndex);
    const stale = previous.filter((index) =>
        index >= 0 && index < count && !pinned.has(index));
    const next = [...stale, ...[...pinned].sort((a, b) => a - b)];
    const evictable = Math.max(0, next.length - Math.max(cap, pinned.size));
    const bounded = evictable ? next.slice(evictable) : next;
    if (bounded.length === previous.length
        && bounded.every((index, position) => index === previous[position])) {
        return previous;
    }
    return bounded;
}
