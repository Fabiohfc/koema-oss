import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft, SunMoon, Plus, MessageSquare } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NAV } from '../../nav';
import { buscaNaMemoria, useVivo, pega } from '../../v2/api';
import { loja, abreConversa } from '../../v2/conversas';

/** Comando rápido (Ctrl+K / Cmd+K): ir para uma tela ou buscar na memória. Setas navegam, Enter abre, Esc fecha. */
const CommandPalette = ({ onPick, onOpenChange }: { onPick: (slug: string) => void, onOpenChange?: (v: boolean) => void }) => {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState('');
    const [cursor, setCursor] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const origemFoco = useRef<HTMLElement | null>(null);
    const aberta = useRef(false);
    const muda = useCallback((v: boolean, restaurar = false) => {
        if (v) origemFoco.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const alvo = origemFoco.current;
        aberta.current = v;
        setOpen(v);
        onOpenChange?.(v);
        if (!v && restaurar) requestAnimationFrame(() => { if (!aberta.current && alvo?.isConnected) alvo.focus(); });
    }, [onOpenChange]);
    const decisoes = useVivo().hoje?.decisoes;
    // Onda uso diário (item 6): texto de dentro das conversas, pela ponte (h/busca), 250 ms depois da última tecla
    type Achado = { sessao: string; titulo: string; turno: number | null; papel: string; seq: number; trecho: string };
    type Antiga = { id: string; origem: 'disco' | 'brain-antigo'; titulo: string; papel: string; trecho: string };
    const [achados, setAchados] = useState<{ q: string; r: Achado[]; v: Antiga[] } | null>(null);
    useEffect(() => {
        const t = q.trim(); if (!open || t.length < 2) return;
        // D1015: junta as conversas de antes do harness (sessoes/busca); uma fonte fora do ar não apaga a outra
        const i = window.setTimeout(() => void Promise.allSettled([pega<{ resultados: Achado[] }>(`h/busca?q=${encodeURIComponent(t)}`), pega<{ resultados: Antiga[] }>(`sessoes/busca?q=${encodeURIComponent(t)}`)])
            .then(([h, v]) => setAchados({ q: t, r: h.status === 'fulfilled' ? h.value.resultados : [], v: v.status === 'fulfilled' ? v.value.resultados : [] })), 250);
        return () => window.clearTimeout(i);
    }, [q, open]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (document.querySelector('[role=alertdialog]')) return;
            if (e.key === 'Escape' && aberta.current) { e.preventDefault(); e.stopPropagation(); muda(false, true); return; }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); muda(!aberta.current, true); setQ(''); setCursor(0); }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [muda]);
    useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
    // Esp. 5 (rodada 10): a paleta alcança as seções de Configurações e os fluxos de adicionar. A lista de seções é a da própria tela
    // (fonte única), buscada quando a paleta abre para não pesar na carga do app.
    const [secoes, setSecoes] = useState<[string, string, string, LucideIcon, string][]>([]);
    useEffect(() => { if (open && !secoes.length) void import('../../v2/Config').then((m) => setSecoes(m.SECOES), () => {}); }, [open, secoes.length]);

    const hits = useMemo(() => {
        const term = q.trim().toLowerCase();
        const telas = NAV.filter((i) => !term || `${i.label} ${i.group} ${i.hints ?? ''}`.toLowerCase().includes(term))
            .map((i) => ({ key: i.slug, Icon: i.Icon, label: i.label, direita: i.group, faz: () => onPick(i.slug) }));
        const tema = !term || 'tema claro escuro aparência'.includes(term) ? [{ key: '__tema', Icon: SunMoon, label: 'Trocar tema (claro / escuro)', direita: 'Ação', faz: () => { window.dispatchEvent(new Event('koema-tema')); } }] : [];
        const decs = term ? (decisoes || []).filter((d) => `${d.id} ${d.titulo}`.toLowerCase().includes(term)).map((d) => ({ key: d.id, Icon: Search, label: `${d.id} · ${d.titulo}`, direita: 'Decisão pendente', faz: () => onPick('hoje') })) : [];
        const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(), t = sem(term);
        const acoes: [string, string, string][] = [
            ['config/personalizar?aba=conexoes&sub=seus', 'Adicionar conexão', 'adicionar conexao mcp servidor conector nova conectar app'],
            ['config/personalizar?aba=habilidades&sub=seus', 'Adicionar habilidade', 'adicionar habilidade skill instalar nova criar'],
            ['config/contas', 'Contas e chaves', 'contas chave chaves api gerenciar vault cofre'],
            ['config/contas', 'Entrar no Claude', 'entrar login claude assinatura sign in autenticar'],
            ['config/personalizar', 'Personalizar', 'personalizar customizar aparencia tema layout prefs preferencias'],
            ['config/contas', 'Verificar o que falta', 'verificar falta pendencia pendente bloqueio problema setup configurar checar check again']];
        const config = !term ? [] : [...acoes.filter(([, nome, dicas]) => sem(`${nome} ${dicas}`).includes(t)).map(([slug, nome]) => ({ key: `__a_${slug}`, Icon: Plus, label: nome, direita: 'Ação', faz: () => onPick(slug) })),
            ...secoes.filter(([, nome, , , termos]) => sem(`${nome} ${termos} configuracoes`).includes(t)).map(([id, nome, , Icone]) => ({ key: `__c_${id}`, Icon: Icone, label: nome, direita: 'Configurações', faz: () => onPick(`config/${id}`) }))];
        const convs = term && achados?.q === q.trim() ? achados.r.map((a) => ({ key: `__s_${a.sessao}_${a.seq}`, Icon: MessageSquare, label: `${a.trecho} · em “${a.titulo || 'conversa sem título'}”`, direita: a.papel === 'voce' ? 'Conversa · você' : 'Conversa · Koema',
            faz: () => { loja.irTurno = a.turno ? { sessao: a.sessao, turno: a.turno } : null; onPick(`conversa/${encodeURIComponent(a.sessao)}`); } })).concat(achados.v.map((a, n) => ({ key: `__v_${a.origem}_${a.id}_${n}`, Icon: MessageSquare, label: `${a.trecho} · em “${a.titulo}”`, direita: 'Conversa antiga',
            faz: () => { void abreConversa(a.id, a.origem === 'brain-antigo').then((ok) => { if (ok) onPick('conversa'); }); } }))) : [];
        return term ? [...telas, ...config, ...convs, ...decs, ...tema, { key: '__mem', Icon: Search, label: `Buscar “${q.trim()}” na memória`, direita: 'Memória', faz: () => { onPick('memoria'); buscaNaMemoria(q.trim()); } }] : [...telas, ...tema];
    }, [q, onPick, decisoes, secoes, achados]);

    if (!open) return null;
    const pick = (i: number) => { const h = hits[i]; if (!h) return; muda(false); h.faz(); };
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, hits.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
        else if (e.key === 'Enter') { e.preventDefault(); pick(cursor); }
    };

    return (
        <div className="k-palette-backdrop" onMouseDown={() => muda(false, true)}>
            <div role="dialog" aria-modal="true" aria-label="Comando rápido" className="k-shell !bg-koema-surface w-full max-w-xl overflow-hidden" onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); inputRef.current?.focus(); } /* foco fica no campo; as opções andam pelas setas */ }}>
                <div className="flex items-center gap-3 px-4 py-3 border-b border-koema-line/10">
                    <Search size={18} className="text-koema-faint shrink-0" />
                    <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setCursor(0); }} onKeyDown={onKeyDown} aria-label="Comando rápido" role="combobox" aria-expanded="true" aria-controls="k-opcoes" aria-activedescendant={hits[cursor] ? `k-op-${hits[cursor].key}` : undefined}
                        placeholder="Ir para uma tela, achar uma conversa ou buscar na memória" className="flex-1 bg-transparent outline-none text-koema-text placeholder:text-koema-faint" />
                    <kbd className="text-k-xs font-mono text-koema-faint border border-koema-line/20 rounded px-1.5 py-0.5">Esc</kbd>
                </div>
                <div role="listbox" id="k-opcoes" className="max-h-[45vh] overflow-y-auto py-2">
                    {hits.map((item, idx) => (
                        <button key={item.key} id={`k-op-${item.key}`} tabIndex={-1} role="option" aria-selected={idx === cursor} onMouseEnter={() => setCursor(idx)} onClick={() => pick(idx)}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left ${idx === cursor ? 'bg-koema-accent/10 text-koema-text' : 'text-koema-muted'}`}>
                            <item.Icon size={16} className={idx === cursor ? 'text-koema-accent' : ''} />
                            <span className="font-medium flex-1 truncate">{item.label}</span>
                            <span className="text-k-xs text-koema-faint">{item.direita}</span>
                            {idx === cursor && <CornerDownLeft size={13} className="text-koema-accent" />}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};

export default CommandPalette;
