// Bloqueio síncrono do mesmo gesto que inicia uma confirmação. Nenhum callback libera/envia o rascunho.
export function criarBarreiraModelo(pinta = () => {}) {
    const pendentes = new Map(), versoes = new Map();
    function trocar(id, aplicar) {
        const anterior = pendentes.get(id);
        versoes.set(id, (versoes.get(id) || 0) + 1);
        const atual = (anterior ? anterior.catch(() => false) : Promise.resolve()).then(aplicar);
        pendentes.set(id, atual); pinta();
        return atual.finally(() => { if (pendentes.get(id) === atual) { pendentes.delete(id); pinta(); } });
    }
    return {
        trocar,
        pendente: id => pendentes.has(id),
        geracao: id => versoes.get(id) || 0,
    };
}
