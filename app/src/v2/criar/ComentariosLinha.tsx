// N9 · comentários persistentes na linha de uma tabela: lista em ordem e campo para comentar. Ficam fora das revisões da página.
import { useEffect, useState } from 'react';
import { comToken } from '../api';

type Comentario = { id: string; texto: string; em: number };

export default function ComentariosLinha({ docId, linhaId, indice, podeEscrever }: { docId: string; linhaId: string; indice: number; podeEscrever: boolean }) {
  const [itens, setItens] = useState<Comentario[] | null>(null), [texto, setTexto] = useState(''), [erro, setErro] = useState(''), [opId, setOpId] = useState(() => crypto.randomUUID());
  const carrega = () => comToken(`/api/k/docs/comentarios?id=${docId}&linha=${linhaId}`).then(r => r.ok ? r.json() : Promise.reject(r.status))
    .then(d => setItens(d.itens), () => setErro('Não foi possível ler os comentários.'));
  useEffect(() => { void carrega(); }, [docId, linhaId]); // eslint-disable-line react-hooks/exhaustive-deps -- recarrega só quando muda a linha
  async function comenta() {
    setErro('');
    const r = await comToken('/api/k/docs/comentar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ opId, docId, linhaId, texto }) });
    if (!r.ok) { setErro(r.status === 404 ? 'Salve a página antes de comentar uma linha nova.' : 'Não foi possível comentar.'); return; }
    setTexto(''); setOpId(crypto.randomUUID()); void carrega();
  }
  return <div className="docs-comentarios" role="region" aria-label={'Comentários da linha ' + indice} data-docs-comentarios={linhaId}>
    {!itens ? <p className="docs-meta">Lendo comentários…</p> : !itens.length ? <p className="docs-meta">Sem comentários.</p>
      : <ol>{itens.map(c => <li key={c.id} data-docs-comentario={c.id}><span>{c.texto}</span> <time className="docs-meta" dateTime={new Date(c.em).toISOString()}>{new Date(c.em).toLocaleString('pt-BR')}</time></li>)}</ol>}
    {podeEscrever && <form onSubmit={e => { e.preventDefault(); if (texto.trim()) void comenta(); }}>
      <label className="docs-meta">Novo comentário <textarea aria-label={'Novo comentário na linha ' + indice} rows={2} maxLength={2000} value={texto} onChange={e => setTexto(e.target.value)} /></label>
      <button className="k-btn" disabled={!texto.trim()}>Comentar</button>
    </form>}
    {erro && <p className="docs-erro" role="alert">{erro}</p>}
  </div>;
}
