import { CORES_INTEGRADAS, validarTemaIntegrado, type TemaIntegrado } from './tema';

export function observarTemaIntegrado(enviar: (tema: TemaIntegrado) => void) {
    let anterior = '';
    const atualizar = () => {
        const estilo = getComputedStyle(document.documentElement);
        const cores = Object.fromEntries(Object.entries(CORES_INTEGRADAS).map(([nome, variavel]) => [nome, estilo.getPropertyValue(variavel).trim()]));
        const tema = validarTemaIntegrado({ escuro: document.documentElement.classList.contains('dark'), cores });
        const chave = JSON.stringify(tema);
        if (chave !== anterior) { anterior = chave; enviar(tema); }
    };
    const observador = new MutationObserver(atualizar);
    observador.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
    atualizar();
    return () => observador.disconnect();
}
