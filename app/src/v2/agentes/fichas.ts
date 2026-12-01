export interface Inspiracao { nome: string; motivo: string }
export interface Ficha {
    id: string;
    nome: string;
    papel: string;
    quem: string;
    inspiracao: { animal: Inspiracao; folclore: Inspiracao; profissao: Inspiracao } | null;
    origem?: string;
    chamar: string;
    comoFoiFeito: readonly string[];
}

const comoFoiFeito = [
    'Personagens originais criados para este app, inspirados na fauna e no folclore brasileiros.',
    'Desenhados com um modelo de geração de imagens a partir de uma folha de referência feita pelo criador do app; depois, recortados e preparados para a interface.',
    'A família usa bustos chibi em desenho vetorial 2D: sem boca, olhos fechados em arco de sorriso, losango dourado na testa, bochechas vermelhas, orelhas pontudas e fundo transparente. Feitos para leitura de 32 a 256 px.',
    'No app, recebem movimento lo-fi lento: respiração e cabelo ao vento. Só o personagem se move.',
    'Não são cópias de personagens existentes. Símbolos religiosos sagrados foram deixados de fora de propósito, por respeito.',
    'Criado por Fábio Chagas',
] as const;
const papelDeColega = 'É um papel que você pode dar a um colega; quem executa é o motor que você escolher.';
const inspiracao = (animal: string, motivoAnimal: string, folclore: string, motivoFolclore: string, profissao: string, motivoProfissao: string): NonNullable<Ficha['inspiracao']> => ({
    animal: { nome: animal, motivo: motivoAnimal }, folclore: { nome: folclore, motivo: motivoFolclore }, profissao: { nome: profissao, motivo: motivoProfissao },
});

