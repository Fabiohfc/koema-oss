import { useEffect, useRef, useState } from 'react';
import { comToken } from '../api';
import TabelaDocumento from './TabelaDocumento';
import type { Documento } from './Documentos';

type Revisao = { rev: number; titulo: string; atualizadoEm: string };
const api = '/api/k/docs/';
const positiva = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;
const tipo: Record<string, string> = { paragrafo: 'Parágrafo', subtitulo: 'Subtítulo', citacao: 'Citação', ia: 'Bloco de IA', tarefa: 'Tarefa', dobra: 'Dobra' }; // N2, N3, N4

type Props = {
  atual: Documento; ocupado: boolean; semEscrita: boolean; podeRestaurar: boolean;
  validar: (d: unknown, id: string, rev: number) => d is Documento;
  restaurar: (rev: number) => void; fechar: () => void;
};

export default function HistoricoDocumento({ atual, ocupado, semEscrita, podeRestaurar, validar, restaurar, fechar }: Props) {
  const [itens, setItens] = useState<Revisao[] | null>(null);
  const [antes, setAntes] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erroLista, setErroLista] = useState(false);
  const [erroPrevia, setErroPrevia] = useState(false);
  const [lendoPrevia, setLendoPrevia] = useState(false);
  const [previa, setPrevia] = useState<Documento | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const listaCtrl = useRef<AbortController | null>(null);
  const previaCtrl = useRef<AbortController | null>(null);
  const primeiro = useRef<HTMLButtonElement>(null);
  const confirmar = useRef<HTMLButtonElement>(null);
  const apiId = encodeURIComponent(atual.docId);

  async function listar(ancora?: number) {
    if (listaCtrl.current) return;
    const ctrl = new AbortController();
    listaCtrl.current = ctrl;
    setCarregando(true); setErroLista(false);
    try {
      const res = await comToken(api + 'historico?id=' + apiId + (ancora ? '&antes=' + ancora : ''), { signal: ctrl.signal });
      const d = await res.json();
      if (ctrl.signal.aborted) return;
      if (!res.ok || !Array.isArray(d.itens) || d.itens.length > 20 ||
          !d.itens.every((r: Revisao, i: number) => r && positiva(r.rev) &&
            r.rev < (i ? d.itens[i - 1].rev : (ancora ?? Infinity)) &&
            typeof r.titulo === 'string' && typeof r.atualizadoEm === 'string') ||
          (d.proximaAntes !== null && (!positiva(d.proximaAntes) || d.proximaAntes !== d.itens.at(-1)?.rev))) throw Error();
      setItens(anteriores => ancora ? [...(anteriores ?? []), ...d.itens] : d.itens);
      setAntes(d.proximaAntes);
    } catch { if (!ctrl.signal.aborted) setErroLista(true); }
    finally {
      if (listaCtrl.current === ctrl) { listaCtrl.current = null; setCarregando(false); }
    }
  }

  useEffect(() => {
    primeiro.current?.focus();
    void listar();
    return () => {
      listaCtrl.current?.abort(); listaCtrl.current = null;
      previaCtrl.current?.abort(); previaCtrl.current = null;
    };
    // A instância tem chave de documento e revisão corrente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (confirmando && podeRestaurar && !ocupado) confirmar.current?.focus(); }, [confirmando, podeRestaurar, ocupado]);

  async function visualizar(rev: number) {
    previaCtrl.current?.abort();
    const ctrl = new AbortController();
    previaCtrl.current = ctrl;
    setPrevia(null); setConfirmando(false); setErroPrevia(false); setLendoPrevia(true);
    try {
      const res = await comToken(api + 'ler?id=' + apiId + '&rev=' + rev, { signal: ctrl.signal });
      const d: unknown = await res.json();
      if (ctrl.signal.aborted) return;
      if (!res.ok || !validar(d, atual.docId, rev)) throw Error();
      setPrevia(d);
    } catch { if (!ctrl.signal.aborted) setErroPrevia(true); }
    finally {
      if (previaCtrl.current === ctrl) { previaCtrl.current = null; setLendoPrevia(false); }
    }
  }

  const bloqueio = !podeRestaurar || ocupado || !previa || previa.rev >= atual.rev;
  return <section className="docs-historico" aria-label="Histórico de revisões" onKeyDown={e => {
    if (e.key === 'Escape' && !ocupado) { e.preventDefault(); e.stopPropagation(); fechar(); }
  }}>
    <header className="docs-novos">
      <strong>Histórico de revisões</strong>
      <button className="k-btn" ref={primeiro} type="button" disabled={ocupado} onClick={fechar}>Fechar histórico</button>
    </header>
    {carregando && <p className="docs-meta" role="status">Carregando revisões…</p>}
    {erroLista && <p className="docs-erro" role="alert">Não foi possível listar as revisões. <button className="k-btn" type="button"
      disabled={carregando || ocupado} onClick={() => void listar(antes ?? undefined)}>Tentar listar novamente</button></p>}
    {itens?.length === 0 && !carregando && <p className="docs-meta">Nenhuma revisão encontrada.</p>}
    {!!itens?.length && <ul className="docs-historico-lista">
      {itens.map(r => <li key={r.rev}><button className="k-btn" type="button" disabled={ocupado}
        aria-label={'Visualizar revisão ' + r.rev} aria-pressed={previa?.rev === r.rev} onClick={() => void visualizar(r.rev)}>
        Revisão {r.rev}{r.rev === atual.rev ? ' · atual' : ''} · {r.titulo}
      </button> <time className="docs-meta" dateTime={r.atualizadoEm}>{new Date(r.atualizadoEm).toLocaleString('pt-BR')}</time></li>)}
    </ul>}
    {antes !== null && !erroLista && <button className="k-btn" type="button" disabled={carregando || ocupado}
      onClick={() => void listar(antes)}>Revisões anteriores</button>}
    {lendoPrevia && <p className="docs-meta" role="status">Abrindo prévia…</p>}
    {erroPrevia && <p className="docs-erro" role="alert">Não foi possível exibir esta revisão.</p>}
    {previa && <section className="docs-historico-previa" aria-label="Prévia da revisão">
      <h3>Revisão {previa.rev}</h3>
      <p><strong>{previa.titulo}</strong></p>
      {previa.blocos.map((b, i) => b.tipo === 'tabela' ? <TabelaDocumento key={b.blockId} indice={i + 1}
        valor={b.tabela} editavel={false} autoFoco={false} mudar={() => {}} /> :
        <div key={b.blockId}><small className="docs-meta">{tipo[b.tipo]}{b.tipo === 'tarefa' ? ('feita' in b && b.feita ? ' · feita' : ' · aberta') : ''}</small><p className="docs-historico-texto">{b.texto}</p>{b.tipo === 'dobra' && <p className="docs-historico-texto">{b.corpo}</p>}</div>)}
      {!semEscrita && <>
        <button className="k-btn" type="button" disabled={bloqueio} onClick={() => setConfirmando(true)}>Restaurar esta revisão</button>
        {confirmando && <div>
          <p className="docs-meta">Será criada uma nova revisão. O histórico anterior será mantido.</p>
          <div className="docs-novos">
            <button className="k-btn k-btn-primary" ref={confirmar} type="button" disabled={bloqueio}
              onClick={() => { if (!bloqueio) { setConfirmando(false); restaurar(previa.rev); } }}>Confirmar restauração</button>
            <button className="k-btn" disabled={ocupado} type="button" onClick={() => setConfirmando(false)}>Cancelar restauração</button>
          </div>
        </div>}
        {!podeRestaurar && !ocupado && <p className="docs-meta">Salve o rascunho ou reabra a revisão atual para restaurar.</p>}
      </>}
    </section>}
  </section>;
}
