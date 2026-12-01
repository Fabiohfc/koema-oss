// Onda 19e · quais modelos locais cabem neste computador. Só dado e função pura. Os tamanhos são APROXIMADOS (o do arquivo que o Ollama
// baixa, arredondado); o tempo é uma estimativa para a velocidade de internet informada, e a tela diz que é estimativa.
export const MODELOS = Object.freeze([
  { id: 'llama3.2:1b', nome: 'Pequeno e rápido', gb: 1.3, para: 'conversa simples e textos curtos; roda em quase qualquer computador' },
  { id: 'llama3.2:3b', nome: 'Leve', gb: 2.0, para: 'resumos, e-mails e perguntas do dia a dia' },
  { id: 'qwen2.5:7b', nome: 'Equilibrado', gb: 4.7, para: 'textos mais longos, planilhas e raciocínio em várias etapas' },
  { id: 'qwen2.5:14b', nome: 'Forte', gb: 9.0, para: 'análise mais cuidadosa; pede bastante memória' },
  { id: 'qwen2.5:32b', nome: 'Muito forte', gb: 20, para: 'o melhor resultado local; só para computador com muita memória de vídeo' },
]);

/** Memória que o modelo precisa para rodar com folga: o arquivo, mais um quinto, mais 1,5 GiB para a conversa. */
export const memoriaNecessaria = (gb) => gb * 1.2 + 1.5;

/** Minutos para baixar `gb` a `mbps` (megabits por segundo), arredondado para cima. */
export const minutosParaBaixar = (gb, mbps = 50) => Math.max(1, Math.ceil((gb * 8000) / mbps / 60));

/** → { opcoes: [{ ...modelo, cabe, onde: 'placa de vídeo' | 'memória' | null, minutos, recomendado }], base_gib, por }.
 *  Cabe na placa de vídeo (rápido) quando há memória de vídeo para ele; senão, cabe na memória comum se usar até 60% dela (mais lento).
 *  O recomendado é o maior que cabe na placa; sem placa que sirva, o maior que cabe na memória, limitado ao "Equilibrado" (acima disso
 *  fica lento demais sem placa de vídeo). Sem leitura de memória nenhuma, recomenda o menor. */
export function opcoesDeModelo({ ram_gib = null, vram_gib = null, mbps = 50 } = {}) {
  const ram = Number.isFinite(ram_gib) ? ram_gib : null, vram = Number.isFinite(vram_gib) ? vram_gib : null;
  const opcoes = MODELOS.map((m) => {
    const precisa = memoriaNecessaria(m.gb), naPlaca = vram != null && vram >= precisa, naMemoria = ram != null && ram * 0.6 >= precisa;
    return { ...m, precisa_gib: Math.round(precisa * 10) / 10, cabe: naPlaca || naMemoria, onde: naPlaca ? 'placa de vídeo' : naMemoria ? 'memória' : null, minutos: minutosParaBaixar(m.gb, mbps), recomendado: false };
  });
  const naPlaca = opcoes.filter((o) => o.onde === 'placa de vídeo'), naMemoria = opcoes.filter((o) => o.cabe && o.gb <= 4.7);
  const melhor = naPlaca.at(-1) && naPlaca.at(-1).gb >= (naMemoria.at(-1)?.gb ?? 0) ? naPlaca.at(-1) : naMemoria.at(-1) ?? naPlaca.at(-1) ?? opcoes[0];
  melhor.recomendado = true;
  return { opcoes, mbps, por: ram == null && vram == null ? 'não consegui ler a memória deste computador: sugiro o menor, que roda em quase tudo' : `memória ${ram != null ? ram.toFixed(0) + ' GiB' : 'não lida'}${vram != null ? `, placa de vídeo ${vram.toFixed(0)} GiB` : ', sem placa de vídeo dedicada detectada'}` };
}
