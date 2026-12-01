export function criarBarreiraModelo(pinta?: () => void): {
    trocar(id: string, aplicar: () => boolean | Promise<boolean>): Promise<boolean>;
    pendente(id: string): boolean;
    geracao(id: string): number;
};
