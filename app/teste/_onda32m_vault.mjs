// Onda 32m · mundo sintético compartilhado pelo diagnóstico (item 1), pelos testes de unidade e pelo teste de tela.
// Cofre com ~40 notas no formato REAL (frontmatter `date`/`tags`/`name`/`description`, corpo com "**Why:**"/"**How to
// apply:**" e wikilinks), sendo 6 datadas de HOJE (a data passada em `hoje`, não a data real do sistema: os testes ficam
// determinísticos). Nada aqui é dado real do dono — tudo plantado para este diagnóstico.
import fs from 'node:fs';
import path from 'node:path';

const pad = (n) => String(n).padStart(2, '0');
export const fmtData = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const diaMs = 86400000;

function nota({ titulo, tags, desc, data, why, how, links = [], reservada = false }) {
  const corpo = [`**Why:** ${why}`, '', `**How to apply:** ${how}`, links.length ? `\nVeja também: ${links.map((l) => `[[${l}]]`).join(' ')}` : ''].filter(Boolean).join('\n');
  return { nome: `${data}_${titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, tags, desc, data, reservada,
    texto: `---\ndate: ${data}\ntags: [${tags.join(', ')}]\nname: "${titulo}"\ndescription: "${desc}"\n---\n\n# ${titulo}\n\n${corpo}\n` };
}

/** Gera o cofre sintético em `dir` (cria se não existir). `hoje` = Date de referência (não o relógio real). */
export function gerarVault(dir, hoje = new Date()) {
  fs.mkdirSync(dir, { recursive: true });
  const d = (offsetDias) => fmtData(new Date(hoje.getTime() + offsetDias * diaMs));
  const notas = [
    // --- 6 notas de HOJE (plantadas para a pergunta "o que fizemos hoje") ---
    nota({ titulo: 'Fechamento da margem de outubro', tags: ['project'], data: d(0), desc: 'Fechamento da margem de outubro revisado com o time',
      why: 'a margem de outubro estava com o rateio de P&D errado (25% fixo, deveria ser por cliente).', how: 'corrigir a fórmula na aba Margem para SOMARPRODUTO por cliente, não percentual fixo.' }),
    nota({ titulo: 'Regra de rateio de P&D entre clientes', tags: ['reference'], data: d(0), desc: 'Regra fixada para dividir P&D entre clientes na margem',
      why: 'o conselho pediu que P&D fosse dividido por peso de receita, não igualmente.', how: 'usar a coluna "peso_receita" da aba Base; nunca dividir por contagem de clientes.' }),
    nota({ titulo: 'Decisão: Aurora não entra no split de 2024', tags: ['feedback'], data: d(0), desc: 'Decisão sobre o split Plataforma x Aurora',
      why: 'Aurora só existe como unidade separada a partir de 2025; incluir 2024 duplicaria receita.', how: 'o split Plataforma x Aurora vale só para linhas com data-base igual ou maior que 2025-01-01.' }),
    nota({ titulo: 'Correção no tie-out do razão', tags: ['project'], data: d(0), desc: 'Tie-out do razão contra o balancete fechado',
      why: 'o saldo da conta 3.1.2 batia torto por causa de um lançamento de estorno duplicado.', how: 'sempre conferir o razão linha a linha contra o balancete antes de aceitar o tie-out como fechado.' }),
    nota({ titulo: 'Reunião com o comercial sobre churn', tags: ['episode'], data: d(0), desc: 'Notas da reunião com o comercial sobre churn de outubro',
      why: 'o comercial queria usar número de contratos, mas o churn tem que ser medido em ARR.', how: 'churn sempre em R$ de ARR perdido, nunca em contagem de contratos.' }),
    nota({ titulo: 'BP câmbio trocado por 1 (planilha mestra)', tags: ['instinct'], data: d(0), desc: 'Achado: célula de câmbio na planilha mestra estava com taxa 1',
      why: 'a aba 2024 da planilha mestra de contratos tinha a célula de câmbio A6 com o valor 1 em vez de 5,5.', how: 'antes de consolidar, sempre conferir a célula de câmbio contra a taxa do dia da extração.' }),
    // --- 3 notas de ONTEM (para "o que fizemos ontem" não trazer as de hoje) ---
    nota({ titulo: 'Revisão do budget 2027 com FP&A', tags: ['project'], data: d(-1), desc: 'Primeira revisão do budget 2027 com o time de FP&A',
      why: 'o budget 2027 ainda não tinha a esteira de captação trimestral aprovada.', how: 'a primeira captação do budget 2027 entra em dezembro de 2026, não em janeiro.' }),
    nota({ titulo: 'Regra para targets de gestores', tags: ['reference'], data: d(-1), desc: 'Formato fixado para apresentar targets aos gestores',
      why: 'gestores reclamaram que a planilha de targets misturava país na mesma linha.', how: 'uma linha por país, sempre; nunca somar países diferentes numa linha só.' }),
    nota({ titulo: 'Decisão sobre comissões x margem', tags: ['feedback'], data: d(-1), desc: 'Como as comissões entram no cálculo de margem',
      why: 'as comissões estavam sendo descontadas duas vezes (na margem bruta e na margem líquida).', how: 'comissão desconta só uma vez, na margem líquida; a margem bruta fica sem comissão.' }),
    // --- notas mais antigas, de temas variados (ruído + perguntas "sobre X" / "regra para Y") ---
    nota({ titulo: 'Regra para conciliar o plano de saúde', tags: ['reference'], data: d(-9), desc: 'Regra fixada para o reembolso do plano de saúde por ADB',
      why: 'o reembolso do plano de saúde vinha em lote e não casava automaticamente com o ADB de cada funcionário.', how: 'conciliar por CPF mascarado e competência, nunca por valor sozinho (valores se repetem).' }),
    nota({ titulo: 'Decisão sobre o perímetro do ARR', tags: ['feedback'], data: d(-9), desc: 'O que entra e o que não entra no ARR',
      why: 'três contratos-piloto estavam inflando o ARR reportado ao conselho.', how: 'o perímetro de ARR do board exclui três contratos-piloto; ARR vem sempre do arquivo do GED, nunca de estimativa.' }),
    nota({ titulo: 'Regra para medir uso do app', tags: ['reference'], data: d(-14), desc: 'Como medir o padrão de uso do app Koema',
      why: 'contar "mensagens enviadas" supervalorizava sessões longas sem decisão nenhuma.', how: 'medir padrão de uso por decisão fechada e por arquivo tocado, não por contagem de mensagem.', links: ['index_tema_exemplo'] }),
    nota({ titulo: 'Decisão: Projeto Piloto não entra em produção', tags: ['feedback'], data: d(-20), desc: 'Por que o Projeto Piloto não vai para produção agora',
      why: 'o modelo do Projeto Piloto ainda não bateu o tie-out com o balancete de setembro.', how: 'Projeto Piloto fica em ensaio até o tie-out bater; não produzir número dele para o board.' }),
    nota({ titulo: 'Regra para backup antes de modificar', tags: ['instinct'], data: d(-30), desc: 'Sempre fazer backup antes de reescrever um arquivo vivo',
      why: 'um arquivo de orçamento foi sobrescrito sem cópia e perdeu uma rodada de revisão inteira.', how: 'copiar o arquivo original para uma pasta "antes/" antes de qualquer reescrita grande.' }),
    nota({ titulo: 'Regra para versão de controle interno', tags: ['feedback'], data: d(-40), desc: 'Como numerar versões de planilha e deck internamente',
      why: 'duas pessoas editando a mesma planilha sem número de versão geraram dois "finais" diferentes.', how: 'toda entrega leva número de versão crescente no nome do arquivo; versão nunca se repete.' }),
  ];
  // Enche até ~40 notas com ruído datado de dias aleatórios (sem relação com a pergunta — mede se a busca trata "hoje"/"ontem" como palavra comum)
  for (let i = notas.length; i < 40; i++) {
    const off = -(5 + (i * 7) % 50);
    notas.push(nota({ titulo: `Nota de rotina ${i}`, tags: ['project'], data: d(off), desc: `Assunto de rotina número ${i}, sem relação com a pergunta de teste`,
      why: `rotina ${i} sem decisão nova.`, how: `conferir a planilha de rotina ${i} normalmente.` }));
  }
  // 1 nota RESERVADA datada de hoje (para o teste de confidencialidade do item 6: tem que ficar de fora, mas contar)
  notas.push({ ...nota({ titulo: 'Plano salarial reservado', tags: ['feedback'], data: d(0), desc: 'Ajuste salarial reservado de hoje',
    why: 'o ajuste salarial do time X foi fechado hoje e é reservado.', how: 'não compartilhar número de salário fora do RH.' }), reservada: true });
  for (const n of notas) fs.writeFileSync(path.join(dir, `${n.nome}.md`), n.texto);
  return { dir, notas, hoje };
}

/** Relógio controlável: passar `agora: () => relogio.t` ao criar o harness (criarHarnessContinuo aceita `agora`,
 * repassado a `criarHarness`/`abrirLog`). Sem isto, os eventos nasceriam com `Date.now()` real, não com "hoje" do teste. */
export function relogioDe(hoje) { return { t: hoje.getTime() }; }

/** Conversas anteriores do APP no mesmo dia de `hoje` (3), plantadas no harness `h` com o relógio em "hoje ao meio-dia". */
export function plantarConversasDeHoje(h, relogio, hoje) {
  const meioDia = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 11, 0, 0).getTime();
  const feitas = [];
  const roteiro = [
    { pergunta: 'Revise a margem de outubro comigo.', resposta: 'Revisado: corrigi o rateio de P&D para SOMARPRODUTO por cliente.', arquivo: 'margem_outubro_v10.xlsx' },
    { pergunta: 'Confere o tie-out do razão contra o balancete.', resposta: 'Confere: achei um estorno duplicado na conta 3.1.2 e corrigi.', arquivo: 'tieout_razao_df.xlsx' },
    { pergunta: 'Prepare as notas da reunião de churn com o comercial.', resposta: 'Preparei: churn tem que ser medido em ARR, não em contagem de contratos.', arquivo: null },
  ];
  for (let i = 0; i < roteiro.length; i++) {
    relogio.t = meioDia + i * 3600000;
    const s = h.novaSessao().sessao, log = h.logDe(s);
    log.acrescenta('turn.start', {}, { turno: 1 }); // sem isto, `projetar()` não tem turno aberto para prender o `file.changed` (log.mjs:90)
    log.acrescenta('message.user', { text: roteiro[i].pergunta }, { turno: 1 });
    relogio.t += 1000;
    log.acrescenta('message.end', { text: roteiro[i].resposta }, { turno: 1 });
    if (roteiro[i].arquivo) { relogio.t += 1000; log.acrescenta('file.changed', { caminho: roteiro[i].arquivo, existia: true, bytes_depois: 12000 }, { turno: 1 }); }
    feitas.push(s);
  }
  return feitas;
}
