// Canais: estado do WhatsApp (ponte que mora no gateway) e da ligação desta janela com o gateway. Só leitura:
// esta tela não reinicia nem apaga a sessão do WhatsApp (a rota /api/whatsapp/reset não é chamada daqui).
import QRCode from 'react-qr-code';
import type { KoemaState } from '../hooks/useKoemaSocket';
import { useRota, ha, hora } from './api';
import { Secao, Vazio, Esqueleto, Fonte, Chip, Ponto } from './kit';
import { NOME, TECNICO, estadoWaCentral } from './nomes';
// M1 (rodada 10): tudo nesta tela é do WhatsApp do SERVIÇO CENTRAL (segunda conexão, pareamento próprio). O da Caixa de entrada é outra
// peça, com outro nome, na linha de cima da seção. Nomes e rótulos de estado vêm de `nomes.ts` (os mesmos em toda tela).

/** Estado do gateway lido por HTTP (repassado pela ponte): serve quando o WebSocket não abriu. */
type Status = { gateway?: string; whatsapp?: string };

export default function Canais({ state }: { state: KoemaState }) {
    const http = useRota<Status>('/api/status', 10000); // /api/status do gateway, só GET
    const ligado = !!state.socket && state.socket.readyState === WebSocket.OPEN;
    // Sem WebSocket, o estado do WhatsApp no navegador é só o valor inicial: vale o que o gateway respondeu por HTTP.
    const bruto = ligado ? state.whatsappStatus : http.dado?.whatsapp;
    const qr = ligado ? state.whatsappQR : null;
    if (!ligado && http.carregando) return <Esqueleto linhas={3} oQue="a tela de canais" />;
    if (!ligado && !http.dado) return <div className="k-card"><Vazio erro titulo={`${NOME.central}: sem resposta`}
        sub={`Nem a ligação ao vivo nem a consulta de estado responderam. Ele pode estar parado; o estado do ${NOME.waCentral} é desconhecido. O ${NOME.waCaixa} não depende dele.`}
        acao={<button className="k-btn" onClick={() => window.location.reload()}>Tentar de novo</button>} /></div>;
    const conectado = bruto === 'connected' || bruto === 'open';
    const [tom, rotulo, frase] = estadoWaCentral(bruto, !!qr);
    const ultima = state.messages[0];
    return (
        <div className="grid gap-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start">
            <div className="space-y-4 min-w-0">
                <article className="k-hero p-5 sm:p-6">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <span className="k-label !text-koema-accent" title={TECNICO.waCentral}>{NOME.waCentral}</span>
                        <span role="status" aria-live="polite" data-estado-wa-central><Chip tom={tom} ponto>{rotulo}</Chip></span>
                    </div>
                    <h3 className="mt-3 !text-k-xl text-koema-text">{frase}</h3>
                    <p className="mt-2 text-k-sm text-koema-muted">É uma conexão separada da Caixa de entrada, com pareamento próprio. Ler e responder mensagens passa pelo {NOME.waCaixa}, acima.</p>
                    {qr && !conectado ? <div className="mt-4 flex flex-wrap gap-5 items-start">
                        <div className="shrink-0 bg-white p-3 rounded-k-md"><QRCode value={qr} size={168} level="L" aria-label="Código QR de pareamento do WhatsApp" /></div>
                        <ol className="min-w-0 flex-1 basis-[220px] space-y-2 text-k-md text-koema-muted list-decimal pl-5">
                            <li>Abra o WhatsApp no celular.</li>
                            <li>Toque em <b className="font-semibold text-koema-text">Dispositivos conectados</b> e depois em <b className="font-semibold text-koema-text">Conectar um dispositivo</b>.</li>
                            <li>Aponte a câmera para este código.</li>
                            <li className="list-none -ml-5 k-meta">O código vale cerca de 1 minuto e é trocado por um novo sozinho, sem recarregar a tela.</li>
                        </ol>
                    </div>
                        : !conectado && <p className="mt-3 text-k-md text-koema-muted">{ligado
                            ? 'O código de pareamento ainda não foi gerado. Quando for, aparece aqui sozinho.'
                            : 'O código de pareamento só chega pela ligação ao vivo, que está fechada agora (veja Ligações).'}</p>}
                </article>
                {state.messages.length > 0 && <Secao titulo="Mensagens recebidas" n={state.messages.length} direita="desde que esta janela abriu">
                    <div className="k-card"><p className="px-4 py-3 text-k-md text-koema-text">Última às {hora(ultima.timestamp)} ({ha(ultima.timestamp)}). <span className="text-koema-muted">O conteúdo não é mostrado nesta tela.</span></p></div>
                </Secao>}
            </div>
            <Secao titulo="Ligações" direita="confere a cada 10 s">
                <div className="k-card">
                    <div className="k-rowline flex items-start gap-3 px-4 py-3">
                        <span className="mt-1.5"><Ponto tom={http.dado?.gateway === 'online' ? 'verde' : http.dado ? 'ambar' : 'vermelho'} /></span>
                        <span className="min-w-0 flex-1"><span className="block font-semibold text-koema-text" title={TECNICO.central}>{NOME.central}</span>
                            <span className="block text-k-sm text-koema-muted">{http.dado?.gateway === 'online' ? 'No ar, respondendo a consultas.' : http.dado ? `Respondeu com estado “${http.dado.gateway ?? 'desconhecido'}”.` : 'Não respondeu à consulta de estado.'}</span></span>
                    </div>
                    <div className="k-rowline flex items-start gap-3 px-4 py-3">
                        <span className="mt-1.5"><Ponto tom={ligado ? 'verde' : 'ambar'} /></span>
                        <span className="min-w-0 flex-1"><span className="block font-semibold text-koema-text">Ligação ao vivo desta janela</span>
                            <span className="block text-k-sm text-koema-muted">{ligado ? 'Aberta: mudanças de estado e o código de pareamento chegam na hora.' : 'Fechada; a janela tenta reabrir sozinha. Enquanto isso, o estado vem da consulta a cada 10 s.'}</span></span>
                    </div>
                    <div className="k-rowline flex items-start gap-3 px-4 py-3">
                        <span className="mt-1.5"><Ponto tom={tom} /></span>
                        <span className="min-w-0 flex-1"><span className="block font-semibold text-koema-text">{NOME.waCentral}</span>
                            <span className="block text-k-sm text-koema-muted">{rotulo}.</span></span>
                    </div>
                </div>
                <Fonte partes={[`${TECNICO.central}: ligação ao vivo e consulta de estado`]} />
            </Secao>
        </div>
    );
}
