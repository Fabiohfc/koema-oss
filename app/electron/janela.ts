type Tamanho = { width: number; height: number };
type Retangulo = Tamanho & { x: number; y: number };
type Salvo = Partial<Retangulo>;

export const numeroJanela = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;

export function encaixarJanela(salvo: Salvo, area: Retangulo, minimo: Tamanho) {
    const minWidth = Math.min(minimo.width, area.width), minHeight = Math.min(minimo.height, area.height);
    const width = Math.max(minWidth, Math.min(numeroJanela(salvo.width) ?? 1280, area.width));
    const height = Math.max(minHeight, Math.min(numeroJanela(salvo.height) ?? 820, area.height));
    const dentro = (v: number | null, inicio: number, tamanho: number, janela: number) =>
        v == null ? inicio + Math.round((tamanho - janela) / 2) : Math.min(Math.max(v, inicio), inicio + tamanho - janela);
    return { width, height, x: dentro(numeroJanela(salvo.x), area.x, area.width, width),
        y: dentro(numeroJanela(salvo.y), area.y, area.height, height), minWidth, minHeight };
}
