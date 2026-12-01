// Voz · rotas sobre o `criarRoteador` da D484 (onda2/comum.mjs): leitura = GET; escrita = POST com Host, Origin, token e
// fora do modo só leitura. O consentimento do microfone e a regra "só local" moram em voz.mjs: valem para qualquer chamada.
export const P = '/api/k/voz';
export function registrar(roteador, voz) {
  roteador.leitura(`${P}/estado`, () => voz.estado());
  roteador.escrita(`${P}/transcrever`, (c) => voz.transcrever(c));
  roteador.escrita(`${P}/falar`, (c) => voz.falar(c));
  return voz;
}
