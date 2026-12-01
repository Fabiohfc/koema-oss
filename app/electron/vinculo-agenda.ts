import { randomUUID } from 'node:crypto';

export type VinculoAgenda = Readonly<{ id: string }>;
type Ativo = { documento: object; vinculo: VinculoAgenda };

// As duas chaves são referências que o processo principal conhece. Nenhuma
// associação é criada a partir dos campos de uma chamada do renderer.
export function criarVinculosAgenda(aoInvalidar: (vinculo: VinculoAgenda) => void) {
    const atuais = new WeakMap<object, Ativo>();
    const invalidar = (janela: object, esperado?: VinculoAgenda) => {
        const estado = atuais.get(janela);
        if (!estado || (esperado && estado.vinculo !== esperado)) return;
        atuais.delete(janela);
        aoInvalidar(estado.vinculo);
    };
    return {
        ativar(janela: object, documento: object): VinculoAgenda {
            const estado = atuais.get(janela);
            if (estado?.documento === documento) return estado.vinculo;
            invalidar(janela);
            const vinculo = Object.freeze({ id: randomUUID() });
            atuais.set(janela, { documento, vinculo });
            return vinculo;
        },
        capturar(janela: object, documento: object): VinculoAgenda | null {
            const estado = atuais.get(janela);
            return estado?.documento === documento ? estado.vinculo : null;
        },
        vigente(janela: object, vinculo: VinculoAgenda): boolean {
            return atuais.get(janela)?.vinculo === vinculo;
        },
        invalidar,
    };
}
