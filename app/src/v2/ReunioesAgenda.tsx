// R1 (D781 aprovada 26/11) · seção Agenda de Reuniões: calendários ICS (arquivo, endereço, arquivo no computador), lista das próximas
// reuniões e o botão "Gravar sozinho" por reunião ou por série — DESLIGADO por padrão. A gravação é do servidor (servidor/reunioes_cal +
// reunioes_auto); durante ela a faixa "Gravando: <título>" com Parar fica no topo (ReunioesAuto.tsx).
import { useState } from 'react';
import { CalendarDays, RefreshCw, X } from 'lucide-react';
import { manda, useRota } from './api';
import ReunioesLivres from './ReunioesLivres';

interface Ocorrencia { id: string; serie: string; titulo: string; inicio: number; fim: number; dia_inteiro: boolean; recorrente: boolean; gravar: boolean; marcada_por: 'reuniao' | 'serie' | null; serie_marcada?: boolean }
interface Fonte { id: string; tipo: 'arquivo' | 'url' | 'local'; nome: string; rotulo: string; reunioes: number; erro: string | null }
interface Agenda { reunioes: Ocorrencia[]; fontes: Fonte[]; trabalho: { nome: string; estado: string; motivo: string; falta: string }; gravando: { id: string; titulo: string } | null; escrita?: boolean }

const quando = (o: Ocorrencia) => o.dia_inteiro
    ? new Date(o.inicio).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + ' · dia inteiro'
    : `${new Date(o.inicio).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}–${new Date(o.fim).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

export default function ReunioesAgenda({ podeGravar, motivo }: { podeGravar: boolean; motivo: string | null }) {
    const ag = useRota<Agenda>('reunioes/agenda', 15_000);
    const [tipo, setTipo] = useState<'url' | 'local' | 'arquivo'>('url');
    const [valor, setValor] = useState('');
    const [arquivo, setArquivo] = useState<File | null>(null);
    const [erro, setErro] = useState('');
    const [ocupado, setOcupado] = useState(false);
    async function faz(rota: string, corpo: unknown) {
        setOcupado(true); setErro('');
        try { await manda(rota, corpo); ag.denovo(); return true; }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); return false; }
        finally { setOcupado(false); }
    }
    async function adicionar() {
        const corpo = tipo === 'arquivo' ? (arquivo ? { tipo, nome: arquivo.name, conteudo: await arquivo.text() } : null) : tipo === 'url' ? { tipo, url: valor } : { tipo, caminho: valor };
        if (!corpo) { setErro('escolha um arquivo .ics'); return; }
        if (await faz('reunioes/agenda/fonte', corpo)) { setValor(''); setArquivo(null); }
    }
    const a = ag.dado;
    return <section className="reuniao-auto-config reuniao-agenda" aria-labelledby="agenda-titulo">
        <h2 id="agenda-titulo" className="reuniao-agenda-titulo"><CalendarDays size={16} aria-hidden="true" /> Agenda</h2>
        <p className="reuniao-meta">Nada grava sozinho sem você marcar. Na reunião marcada eu começo a gravar no horário; o aviso "Gravando" com o botão Parar fica visível o tempo todo.</p>
        {!podeGravar && <p className="reuniao-meta" role="note">{motivo || 'Gravar sozinho precisa do motor de voz e do sentido "Microfone" ligado em Configurações.'}</p>}
        {a?.escrita !== false && <div className="reuniao-agenda-fonte">
            <label>Calendário <select aria-label="Tipo de calendário" value={tipo} onChange={(e) => { setTipo(e.target.value as typeof tipo); setValor(''); }}>
                <option value="url">Endereço (ICS ou webcal)</option><option value="local">Arquivo .ics neste computador</option><option value="arquivo">Enviar arquivo .ics</option></select></label>
            {tipo === 'arquivo'
                ? <input type="file" accept=".ics,text/calendar" aria-label="Arquivo .ics" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
                : <input type="text" value={valor} onChange={(e) => setValor(e.target.value)} aria-label={tipo === 'url' ? 'Endereço do calendário' : 'Caminho completo do arquivo .ics'} placeholder={tipo === 'url' ? 'https://… ou webcal://…' : '/home/…/calendario.ics'} />}
            <button type="button" className="k-btn" disabled={ocupado} onClick={() => void adicionar()}>Adicionar</button>
            <button type="button" className="reuniao-icone" disabled={ocupado || !a?.fontes.length} aria-label="Sincronizar calendários" onClick={() => void faz('reunioes/agenda/sincronizar', {})}><RefreshCw size={16} aria-hidden="true" /></button>
        </div>}
        {erro && <p role="alert" className="reuniao-entrada-erro">{erro}</p>}
        {a && <ul className="reuniao-agenda-fontes">
            {a.fontes.map((f) => <li key={f.id}>{f.nome} <span className="reuniao-meta">· {f.rotulo} · {f.reunioes} reuniões{f.erro ? ` · última leitura falhou: ${f.erro}` : ''}</span>
                {a.escrita !== false && <button type="button" className="reuniao-icone" aria-label={`Remover calendário ${f.nome}`} onClick={() => void faz('reunioes/agenda/remover', { id: f.id })}><X size={14} aria-hidden="true" /></button>}</li>)}
            <li data-trabalho>{a.trabalho.nome} <span className="reuniao-meta">· depende do TI · {a.trabalho.falta}</span></li>
        </ul>}
        {a && (a.reunioes.length ? <ul className="reuniao-agenda-lista">{a.reunioes.map((o) => <li key={o.id} data-reuniao-agenda={o.id}>
            <span className="reuniao-agenda-quando">{quando(o)}</span> <strong>{o.titulo}</strong>{a.gravando?.id === o.id && <span className="reuniao-meta"> · gravando</span>}
            {!o.dia_inteiro && a.escrita !== false && <span className="reuniao-agenda-botoes">
                <button type="button" className="k-btn" aria-pressed={o.marcada_por === 'reuniao'} disabled={!podeGravar || ocupado} aria-label={`Gravar sozinho só esta: ${o.titulo}, ${quando(o)}`}
                    onClick={() => void faz('reunioes/agenda/marcar', { id: o.id, gravar: o.marcada_por !== 'reuniao' })}>{o.marcada_por === 'reuniao' ? '✓ Grava sozinho' : 'Gravar sozinho'}{o.recorrente ? ': só esta' : ''}</button>
                {o.recorrente && <button type="button" className="k-btn" aria-pressed={o.serie_marcada ?? o.marcada_por === 'serie'} disabled={!podeGravar || ocupado} aria-label={`Gravar sozinho toda a série: ${o.titulo}`}
                    onClick={() => void faz('reunioes/agenda/marcar', { serie: o.serie, gravar: !(o.serie_marcada ?? o.marcada_por === 'serie') })}>{(o.serie_marcada ?? o.marcada_por === 'serie') ? '✓ toda a série' : 'toda a série'}</button>}
                {o.serie_marcada && o.marcada_por === null && <span className="reuniao-meta" data-excecao-serie> · série marcada, esta não grava</span>}
            </span>}
        </li>)}</ul> : <p className="reuniao-meta">Nenhuma reunião nos próximos 7 dias nos calendários adicionados.</p>)}
        <ReunioesLivres escrita={a?.escrita !== false} />
    </section>;
}
