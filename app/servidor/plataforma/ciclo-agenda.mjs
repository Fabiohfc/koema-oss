// Somente o consumidor do canal privado do app registra gerações. O servidor
// HTTP consulta a vigência, mas não cria associações.
const forma = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const valida = id => typeof id === 'string' && forma.test(id);

export function criarCicloAgendaPonte() {
    const atuais = new Set();
    let aberta = true;
    return Object.freeze({
        registrar(id) {
            if (!aberta || !valida(id) || (atuais.size >= 32 && !atuais.has(id))) return false;
            atuais.add(id);
            return true;
        },
        vigente(id) { return aberta && valida(id) && atuais.has(id); },
        revogar(id) { if (valida(id)) atuais.delete(id); },
        encerrar() { aberta = false; atuais.clear(); },
    });
}

export const cicloAgendaDoApp = criarCicloAgendaPonte();
