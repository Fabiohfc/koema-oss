export const TETO_CSV: number;
export function tabelaDeCsv(bytes: Uint8Array): {
  data: string | null;
  linhas: Array<{titulo: string; data: string | null}>;
};
export function csvDaTabela(tabela: unknown): string;
