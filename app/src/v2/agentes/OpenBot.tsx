import { useEffect, useRef, useState } from 'react';
import { observarTemaIntegrado } from '../../integracoes/observarTema';
import { manda } from '../api';

/** OpenBot (nightly-labs, openbot.run) dentro da aba Agentes: a própria Koema sobe o OpenBot neste computador (só 127.0.0.1),
 *  mostra a interface dele numa vista isolada com o tema do app e entra lá como agente (ACP). Mesmo desenho do OpenDesign. */
export default function OpenBot() {
    const ponte = window.koemaOpenBot;
    const area = useRef<HTMLDivElement>(null);
    const [erro, setErro] = useState('');
    const [pronto, setPronto] = useState(false);
    const [tentativa, setTentativa] = useState(0);
    useEffect(() => {
        if (!ponte || !area.current) return;
        const id = crypto.randomUUID();
        let terminou = false, abriu = false;
        setErro(''); setPronto(false);
        const desobservarTema = observarTemaIntegrado(tema => { void ponte.tema(tema).catch(falha => { if (!terminou) setErro(String(falha)); }); });
        const medir = () => {
            if (terminou || !abriu || !area.current) return;
            const caixa = area.current.getBoundingClientRect();
            ponte.posicionar({ id, x: caixa.left, y: caixa.top, width: caixa.width, height: caixa.height,
                oculto: document.hidden || !!document.querySelector('[aria-modal="true"]') });
        };
        const resize = new ResizeObserver(medir);
        resize.observe(area.current);
        const mudancas = new MutationObserver(medir);
        mudancas.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal'] });
        window.addEventListener('resize', medir);
        document.addEventListener('visibilitychange', medir);
        document.addEventListener('scroll', medir, true);
        // O agente Koema (porta só em 127.0.0.1, com token) liga antes do OpenBot, que o chama pelo adaptador ACP.
        void manda('d/openbot/agente/ligar', {}).then(() => ponte.abrir(id)).then(resultado => {
            if (terminou) return;
            // Conserto automático antes de mostrar erro: uma segunda partida (a primeira encerra o que subiu pela metade).
            if (resultado.erro && tentativa === 0) { setTentativa(1); return; }
            if (resultado.erro) setErro(`O OpenBot não abriu mesmo após uma nova tentativa automática. ${resultado.erro}`);
            else { abriu = true; setPronto(true); medir(); }
        }).catch(falha => { if (!terminou) setErro(String(falha)); });
        return () => {
            terminou = true; resize.disconnect(); mudancas.disconnect(); desobservarTema();
            window.removeEventListener('resize', medir);
            document.removeEventListener('visibilitychange', medir);
            document.removeEventListener('scroll', medir, true);
            void ponte.fechar(id);
        };
    }, [ponte, tentativa]);
    return <section aria-label="OpenBot integrado" data-openbot className="flex flex-col min-h-0" style={{ height: 'calc(100vh - 190px)', minHeight: 480 }}>
        <header className="flex items-center gap-3 px-1 pb-2">
            <strong>OpenBot</strong>
            <span className="text-sm opacity-60 flex-1">Aplicativo original, rodando só neste computador · a Koema aparece lá como agente</span>
            <button className="k-btn k-btn-sm" disabled={!pronto} onClick={() => void ponte?.inicio().catch(falha => setErro(String(falha)))}>Início</button>
        </header>
        <div ref={area} className="flex-1 min-h-0 rounded-k-md border border-koema-line/[0.12]">
            {!ponte ? <p className="p-4">O OpenBot integrado abre no aplicativo Koema deste computador.</p>
                : erro ? <div className="p-4" data-openbot-erro><p role="alert">{erro}</p><button className="k-btn mt-3" onClick={() => setTentativa(valor => valor + 1)}>Tentar novamente</button></div>
                : !pronto && <p role="status" className="p-4">Abrindo o OpenBot… Na primeira vez a conta local é preparada e pode levar até um minuto.</p>}
        </div>
    </section>;
}
