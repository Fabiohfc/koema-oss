import type { ReactNode } from 'react';
import Avatar from './Avatar';
import type { EstadoVivo } from './modelo';

export function LinhaPessoa({ id, nome, papel, previa, hora, estado, selecionada, aoAbrir }: {
    id: string; nome: string; papel: string; previa: string; hora?: string; estado: EstadoVivo; selecionada: boolean; aoAbrir: () => void;
}) {
    return <button type="button" className="av-pessoa" aria-pressed={selecionada} onClick={aoAbrir}>
        <Avatar id={id} nome={nome} estado={estado} /><span className="av-pessoa-texto">
            <span className="av-nome"><b title={nome}>{nome}</b>{papel && <span className="av-papel" title={papel}>{papel}</span>}{hora && <span className="av-hora">{hora}</span>}</span>
            <span className="av-previa">{previa}</span>
        </span>
    </button>;
}
export function Bolha({ nome, dono = false, children }: { nome: string; dono?: boolean; children: ReactNode }) {
    return <div className={`av-fala ${dono ? 'av-dono' : ''}`}><span className="av-legenda">{nome}</span><div className="av-bolha">{children}</div></div>;
}
