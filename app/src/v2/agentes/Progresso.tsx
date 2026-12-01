import { ha } from '../api';
import { useLeituraViva as useRota } from './useLeituraViva';
import type { Tarefa } from '../Tarefas';
import Avatar from './Avatar';
import { estadoVivo } from './modelo';

export interface Subagente { id: string; nome: string; origem: string; estado: string; em_que: string | null; atualizado: number | null; de_quem: string | null }
export function Subagentes({ agentes }: { agentes: Subagente[] }) {
    const subs = agentes.filter((a) => a.origem === 'subagente');
    if (!subs.length) return null;
    const trabalhando = subs.filter((a) => estadoVivo(a.estado) === 'trabalhando').length;
    return <section className="av-progresso" aria-label="Subagentes ao vivo">
        <h3>Subagentes <span className="av-papel" role="status">{trabalhando} de {subs.length} trabalhando</span></h3>
        <ul>{subs.map((a) => <li key={a.id}><Avatar id={a.id} nome={a.nome} estado={estadoVivo(a.estado)} /><span className="av-tarefa-texto"><b>{a.nome}</b><span>{a.em_que || 'Sem tarefa informada.'}</span>{a.de_quem && <small>Por {a.de_quem}</small>}</span><span className="av-hora">{estadoVivo(a.estado) === 'esperando' ? 'esperando você' : estadoVivo(a.estado)}{a.atualizado && <small>atividade {ha(a.atualizado)}</small>}</span></li>)}</ul>
    </section>;
}
export function Presencas() {
    const r = useRota<{ trabalhando: Subagente[]; parados: Subagente[] }>('sala/visao', 5000);
    return <>{r.erro && <p role="status" className="k-meta mt-3">Não deu para atualizar os subagentes. Os estados abaixo podem estar desatualizados. <button className="underline" onClick={r.denovo}>Tentar de novo</button></p>}<Subagentes agentes={[...(r.dado?.trabalhando ?? []), ...(r.dado?.parados ?? [])].map((p) => r.erro ? { ...p, estado: 'sem_registro' } : p)} /></>;
}
export default function Progresso() {
    const r = useRota<{ tarefas: Tarefa[] }>('h/tarefas', 5000);
    const tarefas = r.dado?.tarefas ?? [];
    return <section className="av-progresso" aria-label="Progresso das tarefas">
        <h3>Tarefas <span className="av-papel" role="status">{r.erro ? 'consulta indisponível' : `${tarefas.filter((t) => t.estado === 'concluida').length} de ${tarefas.length} concluídas`}</span></h3>
        {r.erro && <p role="status" className="k-meta">Não deu para atualizar as tarefas. Os registros abaixo podem estar desatualizados. <button className="underline" onClick={r.denovo}>Tentar de novo</button></p>}
        {!r.dado && !r.erro ? <p className="k-meta">Lendo tarefas…</p> : r.erro && !tarefas.length ? null : !tarefas.length ? <p className="k-meta">Nenhuma tarefa acompanhada.</p> : <ul>{tarefas.map((t) => <li key={t.sessao}>
            <Avatar id={t.sessao} nome="Koema" estado={r.erro ? 'sem_registro' : estadoVivo(t.estado)} /><span className="av-tarefa-texto"><a href={`#/agentes/tarefas/${encodeURIComponent(t.sessao)}`}><b>{t.objetivo}</b></a>
                <span>{t.bloqueio?.texto || t.etapa?.texto || (t.estado === 'concluida' ? 'Concluída' : 'Sem etapa informada.')}</span>
                {t.etapas_total > 0 && <progress aria-label={`Etapas de ${t.objetivo}`} value={t.etapas_feitas} max={t.etapas_total} />}</span>
            <span className="av-hora">{t.etapas_feitas} de {t.etapas_total}<small>{t.estado === 'esperando' ? 'esperando você' : t.estado}</small></span>
        </li>)}</ul>}
        <p className="av-legenda">Atualização a cada 5 segundos · etapas registradas</p>
    </section>;
}
