import { useEffect, useMemo, useRef, useState } from 'react';
import {
    buildFileVersionPreviewSrcDoc,
    buildProjectAssetBaseHref,
    buildSpeakerNotesSlideLabel,
    parseInspectOverridesFromSource,
    cleanManualEditDocument,
    fileVersionPreviewOptions,
    resolveDeckKeyboardAction,
    schedulePreviewLoadFallback,
} from './ponteEstudio';
import { applyManualEditPatch, manualEditDragPatch } from './sourcePatches';
import { buildDeckSlideThumbnail } from './miniaturasDeck';
type Selection = {
    id: string;
    kind: string;
    tag: string;
    text: string;
    style: Record<string, string>;
    notes?: string;
    filePath: string;
    selector?: string;
    label?: string;
    position?: { x: number; y: number; width: number; height: number };
    htmlHint?: string;
};
type Slide = {
    id: string;
    title: string;
    speakerNotes: string;
};
type Version = {
    id: string;
    version?: number;
    createdAt: string;
    promptSource: string;
    current?: boolean;
};
type Props = {
    url: string;
    arquivo: string;
    previewHref?: string;
    versions?: Version[];
    onPreparePreview: (html: string) => Promise<string>;
    onSave?: (html: string) => Promise<void>;
    onExport?: (format: 'html' | 'pdf' | 'pptx' | 'png', html: string) => Promise<void>;
    onRestore?: (id: string) => Promise<void>;
    onReadVersion?: (id: string) => Promise<string>;
    onComment?: (text: string, target?: Selection) => void;
};
// OD127–OD133: documento isolado em rota temporária; a bridge usa postMessage.
export default function EstudioArtefato({ url, arquivo, previewHref, versions = [], onPreparePreview,
    onSave, onExport, onRestore, onReadVersion, onComment }: Props) {
    const frame = useRef<HTMLIFrameElement>(null);
    const overrides = useRef<Record<string, unknown>>({});
    const [src, setSrc] = useState('');
    const [previewUrl, setPreviewUrl] = useState('');
    const [error, setError] = useState('');
    const [loaded, setLoaded] = useState(false);
    const [edit, setEdit] = useState(false);
    const [commenting, setCommenting] = useState(false);
    const sourceHtml = useRef('');
    const [patchedSource, setPatchedSource] = useState('');
    const [historicalHtml, setHistoricalHtml] = useState('');
    const [target, setTarget] = useState<Selection | null>(null);
    const [comment, setComment] = useState('');
    const [styleDraft, setStyleDraft] = useState<Record<string, string>>({});
    const [inspectOverrides, setInspectOverrides] = useState<
        Record<string, Record<string, string>>
    >({});
    const [slides, setSlides] = useState<Slide[]>([]);
    const [slide, setSlide] = useState(0);
    useEffect(() => {
        let live = true;
        setError('');
        setLoaded(false);
        setSrc('');
        setPreviewUrl('');
        fetch(url, { credentials: 'same-origin' })
            .then(async (response) => {
                if (!response.ok) {
                    throw new Error(`Prévia indisponível (${response.status})`);
                }
                return response.text();
            })
            .then((text) => {
                if (live) {
                    sourceHtml.current = text;
                    setPatchedSource('');
                    setInspectOverrides(parseInspectOverridesFromSource(text));
                    const baseHref = buildProjectAssetBaseHref(url, arquivo);
                    const document = buildFileVersionPreviewSrcDoc(text, {
                        baseHref,
                        resourceOrigin: window.location.origin,
                    });
                    setSrc(document);
                    onPreparePreview(document)
                        .then((preview) => { if (live) setPreviewUrl(preview); })
                        .catch((error: unknown) => {
                            if (live) setError(error instanceof Error ? error.message : String(error));
                        });
                }
            })
            .catch((error: unknown) => {
                if (live) setError(error instanceof Error ? error.message : String(error));
            });
        return () => { live = false; };
    }, [url, arquivo, onPreparePreview]);
    useEffect(() => {
        if (!src || loaded) return;
        return schedulePreviewLoadFallback(() => setLoaded(true), window);
    }, [src, loaded]);
    useEffect(() => {
        const receive = (event: MessageEvent) => {
            if (event.source !== frame.current?.contentWindow)
                return;
            const m = event.data;
            if (m.type === 'od-edit-select'
                || m.type === 'od-comment-target'
                || m.type === 'od:comment-target') {
                const selected = m.target || m;
                const normalized: Selection = {
                    id: selected.id || selected.elementId || '',
                    kind: selected.kind || 'text',
                    tag: selected.tag || selected.label || 'element',
                    text: selected.text || '',
                    style: selected.style || {},
                    filePath: arquivo,
                    selector: selected.selector,
                    label: selected.label,
                    position: selected.position,
                    htmlHint: selected.htmlHint,
                };
                setTarget(normalized);
                setStyleDraft(normalized.style);
            }
            if (m.type === 'od-edit-source-patch' && m.patch) {
                const result = applyManualEditPatch(patchedSource || sourceHtml.current, m.patch);
                if (result.ok) {
                    setPatchedSource(result.source);
                }
            }
            if (m.type === 'od-edit-drag-commit') {
                const patch = manualEditDragPatch(m);
                if (patch) {
                    const result = applyManualEditPatch(patchedSource || sourceHtml.current, patch);
                    if (result.ok) {
                        setPatchedSource(result.source);
                    }
                }
            }
            if (m.type === 'od-inspect-data' && m.target) {
                setTarget(m.target);
                setStyleDraft(m.target.style || {});
            }
            if (m.type === 'od:inspect-overrides' && m.overrides) {
                overrides.current = m.overrides;
            }
            if (m.type === 'od-deck-state' && Array.isArray(m.slides))
                setSlides(m.slides);
        };
        window.addEventListener('message', receive);
        frame.current?.contentWindow?.postMessage({ source: 'koema-estudio-host', type: 'od:deck-state' }, '*');
        frame.current?.contentWindow?.postMessage({
            source: 'koema-estudio-host',
            type: 'od:inspect-replay',
            overrides: overrides.current,
        }, '*');
        return () => window.removeEventListener('message', receive);
    }, [src, patchedSource]);
    useEffect(() => {
        if (!fileVersionPreviewOptions(arquivo, src, '').deck) return;
        const onKey = (event: KeyboardEvent) => {
            const active = document.activeElement;
            const editable = (target: EventTarget | null) => target instanceof HTMLElement
                && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
                    || target.isContentEditable);
            const action = resolveDeckKeyboardAction(event, {
                frameFocused: active === frame.current,
                targetEditable: editable(event.target),
                activeElementEditable: editable(active),
            });
            if (!action || !frame.current?.contentWindow) return;
            event.preventDefault();
            frame.current.contentWindow.postMessage({
                source: 'koema-estudio-host',
                type: 'od:slide',
                action,
            }, '*');
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [arquivo, src]);
    const send = (type: string, data: Record<string, unknown> = {}) => {
        frame.current?.contentWindow?.postMessage({
            source: 'koema-estudio-host',
            type,
            ...data,
        }, '*');
    };
    const aplicarEstilo = (property: string, value: string) => {
        setStyleDraft((draft) => ({ ...draft, [property]: value }));
        if (!target) return;
        setInspectOverrides((overrides) => ({
            ...overrides,
            [target.id]: { ...overrides[target.id], [property]: value },
        }));
        // OD081: od-edit-preview-style replaces the previous od:inspect-set protocol.
        send('od-edit-preview-style', {
            id: target.id,
            version: Date.now(),
            styles: { [property]: value },
        });
    };
    const resetarInspecao = () => {
        if (!target) return;
        setStyleDraft({});
        setInspectOverrides((overrides) => {
            const next = { ...overrides };
            delete next[target.id];
            return next;
        });
        send('od-edit-preview-style', {
            id: target.id,
            version: Date.now(),
            styles: {
                color: '',
                backgroundColor: '',
                fontFamily: '',
                fontSize: '',
                fontWeight: '',
                lineHeight: '',
                textAlign: '',
                margin: '',
                padding: '',
                borderRadius: '',
            },
        });
    };
    const slideThumbnails = useMemo(
        () => slides.map((_item, index) => buildDeckSlideThumbnail(src, index)),
        [slides, src],
    );
    const htmlAtual = () => patchedSource || cleanManualEditDocument(sourceHtml.current);
    const salvar = async () => {
        send('od-edit-text-finish');
        if ((!patchedSource && !Object.keys(inspectOverrides).length) || !onSave) return;
        await onSave(htmlAtual());
        setPatchedSource('');
    };
    const exportar = async (format: 'html' | 'pdf' | 'pptx' | 'png') => { if (onExport)
        await onExport(format, htmlAtual()); };
    const anexarComentario = () => {
        if (!comment.trim()) return;
        onComment?.(comment.trim(), target ? { ...target, filePath: arquivo } : undefined);
        setComment('');
        setCommenting(false);
        send('od:comment-mode', { active: false });
    };
    const setModoEdicao = () => {
        const next = !edit;
        setEdit(next);
        setCommenting(false);
        send('od-edit-mode', { enabled: next });
    };
    const setModoComentario = () => {
        const next = !commenting;
        setCommenting(next);
        setEdit(false);
        // Porta de apps/web/src/runtime/comment-bridge.ts:1.
        send('od:comment-mode', { enabled: next });
    };
    return <section className="est-artefato" aria-label="Editor e prévia do artefato">
    <div className="est-artefato-toolbar">
      <button type="button" aria-pressed={edit} onClick={setModoEdicao}>Edição manual</button>
      <button type="button" aria-pressed={commenting} onClick={setModoComentario}>Comentar</button>
      <button
        type="button"
        disabled={(!patchedSource && !Object.keys(inspectOverrides).length) || !onSave}
        onClick={() => void salvar()}
      >Salvar versão</button>
      {previewHref && <a href={previewHref} target="_blank" rel="noreferrer">Abrir prévia protegida</a>}
      {(['html', 'pdf', 'pptx', 'png'] as const).map((format) => (
        <button type="button" key={format} disabled={format === 'html' && !!patchedSource}
          title={format === 'html' && patchedSource ? 'Salve a versão antes de exportar o HTML autônomo.' : undefined}
          onClick={() => void exportar(format)}>
          {format.toUpperCase()}
        </button>
      ))}
      <span>{target ? `${target.tag} · ${target.id} · ${target.kind}` : arquivo}</span>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="est-artefato-layout">
      <div className="est-artefato-stage">
        <iframe
          ref={frame}
          title={`Prévia ${arquivo}`}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          src={previewUrl || undefined}
          srcDoc={previewUrl ? undefined : '<!doctype html>'}
          onLoad={() => {
            setLoaded(true);
            frame.current?.contentWindow?.postMessage({
                source: 'koema-estudio-host',
                type: 'od:deck-state',
            }, '*');
          }}
        />
        {src && !loaded && <p role="status">Carregando prévia…</p>}
        {slides.length > 0 && (
          <nav className="est-deck-rail" aria-label="Slides">
            {slides.map((s, i) => (
              <button
                key={s.id}
                className={i === slide ? 'ativo' : ''}
                onClick={() => {
                  setSlide(i);
                  send('od:inspect-replay', { slide: s.id });
                }}
              >
                <span className="thumbnail" aria-label={`Prévia do slide ${i + 1}`}>
                  {slideThumbnails[i] ? (
                    <iframe
                      title={`Miniatura: ${s.title || `Slide ${i + 1}`}`}
                      sandbox=""
                      tabIndex={-1}
                      srcDoc={slideThumbnails[i] || undefined}
                    />
                  ) : (
                    <span>{s.title.slice(0, 36)}</span>
                  )}
                </span>
                {i + 1}
              </button>
            ))}
          </nav>
        )}
      </div>
      <aside
        className="est-inspect-panel"
        data-testid={commenting ? undefined : 'inspect-panel'}
        aria-label="Painel de inspeção"
      >
        <h4>Inspeção</h4>
        {target && !commenting ? <>
          <p>{target.tag} · {target.kind} · {target.id}</p>
          <label>Cor do texto
            <input
              aria-label="Cor do texto"
              type="text"
              value={styleDraft.color || ''}
              onChange={(event) => aplicarEstilo('color', event.target.value)}
            />
          </label>
          <label>Cor de fundo
            <input
              aria-label="Cor de fundo"
              type="text"
              value={styleDraft.backgroundColor || ''}
              onChange={(event) => aplicarEstilo('backgroundColor', event.target.value)}
            />
          </label>
          <label>Fonte
            <input
              aria-label="Fonte"
              type="text"
              value={styleDraft.fontFamily || ''}
              onChange={(event) => aplicarEstilo('fontFamily', event.target.value)}
            />
          </label>
          <label>Tamanho da fonte (8–160 px)
            <input
              aria-label="Tamanho da fonte"
              type="range"
              min="8"
              max="160"
              step="1"
              value={styleDraft.fontSize || '16'}
              onChange={(event) => aplicarEstilo('fontSize', `${event.target.value}px`)}
            />
          </label>
          <label>Margem (0–120 px)
            <input
              aria-label="Margem"
              type="range"
              min="0"
              max="120"
              step="1"
              value={styleDraft.margin || '0'}
              onChange={(event) => aplicarEstilo('margin', `${event.target.value}px`)}
            />
          </label>
          <label>Espaçamento interno (0–120 px)
            <input
              aria-label="Espaçamento interno"
              type="range"
              min="0"
              max="120"
              step="1"
              value={styleDraft.padding || '0'}
              onChange={(event) => aplicarEstilo('padding', `${event.target.value}px`)}
            />
          </label>
          <label>Peso da fonte
            <select
              aria-label="Peso da fonte"
              value={styleDraft.fontWeight || '400'}
              onChange={(event) => aplicarEstilo('fontWeight', event.target.value)}
            >
              {['100', '300', '400', '500', '600', '700', '800', '900']
                .map((weight) => <option key={weight} value={weight}>{weight}</option>)}
            </select>
          </label>
          <label>Alinhamento
            <select
              aria-label="Alinhamento"
              value={styleDraft.textAlign || 'left'}
              onChange={(event) => aplicarEstilo('textAlign', event.target.value)}
            >
              {['left', 'center', 'right', 'justify']
                .map((align) => <option key={align} value={align}>{align}</option>)}
            </select>
          </label>
          <label>Raio da borda (0–120 px)
            <input
              aria-label="Raio da borda"
              type="range"
              min="0"
              max="120"
              step="1"
              value={styleDraft.borderRadius || '0'}
              onChange={(event) => aplicarEstilo('borderRadius', `${event.target.value}px`)}
            />
          </label>
          <div>
            <button type="button" onClick={resetarInspecao}>Redefinir elemento</button>
            <button type="button" onClick={() => setStyleDraft(target.style || {})}>
              Ler estilo atual
            </button>
          </div>
        </> : <p>Selecione um elemento na prévia.</p>}
        {slides.length > 0 && (
          <section className="est-speaker-notes">
            <h5>Notas do apresentador</h5>
            <span aria-label={buildSpeakerNotesSlideLabel(slide + 1, slides.length)}>
              {buildSpeakerNotesSlideLabel(slide + 1, slides.length)}
            </span>
            <p>{slides[slide]?.speakerNotes || 'Este slide ainda não tem notas.'}</p>
          </section>
        )}
        {versions.length > 0 && (
          <section className="est-versions">
            <h5>Versões do arquivo</h5>
            <ul>
              {[...versions].reverse().map((version) => (
                <li key={version.id}>
                  <span>
                    {version.version ? `v${version.version} · ` : ''}
                    {new Date(version.createdAt).toLocaleString('pt-BR')}
                    {' · '}{version.promptSource}{version.current ? ' · atual' : ''}
                  </span>
                  <button type="button" onClick={async () => {
                    if (!onReadVersion) return;
                    try {
                      setHistoricalHtml(await onReadVersion(version.id));
                    } catch (cause) {
                      setError(cause instanceof Error ? cause.message : String(cause));
                    }
                  }}>Ler versão</button>
                  <button
                    type="button"
                    onClick={() => void onRestore?.(version.id)}
                  >Restaurar</button>
                </li>
              ))}
            </ul>
            {historicalHtml && (
              <section aria-label="Fonte HTML histórica">
                <h5>Fonte histórica · somente leitura</h5>
                <pre>{historicalHtml}</pre>
              </section>
            )}
          </section>
        )}
        {commenting && (
          <section>
            <label>Comentário
              <textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={!comment.trim()}
              onClick={anexarComentario}
            >Anexar ao próximo pedido</button>
          </section>
        )}
      </aside>
    </div>
  </section>;
}
