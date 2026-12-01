# Recuperação comum dos modelos

O harness trata falhas sem prometer disponibilidade permanente do provedor.
Não troca de conta automaticamente e não repete ferramentas já executadas.

- Falha transitória antes de qualquer texto, raciocínio ou chamada: no máximo uma repetição, com espera cancelável de um segundo.
- Depois de qualquer saída: preserva o texto parcial, encerra o turno com causa e oferece recuperação na conversa.
- Duas falhas idênticas de ferramenta sem avanço: a terceira solicitação é interrompida. Monitoramento de leitura explicitamente pedido permanece sujeito ao limite normal do turno.
- Autenticação, contexto, privacidade e aprovação não entram na repetição transitória. Rejeição por tamanho de contexto tem recuperação própria: novo pedido menor, no máximo duas vezes e somente antes de qualquer saída.
- A tela mostra interrupção em vez de conclusão para turnos com erro.

## Confidencialidade

Resultados de ferramentas identificados como reservados ficam no histórico local.
Antes de enviar contexto a um modelo externo, são substituídos por um aviso de retenção.
Argumentos de ferramenta e blocos de contexto derivados reservados recebem o mesmo tratamento.
O modelo deve explicar a ausência, não inventar dados nem consultar repetidamente o conteúdo retido.

Pedidos explícitos do usuário e mensagens comuns não são apagados para contornar a política.
Marcas persistentes de confidencialidade continuam exigindo modelo local.
A retenção usa o detector existente: não é garantia universal de identificação de dados sensíveis.

## Autorização do terminal

O cartão do harness autoriza uma capacidade interna de abertura, de uso único.
O terminal revalida caminho e limites antes de executar; não interpreta o resumo como um segundo token.
A rota direta continua exigindo sua confirmação normal. Nenhuma rota expõe a capacidade interna.

## Verificação

`teste/resiliencia_modelos_teste.mjs` exercita recuperação, preservação parcial,
privacidade, repetição sem avanço e abertura autorizada com tmux simulado.
`teste/resiliencia_tela.py` verifica recuperação em 1280 e 390 pixels contra o pacote protegido.
O replay da conversa reportada é offline: não reenvia a tarefa nem modifica o histórico.

## Contexto contínuo sem telemetria

Antes de cada inferência, o harness mede os bytes UTF-8 do pedido montado,
incluindo os esquemas de ferramentas e uma reserva para o adaptador.
Isso é um orçamento preventivo, não uma medição de tokens ou declaração
da capacidade do modelo. O medidor continua dizendo “não medido” quando
o provedor não informa tokens.

O padrão é 64.000 bytes, dos quais 16.000 ficam reservados para o adaptador.
Somente sessões registradas pelo integrador OpenDesign recebem orçamento
de 320.000 bytes, compatível com seu limite separado de entrada.
O cliente ou modelo não pode ampliar esse orçamento por um argumento.

Quando necessário, o harness registra uma projeção menor com índice de
trechos antigos, objetivo inicial, pedido vigente, correções recentes,
resultados confirmados/falhos e referências de retomada. Plano, tarefas
e aprovações continuam vindos dos eventos originais, nunca de um resumo
gerado pelo modelo. O conteúdo do checkpoint é dado, não autorização.

O registro original não é apagado. `sessao_ler` recupera originais por
sequência ou busca; a entrega ativa recupera trechos relevantes para
o pedido atual. Histórico legado de assinatura participa desse mesmo
orçamento, em vez de ser acrescentado depois da compactação.

Se o provedor rejeitar o contexto antes de responder, o orçamento cai
para 60% do anterior e o harness só tenta novamente quando o pedido
realmente ficou menor. Há no máximo duas recuperações por turno.
Nenhuma ferramenta concluída é reenviada por esse mecanismo.
Se instruções, ferramentas e pedido atual não couberem nem sem histórico
antigo, a conversa fica disponível com erro explicativo: não se corta
silenciosamente o pedido atual para simular sucesso.

Isso permite continuidade além de uma janela, não contexto literalmente
infinito ou lembrança perfeita de todos os detalhes. A reserva do adaptador
não é uma contagem exata do protocolo ou de imagens; provedores com limites
menores ainda podem recusar um pedido e precisar de uma mudança explícita.

`teste/contexto_independente_teste.mjs` cobre histórico longo sem telemetria,
decisão antiga recuperada, reabertura, orçamento por integrador, histórico
legado, rejeição recuperável, ausência de replay e checkpoint adversarial.
`teste/contexto_continuo_tela.py` usa uma CLI de assinatura sintética sem
telemetria contra o pacote protegido e verifica continuidade e tela móvel.
Os ensaios antigos de compactação por tokens usam orçamento de bytes alto
explicitamente para isolar os limiares medidos, sem relaxar suas asserções
de alcance, preservação e tamanho.
