// Onda 34m · Deck/Criar por assinatura (servidor/design/gerador_nuvem.mjs): `criarGeradorNuvem` ganhou `memoria` e
// `identidade` — sem isto o Deck por assinatura nunca lembrava de nada do dono nem falava com a identidade da Koema.
// Motor de mentira DETERMINÍSTICO: `assinaturas` fake (catalogo/trava/conversar/saida), sem Claude Code real.
// Rodar: node --test teste/onda34m_gerador_nuvem_memoria_identidade_teste.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarGeradorNuvem } from '../servidor/design/gerador_nuvem.mjs';

function assinaturasFake() {
  const pedidos = [];
  return {
    pedidos,
    catalogo: async () => ({ assinaturas: [{ id: 'claude', nome: 'Claude Code', estado: 'conectado', nuvem: true, bloqueada: false }] }),
    trava: ({ mensagens }) => ({ confidencial: /RESERVAD[OA]/.test(mensagens[0]?.content ?? '') }),
    conversar: async (c) => { pedidos.push(c); return { pedido: 'p1' }; },
    saida: () => ({ acabou: true, texto: '{"tipo":"lamina"}' }),
  };
}

test('o texto enviado à assinatura carrega a MEMÓRIA (fato sintético plantado) e a IDENTIDADE da Koema', async () => {
  const assinaturas = assinaturasFake();
  const memoria = async ({ texto, pode }) => {
    assert.equal(typeof pode, 'function', 'o chamador manda a trava por item');
    return texto.includes('visitas') ? '[LEMBRANÇAS]\nMARCA_FATO_37\n[/LEMBRANÇAS]' : null;
  };
  const identidade = () => 'MARCA_IDENTIDADE_KOEMA';
  const gerar = criarGeradorNuvem({ assinaturas, memoria, identidade });
  await gerar({ pedido: 'lâmina sobre a meta de visitas', brief: {}, contrato: {}, sistema: {} });
  assert.equal(assinaturas.pedidos.length, 1);
  const texto = assinaturas.pedidos[0].mensagens[0].content;
  assert.match(texto, /MARCA_FATO_37/, 'a memória chegou ao pedido enviado');
  assert.match(texto, /MARCA_IDENTIDADE_KOEMA/, 'a identidade chegou ao pedido enviado');
});

test('item de memória barrado pela trava (confidencial) não aparece no texto enviado', async () => {
  const assinaturas = assinaturasFake();
  const memoria = async ({ pode }) => {
    // simula o `escolher` de contexto.mjs: aplica a trava por item como o resto do app faz
    const itens = [{ texto: 'meta de visitas: 37' }, { texto: 'plano RESERVADO do investidor' }];
    const liberados = itens.filter((i) => pode(i));
    return liberados.length ? `[LEMBRANÇAS]\n${liberados.map((i) => i.texto).join('\n')}\n[/LEMBRANÇAS]` : null;
  };
  const gerar = criarGeradorNuvem({ assinaturas, memoria, identidade: () => 'id' });
  await gerar({ pedido: 'lâmina', brief: {}, contrato: {}, sistema: {} });
  const texto = assinaturas.pedidos[0].mensagens[0].content;
  assert.match(texto, /37/);
  assert.doesNotMatch(texto, /RESERVADO/, 'item confidencial nunca sai para a assinatura');
});

test('sem `memoria`/`identidade` injetados (compatibilidade): continua funcionando como antes, sem bloco nenhum', async () => {
  const assinaturas = assinaturasFake();
  const gerar = criarGeradorNuvem({ assinaturas });
  await gerar({ pedido: 'lâmina', brief: {}, contrato: {}, sistema: {} });
  const texto = assinaturas.pedidos[0].mensagens[0].content;
  assert.doesNotMatch(texto, /LEMBRANÇAS|Instruções fixas do app/);
});
