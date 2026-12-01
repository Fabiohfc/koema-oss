import { useEffect, useRef, useState } from 'react';
import { ErroMarkdown, lerMarkdown, TETO_MARKDOWN } from './markdown-local';

export type PaginaMarkdown = { titulo: string; blocos: (ReturnType<typeof lerMarkdown>['blocos'][number] & { blockId: string })[] };

export default function ImportarMarkdown({ ocupado, criar }: { ocupado: boolean; criar: (pagina: PaginaMarkdown) => void }) {
  const seletor = useRef<HTMLInputElement | null>(null);
  const inicio = useRef<HTMLButtonElement | null>(null);
  const confirmar = useRef<HTMLButtonElement | null>(null);
  const leitura = useRef(0);
  const [previa, setPrevia] = useState<PaginaMarkdown | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => () => { leitura.current++; }, []);
  useEffect(() => { if (previa && !ocupado) confirmar.current?.focus(); }, [previa, ocupado]);

  function limpar() {
    leitura.current++;
    setPrevia(null); setErro('');
  }

  async function preparar(arquivo: File) {
    limpar();
    const esperada = leitura.current;
    try {
      if (arquivo.size > TETO_MARKDOWN) throw new ErroMarkdown('Markdown acima do limite de 48 KiB.');
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      if (leitura.current !== esperada) return;
      const pedido = lerMarkdown(bytes);
      setPrevia({ titulo: pedido.titulo, blocos: pedido.blocos.map(b => ({ ...b, blockId: crypto.randomUUID() })) });
    } catch (e) {
      if (leitura.current === esperada) setErro(e instanceof ErroMarkdown ? e.message : 'Não foi possível ler o arquivo Markdown.');
    }
  }

  return <>
    <input ref={seletor} type="file" hidden aria-label="Arquivo Markdown" accept=".md,.markdown,text/markdown"
      onChange={e => {
        const arquivo = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (arquivo && !ocupado) void preparar(arquivo);
      }} />
    <button className="k-btn" type="button" disabled={ocupado} ref={inicio}
      onClick={() => seletor.current?.click()}>Importar Markdown</button>
    {previa && <section className="docs-markdown-previa" aria-label="Prévia da importação Markdown">
      <strong>{previa.titulo}</strong>
      <p className="docs-meta">{previa.blocos.length} {previa.blocos.length === 1 ? 'bloco' : 'blocos'} · nova página editável</p>
      <p className="docs-meta">O arquivo foi lido. Só a confirmação cria a página.</p>
      <div className="docs-novos">
        <button className="k-btn k-btn-primary" type="button" ref={confirmar} disabled={ocupado}
          onClick={() => criar(previa)}>Criar página do Markdown</button>
        <button className="k-btn" type="button" disabled={ocupado}
          onClick={() => { limpar(); inicio.current?.focus(); }}>Cancelar importação</button>
      </div>
    </section>}
    {erro && <p role="alert" className="docs-erro">{erro}</p>}
  </>;
}
