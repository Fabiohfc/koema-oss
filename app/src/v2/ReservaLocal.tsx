// CAL2 · reservar um horário na página local de um tipo de evento e abrir/cancelar uma reserva pelo código. Tudo na instância local.
import { useEffect, useState } from 'react';
import { comToken, manda, pega, useRota } from './api';

interface Slot { inicio: number; fim: number; lugares?: number; ocupados?: number }
interface Reserva { uid: string; inicio: number; fim: number; nome: string; estado: 'confirmada' | 'cancelada' | 'remarcada'; tipo: { titulo: string }; original?: string; remarcadaPara?: string; grupo?: string; lugares?: number; ocupados?: number; serie?: string; ocorrencias?: { uid: string; inicio: number; estado: string }[] }

export default function ReservaLocal({ tipo }: { tipo: string }) {
    const [cliente] = useState(() => crypto.randomUUID()); // CAL4: identifica esta janela para segurar horário (não é login)
    const h = useRota<{ fuso: string; slots: Slot[] }>(`reservas/horarios?tipo=${encodeURIComponent(tipo)}&cliente=${cliente}`, 15_000);
    const [seguroAte, setSeguroAte] = useState<number | null>(null);
    useEffect(() => { // fechar a aba (pagehide, com keepalive para o pedido sobreviver) ou sair da página libera o hold
        const libera = () => { void comToken('/api/k/reservas/liberar', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cliente }) }).catch(() => {}); };
        window.addEventListener('pagehide', libera);
        return () => { window.removeEventListener('pagehide', libera); libera(); };
    }, [cliente]);
    const [escolha, setEscolha] = useState<number | null>(null), [nome, setNome] = useState(''), [opId, setOpId] = useState(() => crypto.randomUUID());
    const [semanas, setSemanas] = useState(1); // CAL6: repetir toda semana
    const [remarcando, setRemarcando] = useState<string | null>(null); // CAL3: uid da reserva que está sendo remarcada
    const [codigo, setCodigo] = useState(''), [reserva, setReserva] = useState<Reserva | null>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
    const fuso = h.dado?.fuso || 'UTC';
    async function escolhe(inicio: number) {
        setErro('');
        try { const r = await manda<{ hold: { expiraEm: number } }>('reservas/segurar', { cliente, tipo, inicio }); setEscolha(inicio); setSeguroAte(r.hold.expiraEm); }
        catch (e) {
            setEscolha(null); setSeguroAte(null);
            setErro(e instanceof Error && e.cause === 409 ? 'Esse horário acabou de ser escolhido por outra pessoa. A lista foi atualizada.' : e instanceof Error ? e.message : 'não deu');
            h.denovo();
        }
    }
    const desiste = () => { setEscolha(null); setSeguroAte(null); void manda('reservas/liberar', { cliente }).catch(() => {}); };
    const quando = (ms: number) => new Date(ms).toLocaleString('pt-BR', { timeZone: fuso, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const abre = async (uid: string) => {
        setErro('');
        try { setReserva(await pega<Reserva>(`reservas/reserva?uid=${encodeURIComponent(uid.trim())}`)); }
        catch { setReserva(null); setErro('Reserva não encontrada.'); }
    };
    async function confirma() {
        if (escolha == null) return;
        setErro(''); setOcupado(true);
        try {
            const r = await manda<{ reserva: { uid?: string; reservas?: { uid: string }[] } }>('reservas/reservar', { opId, tipo, inicio: escolha, nome, cliente, ...(semanas > 1 ? { semanas } : {}) });
            const uid = r.reserva.uid ?? r.reserva.reservas?.[0]?.uid ?? '';
            setOpId(crypto.randomUUID()); setEscolha(null); setSeguroAte(null); setSemanas(1); setCodigo(uid); await abre(uid);
        } catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
        finally { setOcupado(false); h.denovo(); }
    }
    async function remarca() {
        if (escolha == null || !remarcando) return;
        setErro(''); setOcupado(true);
        try {
            const r = await manda<{ reserva: { uid: string } }>('reservas/remarcar', { opId, uid: remarcando, inicio: escolha, cliente });
            setOpId(crypto.randomUUID()); setEscolha(null); setSeguroAte(null); setRemarcando(null); setCodigo(r.reserva.uid); await abre(r.reserva.uid);
        } catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
        finally { setOcupado(false); h.denovo(); }
    }
    async function cancela(uid: string, restantes = false) {
        setErro(''); setOcupado(true);
        try { await manda('reservas/cancelar', { uid, ...(restantes ? { restantes: true } : {}) }); await abre(uid); }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); }
        finally { setOcupado(false); h.denovo(); }
    }
    return <section className="ag-tipos" aria-label="Reservar horário" data-reserva-local>
        <p className="ag-grupo">Horários ({fuso})</p>
        {!h.dado ? <p className="k-meta">{h.erro ? 'Não deu para ler os horários.' : 'Lendo horários…'}</p>
            : !h.dado.slots.length ? <p className="k-meta">Nenhum horário livre nos próximos 7 dias.</p>
            : <div className="ag-acoes" role="group" aria-label="Horários livres">{h.dado.slots.slice(0, 24).map((s) => <button key={s.inicio} type="button" className="k-btn k-btn-sm"
                aria-pressed={escolha === s.inicio} data-horario={new Date(s.inicio).toISOString()} onClick={() => void escolhe(s.inicio)}>{quando(s.inicio)}{(s.lugares ?? 1) > 1 ? ` · ${(s.lugares ?? 1) - (s.ocupados ?? 0)} de ${s.lugares} lugares livres` : ''}</button>)}</div>}
        {escolha != null && seguroAte != null && <p className="k-meta" role="status" data-seguro-ate={seguroAte}>{'Horário seguro para você até '}{new Date(seguroAte).toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' })}.</p>}
        {escolha != null && remarcando && <form className="ag-campos" onSubmit={(e) => { e.preventDefault(); void remarca(); }}>
            <button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={ocupado}>Confirmar nova data</button>
            <button type="button" className="k-btn k-btn-sm" onClick={() => { setRemarcando(null); desiste(); }}>Desistir de remarcar</button>
        </form>}
        {escolha != null && !remarcando && <form className="ag-campos" onSubmit={(e) => { e.preventDefault(); void confirma(); }}>
            <label>Seu nome <input aria-label="Seu nome" value={nome} maxLength={80} required onChange={(e) => setNome(e.target.value)} /></label>
            <label>Repetir toda semana <select aria-label="Repetir toda semana" value={semanas} onChange={(e) => setSemanas(Number(e.target.value))}>
                <option value={1}>Não repetir</option>{[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} semanas</option>)}</select></label>
            <button type="submit" className="k-btn k-btn-sm k-btn-primary" disabled={ocupado}>Confirmar reserva</button>
            <button type="button" className="k-btn k-btn-sm" onClick={desiste}>Escolher outro</button>
        </form>}
        <form className="ag-campos" onSubmit={(e) => { e.preventDefault(); void abre(codigo); }}>
            <label>Código da reserva <input aria-label="Código da reserva" value={codigo} onChange={(e) => setCodigo(e.target.value)} /></label>
            <button type="submit" className="k-btn k-btn-sm" disabled={!codigo.trim()}>Abrir reserva</button>
        </form>
        {erro && <p role="alert" className="ag-erro">{erro}</p>}
        {reserva && <div className="ag-editar k-card" data-reserva={reserva.uid} data-reserva-estado={reserva.estado}>
            <p><strong>{reserva.estado === 'confirmada' ? 'Reserva confirmada' : reserva.estado === 'remarcada' ? 'Reserva remarcada' : 'Reserva cancelada'}</strong> · código <code>{reserva.uid}</code></p>
            {reserva.grupo && <p className="k-meta" data-reserva-grupo={reserva.grupo}>{'Assento '}<code>{reserva.uid}</code> no grupo <code>{reserva.grupo}</code>{(reserva.lugares ?? 1) > 1 ? ` · ${reserva.ocupados} de ${reserva.lugares} lugares ocupados` : ''}</p>}
            {reserva.serie && reserva.ocorrencias && <div data-reserva-serie={reserva.serie}><p className="k-meta">Série <code>{reserva.serie}</code> · {reserva.ocorrencias.length} ocorrências</p>
                <ul className="ag-vinculos">{reserva.ocorrencias.map((o) => <li key={o.uid} data-ocorrencia={o.uid} data-ocorrencia-estado={o.estado}>{quando(o.inicio)} · {o.estado}{o.uid === reserva.uid ? ' (esta)' : ''}</li>)}</ul></div>}
            {reserva.original && <p className="k-meta" data-reserva-original={reserva.original}>{'Remarcada de '}<code>{reserva.original}</code></p>}
            {reserva.remarcadaPara && <p className="k-meta">Nova reserva: <button type="button" className="text-koema-accent underline" onClick={() => { setCodigo(reserva.remarcadaPara!); void abre(reserva.remarcadaPara!); }}>{reserva.remarcadaPara}</button></p>}
            <p className="k-meta">{reserva.tipo.titulo} · {quando(reserva.inicio)} · {reserva.nome}</p>
            {reserva.estado === 'confirmada' && <p className="ag-acoes">
                <button type="button" className="k-btn k-btn-sm" aria-pressed={remarcando === reserva.uid} disabled={ocupado} onClick={() => { setRemarcando(reserva.uid); setEscolha(null); }}>Remarcar</button>
                {reserva.serie ? <>
                    <button type="button" className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void cancela(reserva.uid)}>Cancelar só esta</button>
                    <button type="button" className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void cancela(reserva.uid, true)}>Cancelar esta e as próximas</button></>
                    : <button type="button" className="k-btn k-btn-sm" disabled={ocupado} onClick={() => void cancela(reserva.uid)}>Cancelar reserva</button>}</p>}
            {remarcando === reserva.uid && <p className="k-meta">Escolha o novo horário na lista acima.</p>}
        </div>}
    </section>;
}
