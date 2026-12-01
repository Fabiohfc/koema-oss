import { classificarFalha } from '../../servidor/harness/falhas.mjs';

export interface FalhaModelo {
    tipo: string;
    titulo: string;
    orientacao: string;
    acao: string;
    podeRepetir: boolean;
}

export default function FalhaResposta({ erro, falha, compactar, nova }: {
    erro: string | null; falha?: FalhaModelo; compactar?: () => void; nova?: () => void;
}) {
    const motivo = falha || classificarFalha(erro);
    return <section role="alert" data-falha-modelo={motivo.tipo} className="mt-3 rounded-k-md border border-koema-line/15 p-3 space-y-2">
        <p className="text-k-sm font-semibold text-koema-text">{motivo.titulo}</p>
        <p className="text-k-sm text-koema-muted">{motivo.orientacao}</p>
        <div className="flex flex-wrap gap-2">
            {['modelo', 'contexto'].includes(motivo.acao) && <button className="k-btn k-btn-sm" onClick={() => window.dispatchEvent(new Event('koema:escolher-modelo'))}>Escolher modelo</button>}
            {motivo.acao === 'contexto' && compactar && <button className="k-btn k-btn-sm" onClick={compactar}>Compactar contexto</button>}
            {motivo.tipo === 'privacidade' && nova && <button className="k-btn k-btn-sm" onClick={nova}>Nova conversa sem este contexto</button>}
        </div>
        {erro && <details className="text-k-xs text-koema-muted"><summary>Detalhe da interrupção</summary><p className="mt-1 whitespace-pre-wrap break-words">{erro}</p></details>}
    </section>;
}
