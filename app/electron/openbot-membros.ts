// Canal de controle do filho próprio. Nenhum dado recebido do filho escolhe a URL ou a credencial.
export const PEDIDO_MEMBROS_OPENBOT = 'OPENBOT_LOCAL_SERVER_REQUEST members';
const INDISPONIVEL = '{"type":"members-unavailable"}\n';
const TETO = 64 * 1024;
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
type Identidade = { serverId: string; ownerMemberId: string };
type Membro = { membershipId: string; email: string; name: string | null; avatarUrl: null;
    role: 'owner' | 'admin' | 'member'; status: 'active' | 'revoked'; createdAt: number };

const registro = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const papeis = new Set(['owner','admin','member']);
const statusValidos = new Set(['active','revoked']);
function projetar(envelope: unknown, dono: string): Membro[] | null {
    if (!registro(envelope) || Object.keys(envelope).length !== 1 ||
        !Array.isArray(envelope.members) || envelope.members.length < 1 || envelope.members.length > 64) return null;
    const ids = new Set<string>(), emails = new Set<string>();
    const projetados: Membro[] = [];
    let donos = 0;
    for (const linha of envelope.members) {
        if (!registro(linha)) return null;
        const { membershipId, email, name, avatarUrl, role, status, createdAt } = linha;
        if (!uuid(membershipId) || ids.has(membershipId)
            || typeof email !== 'string' || email.length > 254 || !/^[^@\s\p{Cc}]+@[^@\s\p{Cc}]+$/u.test(email) || emails.has(email.toLowerCase())
            || (name !== null && (typeof name !== 'string' || name.length > 120 || /[\p{Cc}]/u.test(name)))
            || avatarUrl !== null || typeof role !== 'string' || !papeis.has(role)
            || typeof status !== 'string' || !statusValidos.has(status)
            || typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > 253402300799999) return null;
        if (role === 'owner') {
            if (membershipId !== dono || status !== 'active') return null;
            donos++;
        }
        ids.add(membershipId); emails.add(email.toLowerCase());
        projetados.push({ membershipId, email, name, avatarUrl, role: role as Membro['role'], status: status as Membro['status'], createdAt });
    }
    return donos === 1 ? projetados : null;
}

async function lerLimitado(resposta: Response): Promise<unknown> {
    const bytes = resposta.headers.get('content-length');
    if (resposta.status !== 200 || resposta.redirected ||
        !/^application\/json(?:\s*;|$)/i.test(resposta.headers.get('content-type') ?? '') ||
        (bytes !== null && (!/^\d{1,8}$/.test(bytes) || Number(bytes) > TETO)) || !resposta.body) {
        void resposta.body?.cancel().catch(() => {});
        return null;
    }
    const leitor = resposta.body.getReader(), utf8 = new TextDecoder('utf-8', { fatal: true });
    let total = 0, texto = '', completo = false;
    try {
        for (;;) {
            const { done, value } = await leitor.read();
            if (done) { completo = true; break; }
            total += value.byteLength;
            if (total > TETO) return null;
            texto += utf8.decode(value,{stream:true});
        }
        return JSON.parse(texto + utf8.decode());
    } catch { return null; }
    finally {
        if (!completo) void leitor.cancel().catch(() => {});
        leitor.releaseLock();
    }
}

type Opcoes = {
    origem: string;
    sessao: string;
    vigente: () => boolean;
    escrever: (linha: string) => void;
    buscar?: typeof fetch;
    prazoMs?: number;
};

export function criarDiretorioOpenBot({ origem, sessao, vigente, escrever, buscar = fetch, prazoMs = 4000 }: Opcoes) {
    // A conta oficial é servida em IPv4 local, em origem exata e sem credencial na URL.
    const local = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origem) && Number(origem.split(':').at(-1)) <= 65535;
    const sessaoValida = sessao.length > 0 && sessao.length <= 4096 && !/[\s\p{Cc}]/u.test(sessao);
    let vinculo: Identidade | null = null;
    let pendente = false;

    return {
        vincular(identidade: Identidade) {
            if (!vinculo && vigente() && uuid(identidade.serverId) && uuid(identidade.ownerMemberId))
                vinculo = { serverId: identidade.serverId, ownerMemberId: identidade.ownerMemberId };
        },
        async atender(linha: string) {
            if (linha !== PEDIDO_MEMBROS_OPENBOT) return false;
            if (!vigente() || pendente) return true;
            const para = vinculo;
            let resultado = INDISPONIVEL;
            pendente = true;
            try {
                if (local && sessaoValida && para) {
                    const sinal = AbortSignal.timeout(prazoMs);
                    const url = origem + '/v2/remote/hosts/' + para.serverId + '/members/';
                    const r = await buscar(url, { method: 'GET', redirect: 'error', signal: sinal,
                        headers: { accept: 'application/json', authorization: 'Bearer ' + sessao } });
                    const membros = projetar(await lerLimitado(r), para.ownerMemberId);
                    if (!sinal.aborted && membros) resultado = JSON.stringify({type:'members',members:membros}) + '\n';
                }
            } catch { /* Não encaminhar erros nem credencial ao filho. */ }
            finally {
                try { if (vigente()) escrever(resultado); }
                catch { /* O canal pode ter fechado enquanto a conta respondia. */ }
                finally { pendente = false; }
            }
            return true;
        },
    };
}
