// Onda 33r (item 1) · fusão de duas trilhas (microfone + sistema) por tempo, com remoção de eco: um trecho do
// microfone que é eco do alto-falante (mesmo texto, sobreposto no tempo, já presente na trilha do sistema) é
// descartado. Lição lida em ~/.koema/tools/koema_reuniao.py (referência funcional, SÓ LIDA — nenhuma linha copiada,
// função escrita do zero aqui): a fração que importa é de PALAVRAS do microfone contida na fala do sistema, não de
// caracteres; limiar 0,6 (mesmo valor, medido lá contra uma reunião real).
const palavras = (t) => String(t || '').toLowerCase().normalize('NFKC').match(/\p{L}+|\p{N}+/gu) || [];

// Maior subsequência comum (LCS) do tamanho das duas listas de palavras — aproximação própria (não é
// difflib.SequenceMatcher: aqui é só o tamanho da LCS, não a soma dos blocos coincidentes) da fração de "quanto de
// A está contido em B, na ordem". shortcut: O(n·m); para falas de poucas dezenas de palavras é instantâneo — para
// trechos muito longos (minutos de fala sem corte), trocar por uma janela deslizante.
function lcs(a, b) {
  let prev = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Uint32Array(b.length + 1);
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length];
}
/** Fração das palavras de `a` (0..1) que aparecem, na mesma ordem, em `b`. */
export function fracaoContida(a, b) {
  const pa = palavras(a), pb = palavras(b);
  return pa.length ? lcs(pa, pb) / pa.length : 0;
}
const sobrepoe = (s, o) => o.ini < s.fim && s.ini < o.fim;
/** `s`/`outros`: segmentos {ini, fim, txt} (segundos). Eco = sobreposto no tempo E texto majoritariamente contido. */
export function ehEco(s, outros, limiar = 0.6) {
  return outros.some((o) => sobrepoe(s, o) && fracaoContida(s.txt, o.txt) >= limiar);
}
/** `eu`/`sistema`: listas de segmentos {ini, fim, txt}, em SEGUNDOS desde o início da gravação (as duas trilhas
 *  nascem do mesmo instante — é assim que ficam alinhadas; ver RELATORIO.md sobre por que não precisei preencher
 *  silêncio com zeros aqui, diferente da lição do WASAPI loopback do Windows). Descarta eco do microfone; intercala
 *  por tempo; junta falas seguidas da mesma pessoa (intervalo menor que `juntaGapS`). Sem modelo de separação de
 *  vozes (item 4): `voce`/`outros` rotulam a trilha inteira — não há como saber se "Outros" é uma pessoa só ou várias.
 */
export function fundir(eu, sistema, { voce = 'Você', outros = 'Outros', limiar = 0.6, juntaGapS = 2 } = {}) {
  const linhas = [...eu.filter((s) => s.txt?.trim() && !ehEco(s, sistema, limiar)).map((s) => ({ ...s, quem: voce })),
    ...sistema.filter((s) => s.txt?.trim()).map((s) => ({ ...s, quem: outros }))].sort((a, b) => a.ini - b.ini);
  const fala = [];
  for (const s of linhas) {
    const u = fala.at(-1);
    if (u && u.quem === s.quem && s.ini - u.fim < juntaGapS) { u.txt += ' ' + s.txt; u.fim = s.fim; }
    else fala.push({ ...s });
  }
  return fala;
}
