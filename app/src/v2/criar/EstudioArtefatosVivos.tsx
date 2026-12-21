import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { pega, posta } from '../api';

type LiveArtifact = {
    id: string;
    title: string;
    refreshStatus: 'idle' | 'running' | 'succeeded' | 'failed';
    updatedAt: string;
    lastRefreshedAt?: string;
};

type Preview = { html: string; code: string; data: Record<string, unknown> };
type RefreshEvent = { id: string; step: string; status: string; startedAt: string };
type Tab = 'preview' | 'code' | 'data' | 'history';

async function parseResponse<T>(response: Response): Promise<T> {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error((data as { erro?: string }).erro || `recusado (${response.status})`);
    }
    return data as T;
}

function refreshErrorMessage(error: unknown): string {
    // porta de apps/web/src/components/FileViewer.tsx:2666-2672.
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('LIVE_ARTIFACT_REFRESH_UNAVAILABLE')
        || message.includes('Refresh is disabled for this artifact source')) {
        return 'Ainda não há fonte de atualização somente leitura aprovada.';
    }
    return message;
}

export default function EstudioArtefatosVivos({ projeto }: { projeto: string }) {
    const [items, setItems] = useState<LiveArtifact[]>([]);
    const [previews, setPreviews] = useState<Record<string, Preview>>({});
    const [history, setHistory] = useState<Record<string, RefreshEvent[]>>({});
    const [running, setRunning] = useState<string[]>([]);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [tabs, setTabs] = useState<Record<string, Tab>>({});

    const carregar = useCallback(async () => {
        const list = await pega<LiveArtifact[]>(
            `estudio/live-artifacts?projeto=${encodeURIComponent(projeto)}`,
        );
        setItems(list);
        const [loadedPreviews, loadedHistory] = await Promise.all([
            Promise.all(list.map(async (item) => {
                try {
                    const preview = await pega<Preview>(
                        `estudio/live-artifacts/preview?projeto=${encodeURIComponent(projeto)}`
                        + `&artifactId=${encodeURIComponent(item.id)}`,
                    );
                    return [item.id, preview] as const;
                }
                catch {
                    return [item.id, { html: '', code: '', data: {} }] as const;
                }
            })),
            Promise.all(list.map(async (item) => {
                try {
                    const rows = await pega<RefreshEvent[]>(
                        `estudio/live-artifacts/refreshes?projeto=${encodeURIComponent(projeto)}`
                        + `&artifactId=${encodeURIComponent(item.id)}`,
                    );
                    return [item.id, rows] as const;
                }
                catch {
                    return [item.id, []] as const;
                }
            })),
        ]);
        setPreviews(Object.fromEntries(loadedPreviews));
        setHistory(Object.fromEntries(loadedHistory));
    }, [projeto]);

    useEffect(() => { void carregar(); }, [carregar]);

    const atualizar = async (artifactId: string) => {
        setRunning((current) => current.includes(artifactId) ? current : [...current, artifactId]);
        setErrors((current) => ({ ...current, [artifactId]: '' }));
        try {
            const response = await posta('estudio/live-artifacts/refresh', { projeto, artifactId });
            await parseResponse(response);
            await carregar();
        }
        catch (error) {
            setErrors((current) => ({ ...current, [artifactId]: refreshErrorMessage(error) }));
            await carregar();
        }
        finally {
            setRunning((current) => current.filter((id) => id !== artifactId));
        }
    };

    if (!items.length) return null;
    return <section className="est-recursos" aria-label="Artefatos vivos">
      <h3>Artefatos vivos</h3>
      {items.map((item) => {
          const isRunning = running.includes(item.id) || item.refreshStatus === 'running';
          const failed = item.refreshStatus === 'failed';
          const activeTab = tabs[item.id] || 'preview';
          const preview = previews[item.id];
          const tab = (id: Tab, label: string) => <button type="button" role="tab"
            aria-selected={activeTab === id} key={id} onClick={() => setTabs((current) => ({
                ...current, [item.id]: id,
            }))}>{label}</button>;
          return <article key={item.id} className="est-corrida" data-refresh-status={item.refreshStatus}>
            <header><strong>{item.title}</strong><span>Versão atualizada: {item.lastRefreshedAt || 'ainda não'}</span></header>
            {isRunning && <p role="status">Atualização em andamento…</p>}
            {/* porta de apps/web/src/components/FileViewer.tsx:2352-2353,2585-2590. */}
            {!isRunning && item.refreshStatus === 'succeeded'
                && <p role="status">Atualização concluída.</p>}
            {!isRunning && failed && <p role="alert">A última atualização falhou.</p>}
            {errors[item.id] && <p role="alert">{errors[item.id]}</p>}
            <button type="button" disabled={isRunning}
              onClick={() => void atualizar(item.id)}>
              <RefreshCw size={15}/>{isRunning ? 'Atualizando…' : 'Atualizar'}
            </button>
            <div role="tablist" aria-label={`Visualização ${item.title}`}>
              {tab('preview', 'Prévia')}{tab('code', 'Código')}
              {tab('data', 'Dados')}{tab('history', 'Histórico')}
            </div>
            {activeTab === 'preview' && preview?.html
                && <iframe title={`Prévia ${item.title}`} sandbox="allow-scripts"
                    referrerPolicy="no-referrer" srcDoc={preview.html} />}
            {activeTab === 'code' && <pre aria-label={`Código ${item.title}`}>{preview?.code || ''}</pre>}
            {activeTab === 'data' && <pre aria-label={`Dados ${item.title}`}>
                {JSON.stringify(preview?.data || {}, null, 2)}
            </pre>}
            {activeTab === 'history' && <ol aria-label={`Histórico ${item.title}`}>
              {(history[item.id] || []).map((event, index) => <li key={`${event.id}-${index}`}>
                {event.step} · {event.status} · {event.startedAt}
              </li>)}
            </ol>}
          </article>;
      })}
    </section>;
}
