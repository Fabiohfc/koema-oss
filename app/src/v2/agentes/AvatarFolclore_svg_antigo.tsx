// Personagens originais inspirados em figuras do folclore e crenças brasileiras.
// Traço cartoon: cores saturadas, contorno marcado, olhos grandes, expressão exagerada.
// Cada personagem tem expressões por estado: pensando, trabalhando, esperando, silencio, erro.
// A Koema tem seu próprio personagem (a curadora das águas claras).
// Substitui Avatar.tsx sem perder os estados vivos da R4.
import type { EstadoVivo } from './modelo';
import './avatar-folclore.css';

type PersonagemId = 'koema' | 'saci' | 'iara' | 'curupira' | 'boitata' | 'boto' | 'caipora';

interface PersonagemDef {
    nome: string;
    cor: [number, number, number];
    detalhe: [number, number, number];
    corpo: string;
    acessorios: React.ReactNode;
}

const P: Record<PersonagemId, PersonagemDef> = {
    koema: {
        nome: 'Koema', cor: [46, 148, 255], detalhe: [205, 225, 255],
        corpo: 'M40 8C28 8 18 18 18 30C18 42 24 50 30 56L26 72H54L50 56C56 50 62 42 62 30C62 18 52 8 40 8Z',
        acessorios: <g className="af-acessorio">
            <ellipse cx="40" cy="12" rx="14" ry="6" fill="rgb(48 209 88)" stroke="rgb(10 104 44)" strokeWidth="1.5" />
            <path d="M40 6V12M34 9L40 12L46 9" fill="none" stroke="rgb(10 104 44)" strokeWidth="1" strokeLinecap="round" />
            <path d="M40 16Q42 20 40 22Q38 20 40 16Z" fill="rgb(46 148 255)" opacity="0.8" />
        </g>,
    },
    saci: {
        nome: 'Saci', cor: [180, 28, 28], detalhe: [60, 40, 30],
        corpo: 'M40 20C30 20 22 28 22 38C22 48 28 54 34 58L30 72H50L46 58C52 54 58 48 58 38C58 28 50 20 40 20Z',
        acessorios: <g className="af-acessorio">
            <path d="M24 28Q22 10 40 4Q58 10 56 28Z" fill="rgb(180 28 28)" stroke="rgb(120 15 15)" strokeWidth="1.5" />
            <circle cx="40" cy="4" r="3" fill="rgb(255 169 40)" />
        </g>,
    },
    iara: {
        nome: 'Iara', cor: [109, 62, 214], detalhe: [176, 132, 255],
        corpo: 'M40 14C30 14 22 22 22 34C22 46 28 52 34 56Q30 68 26 74H54Q50 68 46 56C52 52 58 46 58 34C58 22 50 14 40 14Z',
        acessorios: <g className="af-acessorio">
            <path d="M22 26Q16 34 14 48Q16 56 20 58" fill="none" stroke="rgb(30 30 60)" strokeWidth="3" strokeLinecap="round" />
            <path d="M58 26Q64 34 66 48Q64 56 60 58" fill="none" stroke="rgb(30 30 60)" strokeWidth="3" strokeLinecap="round" />
            <circle cx="34" cy="58" r="2" fill="rgb(176 132 255)" opacity="0.6" />
            <circle cx="46" cy="58" r="2" fill="rgb(176 132 255)" opacity="0.6" />
            <circle cx="40" cy="62" r="2" fill="rgb(176 132 255)" opacity="0.6" />
        </g>,
    },
    curupira: {
        nome: 'Curupira', cor: [255, 100, 20], detalhe: [60, 120, 40],
        corpo: 'M40 18C30 18 22 26 22 36C22 46 28 52 34 56L30 72H50L46 56C52 52 58 46 58 36C58 26 50 18 40 18Z',
        acessorios: <g className="af-acessorio">
            <path d="M24 24Q20 10 28 6Q34 14 36 8Q40 16 44 8Q46 14 52 6Q60 10 56 24" fill="rgb(255 100 20)" stroke="rgb(200 60 10)" strokeWidth="1" />
            <path d="M28 18Q32 12 36 16Q40 10 44 16Q48 12 52 18" fill="rgb(255 169 40)" opacity="0.7" />
            <rect x="28" y="70" width="8" height="4" rx="2" fill="rgb(60 120 40)" transform="rotate(-15 32 72)" />
            <rect x="44" y="70" width="8" height="4" rx="2" fill="rgb(60 120 40)" transform="rotate(15 48 72)" />
        </g>,
    },
    boitata: {
        nome: 'Boitatá', cor: [46, 100, 255], detalhe: [100, 200, 255],
        corpo: 'M40 12C28 12 18 22 18 36C18 50 26 58 34 62L30 74H50L46 62C54 58 62 50 62 36C62 22 52 12 40 12Z',
        acessorios: <g className="af-acessorio">
            <path d="M16 30Q10 24 14 18Q18 24 16 30Z" fill="rgb(46 100 255)" opacity="0.7" />
            <path d="M64 30Q70 24 66 18Q62 24 64 30Z" fill="rgb(46 100 255)" opacity="0.7" />
            <path d="M20 44Q14 40 16 34Q20 40 20 44Z" fill="rgb(100 200 255)" opacity="0.5" />
            <path d="M60 44Q66 40 64 34Q60 40 60 44Z" fill="rgb(100 200 255)" opacity="0.5" />
        </g>,
    },
    boto: {
        nome: 'Boto', cor: [255, 150, 180], detalhe: [255, 200, 220],
        corpo: 'M40 16C30 16 22 24 22 36C22 48 28 54 34 58L32 72H48L46 58C52 54 58 48 58 36C58 24 50 16 40 16Z',
        acessorios: <g className="af-acessorio">
            <ellipse cx="40" cy="18" rx="18" ry="4" fill="rgb(40 40 50)" />
            <rect x="28" y="8" width="24" height="10" rx="2" fill="rgb(40 40 50)" />
            <ellipse cx="40" cy="42" rx="6" ry="4" fill="rgb(255 200 220)" />
        </g>,
    },
    caipora: {
        nome: 'Caipora', cor: [80, 140, 60], detalhe: [160, 100, 60],
        corpo: 'M40 18C30 18 24 26 24 36C24 46 28 52 34 56L32 72H48L46 56C52 52 56 46 56 36C56 26 50 18 40 18Z',
        acessorios: <g className="af-acessorio">
            <path d="M36 14Q40 6 44 14Q40 10 36 14Z" fill="rgb(48 209 88)" stroke="rgb(10 104 44)" strokeWidth="1" />
            <path d="M30 16L26 10" stroke="rgb(255 169 40)" strokeWidth="2" strokeLinecap="round" />
            <path d="M50 16L54 10" stroke="rgb(180 28 28)" strokeWidth="2" strokeLinecap="round" />
            <path d="M48 60Q56 56 58 50" fill="none" stroke="rgb(160 100 60)" strokeWidth="3" strokeLinecap="round" />
        </g>,
    },
};

