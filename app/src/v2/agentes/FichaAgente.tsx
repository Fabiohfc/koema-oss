import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import AvatarVivo from './AvatarVivo';
import { LinhaPessoa } from './ConversaAgente';
import { fichaDe } from './fichas';
import './ficha-agente.css';

export default function FichaAgente({ id, aoFechar }: { id: string; aoFechar: () => void }) {
    const ficha = fichaDe(id);
    const dialogo = useRef<HTMLDialogElement>(null);
    const titulo = useId();
    useEffect(() => {
        const antes = document.activeElement as HTMLElement | null;
        const el = dialogo.current;
        el?.showModal(); // diálogo nativo: fundo inerte e foco preso no modal
        return () => { el?.close(); if (antes?.isConnected) antes.focus(); };
    }, []);
    if (!ficha) return null;
    return createPortal(<dialog ref={dialogo} className="ficha-agente k-shell" aria-labelledby={titulo}
        onCancel={(e) => { e.preventDefault(); e.stopPropagation(); aoFechar(); }}
        onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); aoFechar(); }
            // Há uma única ação no diálogo. Mantém o ciclo de Tab nela, inclusive ao voltar com Shift.
            if (e.key === 'Tab') { e.preventDefault(); dialogo.current?.querySelector('button')?.focus(); }
        }}>
        <div className="ficha-agente-fechar"><button type="button" autoFocus className="k-btn k-btn-sm" onClick={aoFechar}>Fechar ficha</button></div>
        <header className="ficha-agente-topo">
            <AvatarVivo id={ficha.id} nome={ficha.nome} tamanho={112} />
            <h2 id={titulo}>{ficha.nome}</h2><p>{ficha.papel}</p>
        </header>
        <section><h3>Quem é</h3><p>{ficha.quem}</p></section>
        <section><h3>De onde vem a inspiração</h3>
            {ficha.inspiracao ? <dl>{([
                ['Animal', ficha.inspiracao.animal], ['Figura do folclore', ficha.inspiracao.folclore], ['Profissão de hoje', ficha.inspiracao.profissao],
            ] as const).map(([rotulo, parte]) => <div key={rotulo}><dt>{rotulo}</dt><dd><strong>{parte.nome}</strong> · {parte.motivo}</dd></div>)}</dl> : <p>{ficha.origem}</p>}
        </section>
        <section><h3>Como foi feito</h3>{ficha.comoFoiFeito.map((p) => <p key={p}>{p}</p>)}</section>
        <section><h3>Como chamar</h3><p>{ficha.chamar}</p></section>
    </dialog>, document.body);
}

/** Entrada reutilizável: apenas abre a ficha, sem disparar pedidos nem alterar o colega. */
export function EntradaFicha({ id, children }: { id: string; children: ReactNode }) {
    const [aberta, setAberta] = useState(false);
    const ficha = fichaDe(id);
    if (!ficha) return <>{children}</>;
    return <><button type="button" className="ficha-agente-entrada" aria-label={`Ver ficha de ${ficha.nome}`} aria-haspopup="dialog" onClick={() => setAberta(true)}>{children}</button>
        {aberta && <FichaAgente id={id} aoFechar={() => setAberta(false)} />}</>;
}

/** Na lista, avatar/nome abrem a ficha; a ação de conversar continua independente. */
export function LinhaFicha(props: ComponentProps<typeof LinhaPessoa>) {
    if (!fichaDe(props.id)) return <LinhaPessoa {...props} />;
    return <div className="av-pessoa ficha-agente-linha">
        <EntradaFicha id={props.id}><AvatarVivo id={props.id} nome={props.nome} estado={props.estado} tamanho={52} /><span>{props.nome}</span></EntradaFicha>
        <button type="button" className="ficha-agente-conversar" aria-pressed={props.selecionada} onClick={props.aoAbrir}>
            <span>Conversar com {props.nome}</span>{props.papel && <span className="av-papel">{props.papel}</span>}<span className="av-previa">{props.previa}</span>{props.hora && <span className="av-hora">{props.hora}</span>}
        </button>
    </div>;
}
