// R2 · OpenBot como colega da Sala: a ficha "O que já funciona" (só as funções provadas, com recibo) e, abaixo, a vista integrada do
// OpenBot, onde estão os bots dele e a Koema entra como agente. A conversa com os bots é dentro da vista; a Sala não manda texto a ele.
import { useEffect, useState } from 'react';
import OpenBot from './OpenBot';
import { FALTAM_OPENBOT, FUNCOES_OPENBOT } from './openbotFuncoes';

export default function OpenBotColega() {
    const ponte = window.koemaOpenBot;
    const [noAr, setNoAr] = useState<boolean | null>(null);
    useEffect(() => {
        if (!ponte) return;
        let fim = false;
        const le = () => { void ponte.estado().then((e) => { if (!fim) setNoAr(!!e?.noAr); }, () => { if (!fim) setNoAr(false); }); };
        le(); const t = window.setInterval(le, 10_000);
        return () => { fim = true; window.clearInterval(t); };
    }, [ponte]);
    return <div className="flex flex-col gap-3 min-h-0 p-3">
        <section data-openbot-funcoes aria-labelledby="openbot-funcoes-titulo" className="rounded-k-md border border-koema-line/[0.12] p-3">
            <h3 id="openbot-funcoes-titulo" className="text-k-sm font-medium">O que já funciona com o OpenBot</h3>
            <p className="k-meta">{!ponte ? 'Os bots do OpenBot abrem no aplicativo Koema deste computador.' : noAr === null ? 'Conferindo se o OpenBot está no ar…' : noAr ? 'OpenBot no ar neste computador.' : 'OpenBot ainda não está no ar: ele sobe quando a vista abaixo abre.'}</p>
            <ul className="mt-2 grid gap-1.5">{FUNCOES_OPENBOT.map((f) => <li key={f.nome} data-funcao-openbot className="text-k-sm">
                <span className="font-medium">✓ {f.nome}</span> <span className="k-meta">· {f.detalhe} · {f.recibo}</span></li>)}</ul>
            <details className="mt-2"><summary className="k-meta cursor-pointer">Ainda não funciona</summary>
                <ul className="mt-1 grid gap-1">{FALTAM_OPENBOT.map((f) => <li key={f} data-falta-openbot className="k-meta">{f}</li>)}</ul></details>
        </section>
        <OpenBot />
    </div>;
}
