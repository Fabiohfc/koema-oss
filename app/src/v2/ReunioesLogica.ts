// Detecção local conservadora: só classifica palavras presentes; não inventa resumo, dono ou prazo.
export const ASSUNTOS = [
    ['Produto', /\b(produto|design|interface|app|tela|canvas|funcionalidade)\b/i],
    ['Planejamento', /\b(projeto|planejamento|cronograma|entrega|prazo|sprint)\b/i],
    ['Comercial', /\b(cliente|venda|comercial|contrato|receita)\b/i],
    ['Tecnologia', /\b(servidor|codigo|código|teste|deploy|api|sistema)\b/i],
] as const;
export function assunto(texto: string): string { return ASSUNTOS.find(([, re]) => re.test(texto))?.[0] || 'Outros assuntos'; }
export function extraiPagina(html: string) {
    const linhas = html.replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n§$1\n').replace(/<\/(?:p|li|tr)>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').split('\n').map(x => x.trim()).filter(Boolean);
    let secao = '';
    const decisoes: string[] = [], acoes: { texto: string; dono: string | null; prazo: string | null }[] = [];
    for (const l of linhas) {
        if (l.startsWith('§')) { secao = l.slice(1).replace(/[:.]+$/, '').trim().toLowerCase(); continue; }
        if (/^decis[oõ]es$/.test(secao)) decisoes.push(l);
        if (/^(a[cç][oõ]es|pr[oó]ximos passos)$/.test(secao)) acoes.push({ texto: l, dono: /(?:dono|respons[aá]vel)\s*:\s*([^;|·]+)/i.exec(l)?.[1]?.trim() || null, prazo: /prazo\s*:\s*([^;|·]+)/i.exec(l)?.[1]?.trim() || null });
    }
    return { decisoes, acoes };
}

export interface ReuniaoItem {
    pasta: string; titulo?: string; assunto?: string; inicio?: string; fim?: string;
    participantes?: string[]; pendentes: number; transcrevendo?: boolean; gravando: boolean; audio: boolean;
}
export interface Fala { t: number; hora: string; quem: string; txt: string }
export interface ReuniaoDetalhe {
    pasta: string; meta: Partial<ReuniaoItem>; falas: Fala[]; resumo: string; audio: boolean;
    transcrevendo?: boolean; gravando: boolean;
    pendentes: { chave: string; origem: string; trechos: number }[]; sugestoes: string[];
    // Onda 30r (D619): só nas reuniões adicionadas pelo app (`pasta` começa com `local:`). `resumoEstado` 'sem_resumo' = o
    // botão "Resumir" explica o que falta (`resumoMotivo`); `erro` = a transcrição falhou (mostrado em vez de inventar um resultado).
    resumoEstado?: 'sem_resumo' | 'pronto'; resumoMotivo?: string | null; erro?: string | null;
}
// Onda 30r (D619): prefixo das reuniões adicionadas pelo app (servidor/reunioes/armazenamento.mjs). Mesmo valor dos dois lados.
export const PREFIXO_LOCAL = 'local:';
export const ehLocal = (pasta?: string | null) => typeof pasta === 'string' && pasta.startsWith(PREFIXO_LOCAL);

