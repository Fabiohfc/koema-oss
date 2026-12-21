// porta de apps/web/src/components/RoutinesSection.tsx:499-964 — rotinas e histórico.
import { useEffect, useState } from 'react';
import { comToken } from './api';

type Schedule = {
    kind: 'hourly' | 'daily' | 'weekdays' | 'weekly';
    time?: string; timezone?: string; minute?: number; weekday?: number;
};

type Rotina = {
    id: string; name: string; prompt: string; enabled: boolean;
    schedule: Schedule; target: { mode: 'create_each_run' | 'reuse'; projectId?: string };
    nextRunAt: number | null;
    lastRun: { status: string; summary?: string | null; error?: string | null;
        errorCode?: string | null } | null;
};

type Execucao = {
    id: string; status: string; trigger: string; startedAt: number;
    completedAt?: number | null; summary?: string | null; error?: string | null;
};

type Projeto = { id: string; nome: string };

const STATUS: Record<string, string> = {
    running: 'Em execução', succeeded: 'Concluída', failed: 'Falhou',
    canceled: 'Cancelada', queued: 'Na fila',
};
const GATILHO: Record<string, string> = { manual: 'Manual', scheduled: 'Agendada' };
const campo = 'w-full min-h-[36px] px-2 py-1 rounded-k-sm border border-koema-line/20 bg-koema-line/[0.07] text-k-sm text-koema-text';

