import { useEffect, useRef, useState } from 'react';
import { comToken } from '../api';

type Versao = { id: string; versao: number; em: number; sha256: string; atual: boolean };
type Lista = { versoes: Versao[]; truncado: boolean };
type Fonte = { versao: Versao; html: string };

export default function HistoricoHtmlProjeto({ id, nome }: { id: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<Lista | null>(null);
  const [fonte, setFonte] = useState<Fonte | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState('');
  const pedido = useRef<AbortController | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const fecharBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => () => pedido.current?.abort(), []);
  useEffect(() => { if (aberto) fecharBtn.current?.focus(); }, [aberto]);

  async function ler(v?: Versao) {
    pedido.current?.abort();
    const ctrl = new AbortController();
    pedido.current = ctrl;
    setFonte(null); setErro(''); setLendo(true);
    if (!v) setLista(null);
    try {
      const q = new URLSearchParams({ id, nome });
      if (v) q.set('revId', v.id);
      const res = await comToken('/api/k/d/projetos/' + (v ? 'versao?' : 'versoes?') + q, { signal: ctrl.signal, redirect:'error' });
      if (!res.ok) throw Error();
      const d = await res.json();
      if (ctrl.signal.aborted) return;
      if (v) {
        if (d.versao?.id !== v.id || d.versao.versao !== v.versao || d.versao.sha256 !== v.sha256 || typeof d.html !== 'string') throw Error();
        setFonte(d);
      } else {
        if (!Array.isArray(d.versoes) || d.versoes.length > 40 || typeof d.truncado !== 'boolean') throw Error();
        setLista(d);
      }
    } catch {
      if (!ctrl.signal.aborted) setErro(v ? 'Não foi possível conferir esta versão.' : 'Não foi possível listar o histórico.');
    } finally {
      if (pedido.current === ctrl && !ctrl.signal.aborted) setLendo(false);
    }
  }

  function fechar() {
    pedido.current?.abort();
    setAberto(false); setLista(null); setFonte(null); setErro(''); setLendo(false);
    botao.current?.focus();
  }
  return <>
    <button type="button" className="k-btn" ref={botao} aria-expanded={aberto}
      onClick={() => { if (aberto) fechar(); else { setAberto(true); void ler(); } }}>Histórico HTML</button>
    {aberto && <section className="pc-historico-html" aria-label="Histórico HTML" onKeyDown={e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); }
    }}>
      <div className="pc-acoes"><strong>{nome}</strong><button ref={fecharBtn} type="button" className="k-btn" onClick={fechar}>Fechar histórico</button></div>
      <p className="criar-suave">Versões do OpenDesign. A numeração da prévia da Koema é separada.</p>
      {lendo && <p role="status" className="criar-suave">Consultando histórico…</p>}
      {erro && <p role="alert" className="criar-erro">{erro}</p>}
      {lista?.truncado && <p className="criar-suave">A lista mostra as 40 versões mais recentes.</p>}
      {lista?.versoes.length === 0 && <p className="criar-suave">Este arquivo ainda não tem versões registradas.</p>}
      {!!lista?.versoes.length && <ul>{lista.versoes.map(v => <li key={v.id}>
        <button type="button" className="k-btn" aria-label={'Visualizar versão ' + v.versao}
          aria-pressed={fonte?.versao.id === v.id} onClick={() => void ler(v)}>
          Versão {v.versao}{v.atual ? ' · Atual' : ''}
        </button> <time className="criar-suave" dateTime={new Date(v.em).toISOString()}>{new Date(v.em).toLocaleString('pt-BR')}</time>
      </li>)}</ul>}
      {fonte && <div>
        <h4>Fonte da versão {fonte.versao.versao}</h4>
        <p className="criar-suave">Somente leitura · SHA-256 <code>{fonte.versao.sha256}</code></p>
        <pre aria-label="Fonte HTML histórica" tabIndex={0}>{fonte.html}</pre>
      </div>}
    </section>}
  </>;
}