export const fichas: readonly Ficha[] = [
    {
        id: 'koema', nome: 'Koema', papel: 'Orquestra os pedidos e confere o resultado antes de entregar.',
        quem: 'Recebe o que você pede, decide qual colega ajuda e confere o resultado antes de entregar. Pergunta antes de enviar dados para fora ou fazer algo que não possa ser desfeito. Não toma essas decisões sem você.',
        inspiracao: null,
        origem: 'O nome vem de “coema”, do tupi antigo: amanhecer ou começo do dia. Koema não tem par de animal nem figura do folclore. Seu visual tem cabelo castanho, flor branca e laranja, marca dourada na testa e pintura vermelha no rosto.',
        chamar: 'Fale com Koema na Conversa do app. Ela recebe seu pedido e coordena a ajuda dos colegas.', comoFoiFeito,
    },
    {
        id: 'predador', nome: 'Predador', papel: 'Estuda referências e propõe o que vale recriar.',
        quem: 'Ajuda você a estudar arquivos, links e ideias, comparar opções e propor algo novo. Lê licença e pede aprovação do plano antes do estudo. Não baixa nem executa o alvo, não instala melhorias e não copia código, texto, ícones ou marcas do material estudado.',
        inspiracao: inspiracao('Onça-pintada', 'O animal de referência.', 'Curupira', 'Cabelo de fogo, guardiã da mata.', 'Cientista de campo', 'Estuda e registra achados.'),
        chamar: '@predador na conversa, depois de cadastrar o colega na Sala. O estudo com plano e achados fica em Predador; o comando /predador na Conversa também abre esse caminho.', comoFoiFeito,
    },
    {
        id: 'memoria', nome: 'Memória', papel: 'Ajuda a encontrar e ler notas e suas ligações.',
        quem: 'Ajuda você a consultar notas, buscar assuntos e ver ligações no universo da memória. A tela trabalha por leitura, com busca, lista e grafo. Não edita as notas por essa tela.',
        inspiracao: inspiracao('Coruja murucututu', 'O animal de referência.', 'Cuca', 'Sabedoria antiga.', 'Bibliotecária digital', 'Ajuda a encontrar notas.'),
        chamar: '@memoria na conversa, depois de cadastrar o colega na Sala. As notas e suas ligações ficam em Memória.', comoFoiFeito,
    },
    {
        id: 'reunioes', nome: 'Reuniões', papel: 'Ajuda a acompanhar transcrições, resumos e pendências.',
        quem: 'Reúne a transcrição, o áudio disponível, os resumos e as pendências para você consultar. Permite conferir falantes e marcar itens do checklist. Não inventa responsável ou prazo quando isso não está registrado.',
        inspiracao: inspiracao('Uirapuru', 'O canto.', 'Iara', 'A voz encantada.', 'Podcaster, com headset', 'A voz como ferramenta de trabalho.'),
        chamar: '@reunioes na conversa, depois de cadastrar o colega na Sala. As gravações e os resumos ficam em Reuniões.', comoFoiFeito,
    },
    {
        id: 'criar', nome: 'Criar', papel: 'Transforma pedidos em peças visuais para revisar.',
        quem: 'Ajuda a criar imagens, lâminas e apresentações, com prévia, versões e exportação. Mostra a disponibilidade do motor e permite revisar a peça. Não gera quando o motor necessário está indisponível.',
        inspiracao: inspiracao('Arara', 'O animal de referência.', 'Mula-sem-cabeça em versão fofa', 'A chama como criatividade.', 'Designer', 'Cria peças visuais.'),
        chamar: '@criar na conversa, depois de cadastrar o colega na Sala. Os projetos e as peças ficam em Criar.', comoFoiFeito,
    },
    {
        id: 'automacoes', nome: 'Automações', papel: 'Organiza rotinas de leitura e avisos dentro do app.',
        quem: 'Ajuda a montar rotinas que leem dados permitidos, pedem resumos ao motor local e deixam avisos no app. Mostra os passos e pede confirmação para ligar. Essas rotinas não gravam arquivos nem enviam mensagens para fora.',
        inspiracao: inspiracao('Beija-flor', 'Velocidade.', 'Saci', 'Gorro vermelho e redemoinho, sem cachimbo.', 'Engenheiro de processos', 'Organiza os passos das rotinas.'),
        chamar: '@automacoes na conversa, depois de cadastrar o colega na Sala. As rotinas e o histórico ficam em Automações.', comoFoiFeito,
    },
    {
        id: 'agentes', nome: 'Agentes', papel: 'Ajuda a acompanhar colegas e organizar a equipe.',
        quem: `Ajuda você a ver quem trabalha, o que espera sua resposta e como os colegas se organizam. ${papelDeColega} A tela mostra sessões e permite gerenciar colegas; a persona não é um motor próprio nem ignora as permissões de cada colega.`,
        inspiracao: inspiracao('Capivara', 'Calma; todos convivem com ela.', 'Caipora', 'Guardiã que lidera os bichos.', 'Gerente de equipe', 'Organiza os colegas.'),
        chamar: '@agentes na conversa, depois de cadastrar o colega na Sala. A equipe e a atividade ficam em Agentes e na Sala.', comoFoiFeito,
    },
    {
        id: 'revisor', nome: 'Revisor', papel: 'É o papel de conferir o trabalho de outro colega.',
        quem: `Você pode atribuir a ele a conferência do trabalho e ligá-lo como revisor de outro colega na Sala. ${papelDeColega} Não há motor dedicado de revisão; o nome não garante que o resultado esteja correto.`,
        inspiracao: inspiracao('Tamanduá-bandeira', 'Confere formiga por formiga.', 'Lobisomem em versão fofa', 'Vigia noturno, a lua.', 'Auditor', 'Confere o trabalho.'),
        chamar: '@revisor na conversa, depois de cadastrar o colega na Sala. A relação “revisado por” fica no cadastro dos colegas.', comoFoiFeito,
    },
    {
        id: 'pesquisa', nome: 'Pesquisa', papel: 'É o papel de investigar fontes na conversa.',
        quem: `Você pode pedir a esse colega que investigue fontes e apresente o que encontrou. ${papelDeColega} Trabalha com os acessos permitidos ao colega; não há uma tela ou motor dedicado de pesquisa, nem acesso à web garantido pelo personagem.`,
        inspiracao: inspiracao('Boto-cor-de-rosa', 'O animal de referência.', 'Boto encantado', 'O chapéu branco.', 'Jornalista investigativa', 'Investiga fontes.'),
        chamar: '@pesquisa na conversa, depois de cadastrar o colega na Sala. Vive como colega na Sala.', comoFoiFeito,
    },
    {
        id: 'financas', nome: 'Finanças', papel: 'É o papel de ajudar com números e caixa na conversa.',
        quem: `Você pode dar a esse colega pedidos sobre números e caixa, com os dados que disponibilizar. ${papelDeColega} Não há tela ou motor financeiro dedicado; a persona não conecta contas nem movimenta dinheiro.`,
        inspiracao: inspiracao('Tatu-bola', 'Protege, se fecha.', 'Boitatá', 'Protetor, brilho de fogo dourado.', 'Analista financeira', 'Trabalha com números e caixa.'),
        chamar: '@financas na conversa, depois de cadastrar o colega na Sala. Vive como colega na Sala.', comoFoiFeito,
    },
    {
        id: 'canais', nome: 'Canais', papel: 'Ajuda a acompanhar o estado das conexões de mensagens.',
        quem: `A tela de Canais mostra o estado da conexão e o pareamento disponível. Na Sala, ${papelDeColega.toLowerCase()} A tela é de consulta: não reinicia nem apaga a sessão de mensagens e não envia mensagens por você.`,
        inspiracao: inspiracao('Tucano', 'Bico grande, mensageiro.', 'Saci-mensageiro do vento', 'Mensageiro do vento.', 'Comunicador', 'Acompanha os canais de comunicação.'),
        chamar: '@canais na conversa, depois de cadastrar o colega na Sala. O estado das conexões fica em Canais.', comoFoiFeito,
    },
    {
        id: 'terminal', nome: 'Terminal', papel: 'Ajuda a construir e corrigir com o motor escolhido.',
        quem: `Na Sala, ${papelDeColega.toLowerCase()} A tela Terminal abre sessões do catálogo do app para você trabalhar e reanexar depois. Não é um programador com motor próprio; sessões externas existentes aparecem só para leitura.`,
        inspiracao: inspiracao('João-de-barro', 'Construtor.', 'Curupira de pés virados', 'Deixa rastro ao contrário, como quem depura.', 'Programador', 'Constrói e corrige.'),
        chamar: '@terminal na conversa, depois de cadastrar o colega na Sala. As sessões ficam em Terminal.', comoFoiFeito,
    },
];

// Só identidades conhecidas têm ficha; uma sessão com id arbitrário não recebe uma persona inventada.
export const fichaDe = (id: string) => fichas.find((f) => f.id === id);