export const normaliza = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function dataHora(iso?: string) {
    const d = new Date(iso || '');
    return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Data não informada';
}
// onda 18e (P2-14): hora sem segundos; dentro do grupo "Semana de…" a linha não repete mês e ano (só dia da semana, dia e hora)
export const horaCurta = (h: string) => (/^\d{1,2}:\d{2}:\d{2}$/.test(h) ? h.slice(0, -3) : h);
export function diaDaSemana(iso?: string) {
    const d = new Date(iso || '');
    return Number.isFinite(d.getTime()) ? d.toLocaleString('pt-BR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Data não informada';
}
// Um nome só ("fala") e o mesmo número da transcrição: as falas daquela voz na transcrição; sem transcrição, os trechos de áudio dela.
export function falasDe(d: ReuniaoDetalhe, v: { chave: string; trechos: number }) {
    const n = d.falas.length ? d.falas.filter((f) => f.quem === v.chave).length : v.trechos;
    return n === 0 ? 'nenhuma fala na transcrição' : `${n} ${n === 1 ? 'fala' : 'falas'}${d.falas.length ? '' : ' no áudio'}`;
}
export function duracao(inicio?: string, fim?: string) {
    const ms = new Date(fim || '').getTime() - new Date(inicio || '').getTime();
    if (!Number.isFinite(ms) || ms <= 0) return 'Duração não informada';
    const min = Math.round(ms / 60000);
    return min < 1 ? 'Menos de 1 min' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

// Segunda-feira da semana, no calendário local de exibição. Sem datas inválidas na lista.
export function semana(iso?: string) {
    const d = new Date(iso || '');
    if (!Number.isFinite(d.getTime())) return { chave: '', titulo: 'Sem data' };
    d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return { chave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, titulo: `Semana de ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' })}` };
}
// `pastasBusca`: resultado de GET reunioes/buscar (texto da TRANSCRIÇÃO INTEIRA, inclusive de reuniões nunca abertas nesta
// janela — `textos` só tem o que já foi carregado ao abrir). null = busca ainda não respondeu (ou falhou): fica só o filtro
// local (título/participante/assunto/texto já em cache), sem esconder nada por falta de rede.
export function agrupaReunioes(lista: ReuniaoItem[], modo: 'assunto' | 'semana', busca = '', textos: Record<string, string> = {}, pastasBusca: Set<string> | null = null) {
    const grupos = new Map<string, { titulo: string; itens: ReuniaoItem[] }>();
    const termo = normaliza(busca);
    const ordenadas = [...lista].sort((a, b) => (Date.parse(b.inicio || '') || 0) - (Date.parse(a.inicio || '') || 0));
    for (const r of ordenadas) {
        const tema = r.assunto || assunto([r.titulo, textos[r.pasta]].join(' '));
        const bateLocal = !termo || normaliza([r.titulo, r.pasta, tema, ...(r.participantes || []), textos[r.pasta]].join(' ')).includes(termo);
        if (termo && !bateLocal && !pastasBusca?.has(r.pasta)) continue;
        const grupo = modo === 'semana' ? semana(r.inicio) : { chave: tema, titulo: tema };
        const g = grupos.get(grupo.chave) || { titulo: grupo.titulo, itens: [] };
        g.itens.push(r); grupos.set(grupo.chave, g);
    }
    // onda 18e (P2-14): "Outros assuntos" (o que não casou com nenhum tema) sempre por último
    return [...grupos.values()].sort((a, b) => Number(a.titulo === 'Outros assuntos') - Number(b.titulo === 'Outros assuntos'));
}

// Extrato de texto: React escapa o conteúdo. Nunca injetar HTML recebido do resumo.
export function linhasResumo(html: string) {
    const entidades: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<h[1-6][^>]*>/gi, '\n§').replace(/<\/h[1-6]>/gi, '\n')
        .replace(/<\/?(?:p|li|tr|div|br|ul|ol)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' ')
        .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (original, ent: string) => {
            if (!ent.startsWith('#')) return entidades[ent.toLowerCase()] || original;
            const n = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : Number(ent.slice(1));
            return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : original;
        }).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
/** onda 18f (P2-12): o título do item sem "Responsável: …" e "prazo: …" (eles já aparecem embaixo); a chave da marcação segue no texto inteiro. */
export const semResponsavelPrazo = (t: string) => t.replace(/\s*[;|·,]?\s*(?:dono|respons[aá]vel|prazo)\s*:\s*[^;|·]+/gi, '').replace(/[\s;|·,]+$/, '').trim() || t;
export function compromisso(texto: string) {
    return { texto, dono: /(?:dono|respons[aá]vel)\s*:\s*([^;|·]+)/i.exec(texto)?.[1]?.trim() || null,
        prazo: /prazo\s*:\s*([^;|·]+)/i.exec(texto)?.[1]?.trim() || null };
}
export function organizaResumo(html: string) {
    const topicos = new Map<string, string[]>();
    const decisoes: ReturnType<typeof compromisso>[] = [], acoes: ReturnType<typeof compromisso>[] = [];
    let secao = '';
    for (const linha of linhasResumo(html)) {
        if (linha.startsWith('§')) { secao = linha.slice(1).replace(/[:.]+$/, '').trim(); continue; }
        const tipo = normaliza(secao);
        if (/^decisoes(?:\s|$)/.test(tipo)) { decisoes.push(compromisso(linha)); continue; }
        if (/^(acoes|proximos passos|tarefas)(?:\s|$)/.test(tipo)) { acoes.push(compromisso(linha)); continue; }
        // Cabeçalhos específicos do agente são preservados. Só o resumo genérico recebe classificação local.
        const tema = secao && !/^(resumo|resumo executivo|sumario|topicos)$/.test(tipo) ? secao : assunto(linha);
        topicos.set(tema, [...(topicos.get(tema) || []), linha]);
    }
    // onda 18e (P2-14): "Outros assuntos" por último também no resumo
    return { topicos: [...topicos].map(([titulo, itens]) => ({ titulo, itens })).sort((a, b) => Number(a.titulo === 'Outros assuntos') - Number(b.titulo === 'Outros assuntos')), decisoes, acoes };
}

// Nome confirmado vale para a reunião corrente. Reconhecimento entre reuniões pertence ao banco de vozes,
// nunca ao rótulo instável “Pessoa 1” nem a inferência a partir da lista de participantes.
export function aplicaNome(d: ReuniaoDetalhe, chave: string, nome: string, participantes: string[] = []): ReuniaoDetalhe {
    return { ...d, falas: d.falas.map(f => f.quem === chave ? { ...f, quem: nome } : f),
        pendentes: d.pendentes.filter(v => v.chave !== chave),
        meta: { ...d.meta, participantes: [...new Set([...(d.meta.participantes || participantes).filter(p => p !== chave), nome])] } };
}

export function chaveChecklist(pasta: string, tipo: string, texto: string, ocorrencia: number) {
    return JSON.stringify([pasta, tipo, texto, ocorrencia]);
}

export function armazenamentoChecklist(pasta: string, tipo: string) {
    return `koema-reunioes-checklist-v1:${JSON.stringify([pasta, tipo])}`;
}

export function linkSeguro(href: string) {
    try {
        const url = new URL(href, 'https://reunioes.invalid');
        return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? href : undefined;
    } catch { return undefined; }
}
