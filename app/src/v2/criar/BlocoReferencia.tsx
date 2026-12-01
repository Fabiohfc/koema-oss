// N8 · referência navegável a uma tabela de outra página: o bloco guarda só o endereço; o nome e a contagem vêm da revisão atual do destino
// (GET docs/referencia). Nunca desenha a grade: "Abrir tabela" navega para a página de origem.
import { useEffect, useState } from 'react';
import { comToken } from '../api';

export type BlocoRef = { blockId: string; tipo: 'referencia'; texto: string; ref: { docId: string; blockId: string } };
type Resolvida = { titulo: string; linhas: number };

export default function BlocoReferencia({ b, indice }: { b: BlocoRef; indice: number }) {
  const [r, setR] = useState<Resolvida | null | 'falha'>(null);
  useEffect(() => {
    let vale = true;
    comToken(`/api/k/docs/referencia?id=${b.ref.docId}&bloco=${b.ref.blockId}`).then(x => x.ok ? x.json() : Promise.reject(x.status))
      .then(d => { if (vale) setR(d); }, () => { if (vale) setR('falha'); });
    return () => { vale = false; };
  }, [b.ref.docId, b.ref.blockId]);
  return <div className="docs-referencia" data-docs-referencia={r === 'falha' ? 'indisponivel' : r ? 'ok' : 'lendo'} aria-label={'Referência a tabela ' + indice}>
    {r === 'falha' ? <span>Tabela indisponível</span> : !r ? <span className="docs-meta">Lendo a tabela…</span>
      : <><span>Tabela · «{r.titulo}» · {r.linhas} linhas</span> <a className="k-btn" href={'#/criar/documentos/' + b.ref.docId}>Abrir tabela</a></>}
  </div>;
}

/** Escolher uma tabela de outra página (só cabeçalho: lista de páginas + blocos do N5, sem linhas). */
export function EscolherTabela({ atual, escolher, fechar }: { atual: string; escolher: (ref: BlocoRef['ref']) => void; fechar: () => void }) {
  const [opcoes, setOpcoes] = useState<{ docId: string; titulo: string; blockId: string }[] | null>(null), [erro, setErro] = useState('');
  useEffect(() => {
    let vale = true;
    (async () => {
      const achadas: { docId: string; titulo: string; blockId: string }[] = [];
      // pagina a lista de páginas e os blocos de cada página até o fim (tetos: 10 x 100 páginas, 20 x 100 blocos por página)
      let cl: string | null = null;
      for (let pl = 0; pl < 10 && vale; pl++) {
        const l: { itens: { docId: string; titulo: string }[]; proximoCursor?: string | null } = await comToken('/api/k/docs/listar?limite=100' + (cl ? '&cursor=' + encodeURIComponent(cl) : '')).then(x => x.ok ? x.json() : Promise.reject(x.status));
        for (const it of l.itens.filter(x => x.docId !== atual)) {
          let cb: string | null = null;
          for (let pb = 0; pb < 20 && vale; pb++) {
            const bl: { resultados: { blockId: string; tipo: string }[]; proximoCursor?: string | null } = await comToken(`/api/k/docs/blocos?id=${it.docId}&limite=100` + (cb ? '&cursor=' + encodeURIComponent(cb) : '')).then(x => x.ok ? x.json() : { resultados: [], proximoCursor: null });
            for (const x of bl.resultados) if (x.tipo === 'tabela') achadas.push({ docId: it.docId, titulo: it.titulo, blockId: x.blockId });
            cb = bl.proximoCursor ?? null; if (!cb) break;
          }
        }
        cl = l.proximoCursor ?? null; if (!cl) break;
      }
      if (vale) setOpcoes(achadas);
    })().catch(() => { if (vale) setErro('Não foi possível listar as tabelas.'); });
    return () => { vale = false; };
  }, [atual]);
  return <section className="docs-markdown-previa" aria-label="Escolher tabela">
    {erro && <p className="docs-erro" role="alert">{erro}</p>}
    {!opcoes ? <p className="docs-meta">Procurando tabelas nas outras páginas…</p> : !opcoes.length ? <p className="docs-meta">Nenhuma tabela em outras páginas.</p>
      : <ul className="docs-modelos">{opcoes.map(o => <li key={o.blockId}><button type="button" className="k-btn" onClick={() => escolher({ docId: o.docId, blockId: o.blockId })}>Tabela de «{o.titulo}»</button></li>)}</ul>}
    <button type="button" className="k-btn" onClick={fechar}>Cancelar</button>
  </section>;
}
