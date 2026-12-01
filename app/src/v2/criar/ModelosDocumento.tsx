// N6 · galeria local de modelos de página: buscar, ver a prévia e criar a página pelo mesmo caminho da importação Markdown.
import { useEffect, useRef, useState } from 'react';
import { criarUltimaResposta } from '../ultimaResposta';
import { comToken } from '../api';
import type { PaginaMarkdown } from './ImportarMarkdown';

type Resumo = { id: string; titulo: string; descricao: string; etiquetas: string[]; blocos: number };
type Modelo = Omit<Resumo, 'blocos'> & { blocos: { tipo: string; texto: string; feita?: boolean }[] };
const NOME: Record<string, string> = { paragrafo: 'Parágrafo', subtitulo: 'Subtítulo', citacao: 'Citação', tarefa: 'Tarefa' };

export default function ModelosDocumento({ ocupado, criar }: { ocupado: boolean; criar: (pagina: PaginaMarkdown) => void }) {
  const [aberto, setAberto] = useState(false), [q, setQ] = useState(''), [itens, setItens] = useState<Resumo[] | null>(null);
  const [previa, setPrevia] = useState<Modelo | null>(null), [erro, setErro] = useState('');
  useEffect(() => {
    if (!aberto) return;
    let vale = true;
    const t = window.setTimeout(() => {
      comToken('/api/k/docs/modelos?q=' + encodeURIComponent(q.slice(0, 80))).then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(d => { if (vale) { setItens(d.itens); setErro(''); } }, () => { if (vale) setErro('Não foi possível ler os modelos.'); });
    }, 200);
    return () => { vale = false; window.clearTimeout(t); };
  }, [aberto, q]);
  const ultima = useRef(criarUltimaResposta()), abertoAgora = useRef(aberto); abertoAgora.current = aberto; // última resposta vence; a galeria fechada cancela o que estava a caminho
  async function ver(id: string) {
    const t = ultima.current.nova();
    try {
      const r = await comToken('/api/k/docs/modelo?id=' + encodeURIComponent(id));
      if (!ultima.current.vale(t)) return null;
      if (!r.ok) { setErro('Modelo não encontrado.'); return null; }
      const m = await r.json() as Modelo; if (!ultima.current.vale(t)) return null;
      setPrevia(m); return m;
    } catch { if (ultima.current.vale(t)) setErro('Não foi possível ler o modelo.'); return null; }
  }
  async function usar(id: string) {
    const m = previa?.id === id ? previa : await ver(id);
    if (!m || !abertoAgora.current) return; // resposta atrasada, outro modelo escolhido ou galeria fechada: não cria página
    criar({ titulo: m.titulo, blocos: m.blocos.map(b => ({ ...b, blockId: crypto.randomUUID() })) as PaginaMarkdown['blocos'] });
  }
  if (!aberto) return <button type="button" className="k-btn" onClick={() => setAberto(true)}>Modelos</button>;
  return <section className="docs-markdown-previa" aria-label="Modelos de página">
    <label className="docs-meta">Buscar modelos <input aria-label="Buscar modelos" value={q} maxLength={80} onChange={e => setQ(e.target.value)} /></label>
    {erro && <p className="docs-erro" role="alert">{erro}</p>}
    {itens && !itens.length && <p className="docs-meta">Nenhum modelo encontrado.</p>}
    <ul className="docs-modelos">{(itens ?? []).map(m => <li key={m.id} data-docs-modelo={m.id}>
      <strong>{m.titulo}</strong> <small className="docs-meta">{m.blocos} blocos · {m.etiquetas.join(', ')}</small>
      <p className="docs-meta">{m.descricao}</p>
      <button type="button" className="k-btn" aria-label={'Ver prévia: ' + m.titulo} onClick={() => void ver(m.id)}>Ver prévia</button>{' '}
      <button type="button" className="k-btn k-btn-primary" aria-label={'Usar este modelo: ' + m.titulo} disabled={ocupado} onClick={() => void usar(m.id)}>Usar este modelo</button>
      {previa?.id === m.id && <ol className="docs-meta" aria-label={'Prévia de ' + m.titulo}>{previa.blocos.map((b, i) => <li key={i}>{NOME[b.tipo] ?? b.tipo}{b.texto ? ': ' + b.texto : ''}</li>)}</ol>}
    </li>)}</ul>
    <button type="button" className="k-btn" onClick={() => { ultima.current.nova(); setAberto(false); setPrevia(null); }}>Fechar modelos</button>
  </section>;
}
