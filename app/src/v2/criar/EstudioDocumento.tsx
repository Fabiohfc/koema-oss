import { useEffect, useState } from 'react';
import { erroLegivel, posta } from '../api';
import './estudio.css';

type Preview = {
    kind: string;
    title: string;
    sections: { title: string; lines: string[] }[];
};

// Porta de apps/web/src/components/FileViewer.tsx:7144.
export default function EstudioDocumento({ projeto, arquivo }: {
    projeto: string;
    arquivo: string;
}) {
    const [preview, setPreview] = useState<Preview | null>(null);
    const [erro, setErro] = useState('');
    useEffect(() => {
        let ativo = true;
        setPreview(null);
        setErro('');
        void (async () => {
            try {
                const response = await posta('estudio/document-preview', { projeto, nome: arquivo });
                const body = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error((body as { erro?: string }).erro || 'Prévia indisponível.');
                if (ativo) setPreview(body as Preview);
            } catch (error) {
                if (ativo) setErro(erroLegivel(error));
            }
        })();
        return () => { ativo = false; };
    }, [projeto, arquivo]);
    return <section className="est-documento" aria-label="Prévia do documento" data-document-preview>
      <header><strong>{arquivo}</strong>{preview && <span>{preview.kind}</span>}</header>
      {erro ? <p role="alert">{erro}</p> : !preview ? <p role="status">Lendo documento…</p> : <article>
        <h3>{preview.title}</h3>
        {preview.sections.map((section, index) => <section key={`${section.title}-${index}`}>
          <h4>{section.title}</h4>
          {section.lines.map((line, lineIndex) => <p key={`${lineIndex}-${line}`}>{line}</p>)}
        </section>)}
      </article>}
    </section>;
}
