// Onda 19b · editor de verdade (CodeMirror 6): cores de sintaxe, buscar e substituir (Ctrl+F), desfazer/refazer (Ctrl+Z / Ctrl+Shift+Z),
// Ctrl+S salva. O estado de cada aba (texto, cursor e histórico de desfazer) fica guardado enquanto a aba existir, mesmo fora da tela.
// Cores só dos tokens da casa (--k-*): acompanha claro e escuro sem cor literal.
import { useEffect, useRef } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, type ViewUpdate } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';

/** A linguagem pela extensão do arquivo; sem pacote para ela, o texto abre sem cor (nunca erro). */
export function linguagem(nome: string): Extension {
    const e = nome.toLowerCase().split('.').pop() || '';
    if (['js', 'mjs', 'cjs', 'jsx'].includes(e)) return javascript({ jsx: true });
    if (['ts', 'tsx', 'mts', 'cts'].includes(e)) return javascript({ typescript: true, jsx: e === 'tsx' });
    if (['json', 'jsonl', 'webmanifest'].includes(e)) return json();
    if (['md', 'markdown'].includes(e)) return markdown();
    if (['py', 'pyw'].includes(e)) return python();
    if (['css', 'scss'].includes(e)) return css();
    if (['html', 'htm', 'svg', 'xml'].includes(e)) return html();
    return [];
}

const v = (nome: string, alfa?: number) => `rgb(var(--k-${nome})${alfa == null ? '' : ` / ${alfa}`})`;
const cores = HighlightStyle.define([
    { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: v('accent') },
    { tag: [t.string, t.special(t.string), t.regexp, t.inserted], color: v('ok') },
    { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: v('warn') },
    { tag: [t.comment, t.meta, t.processingInstruction], color: v('muted'), fontStyle: 'italic' },
    { tag: [t.typeName, t.className, t.tagName, t.namespace], color: v('accent'), fontWeight: '600' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.variableName)], fontWeight: '600' },
    { tag: [t.heading, t.strong], fontWeight: '700' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: [t.link, t.url], color: v('accent'), textDecoration: 'underline' },
    { tag: [t.invalid, t.deleted], color: v('danger') },
]);
const tema = EditorView.theme({
    '&': { height: '100%', fontSize: '13px', color: v('text'), backgroundColor: 'transparent' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: '"JetBrains Mono Variable", monospace', lineHeight: '1.6' },
    '.cm-content': { padding: '10px 0', caretColor: v('text') },
    '.cm-gutters': { backgroundColor: 'transparent', color: v('faint'), border: 'none' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: v('line', 0.05) },
    '.cm-cursor': { borderLeftColor: v('text') },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: v('accent', 0.25) },
    '.cm-selectionMatch': { backgroundColor: v('line', 0.12) },
    '.cm-searchMatch': { backgroundColor: v('warn', 0.3) },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: v('accent', 0.4) },
    '.cm-panels': { backgroundColor: v('panel-bg'), color: v('text'), borderBottom: `1px solid ${v('line', 0.1)}` },
    '.cm-panel.cm-search': { padding: '8px 12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', fontSize: '12px' },
    '.cm-panel.cm-search br': { display: 'none' },
    '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px', color: v('muted') },
    '.cm-textfield': { height: '28px', minWidth: '0', flex: '1 1 140px', padding: '0 10px', borderRadius: '999px', border: `1px solid ${v('line', 0.16)}`, backgroundColor: v('surface'), color: v('text'), fontSize: '12px' },
    '.cm-button': { height: '28px', padding: '0 10px', borderRadius: 'var(--k-r-sm)', border: `1px solid ${v('line', 0.12)}`, backgroundImage: 'none', backgroundColor: v('line', 0.07), color: v('text'), fontSize: '12px' },
    '.cm-panel.cm-search [name=close]': { position: 'static', marginLeft: 'auto', width: '28px', height: '28px', fontSize: '16px', color: v('muted'), cursor: 'pointer' },
});
// o painel de busca do CodeMirror fala inglês; estas são as frases dele em português
const frases = EditorState.phrases.of({
    Find: 'Buscar', Replace: 'Substituir por', next: 'próxima', previous: 'anterior', all: 'todas', 'match case': 'maiúsculas', regexp: 'expressão regular', 'by word': 'palavra inteira',
    replace: 'substituir', 'replace all': 'substituir todas', close: 'fechar', 'current match': 'ocorrência atual', 'replaced $ matches': '$ ocorrências substituídas', 'replaced match on line $': 'substituída na linha $', 'on line': 'na linha',
    'Go to line': 'Ir para a linha', go: 'ir',
});
const podeEditar = new Compartment();
const interacoes = new Compartment();
const edicao = (sim: boolean): Extension => [EditorView.editable.of(sim), EditorState.readOnly.of(!sim)];
// Cada montagem de Arquivos possui o seu cache. Sair e descartar não pode ressuscitar
// texto antigo quando o arquivo for aberto de novo.
export type CacheEditor = Map<string, { e: EditorState; v: number }>;

