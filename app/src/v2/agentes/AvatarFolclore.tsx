// Personagens originais inspirados em figuras do folclore e crenças brasileiras.
// Estilo sticker chibi aprovado (onda 16 F). Imagens webp importadas pelo bundler.
// Mesma assinatura (id, nome, estado) → drop-in sem quebrar callers.
import type { EstadoVivo } from './modelo';
import './avatar-folclore.css';

import koema96 from '../../assets/personagens/koema_96.webp';
import koema256 from '../../assets/personagens/koema_256.webp';
import koemaPensando96 from '../../assets/personagens/koema_pensando_96.webp';
import koemaPensando256 from '../../assets/personagens/koema_pensando_256.webp';
import koemaTrabalhando96 from '../../assets/personagens/koema_trabalhando_96.webp';
import koemaTrabalhando256 from '../../assets/personagens/koema_trabalhando_256.webp';
import koemaEsperando96 from '../../assets/personagens/koema_esperando_96.webp';
import koemaEsperando256 from '../../assets/personagens/koema_esperando_256.webp';
import koemaErro96 from '../../assets/personagens/koema_erro_96.webp';
import koemaErro256 from '../../assets/personagens/koema_erro_256.webp';
import koemaDormindo96 from '../../assets/personagens/koema_dormindo_96.webp';
import koemaDormindo256 from '../../assets/personagens/koema_dormindo_256.webp';

import saci96 from '../../assets/personagens/saci_96.webp';
import saci256 from '../../assets/personagens/saci_256.webp';
import iara96 from '../../assets/personagens/iara_96.webp';
import iara256 from '../../assets/personagens/iara_256.webp';
import curupira96 from '../../assets/personagens/curupira_96.webp';
import curupira256 from '../../assets/personagens/curupira_256.webp';
import boitata96 from '../../assets/personagens/boitata_96.webp';
import boitata256 from '../../assets/personagens/boitata_256.webp';
import boto96 from '../../assets/personagens/boto_96.webp';
import boto256 from '../../assets/personagens/boto_256.webp';
import caipora96 from '../../assets/personagens/caipora_96.webp';
import caipora256 from '../../assets/personagens/caipora_256.webp';

type PersonagemId = 'koema' | 'saci' | 'iara' | 'curupira' | 'boitata' | 'boto' | 'caipora';

interface AssetPar {
    small: string;
    large: string;
}

const KOEMA_ESTADOS: Record<string, AssetPar> = {
    pensando: { small: koemaPensando96, large: koemaPensando256 },
    trabalhando: { small: koemaTrabalhando96, large: koemaTrabalhando256 },
    esperando: { small: koemaEsperando96, large: koemaEsperando256 },
    erro: { small: koemaErro96, large: koemaErro256 },
    encerrado: { small: koemaDormindo96, large: koemaDormindo256 },
    sem_registro: { small: koemaDormindo96, large: koemaDormindo256 },
    parado: { small: koema96, large: koema256 },
};

const PERSONAGENS: Record<PersonagemId, AssetPar> = {
    koema: { small: koema96, large: koema256 },
    saci: { small: saci96, large: saci256 },
    iara: { small: iara96, large: iara256 },
    curupira: { small: curupira96, large: curupira256 },
    boitata: { small: boitata96, large: boitata256 },
    boto: { small: boto96, large: boto256 },
    caipora: { small: caipora96, large: caipora256 },
};

// object-position por personagem para recorte circular centrado no rosto em tamanhos pequenos.
// Ajustado visualmente para sticker chibi: rostos ocupam ~60-70% superior da imagem.
const FACE_POSITION: Record<PersonagemId, string> = {
    koema: 'center 35%',
    saci: 'center 30%',
    iara: 'center 32%',
    curupira: 'center 30%',
    boitata: 'center 35%',
    boto: 'center 38%',
    caipora: 'center 32%',
};

function personagemDe(id: string): PersonagemId {
    if (id === 'koema') return 'koema';
    const ids: PersonagemId[] = ['saci', 'iara', 'curupira', 'boitata', 'boto', 'caipora'];
    // Nome do personagem pedido explicitamente vence o sorteio estável.
    if ((ids as string[]).includes(id)) return id as PersonagemId;
    let h = 2166136261;
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return ids[h % ids.length];
}

function assetPara(pid: PersonagemId, estado: EstadoVivo): AssetPar {
    if (pid === 'koema') {
        return KOEMA_ESTADOS[estado] ?? KOEMA_ESTADOS.parado;
    }
    return PERSONAGENS[pid];
}

export default function AvatarFolclore({ id, nome, estado = 'parado' }: { id: string; nome: string; estado?: EstadoVivo }) {
    const pid = personagemDe(id);
    const asset = assetPara(pid, estado);
    const facePos = FACE_POSITION[pid];

    const ariaEstado = estado === 'esperando' ? 'esperando você'
        : estado === 'sem_registro' ? 'sem atividade informada'
        : estado;

    return <span className={`af-mascote af-${pid} af-${estado}`} role="img"
        aria-label={`${nome}: ${ariaEstado}`}>
        <picture>
            <source srcSet={`${asset.small} 96w, ${asset.large} 256w`} type="image/webp" />
            <img
                src={asset.large}
                srcSet={`${asset.small} 96w, ${asset.large} 256w`}
                sizes="52px"
                alt=""
                aria-hidden="true"
                className="af-img"
                style={{ '--af-face-pos': facePos } as React.CSSProperties}
                loading="lazy"
                decoding="async"
            />
        </picture>
        {estado === 'trabalhando' && <span className="af-pontos" aria-hidden="true"><i /><i /><i /></span>}
    </span>;
}