// Fixtures antigas de cenários posteriores à abertura agora confirmam explicitamente
// o texto que elas mesmas construíram. Testes da recusa usam o módulo real diretamente.
export * from '../servidor/predador/predador.mjs';
import { criarPredador as criarReal, confirmacaoDoTexto } from '../servidor/predador/predador.mjs';
export function criarPredador(opcoes) {
  const p = criarReal(opcoes), abrir = p.abrir;
  p.abrir = (c) => abrir(c?.texto_confirmado === undefined && Array.isArray(c?.itens)
    ? { ...c, texto_confirmado: confirmacaoDoTexto(c.itens) } : c);
  return p;
}