export default function RotinasAgendadas() {
    const [rotinas, setRotinas] = useState<Rotina[]>([]);
    const [historicos, setHistoricos] = useState<Record<string, Execucao[]>>({});
    const [nome, setNome] = useState('');
    const [pedido, setPedido] = useState('');
    const [tipo, setTipo] = useState<Schedule['kind']>('daily');
    const [horario, setHorario] = useState('09:00');
    const [fuso, setFuso] = useState(
        Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    );
    const [dia, setDia] = useState(1);
    const [alvo, setAlvo] = useState<'create_each_run' | 'reuse'>('create_each_run');
    const [projeto, setProjeto] = useState('');
    const [projetos, setProjetos] = useState<Projeto[]>([]);
    const [erro, setErro] = useState('');
    const [carregando, setCarregando] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);

    const chamar = async (rota: string, method = 'GET', body?: unknown) => {
        const response = await comToken(rota, {
            method,
            headers: body ? { 'content-type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined,
        });
        const data = response.status === 204 ? null : await response.json();
        if (!response.ok) throw new Error(data?.error || 'Falha HTTP ' + response.status);
        return data;
    };

    const atualizar = async () => {
        const data = await chamar('/api/routines');
        setRotinas(data.routines || []);
    };

    const atualizarProjetos = async () => {
        const response = await comToken('/api/k/estudio/projetos');
        const data = await response.json();
        if (!response.ok) throw new Error(data?.erro || 'Falha ao listar projetos');
        setProjetos(data.projetos || []);
    };

    useEffect(() => {
        void Promise.all([atualizar(), atualizarProjetos()])
            .catch(error => setErro(error.message));
    }, []);

    const criar = async () => {
        setCarregando(true);
        setErro('');
        try {
            const schedule: Schedule = tipo === 'hourly'
                ? { kind: tipo, minute: Number(horario.split(':')[1] || horario) }
                : { kind: tipo, time: horario, timezone: fuso,
                    ...(tipo === 'weekly' ? { weekday: dia } : {}) };
            const target = alvo === 'reuse'
                ? { mode: alvo, projectId: projeto } : { mode: alvo };
            await chamar(editingId
                ? '/api/routines/' + encodeURIComponent(editingId) : '/api/routines',
                editingId ? 'PATCH' : 'POST', {
                name: nome, prompt: pedido, schedule, target,
            });
            setEditingId(null);
            setNome('');
            setPedido('');
            await atualizar();
        } catch (error) {
            setErro(error instanceof Error ? error.message : String(error));
        } finally {
            setCarregando(false);
        }
    };

    const executar = async (rotina: Rotina) => {
        setErro('');
        try {
            await chamar('/api/routines/' + encodeURIComponent(rotina.id) + '/run', 'POST');
            const deadline = Date.now() + 900000;
            while (Date.now() < deadline) {
                await new Promise(resolve => setTimeout(resolve, 500));
                const data = await chamar('/api/routines/' + encodeURIComponent(rotina.id)
                    + '/runs?limit=1');
                const run = data.runs?.[0] as Execucao | undefined;
                if (run && run.status !== 'running' && run.status !== 'queued') break;
            }
            await atualizar();
            await carregarHistorico(rotina.id);
        } catch (error) {
            setErro(error instanceof Error ? error.message : String(error));
        }
    };

    const carregarHistorico = async (id: string) => {
        try {
            await atualizar();
            const data = await chamar('/api/routines/' + encodeURIComponent(id) + '/runs?limit=20');
            setHistoricos(current => ({ ...current, [id]: data.runs || [] }));
        } catch (error) {
            setErro(error instanceof Error ? error.message : String(error));
        }
    };

    const atualizarEstado = async (rotina: Rotina, enabled: boolean) => {
        try {
            await chamar('/api/routines/' + encodeURIComponent(rotina.id), 'PATCH', { enabled });
            await atualizar();
        } catch (error) {
            setErro(error instanceof Error ? error.message : String(error));
        }
    };

    const excluir = async (id: string) => {
        if (!window.confirm('Excluir esta rotina?')) return;
        try {
            await chamar('/api/routines/' + encodeURIComponent(id), 'DELETE');
            await atualizar();
        } catch (error) {
            setErro(error instanceof Error ? error.message : String(error));
        }
    };

    const editar = (rotina: Rotina) => {
        setEditingId(rotina.id);
        setNome(rotina.name);
        setPedido(rotina.prompt);
        setTipo(rotina.schedule.kind);
        setHorario(rotina.schedule.kind === 'hourly'
            ? '00:' + String(rotina.schedule.minute || 0).padStart(2, '0')
            : rotina.schedule.time || '09:00');
        setFuso(rotina.schedule.timezone || 'UTC');
        setDia(rotina.schedule.weekday ?? 1);
        setAlvo(rotina.target.mode);
        setProjeto(rotina.target.projectId || '');
    };

    const cancelarEdicao = () => {
        setEditingId(null);
        setNome('');
        setPedido('');
        setAlvo('create_each_run');
        setProjeto('');
    };

    return <section className="mx-auto w-full max-w-[1120px] rounded-xl border border-[rgb(var(--k-line)/.15)] p-5"
        aria-label="Rotinas agendadas">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
                <h2 className="text-lg font-semibold">Rotinas agendadas</h2>
                <p className="text-sm opacity-75">Agende tarefas e acompanhe a execução no Estúdio.</p>
            </div>
            <span className="text-xs opacity-70">Fuso: {fuso}</span>
        </header>
        <div className="grid gap-3 md:grid-cols-2">
            <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">Nome
                <input aria-label="Nome da rotina" className={campo} value={nome}
                    onChange={event => setNome(event.target.value)} />
            </label>
            <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">Agenda
                <select aria-label="Tipo de agenda" className={campo} value={tipo}
                    onChange={event => setTipo(event.target.value as Schedule['kind'])}>
                    <option value="hourly">A cada hora</option>
                    <option value="daily">Diária</option>
                    <option value="weekdays">Dias úteis</option>
                    <option value="weekly">Semanal</option>
                </select>
            </label>
            <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">
                {tipo === 'hourly' ? 'Minuto da hora' : 'Horário'}
                <input aria-label={tipo === 'hourly' ? 'Minuto da hora' : 'Horário'}
                    className={campo}
                    type={tipo === 'hourly' ? 'number' : 'time'} min="0" max="59"
                    value={tipo === 'hourly' ? Number(horario.split(':')[1]) : horario}
                    onChange={event => setHorario(tipo === 'hourly'
                        ? '00:' + String(event.target.value).padStart(2, '0')
                        : event.target.value)} />
            </label>
            {tipo !== 'hourly' && <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">Fuso horário
                <input aria-label="Fuso horário" className={campo} value={fuso}
                    onChange={event => setFuso(event.target.value)} />
            </label>}
            {tipo === 'weekly' && <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">Dia da semana
                <select aria-label="Dia da semana" className={campo} value={dia}
                    onChange={event => setDia(Number(event.target.value))}>
                    {['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
                        .map((label, index) => <option key={label} value={index}>{label}</option>)}
                </select>
            </label>}
            <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">Destino
                <select aria-label="Destino da rotina" className={campo} value={alvo}
                    onChange={event => setAlvo(event.target.value as typeof alvo)}>
                    <option value="create_each_run">Criar projeto a cada execução</option>
                    <option value="reuse">Reusar projeto</option>
                </select>
            </label>
            {alvo === 'reuse' && <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted">ID do projeto
                <select aria-label="ID do projeto" className={campo} value={projeto}
                    onChange={event => setProjeto(event.target.value)}>
                    <option value="">Escolha um projeto</option>
                    {projetos.map(item => <option key={item.id} value={item.id}>
                        {item.nome} · {item.id}
                    </option>)}
                </select>
            </label>}
            <label className="block min-w-0 space-y-1 text-k-sm text-koema-muted md:col-span-2">Pedido
                <textarea aria-label="Pedido da rotina" className={campo} rows={3} value={pedido}
                    onChange={event => setPedido(event.target.value)} />
            </label>
        </div>
        <button className="k-btn mt-3" disabled={carregando || !nome.trim() || !pedido.trim()
            || (alvo === 'reuse' && !projeto.trim())} onClick={() => void criar()}>
            {editingId ? 'Salvar alterações' : 'Criar rotina'}
        </button>
        {editingId && <button className="k-btn mt-3 ml-2" onClick={cancelarEdicao}>
            Cancelar edição
        </button>}
        {erro && <p role="alert" className="mt-3 text-sm">{erro}</p>}
        <div className="mt-5 space-y-3">
            {rotinas.map(rotina => <article key={rotina.id}
                className="rounded-lg border border-[rgb(var(--k-line)/.12)] p-4"
                data-rotina-id={rotina.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h3 className="font-semibold">{rotina.name}</h3>
                        <p className="text-sm">{rotina.enabled ? 'Ativa' : 'Pausada'} · {rotina.schedule.kind}
                            {rotina.schedule.time ? ' · ' + rotina.schedule.time + ' '
                                + rotina.schedule.timezone : ''}
                            {rotina.lastRun ? ' · ' + (STATUS[rotina.lastRun.status]
                                || rotina.lastRun.status) : ''}
                        </p>
                        {rotina.nextRunAt && <p className="text-sm">Próxima execução: {
                            new Date(rotina.nextRunAt).toLocaleString()}</p>}
                        {rotina.lastRun?.error && <p role="alert" className="text-sm">{
                            rotina.lastRun.error}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button className="k-btn k-btn-sm" onClick={() => editar(rotina)}>
                            Editar
                        </button>
                        <button className="k-btn k-btn-sm" onClick={() => void executar(rotina)}>
                            Rodar agora
                        </button>
                        <button className="k-btn k-btn-sm"
                            onClick={() => void atualizarEstado(rotina, !rotina.enabled)}>
                            {rotina.enabled ? 'Pausar' : 'Retomar'}
                        </button>
                        <button className="k-btn k-btn-sm"
                            onClick={() => void carregarHistorico(rotina.id)}>Histórico</button>
                        <button className="k-btn k-btn-sm" onClick={() => void excluir(rotina.id)}>
                            Excluir
                        </button>
                    </div>
                </div>
                {historicos[rotina.id] && <ol className="mt-3 space-y-2 border-t pt-3">
                    {historicos[rotina.id].map(run => <li key={run.id} className="text-sm">
                        {STATUS[run.status] || run.status} · {
                            GATILHO[run.trigger] || run.trigger} · {
                            run.summary || run.error || new Date(run.startedAt).toLocaleString()}
                    </li>)}
                </ol>}
            </article>)}
        </div>
    </section>;
}
