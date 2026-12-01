import { useEffect, useRef, useState } from 'react';
import { observarTemaIntegrado } from '../integracoes/observarTema';
import { useRota } from './api';

export default function OpenDesign({ rota = window.location.hash }: { rota?: string }) {
    const projeto = new URLSearchParams(rota.split('?')[1] || '').get('projeto');
    const sessoes = useRota<{ sessoes: { sessao: string; projeto: string; status: string }[] }>('d/opendesign/agente/sessoes', 3000);
    const conversa = sessoes.dado?.sessoes.find(item => item.status !== 'idle') || sessoes.dado?.sessoes[0];
    const area = useRef<HTMLDivElement>(null);
    const [erro, setErro] = useState('');
    const [pronto, setPronto] = useState(false);
    const [tentativa, setTentativa] = useState(0);
    useEffect(() => {
        const ponte = window.koemaOpenDesign;
        if (!ponte || !area.current) return;
        const id = crypto.randomUUID();
        let terminou = false;
        let abriu = false;
        setErro(''); setPronto(false);
        const desobservarTema = observarTemaIntegrado(tema => {
            void ponte.tema(tema).catch(falha => { if (!terminou) setErro(String(falha)); });
        });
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
        void ponte.abrir(id, projeto || undefined).then(resultado => {
            if (terminou) return;
            if (resultado.erro) setErro(resultado.erro);
            else { abriu = true; setPronto(true); medir(); }
        }).catch(falha => { if (!terminou) setErro(String(falha)); });
        return () => {
            terminou = true; resize.disconnect(); mudancas.disconnect();
            desobservarTema();
            window.removeEventListener('resize', medir);
            document.removeEventListener('visibilitychange', medir);
            document.removeEventListener('scroll', medir, true);
            void ponte.fechar(id);
        };
    }, [tentativa, projeto]);
    return <section aria-label="OpenDesign integrado" style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <header className="flex items-center gap-3 px-4 py-2 border-b border-koema-border">
            <strong>OpenDesign</strong><span className="text-sm opacity-60 flex-1">Aplicativo original · projetos preservados neste computador</span>
            {conversa && <a className="k-btn k-btn-sm" href={`#/conversa/${conversa.sessao}`}>{conversa.status === 'waiting_approval' ? 'Koema precisa de você' : 'Conversa e aprovações'}</a>}
            <button className="k-btn k-btn-sm" disabled={!pronto} onClick={() => void window.koemaOpenDesign?.inicio().catch(falha => setErro(String(falha)))}>Início</button>
        </header>
        <div ref={area} style={{ flex: 1, minHeight: 0 }}>
            {!window.koemaOpenDesign ? <p className="p-4">A integração nativa está no aplicativo Koema deste computador. Os projetos também continuam disponíveis em Criar por projeto.</p>
                : erro ? <div className="p-4"><p role="alert">{erro}</p><button className="k-btn mt-3" onClick={() => setTentativa(valor => valor + 1)}>Tentar novamente</button></div>
                : !pronto && <p role="status" className="p-4">Abrindo OpenDesign…</p>}
        </div>
    </section>;
}
