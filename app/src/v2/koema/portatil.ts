// Onda 27: "portátil" é um fato do processo (lido uma vez de /api/k/versao, campo `portatil`, que não muda em tempo de
// execução), não estado de tela. Fica fora de React de propósito: várias Presenças perguntam ao mesmo tempo e uma só consulta
// sai; e assim nenhum componente precisa de um useState próprio só para isso.
let cache: boolean | undefined;
let emAndamento: Promise<void> | null = null;

/** undefined = ainda não se sabe. Enquanto não souber, não decida nada com base nisso (nem consulte o gateway do dono). */
export function portatilConhecido(): boolean | undefined {
    return cache;
}

/** Garante que a consulta está em andamento (ou já terminou) e chama aoSaber assim que o valor existir. */
export function garantePortatil(pegaFn: <T>(rota: string) => Promise<T>, aoSaber: (portatil: boolean) => void): void {
    if (cache !== undefined) { aoSaber(cache); return; }
    emAndamento ??= pegaFn<{ portatil?: boolean }>('versao').then((d) => { cache = Boolean(d?.portatil); }).catch(() => { cache = false; });
    void emAndamento.then(() => aoSaber(cache as boolean));
}

/** só para teste: zera o cache entre casos. */
export function _resetPortatilParaTeste(): void { cache = undefined; emAndamento = null; }
