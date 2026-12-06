// D1034 · suíte fixa do bake-off automático. Módulo (não JSON ao lado) para empacotar sem caminho vizinho; o sha é do JSON canônico.
export default {
  "name": "koema-auto-v1",
  "description": "Suíte do bake-off automático (D1034): 3 casos por tarefa, resposta curta e exata, conteúdo sintético.",
  "cases": [
    { "id": "g1", "task": "general", "prompt": "Qual é a capital do Brasil? Responda apenas com o nome da cidade.", "expected": "Brasília" },
    { "id": "g2", "task": "general", "prompt": "Quantos dias tem uma semana? Responda apenas o número.", "expected": "7" },
    { "id": "g3", "task": "general", "prompt": "Qual é o oposto de 'quente'? Responda apenas com uma palavra, em minúsculas.", "expected": "frio" },
    { "id": "c1", "task": "coding", "prompt": "Em Python, qual o resultado de len([1, 2, 3])? Responda apenas o número.", "expected": "3" },
    { "id": "c2", "task": "coding", "prompt": "Em JavaScript, qual o valor de typeof 42? Responda apenas a palavra, sem aspas.", "expected": "number" },
    { "id": "c3", "task": "coding", "prompt": "Em Python, qual o resultado de 7 // 2? Responda apenas o número.", "expected": "3" },
    { "id": "r1", "task": "reasoning", "prompt": "Receita 1200, custo 900. Qual a margem percentual sobre a receita? Responda apenas com o número inteiro, sem símbolo.", "expected": "25" },
    { "id": "r2", "task": "reasoning", "prompt": "Um preço de 200 aumenta 10%. Qual o novo preço? Responda apenas o número inteiro.", "expected": "220" },
    { "id": "r3", "task": "reasoning", "prompt": "Três contratos rendem 10, 20 e 30 por mês. Qual a soma anual? Responda apenas o número inteiro.", "expected": "720" },
    { "id": "e1", "task": "extraction", "prompt": "Extraia o nome da pessoa. Texto: 'Ana comprou um livro'. Responda apenas com o nome.", "expected": "Ana" },
    { "id": "e2", "task": "extraction", "prompt": "Extraia o código do pedido. Texto: 'Pedido Z17 entregue'. Responda apenas com o código.", "expected": "Z17" },
    { "id": "e3", "task": "extraction", "prompt": "Extraia a cidade. Texto: 'Entrega em Recife, amanhã'. Responda apenas com a cidade.", "expected": "Recife" }
  ]
};
