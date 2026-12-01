import { useEffect, useState } from 'react';
import Avatar from '../agentes/Avatar';
import { useVivo, pega } from '../api';
import { rotulos, rotulosConexao, conectividadeAgora } from './estado';
import type { EstadoKoema, ConectividadeKoema } from './estado';
import { portatilConhecido, garantePortatil } from './portatil';
import './presenca.css';

/** A identidade é da entidade, nunca da tela, sessão ou motor. */
export default function Presenca({ estado = 'silencio', legenda = false, compacta = false, cabecalho = false, conectividade }: { estado?: EstadoKoema | null; legenda?: boolean; compacta?: boolean; cabecalho?: boolean; conectividade?: ConectividadeKoema }) {
    const v = useVivo();
    const observada = useConectividade(v);
    const conexao = observada === 'sem_servico_central' ? observada : conectividade && conectividade !== 'conectada' ? conectividade : observada;
    const atual = v.semConexao ? null : estado;
    const atividade = atual ? rotulos[atual] : 'atividade não confirmada';
    const descricao = `${atividade}${conexao ? ` · ${rotulosConexao[conexao]}` : ''}`;
    if (cabecalho) {
        // Item 2 (onda 17L): avatar + nome + estado numa linha limpa no cabeçalho da conversa.
        // Sem absolute, sem overlap; nome e estado truncam juntos, avatar fixo 32px.
        return <span className={`kv-presenca kv-cabecalho-conversa kv-${atual || 'desconhecida'}`} data-koema-estado={atual || 'desconhecida'} data-koema-conexao={conexao} title={descricao}>
            <span className="kv-avatar relative inline-flex items-center justify-center flex-shrink-0 overflow-hidden rounded-full" role="img" aria-label={`Koema: ${descricao}`}>
                <span aria-hidden="true" className="kv-avatar-quadro block overflow-hidden rounded-full" style={{ width: 32, height: 32 }}><Avatar id="koema" nome="Koema" tamanho={32} estado={atual === 'pensando' ? 'trabalhando' : atual === 'esperando' ? 'esperando' : 'parado'} /></span>
                {conexao && <span className={`kv-conexao kv-conexao-${conexao} absolute bottom-0 right-0`} aria-hidden="true" />}
            </span>
            <span className="kv-info min-w-0">
                <span className="kv-nome">Koema</span>
                <span className="kv-estado">{atividade}{conexao ? ` · ${rotulosConexao[conexao]}` : ''}</span>
            </span>
        </span>;
    }
    if (compacta) {
        // P0-1: avatar nunca sobrepõe texto. Contêiner 28px, gap 8, flex-shrink 0, sem absolute.
        return <span className={`kv-presenca kv-compacta kv-${atual || 'desconhecida'} inline-flex items-center gap-2 flex-shrink-0`} data-koema-estado={atual || 'desconhecida'} data-koema-conexao={conexao} title={descricao}>
            <span className="kv-avatar relative inline-flex items-center justify-center flex-shrink-0 rounded-full" style={{ width: 28, height: 28, flex: '0 0 28px' }} role="img" aria-label={`Koema: ${descricao}`}>
                <span aria-hidden="true" className="kv-avatar-quadro block overflow-hidden rounded-full" style={{ width: 28, height: 28 }}><Avatar id="koema" nome="Koema" tamanho={28} estado={atual === 'pensando' ? 'trabalhando' : atual === 'esperando' ? 'esperando' : 'parado'} /></span>
                {conexao && <span className={`kv-conexao kv-conexao-${conexao} absolute bottom-0 right-0`} aria-hidden="true" />}
            </span>
            <span className="kv-status truncate min-w-0">{atividade}</span>
        </span>;
    }
    return <span className={`kv-presenca kv-${atual || 'desconhecida'}`} data-koema-estado={atual || 'desconhecida'} data-koema-conexao={conexao}>
        <span className="kv-avatar" role="img" aria-label={`Koema: ${descricao}`} title={descricao}>
            <span aria-hidden="true" className="kv-avatar-quadro block overflow-hidden rounded-full" style={{ width: 30, height: 30 }}><Avatar id="koema" nome="Koema" tamanho={30} estado={atual === 'pensando' ? 'trabalhando' : atual === 'esperando' ? 'esperando' : 'parado'} /></span>
            {conexao && <span className={`kv-conexao kv-conexao-${conexao}`} aria-hidden="true" />}
        </span>
        {legenda && <span className="kv-legenda">Koema · {atividade}{conexao && <span className="block text-koema-faint">{rotulosConexao[conexao]}</span>}</span>}
    </span>;
}

// Uma consulta compartilhada por todos os avatares. A barra usa a mesma rota e cadência.
let central: { gateway?: string } | null | undefined;
const ouvintes = new Set<() => void>();
let paraConsulta: (() => void) | null = null;
function observaCentral() {
    let fim = false, ocupada = false;
    let pedido: AbortController | null = null;
    const busca = async () => {
        if (ocupada) return;
        ocupada = true;
        pedido = new AbortController();
        const prazo = window.setTimeout(() => pedido?.abort(), 9000);
        try {
            const r = await fetch('/api/status', { signal: pedido.signal });
            if (!r.ok) throw new Error('Serviço central sem resposta');
            const d = await r.json();
            if (!fim) central = d ?? null;
        } catch { if (!fim) central = null; }
        finally {
            window.clearTimeout(prazo); ocupada = false;
            if (!fim) ouvintes.forEach(f => f());
        }
    };
    void busca();
    const t = window.setInterval(() => void busca(), 10000);
    return () => { fim = true; pedido?.abort(); window.clearInterval(t); central = undefined; };
}
// Onda 26b (defeito 5): /api/status é o gateway do dono (porta 3000); no modo portátil ele nunca existe (não é uma falha, é um
// serviço que este modo não tem), então nem consultamos — senão toda Presença (até dentro de cada resposta da conversa) mostrava
// "sem o serviço principal" para sempre. "Portátil" é um fato do processo (src/v2/koema/portatil.ts), não estado de tela: um só
// useState aqui (sinal); enquanto não se sabe se é portátil, também não consultamos o gateway (só depois de saber que NÃO é).
function useConectividade(v: Parameters<typeof conectividadeAgora>[0]) {
    const [sinal, setSinal] = useState(central);
    useEffect(() => {
        let cancelado = false, desligar: (() => void) | null = null;
        garantePortatil(pega, (portatil) => {
            if (cancelado || portatil) return; // modo portátil: nenhuma consulta ao gateway do dono
            const atualiza = () => setSinal(central);
            ouvintes.add(atualiza);
            paraConsulta ??= observaCentral();
            atualiza();
            desligar = () => { ouvintes.delete(atualiza); if (!ouvintes.size) { paraConsulta?.(); paraConsulta = null; } };
        });
        return () => { cancelado = true; desligar?.(); };
    }, []);
    const portatil = portatilConhecido();
    const local = conectividadeAgora(v, portatil ? undefined : sinal);
    return !portatil && sinal === undefined && local === 'conectada' ? 'verificando' : local;
}