/** Reusa o leitor do editor, isolado do worktree, do cache de abas e das ações de edição/salvamento. */
export function LeitorFixado({ arquivo, texto, linha }: { arquivo: string; texto: string; linha: number }) {
    const caixa = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!caixa.current) return;
        // A linha física do índice conta LF e CRLF da mesma maneira. Um CR solto não abre nova linha.
        const estado = EditorState.create({ doc: texto.replace(/\r\n/g, '\n'), extensions: [
            EditorState.lineSeparator.of('\n'), EditorView.editable.of(false), EditorState.readOnly.of(true),
            lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), drawSelection(),
            EditorView.lineWrapping, linguagem(arquivo), syntaxHighlighting(cores), tema,
            EditorView.contentAttributes.of({ 'aria-label': `Conteúdo de ${arquivo}`, 'aria-readonly': 'true', tabindex: '0', spellcheck: 'false' }),
        ] });
        const alvo = estado.doc.line(linha).from;
        const ed = new EditorView({ state: estado.update({ selection: { anchor: alvo } }).state, parent: caixa.current });
        ed.dispatch({ effects: EditorView.scrollIntoView(alvo, { y: 'center' }) });
        return () => ed.destroy();
    }, [arquivo, texto, linha]);
    return <div ref={caixa} className="h-[min(62vh,560px)] min-h-32 overflow-hidden" />;
}

export default function Editor({ estados, id, nome, valor, versao, editavel, rotulo, onMuda, onSalvar }: { estados: CacheEditor; id: string; nome: string; valor: string; versao: number; editavel: boolean; rotulo: string; onMuda: (v: string) => void; onSalvar: () => void }) {
    const caixa = useRef<HTMLDivElement>(null), vista = useRef<EditorView | null>(null), fns = useRef({ onMuda, onSalvar }), feita = useRef(versao);
    fns.current = { onMuda, onSalvar };
    useEffect(() => {
        const g = estados.get(id);
        // O estado guardado mantém documento, seleção e undo. Os callbacks pertencem à
        // montagem atual: restaurar os antigos faria Ctrl+S usar a edição de antes da troca de aba.
        const eventos = [
            keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { fns.current.onSalvar(); return true; } }, ...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
            EditorView.updateListener.of((u: ViewUpdate) => { if (u.docChanged) fns.current.onMuda(u.state.doc.toString()); }),
        ];
        const estado = g && g.v === versao ? g.e.update({ effects: interacoes.reconfigure(eventos) }).state : EditorState.create({ doc: valor, extensions: [
            lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(), drawSelection(), history(), indentOnInput(), bracketMatching(), highlightSelectionMatches(),
            search({ top: true }), frases, EditorView.lineWrapping, linguagem(nome), syntaxHighlighting(cores), tema, podeEditar.of(edicao(editavel)),
            EditorView.contentAttributes.of({ 'aria-label': rotulo, tabindex: '0', spellcheck: 'false' }),
            interacoes.of(eventos),
        ] });
        estados.set(id, { e: estado, v: versao });
        const ed = new EditorView({ state: estado, parent: caixa.current! });
        vista.current = ed;
        // Fechar uma aba remove sua entrada antes de desmontar; a limpeza não a recria.
        return () => { if (estados.has(id)) estados.set(id, { e: ed.state, v: feita.current }); ed.destroy(); vista.current = null; };
        // o estado nasce uma vez por aba; `valor`, `editavel` e `rotulo` posteriores entram pelos efeitos abaixo
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);
    useEffect(() => { vista.current?.dispatch({ effects: podeEditar.reconfigure(edicao(editavel)) }); if (editavel) vista.current?.focus(); }, [editavel, id]);
    // o arquivo foi relido ou a edição foi cancelada (`versao` mudou): o texto do disco substitui o do editor
    useEffect(() => {
        const ed = vista.current; if (!ed || feita.current === versao) return;
        feita.current = versao;
        if (ed.state.doc.toString() !== valor) ed.dispatch({ changes: { from: 0, to: ed.state.doc.length, insert: valor } });
    }, [versao, valor]);
    return <div ref={caixa} data-editor={nome} className="flex-1 min-h-[320px] lg:min-h-0 overflow-hidden" />;
}
