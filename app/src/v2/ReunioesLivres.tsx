// N1 · "Horários livres" na Agenda de Reuniões (cal-diy: disponibilidade em fuso selecionado, com exceção pontual e horário de verão).
// O cálculo é do servidor (servidor/reunioes_cal/disponibilidade.mjs): expediente do anfitrião menos as reuniões dos calendários.
// Aqui só se edita o expediente e se mostra a lista no fuso escolhido em "Ver no fuso".
import { useEffect, useState } from 'react';
import { manda, useRota } from './api';

type Faixa = [string, string];
interface Config { fuso: string; semana: Record<string, Faixa[]>; excecoes: Record<string, Faixa[]> }
interface Livres { fuso: string; config: Config; slots: { inicio: number; fim: number }[] }

const DIAS: [string, string][] = [['1', 'seg'], ['2', 'ter'], ['3', 'qua'], ['4', 'qui'], ['5', 'sex'], ['6', 'sáb'], ['7', 'dom']];
const FUSOS = ['America/Sao_Paulo', 'America/New_York', 'America/Chicago', 'America/Bogota', 'Europe/Lisbon', 'UTC'];

export default function ReunioesLivres({ escrita = true }: { escrita?: boolean }) { // rebase sobre R1 r3: em só leitura a Agenda esconde as escritas
    const [duracao, setDuracao] = useState(30);
    const l = useRota<Livres>(`reunioes/agenda/livres?dias=7&duracao=${duracao}`, 60_000);
    const [ver, setVer] = useState('');
    const [rasc, setRasc] = useState<{ fuso: string; dias: string[]; de: string; ate: string } | null>(null);
    const [exData, setExData] = useState(''); const [exFechado, setExFechado] = useState(true); const [exDe, setExDe] = useState('09:00'); const [exAte, setExAte] = useState('12:00');
    const [erro, setErro] = useState('');
    const c = l.dado?.config;
    useEffect(() => {
        if (!c || rasc) return;
        const dias = Object.keys(c.semana).filter((d) => c.semana[d]?.length), primeira = c.semana[dias[0]]?.[0] ?? ['09:00', '18:00'];
        setRasc({ fuso: c.fuso, dias, de: primeira[0], ate: primeira[1] });
    }, [c, rasc]);
    async function grava(nova: Config) {
        setErro('');
        try { await manda('reunioes/agenda/disponibilidade', nova); l.denovo(); return true; }
        catch (e) { setErro(e instanceof Error ? e.message : 'não deu'); return false; }
    }
    const fusoVer = ver || l.dado?.fuso || 'UTC';
    const dia = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: fusoVer, weekday: 'short', day: '2-digit', month: '2-digit' });
    const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { timeZone: fusoVer, hour: '2-digit', minute: '2-digit' });
    const porDia = new Map<string, { inicio: number; fim: number }[]>();
    for (const s of l.dado?.slots ?? []) { const k = dia(s.inicio); porDia.set(k, [...(porDia.get(k) ?? []), s]); }
    return <section className="reuniao-livres" aria-labelledby="livres-titulo" data-livres>
        <h3 id="livres-titulo" className="reuniao-agenda-titulo">Horários livres</h3>
        <p className="reuniao-meta">Seu expediente menos as reuniões dos calendários acima. Dia inteiro não ocupa.</p>
        {escrita && rasc && c && <div className="reuniao-agenda-fonte" data-expediente>
            <fieldset className="reuniao-livres-dias"><legend className="sr-only">Dias de expediente</legend>{DIAS.map(([d, nome]) => <label key={d}>
                <input type="checkbox" checked={rasc.dias.includes(d)} onChange={(e) => setRasc({ ...rasc, dias: e.target.checked ? [...rasc.dias, d] : rasc.dias.filter((x) => x !== d) })} /> {nome}</label>)}</fieldset>
            <label>De <input type="time" aria-label="Início do expediente" value={rasc.de} onChange={(e) => setRasc({ ...rasc, de: e.target.value })} /></label>
            <label>até <input type="time" aria-label="Fim do expediente" value={rasc.ate} onChange={(e) => setRasc({ ...rasc, ate: e.target.value })} /></label>
            <label>Fuso do expediente <input type="text" aria-label="Fuso do expediente" list="fusos-livres" value={rasc.fuso} onChange={(e) => setRasc({ ...rasc, fuso: e.target.value })} /></label>
            <button type="button" className="k-btn" onClick={() => void grava({ fuso: rasc.fuso, semana: Object.fromEntries(rasc.dias.map((d) => [d, [[rasc.de, rasc.ate]]])), excecoes: c.excecoes })}>Gravar expediente</button>
        </div>}
        {escrita && c && <div className="reuniao-agenda-fonte" data-excecao>
            <label>Exceção em <input type="date" aria-label="Data da exceção" value={exData} onChange={(e) => setExData(e.target.value)} /></label>
            <label><input type="checkbox" checked={exFechado} onChange={(e) => setExFechado(e.target.checked)} /> fechado</label>
            {!exFechado && <><label>de <input type="time" aria-label="Início da exceção" value={exDe} onChange={(e) => setExDe(e.target.value)} /></label><label>até <input type="time" aria-label="Fim da exceção" value={exAte} onChange={(e) => setExAte(e.target.value)} /></label></>}
            <button type="button" className="k-btn" disabled={!exData} onClick={() => void grava({ ...c, excecoes: { ...c.excecoes, [exData]: exFechado ? [] : [[exDe, exAte]] } })}>Adicionar exceção</button>
            {Object.entries(c.excecoes).map(([d, f]) => <span key={d} className="reuniao-meta" data-excecao-dia={d}>{d}: {f.length ? f.map((x) => x.join('–')).join(', ') : 'fechado'} <button type="button" className="reuniao-icone" aria-label={`Remover exceção de ${d}`}
                onClick={() => { const resto = { ...c.excecoes }; delete resto[d]; void grava({ ...c, excecoes: resto }); }}>×</button></span>)}
        </div>}
        <datalist id="fusos-livres">{FUSOS.map((f) => <option key={f} value={f} />)}</datalist>
        <div className="reuniao-agenda-fonte">
            <label>Duração <select aria-label="Duração do horário" value={duracao} onChange={(e) => setDuracao(Number(e.target.value))}>{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
            <label>Ver no fuso <select aria-label="Ver no fuso" value={ver} onChange={(e) => setVer(e.target.value)}><option value="">do expediente ({l.dado?.fuso ?? '…'})</option>{FUSOS.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
        </div>
        {erro && <p role="alert" className="reuniao-entrada-erro">{erro}</p>}
        {!l.dado ? <p className="reuniao-meta">{l.erro ? 'Não deu para calcular os horários livres.' : 'Calculando…'}</p>
            : !porDia.size ? <p className="reuniao-meta">Nenhum horário livre nos próximos 7 dias.</p>
            : <ul className="reuniao-agenda-lista">{[...porDia].map(([d, slots]) => <li key={d} data-livres-dia={d}><span className="reuniao-agenda-quando">{d}</span>
                <span className="reuniao-livres-horas">{slots.map((s) => <time key={s.inicio} dateTime={new Date(s.inicio).toISOString()} data-slot={new Date(s.inicio).toISOString()}>{hora(s.inicio)}</time>)}</span></li>)}</ul>}
    </section>;
}
