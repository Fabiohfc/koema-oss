import { useEffect, useRef, useState, type DragEvent } from 'react';
import { GripVertical } from 'lucide-react';
import type { TabelaDados } from './TabelaDocumento';

export const ESTADOS_TABELA = { a_fazer: 'A fazer', em_curso: 'Em curso', concluido: 'Concluído' } as const;
export type EstadoTabela = keyof typeof ESTADOS_TABELA;
export const estadoDeTabela = (v: unknown): v is EstadoTabela =>
  typeof v === 'string' && Object.hasOwn(ESTADOS_TABELA, v);

type Props = {
  linhas: TabelaDados['linhas'];
  editavel: boolean;
  mudarEstado: (id: string, destino: EstadoTabela) => void;
};
const MIME_LINHA = 'application/x-koema-tabela-linha';
const colunas = (Object.keys(ESTADOS_TABELA) as EstadoTabela[]);
const nome = (t: string) => t.trim() || 'Sem título';

export default function QuadroTabelaDocumento({ linhas, editavel, mudarEstado }: Props) {
  const arrastada = useRef<string | null>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const [foco, focar] = useState<string | null>(null);
  const [aviso, avisar] = useState('');
  useEffect(() => {
    if (!editavel) arrastada.current = null;
    if (foco) {
      if (editavel) cards.current.get(foco)?.focus({ preventScroll: true });
      focar(null);
    }
  }, [editavel, foco, linhas]);

  function mover(id: string, destino: EstadoTabela) {
    const l = linhas.find(x => x.linhaId === id);
    if (!editavel || !l || l.estado === destino || !estadoDeTabela(destino)) return;
    mudarEstado(id, destino);
    avisar(nome(l.titulo) + ' · ' + ESTADOS_TABELA[destino]);
    focar(id);
  }

  function permite(e: DragEvent<HTMLElement>, destino: EstadoTabela) {
    return editavel && !!arrastada.current && e.dataTransfer.types.includes(MIME_LINHA) &&
      linhas.some(l => l.linhaId === arrastada.current && l.estado !== destino);
  }

  return <div className="docs-quadro">
    {linhas.length === 0 && <p className="docs-meta">Nenhuma linha. Adicione uma na vista Tabela.</p>}
    <p className="docs-meta" role="status">{aviso || (editavel && linhas.length ? 'Arraste o cartão ou escolha o novo estado. Salve para gravar.' : '')}</p>
    <div className="docs-quadro-grade">
      {colunas.map(estado => <section key={estado} className="docs-quadro-coluna" aria-label={ESTADOS_TABELA[estado]}
        onDragOver={e => {
          if (!permite(e, estado)) return;
          e.preventDefault(); e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={e => {
          if (!permite(e, estado)) return;
          e.preventDefault(); e.stopPropagation();
          const id = arrastada.current;
          arrastada.current = null;
          if (id && e.dataTransfer.getData(MIME_LINHA) === id) mover(id, estado);
        }}>
        <strong>{ESTADOS_TABELA[estado]}</strong>
        {linhas.map((l, indice) => l.estado === estado ? <article key={l.linhaId} className="docs-quadro-cartao"
          role="group" aria-label={nome(l.titulo) + ' · linha ' + (indice + 1)} tabIndex={-1}
          ref={el => { if (el) cards.current.set(l.linhaId, el); else cards.current.delete(l.linhaId); }}
          draggable={editavel}
          onDragStart={e => {
            if (!editavel) return;
            e.stopPropagation();
            arrastada.current = l.linhaId;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(MIME_LINHA, l.linhaId);
          }}
          onDragEnd={e => { arrastada.current = null; e.stopPropagation(); }}>
          <span className="docs-quadro-titulo">{editavel && <GripVertical size={14} aria-hidden="true" />}{nome(l.titulo)}</span>
          {editavel && <div className="docs-quadro-acoes" role="group" aria-label={'Mover linha ' + (indice + 1)}>
            {colunas.filter(c => c !== estado).map(c => <button type="button" className="k-btn" key={c} aria-label={'Mover para ' + ESTADOS_TABELA[c]}
              onClick={() => mover(l.linhaId, c)}>{ESTADOS_TABELA[c]}</button>)}
          </div>}
        </article> : null)}
      </section>)}
    </div>
  </div>;
}