function personagemDe(id: string): PersonagemId {
    if (id === 'koema') return 'koema';
    const ids: PersonagemId[] = ['saci', 'iara', 'curupira', 'boitata', 'boto', 'caipora'];
    let h = 2166136261;
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return ids[h % ids.length];
}

function Rosto({ estado, personagem }: { estado: EstadoVivo; personagem: PersonagemId }) {
    const corOlho = personagem === 'boitata' ? 'rgb(100 200 255)' : 'white';
    const pupila = personagem === 'boitata' ? 'rgb(46 100 255)' : 'rgb(20 20 30)';
    switch (estado) {
        case 'trabalhando':
            return <g className="af-rosto af-trabalhando">
                <ellipse cx="32" cy="36" rx="5" ry="4" fill={corOlho} />
                <ellipse cx="48" cy="36" rx="5" ry="4" fill={corOlho} />
                <circle cx="33" cy="36" r="2.5" fill={pupila} />
                <circle cx="49" cy="36" r="2.5" fill={pupila} />
                <path d="M34 48Q40 50 46 48" fill="none" stroke={pupila} strokeWidth="2" strokeLinecap="round" />
                <circle cx="58" cy="28" r="2" fill="rgb(46 148 255)" opacity="0.6" className="af-suor" />
            </g>;
        case 'esperando':
            return <g className="af-rosto af-esperando">
                <ellipse cx="32" cy="36" rx="6" ry="6" fill={corOlho} />
                <ellipse cx="48" cy="36" rx="6" ry="6" fill={corOlho} />
                <circle cx="32" cy="36" r="3" fill={pupila} />
                <circle cx="48" cy="36" r="3" fill={pupila} />
                <ellipse cx="40" cy="50" rx="4" ry="3" fill="none" stroke={pupila} strokeWidth="2" />
                <g className="af-anel-pulso"><circle cx="40" cy="40" r="36" fill="none" stroke="rgb(var(--k-warn))" strokeWidth="2" opacity="0.4" /></g>
            </g>;
        case 'encerrado':
            return <g className="af-rosto af-erro">
                <path d="M28 32L36 40M36 32L28 40" stroke={pupila} strokeWidth="2.5" strokeLinecap="round" />
                <path d="M44 32L52 40M52 32L44 40" stroke={pupila} strokeWidth="2.5" strokeLinecap="round" />
                <path d="M32 52Q40 46 48 52" fill="none" stroke={pupila} strokeWidth="2" strokeLinecap="round" />
            </g>;
        case 'sem_registro':
            return <g className="af-rosto af-silencio">
                <line x1="28" y1="36" x2="36" y2="36" stroke={pupila} strokeWidth="2.5" strokeLinecap="round" />
                <line x1="44" y1="36" x2="52" y2="36" stroke={pupila} strokeWidth="2.5" strokeLinecap="round" />
                <line x1="34" y1="50" x2="46" y2="50" stroke={pupila} strokeWidth="2" strokeLinecap="round" />
            </g>;
        default: // parado (e qualquer estado futuro não mapeado)
            return <g className="af-rosto af-parado">
                <ellipse cx="32" cy="36" rx="5" ry="5" fill={corOlho} />
                <ellipse cx="48" cy="36" rx="5" ry="5" fill={corOlho} />
                <circle cx="32" cy="36" r="2.5" fill={pupila} />
                <circle cx="48" cy="36" r="2.5" fill={pupila} />
                <path d="M34 48Q40 52 46 48" fill="none" stroke={pupila} strokeWidth="2" strokeLinecap="round" />
            </g>;
    }
}

export default function AvatarFolclore({ id, nome, estado = 'parado' }: { id: string; nome: string; estado?: EstadoVivo }) {
    const pid = personagemDe(id);
    const p = P[pid];
    const rgb = (c: [number, number, number]) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
    return <span className={`af-mascote af-${pid} af-${estado}`} role="img"
        aria-label={`${nome}: ${estado === 'esperando' ? 'esperando você' : estado === 'sem_registro' ? 'sem atividade informada' : estado}`}>
        <svg viewBox="0 0 80 80" aria-hidden="true">
            <path className="af-corpo" d={p.corpo} fill={rgb(p.cor)} stroke={rgb(p.detalhe)} strokeWidth="2" />
            {p.acessorios}
            <Rosto estado={estado} personagem={pid} />
        </svg>
        {estado === 'trabalhando' && <span className="af-pontos" aria-hidden="true"><i /><i /><i /></span>}
    </span>;
}