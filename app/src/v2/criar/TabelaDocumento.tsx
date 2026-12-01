import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MessageSquare, Plus, Trash2 } from 'lucide-react';
import ComentariosLinha from './ComentariosLinha';
import CalendarioTabelaDocumento from './CalendarioTabelaDocumento';
import QuadroTabelaDocumento, { ESTADOS_TABELA, estadoDeTabela, type EstadoTabela } from './QuadroTabelaDocumento';

export { estadoDeTabela } from './QuadroTabelaDocumento';

export type TabelaDados = {
  versao: 1 | 2;
  quadro?: { campoId: string };
  data: { campoId: string; rotulo: string } | null;
  linhas: { linhaId: string; titulo: string; data: string | null; estado?: EstadoTabela }[];
};

type Props = {
  acoesCsv?: ReactNode;
  indice: number;
  valor: TabelaDados;
  editavel: boolean;
  autoFoco: boolean;
  mudar: (fn: (atual: TabelaDados) => TabelaDados) => void;
  comentarios?: { docId: string; podeEscrever: boolean }; // N9: só na página aberta, não no histórico
};

export default function TabelaDocumento({ indice, valor, editavel, autoFoco, mudar, acoesCsv, comentarios }: Props) {
  const [comentando, setComentando] = useState<string | null>(null);
  const adicionarLinha = useRef<HTMLButtonElement>(null);
  const foco = useRef<HTMLInputElement>(null);
  const [focoId, setFocoId] = useState<string | null>(null);
  const [vista, setVista] = useState<'tabela' | 'calendario' | 'quadro'>('tabela');
  const mostraCalendario = vista === 'calendario' && !!valor.data;
  const mostraQuadro = vista === 'quadro' && !!valor.quadro;
  const nomeData = valor.data?.rotulo || 'Data';
  useEffect(() => {
    if (autoFoco) adicionarLinha.current?.focus({ preventScroll: true });
  }, [autoFoco]);
  useEffect(() => {
    if (focoId) foco.current?.focus({ preventScroll: true });
  }, [focoId]);

  function novaLinha() {
    const linhaId = crypto.randomUUID();
    mudar(t => t.linhas.length === 64 ? t : { ...t, linhas: [...t.linhas, { linhaId, titulo: '', data: null, ...(t.quadro ? { estado: 'a_fazer' as const } : {}) }] });
    setFocoId(linhaId);
  }

  function mudaLinha(linhaId: string, campo: 'titulo' | 'data', entrada: string) {
    mudar(t => ({ ...t, linhas: t.linhas.map(l => l.linhaId === linhaId ?
      { ...l, [campo]: campo === 'data' ? entrada || null : entrada } : l) }));
  }

  return <section className="docs-tabela" aria-label={'Tabela ' + indice}>
    <div className="docs-tabela-cabecalho">
      <strong>Tabela</strong>
      {acoesCsv}
      {(valor.data || valor.quadro) && <div className="docs-tabela-vistas" role="group" aria-label="Vista da tabela">
        <button type="button" className="k-btn" aria-pressed={!mostraCalendario && !mostraQuadro} onClick={() => setVista('tabela')}>Tabela</button>
        {valor.quadro && <button type="button" className="k-btn" aria-pressed={mostraQuadro} onClick={() => setVista('quadro')}>Quadro</button>}
        {valor.data && <button type="button" className="k-btn" aria-pressed={mostraCalendario} onClick={() => setVista('calendario')}>Calendário</button>}
      </div>}
      {editavel && !valor.data && <button type="button" className="k-btn" onClick={() => {
        mudar(t => t.data ? t : { ...t, data: { campoId: crypto.randomUUID(), rotulo: 'Data' } });
        setFocoId('coluna');
      }}>Adicionar coluna Data</button>}
      {editavel && !valor.quadro && <button type="button" className="k-btn" onClick={() => {
        const campoId = crypto.randomUUID();
        mudar(t => t.quadro ? t : { ...t, versao: 2, quadro: { campoId },
          linhas: t.linhas.map(l => ({ ...l, estado: 'a_fazer' })) });
        setVista('quadro');
      }}>Adicionar quadro de status</button>}
    </div>
    {valor.data && <label className="docs-tabela-propriedade">
      <span>Nome da coluna Data</span>
      <input type="text" ref={focoId === 'coluna' ? foco : undefined} maxLength={64}
        value={valor.data.rotulo} readOnly={!editavel} onChange={e => {
          const rotulo = e.target.value;
          mudar(t => t.data ? { ...t, data: { ...t.data, rotulo } } : t);
        }} />
    </label>}
    {mostraQuadro ? <QuadroTabelaDocumento linhas={valor.linhas} editavel={editavel} mudarEstado={(id, estado) => {
      if (!editavel || !estadoDeTabela(estado)) return;
      mudar(t => t.quadro ? { ...t, linhas: t.linhas.map(l => l.linhaId === id ? { ...l, estado } : l) } : t);
    }} /> : mostraCalendario ? <CalendarioTabelaDocumento linhas={valor.linhas} editavel={editavel}
      datar={(id, data) => mudaLinha(id, 'data', data)} /> : <>
    {valor.linhas.length === 0 && <p className="docs-meta">Sem linhas.</p>}
    {valor.linhas.length > 0 && <div className="docs-tabela-scroll">
      <table>
        <thead><tr>
          <th scope="col">Título</th>
          {valor.data && <th scope="col">{nomeData}</th>}
          {valor.quadro && <th scope="col">Estado</th>}
          {comentarios && <th scope="col"><span className="docs-tabela-sr">Comentários</span></th>}
          {editavel && <th scope="col"><span className="docs-tabela-sr">Ações</span></th>}
        </tr></thead>
        <tbody>{valor.linhas.map((l, i) => <tr key={l.linhaId}>
          <td><input type="text" maxLength={160} value={l.titulo}
            aria-label={'Linha ' + (i + 1) + ' · Título'} readOnly={!editavel}
            ref={focoId === l.linhaId ? foco : undefined} onChange={e => mudaLinha(l.linhaId, 'titulo', e.target.value)} /></td>
          {valor.data && <td><input type="date" min="0001-01-01" max="9999-12-31" value={l.data ?? ''}
            aria-label={'Linha ' + (i + 1) + ' · ' + nomeData} readOnly={!editavel}
            onChange={e => mudaLinha(l.linhaId, 'data', e.target.value)} /></td>}
          {valor.quadro && <td>{l.estado ? ESTADOS_TABELA[l.estado] : "—"}</td>}
          {comentarios && <td><button type="button" className="k-btn" aria-expanded={comentando === l.linhaId} aria-label={'Comentários da linha ' + (i + 1)}
            onClick={() => setComentando(comentando === l.linhaId ? null : l.linhaId)}><MessageSquare size={14} aria-hidden="true" /></button></td>}
          {editavel && <td><button type="button" className="k-btn" aria-label={'Remover linha ' + (i + 1)}
            onClick={() => {
              mudar(t => ({ ...t, linhas: t.linhas.filter(atual => atual.linhaId !== l.linhaId) }));
              adicionarLinha.current?.focus({ preventScroll: true });
            }}><Trash2 size={14} aria-hidden="true" /></button></td>}
        </tr>)}</tbody>
      </table>
      {comentarios && comentando && valor.linhas.some(l => l.linhaId === comentando) && <ComentariosLinha key={comentarios.docId + ':' + comentando} docId={comentarios.docId} linhaId={comentando}
        indice={valor.linhas.findIndex(l => l.linhaId === comentando) + 1} podeEscrever={comentarios.podeEscrever} />}
    </div>}
    {editavel && <button type="button" className="k-btn" ref={adicionarLinha} disabled={valor.linhas.length >= 64}
      onClick={novaLinha}><Plus size={15} aria-hidden="true" /> Adicionar linha</button>}
    </>}
  </section>;
}
