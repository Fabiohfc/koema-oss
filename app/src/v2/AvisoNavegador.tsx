// Onda 19c · aviso em qualquer tela: o navegador do agente parou esperando você (site novo, download, formulário).
// Sem ele o pedido só apareceria em Configurações › Navegador do agente, e venceria sem ninguém ver.
// Desligado (valor de fábrica), só consulta a chave local; não consulta a sessão nem abre o navegador.
import { useRota, plural } from './api';

export function AvisoNavegador() {
    const cfg = useRota<{ ligada: boolean }>('o2/navegador', 6000);
    const v = useRota<{ pedidos: { id: string; tipo: string; host: string }[] }>(cfg.dado?.ligada ? 'o2/navegador/vivo' : null, 3000);
    const p = v.dado?.pedidos ?? [];
    if (!p.length || window.location.hash.startsWith('#/config/navegador')) return null;
    const oQue = ({ site: 'abrir um site novo', download: 'baixar um arquivo', formulario: 'enviar um formulário' } as Record<string, string>)[p[0].tipo] || 'continuar';
    return <a href="#/config/navegador" role="alert" data-aviso-navegador className="fixed z-[90] right-4 bottom-16 max-w-[min(360px,calc(100vw-2rem))] k-card px-4 py-3 shadow-k2 border-koema-warn/40 block">
        <span className="block text-k-sm font-semibold text-koema-text">O navegador do agente espera você</span>
        <span className="block text-k-sm text-koema-muted break-words">Ele quer {oQue} em {p[0].host}{p.length > 1 ? ` (e mais ${plural(p.length - 1, 'pedido', 'pedidos')})` : ''}. Sem resposta, é negado em instantes.</span>
        <span className="block text-k-sm text-koema-accent mt-1">Responder</span>
    </a>;
}
