// Onda 18c (P1-6) · classificador de intenção do Predador, puro (sem import): a tela e o teste usam ESTE arquivo.
// Frase → rascunho { intenção, alvo, tipo, até onde, o que não fazer }. O que a frase não disse vira pergunta com opções
// (o quê, até onde, o que não fazer); cada resposta preenche o rascunho até o escopo fechar.
export type Opcao = { id: string; rotulo: string };
export type Pergunta = { id: string; texto: string; opcoes: Opcao[] };
// Onda 18i (P2-3): `naoFazerTodos` guarda TODAS as restrições da frase (naoFazer = a primeira, para quem só lê uma); `confirmada` = a pessoa
// escolheu a intenção numa pergunta; `candidatas` = intenções prováveis, da mais para a menos (as opções da pergunta).
export type Rascunho = { intencao: string | null; alvo: string | null; tipo: string | null; ateOnde: string | null; naoFazer: string | null; naoFazerTodos?: string[]; confirmada?: boolean; ambigua?: boolean; candidatas?: string[]; verTodas?: boolean; riscos?: string[]; naoFazerRespondido?: boolean; original: string; pelaFrase: boolean;
    principal?: string; aMais?: PedidoAMais[] }; // onda 18m: a oração principal (vira o texto do caso) e as outras, decididas uma por uma
export type PedidoAMais = { texto: string; decisao?: 'fora' | 'separado' | 'junta' };
export type Resultado = { naoFazer?: string | null; intencao: string; confianca: 'alta' | 'media' | 'baixa'; alvo: string | null; tipo: string | null; tipoNome: string | null;
    perguntas?: Pergunta[]; escopo?: { intencao: string; alvo: string; ateOnde: string; naoFazer: string; extra: Record<string, string> }; resumo?: string };

export const INTENCOES_BOT: Opcao[] = [
    { id: 'estudar', rotulo: 'Estudar como funciona' }, { id: 'absorver', rotulo: 'Trazer uma função para a Koema' },
    { id: 'comparar', rotulo: 'Comparar opções' }, { id: 'criar', rotulo: 'Criar algo novo' }];
// Os mesmos nomes da tabela do servidor (servidor/predador/tabela.mjs, TIPOS).
export const TIPO_NOME: Record<string, string> = { binario_app: 'Binário ou app', repositorio: 'Repositório', site_servico: 'Site ou serviço', extensao: 'Extensão',
    skill_prompt: 'Habilidade ou instrução', documento: 'Documento, planilha ou deck', video_artigo: 'Vídeo ou artigo', ideia: 'Ideia em texto' };
const ATE_ONDE: Record<string, Opcao[]> = {
    estudar: [{ id: 'caderno', rotulo: 'Caderno de achados' }, { id: 'proposta', rotulo: 'Achados e proposta do que criar' }, { id: 'espec', rotulo: 'Especificação de comportamento' }],
    absorver: [{ id: 'espec', rotulo: 'Especificação da função' }, { id: 'proposta', rotulo: 'Proposta de como trazer' }, { id: 'prototipo', rotulo: 'Protótipo funcional' }],
    comparar: [{ id: 'tabela', rotulo: 'Tabela comparativa' }, { id: 'recomendacao', rotulo: 'Tabela e recomendação' }],
    criar: [{ id: 'proposta', rotulo: 'Só proposta' }, { id: 'prototipo', rotulo: 'Protótipo funcional' }, { id: 'completo', rotulo: 'Implementação completa' }],
};
// onda 18l: "Nada a restringir" vem primeiro (a pergunta é feita em todo caso aberto; quem não quer restringir responde com um clique)
const NAO_FAZER: Opcao[] = [{ id: 'nada', rotulo: 'Nada a restringir' }, { id: 'nao_baixar', rotulo: 'Não baixar nem executar o alvo' }, { id: 'nao_original', rotulo: 'Não mexer no original' },
    { id: 'sem_deploy', rotulo: 'Sem deploy' }, { id: 'sem_nuvem', rotulo: 'Não mandar nada para a nuvem' }];
const OQUE: Opcao[] = Object.entries(TIPO_NOME).map(([id, rotulo]) => ({ id, rotulo }));
const OUTRA: Opcao = { id: 'outra', rotulo: 'Outra coisa' }; // abre as quatro intenções
// onda 18m: nenhuma das duas leva o pedido para o caso; "separado" só fica anotado no resumo para a pessoa pedir depois, num caso próprio
// onda 18n: o corte agora é largo e corta também o que é do alvo ("compare Postgres e MySQL"): "Faz parte do alvo" devolve o pedaço ao
// texto do caso por ESCOLHA da pessoa (ele aparece em "O caso abre com este texto" e passa pelo aviso de risco). A 1ª opção continua "fora".
const A_MAIS: Opcao[] = [{ id: 'fora', rotulo: 'Deixar de fora' }, { id: 'separado', rotulo: 'Anotar para pedir em separado' }, { id: 'junta', rotulo: 'Faz parte do alvo' }];
const PERGUNTA: Record<string, (r: Rascunho) => Pergunta> = {
    intencao: (r) => {
        const ids = r.verTodas || !r.candidatas?.length ? INTENCOES_BOT.map((o) => o.id) : r.candidatas;
        const opcoes = ids.map((id) => INTENCOES_BOT.find((o) => o.id === id) as Opcao);
        return { id: 'intencao', texto: r.intencao && !r.verTodas ? `Entendi "${rotulo(INTENCOES_BOT, r.intencao).toLowerCase()}". É isso?` : 'O que quer fazer com isso?', opcoes: r.verTodas || ids.length >= INTENCOES_BOT.length ? opcoes : [...opcoes, OUTRA] };
    },
    oque: () => ({ id: 'oque', texto: 'O que é o alvo?', opcoes: OQUE }),
    ateOnde: (r) => ({ id: 'ateOnde', texto: 'Até onde quer ir?', opcoes: ATE_ONDE[r.intencao || 'estudar'] }),
    naoFazer: (r) => {
        const ja = (r.naoFazerTodos || []).filter((x) => x !== 'nada').map((x) => rotulo(NAO_FAZER, x).toLowerCase());
        return { id: 'naoFazer', texto: `${r.riscos?.length ? `Atenção: o pedido fala de ${r.riscos.join(', ')}. ` : ''}O que NÃO fazer?${ja.length ? ` Já anotei: ${ja.join('; ')}.` : ''}`, opcoes: NAO_FAZER };
    },
    // onda 18m: a lista inteira aparece em toda pergunta; a pessoa decide o item marcado "agora"
    aMais: (r) => {
        const l = r.aMais || [], i = l.findIndex((x) => !x.decisao);
        const itens = l.map((x, j) => `${j + 1}. "${x.texto}" (${x.decisao === 'fora' ? 'fica de fora' : x.decisao === 'separado' ? 'para pedir em separado' : x.decisao === 'junta' ? 'faz parte do alvo' : j === i ? 'decida agora' : 'a decidir'})`);
        return { id: 'aMais', texto: `Pedidos a mais (${l.length}): não entram no alvo nem no texto do caso, a não ser o que você disser que faz parte do alvo. Decida um por um. ${itens.join(' · ')}`, opcoes: A_MAIS };
    },
};
const VAGO = /^(isso|disso|isto|disto|aquilo|daquilo|ele|ela|algo|coisa|uma coisa|l[aá]|aqui|ali)?$/;
const PARADA = new Set(['de', 'do', 'da', 'o', 'a', 'um', 'uma', 'esse', 'essa', 'este', 'esta', 'que', 'pra', 'para', 'novo', 'nova', 'meu', 'minha']);

// Onda 18d (P1-6): acento e maiúscula saem antes dos padrões ("análise" = "analise"); o texto do alvo continua como foi escrito.
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function intencaoDe(frase: string, original = ''): string | null {
    // onda 18h (P2-8): negação não é pedido ("sem copiar o código deles" não pede cópia)
    // onda 18i: "não quero comparar nada, quero criar", "não é pra estudar": o verbo negado sai antes dos padrões
    const h = semAcento(frase).replace(/\b(?:sem|nao(?:\s+(?:quero|queria|preciso|precisa|vou|vamos|e\s+pra|e\s+para|tem\s+que))?)\s+(?:copiar|clonar|baixar|trazer|mexer|compar\w*|estud\w*|analis\w*|cri\w*|absorv\w*)\b(?:\s+(?:nada|nenhum\w*|eles?|elas?))?/g, ' ');
    if (/\bcompar|diferenca|versus|\bvs\.?\s(?!code\b)|\bpros\s+e\s+contras\b/.test(h) || /\b[A-ZÀ-Ú][\w.+-]*\s+contra\s+(?:o\s+|a\s+)?[A-ZÀ-Ú]/.test(original)) return 'comparar';
    // onda 18i: "implementa na Koema…", "traz pro nosso app…", "coloca isso no app": trazer para dentro, antes de "implementa" virar criar
    if (/\b(?:implement\w*|traz\w*|trag\w*|porta\w*|leva\w*|coloc\w*|bota\w*|adicion\w*|acrescent\w*|po(?:e|r|nha))\b.*\b(?:n[ao]|pr[ao]|para\s+[ao]|dentro\s+d[ao])\s+(?:nosso\s+|meu\s+)?(?:koema|app|aplicativo)\b/.test(h)) return 'absorver';
    // onda 18f (P1-5): "X ou Y, qual serve melhor?" e "qual é melhor" comparam
    // onda 18g: "X é melhor que Y?", "compensa usar X no lugar do Y", "avalia se vale"
    if (/\be\s+(?:melhor|pior)\s+(?:que|do\s+que)\b|\bcompensa\b|\bno\s+lugar\s+d[oae]s?\b|\bavali\w*\s+se\b/.test(h)) return 'comparar';
    // onda 18h: "entre o Zed e o Helix, qual…", "vale mais a pena o X ou o Y", "Notion ou Anytype para…?" (dois nomes próprios com "ou")
    if (/\bentre\b.+\be\b.+\bqual\b|\bvale\s+(?:mais\s+)?a\s+pena\b.*\bou\b/.test(h) || /(?:^|[\s,])(?:o\s+|a\s+)?[A-ZÀ-Ú][\w.+-]*\s+ou\s+(?:o\s+|a\s+)?[A-ZÀ-Ú][\w.+-]*/.test(original)) return 'comparar';
    if (/\bou\b[^?]*\bqual\b|\bqual\s+(?:e\s+|serve\s+|fica\s+|vale\s+)?(?:o\s+|a\s+)?melhor\b|\bqual\s+(?:dos|das)\b/.test(h)) return 'comparar';
    // "faz igual o Granola faz…", "faz como o Things": criar inspirado em alguém
    if (/^(?:(?:eu\s+)?(?:quero|queria|preciso)\s+)?(?:fa(?:z|zer|ca)|cria|criar|monta|montar)\s+(?:igual|como|parecido com|tipo)\s+(?:o|a|ao)?\s*[a-z]/.test(h)) return 'criar';
    // Onda 18e: "me diz o que vale copiar" pede avaliação (estudar), não a cópia; resumo de vídeo/artigo/link é estudar, não criar
    // onda 18h: "faz um clone do Linear" é criar (com pergunta de até onde); "o que o Raycast faz de diferente" é estudar
    // clone sem dizer se copia o código é ambíguo (criar do zero ou trazer a função): fica sem intenção e a primeira pergunta é essa
    if (/\b(?:fa(?:z|zer|ca)|cria|criar|monta|montar)\s+(?:um|uma)\s+clone\b/.test(h)) return /\b(?:sem|nao)\s+copiar\b|\bdo zero\b/.test(semAcento(frase)) ? 'criar' : null;
    const estudo = /^o que (?:o|a|os|as)\s+\S+(?:\s+\S+)?\s+(?:faz|tem|usa)\b|\bde diferente\b|estud|analis|referencia|benchmark|\bolh(a|ar|e|ando)\b|\bd(a|e|ar) uma olhada|entend|como funciona|investig|\bexamin|\bpesquis|\bdestrinch|\bdisseca|\bv(er|e|eja)\s+como\b|\bexplic|\bmostr(a|e|ar)\s+como\b|\brevis(a|ao|ar|e)\b|\bdescobr|\bdesmont|engenharia reversa|\bpor\s?que\b|\b(?:le|ler|leia)\s+(?:esse|essa|este|esta|o|a)\b|\bresum\w*\b.*(video|artigo|post|livro|podcast|palestra|https?:)/.test(h);
    if (estudo && /\bo que vale (a pena )?(copiar|trazer|absorver)/.test(h)) return 'estudar';
    // onda 18g: "põe na Koema", "quero que a Koema tenha", "replicar o modo foco do Things"
    if (/\bpo(?:e|r|nha)\b.*\b(?:na|pra|para\s+a)\s+koema\b|\bkoema\s+(?:tenha|ganhe|faca)\b|\breplic/.test(h)) return 'absorver';
    if (/\bincorpor\w*\b|\bintegr\w*\b.*\bkoema\b/.test(h)) return 'absorver';
    if (/absorv|copiar|\bcopia\b|clonar|\b(traz(er)?|porta(r)?|leva(r)?)\b.*\b(para|pra|pro)\s+(a\s+)?koema/.test(h)) return 'absorver';
    // verbo de estudo vence o substantivo "função" ("quero entender a função de backlinks" é estudar, não trazer)
    if (estudo) return 'estudar';
    if (/funcao|funcionalidade|feature/.test(h)) return 'absorver';
    if (/\bcri(a|ar|e)\b|\bdesenh(a|ar|e)\b|\bparecid[ao]\s+com\b|\bfa(z|zer|ca)\b|\bmont|\bbuild|\bconstro(i|e)|\bdesenvolv|\bgera(r)?\b|\bimplement/.test(h)) return 'criar';
    if (/^(?:eu\s+)?(?:quero|queria|preciso(?:\s+de)?)\s+(?:um|uma)\s/.test(h)) return 'criar'; // "quero um bot de Telegram que…"
    return null;
}
// Onda 18i (P2-3): as intenções prováveis, da mais para a menos: a que a regra leu primeiro, depois as que têm sinal fraco na frase.
const SINAL: [string, RegExp][] = [['estudar', /estud|analis|entend|olh|como funciona|investig|pesquis|explic|resum|\bler\b|\ble\b|por\s?que|descobr/], ['absorver', /traz|trag|copi|clon|absorv|port|incorpor|integr|koema|nosso app|funcao|funcionalidade|feature|recurso|replic/],
    ['comparar', /compar|melhor|pior|\bou\b|versus|\bvs\b|contra|qual\b|vale a pena|compensa/], ['criar', /cri|faz|mont|desenh|constro|gera|implement|bot\b|tela|painel|quero um|quero uma/]];
function candidatasDe(h: string, lida: string | null): string[] {
    const ordem = [...(lida ? [lida] : []), ...SINAL.filter(([id, re]) => id !== lida && re.test(h)).map(([id]) => id)];
    for (const id of ['estudar', 'absorver', 'criar', 'comparar']) if (ordem.length < 2 || (!lida && ordem.length < 3)) { if (!ordem.includes(id)) ordem.push(id); }
    return ordem.slice(0, 3);
}
function tipoDoLink(u: string): string {
    if (/github\.com|gitlab\.com|bitbucket\.org|npmjs\.com\/package|pypi\.org\/project/.test(u)) return 'repositorio';
    if (/youtube\.com|youtu\.be|vimeo\.com|medium\.com|\/blog\//.test(u)) return 'video_artigo';
    if (/chromewebstore|chrome\.google\.com\/webstore|marketplace\.visualstudio|addons\.mozilla/.test(u)) return 'extensao';
    return 'site_servico';
}
// Onda 18f (P1-5): o que a frase diz sobre ESCOPO (até onde, o que não fazer) não faz parte do alvo: sai do fim do texto.
const ESCOPO_FIM = /(?:[,;.]?\s*(?:mas\s+|e\s+)?(?:s[oó]\s+(?:a\s+)?proposta|prot[oó]tipo(?:\s+funcional)?|sem\s+deploy|tabela(?:\s+comparativa)?|(?:n[aã]o|sem)\s+(?:baixar|executar|rodar|instalar|mexer)(?:\s+(?:nada|no\s+original|em\s+nada))?|(?:n[aã]o|sem)\s+mandar\s+nada\s+(?:pr[ao]|para\s+a)\s+nuvem|offline|tudo\s+local)\s*[.!]?\s*)+$/i;
export const semEscopo = (s: string) => s.replace(ESCOPO_FIM, '').replace(/[\s,;:]+$/, '').trim();
const MARCA: Record<string, string> = { chrome: 'Chrome', firefox: 'Firefox', safari: 'Safari', edge: 'Edge', vscode: 'VS Code', telegram: 'Telegram', whatsapp: 'WhatsApp', slack: 'Slack', notion: 'Notion', obsidian: 'Obsidian' };
const comMarca = (s: string) => s.replace(/\b(chrome|firefox|safari|edge|telegram|whatsapp|slack)\b/gi, (m) => MARCA[m.toLowerCase()] || m);
const PROPRIO = "[A-ZÀ-Ú][\\w.+-]*(?:\\s+[A-ZÀ-Ú][\\w.+-]*)*";
// Alvo e tipo pela frase: padrões nomeados primeiro; senão, a frase sem o verbo da intenção.
function alvoDe(t0: string, intencao: string | null): { alvo: string | null; tipo: string | null; pelaFrase: boolean } {
    const t = semEscopo(t0.replace(/[?!]+\s*$/, ''));
    const url = t.match(/https?:\/\/\S+/);
    if (url) return { alvo: url[0], tipo: /\b(v[ií]deo|artigo|post)\b/i.test(t) ? 'video_artigo' : tipoDoLink(url[0]), pelaFrase: true };
    const nome = (s: string | undefined) => (s && !PARADA.has(s.toLowerCase()) ? s : null);
    // "X ou Y (ou Z), qual…" / "compara o X com o Y": os alvos lado a lado
    let m = t.match(new RegExp(`^(${PROPRIO}(?:\\s*,\\s*${PROPRIO})*)\\s+ou\\s+(${PROPRIO})\\s*[,:]?\\s*qual\\b`));
    if (m) return { alvo: `${m[1].split(/\s*,\s*/).join(', ')} e ${m[2]}`, tipo: null, pelaFrase: true };
    m = t.match(new RegExp(`\\b[Cc]ompar\\w*\\s+(?:(?:os|as|o|a)\\s+)?(${PROPRIO})\\s+com\\s+(?:(?:os|as|o|a)\\s+)?(${PROPRIO})\\s*$`)); // sem /i: o nome próprio começa com maiúscula de verdade
    if (m) return { alvo: `${m[1]} e ${m[2]}`, tipo: null, pelaFrase: true };
    // "faz igual o Granola faz as notas de reunião": criar inspirado em alguém
    m = t.match(new RegExp(`\\b(?:[Ff]a(?:z|zer|ça)|[Cc]ria|[Cc]riar|[Mm]onta|[Mm]ontar)\\s+(?:igual|como|parecido\\s+com|tipo)\\s+(?:o|a|ao)?\\s*(${PROPRIO})(?:\\s+(?:faz|fazem|tem|mostra)\\s+(?:(?:os|as|o|a)\\s+)?([^,;]+?))?\\s*$`));
    if (m) return { alvo: m[2] ? `${m[2].trim()}, inspirado em ${m[1]}` : `inspirado em ${m[1]}`, tipo: null, pelaFrase: true };
    m = t.match(/\b(?:pacote|biblioteca|lib)\s+(npm|pip|pypi)\s+([@\w./-]+)/i);
    if (m) return { alvo: `${m[2]} (pacote ${m[1].toLowerCase()})`, tipo: 'repositorio', pelaFrase: true };
    // "o plugin Dataview do Obsidian"
    m = t.match(new RegExp(`\\b[Pp]lugin\\s+(${PROPRIO})\\s+(?:do|da|de|para\\s+o|para\\s+a)\\s+(${PROPRIO})`));
    if (m) return { alvo: `${m[1]} (plugin do ${m[2]})`, tipo: 'extensao', pelaFrase: true };
    // criar: o que vai ser criado é a descrição inteira ("uma extensão do chrome que salva abas"), não um nome a estudar
    if (intencao !== 'criar') {
        m = t.match(/\b(app|aplicativo|programa|software|bin[aá]rio)\b(?:\s+de\s+((?:[a-zà-ú]+\s+){0,2}?[a-zà-ú]+))?\s+(?:(?:chamado|do|da)\s+)?([^\s,.;!?]+(?:\s+[A-Z][^\s,.;!?]*)*)/i);
        // com /i o [A-Z] casa minúscula: a continuação do nome só fica enquanto a palavra começa com maiúscula de verdade (onda 18f)
        const n3 = m?.[3] ? (([p1, ...rest]) => { const i = rest.findIndex((w) => w[0] === w[0].toLowerCase()); return [p1, ...(i < 0 ? rest : rest.slice(0, i))].join(' '); })(m[3].split(/\s+/)) : null;
        if (m && nome(n3 ?? undefined)) return { alvo: `${n3} (${m[1].toLowerCase()}${m[2] ? ` de ${m[2]}` : ''})`, tipo: 'binario_app', pelaFrase: true };
    }
    m = t.match(/\bfun[cç][aã]o\s+de\s+([^\s,.;!?]+\s+(?:do|da|de)\s+[^\s,.;!?]+)/i); // "a função de busca do Raycast": a função e de quem ela é
    if (m && !/\s(?:do|da|de)\s+(?:que|um|uma|o|a)$/i.test(m[1])) return { alvo: `${m[1]} (função)`, tipo: null, pelaFrase: true };
    m = t.match(/\bfun[cç][aã]o\s+(?:de|do|da)\s+([^\s,.;!?]+)[.!?]?\s*$/i); // "a função de backlinks" (fim da frase): alvo é a função
    if (m && nome(m[1])) return { alvo: `${m[1]} (função)`, tipo: null, pelaFrase: true };
    m = t.match(/\b(reposit[oó]rio|repo)\s+(?:(?:do|da|de)\s+)?([\w./-]+)/i);
    if (m && nome(m[2])) return { alvo: `${m[2]} (repositório)`, tipo: 'repositorio', pelaFrase: true };
    if (intencao !== 'criar') {
        m = t.match(/\bextens[aã]o\s+(?:(?:do|da|de)\s+)?([^\s,.;!?]+(?:\s+[A-Z][^\s,.;!?]*)*)/i); // nome com mais de uma palavra ("Dark Reader")
        // com /i o [A-Z] casa minúscula também: a continuação só fica enquanto a palavra começa com maiúscula de verdade
        if (m && nome(m[1])) { const [p1, ...rest] = m[1].split(/\s+/), i = rest.findIndex((w) => w[0] === w[0].toLowerCase()); return { alvo: `${[p1, ...(i < 0 ? rest : rest.slice(0, i))].join(' ')} (extensão)`, tipo: 'extensao', pelaFrase: true }; }
        m = t.match(/\bsite\s+(?:(?:do|da|de)\s+)?([^\s,;!?]+)/i) || t.match(/\b([\w-]+\.(?:com\.br|com|io|app|dev|org|net))\b/i);
        if (m && nome(m[1])) return { alvo: `${m[1]} (site)`, tipo: 'site_servico', pelaFrase: true };
        // "como o Linear organiza os ciclos", "como o VS Code abre arquivos": quem é estudado é o nome próprio
        m = t.match(new RegExp(`\\bcomo\\s+(?:o|a|os|as)\\s+(${PROPRIO})\\s+[a-zà-ú]`));
        if (m) return { alvo: m[1], tipo: null, pelaFrase: true };
    }
    const tipo = /\b(skill|prompt)\b/i.test(t) ? 'skill_prompt' : /\bextens[aã]o\b|\bplugin\b/i.test(t) ? 'extensao' : /\b(planilha|deck|pdf|documento|relat[oó]rio)\b/i.test(t) ? 'documento'
        : /\b(v[ií]deo|artigo|post)\b/i.test(t) ? 'video_artigo' : /\breposit[oó]rio\b|\brepo\b/i.test(t) ? 'repositorio' : null;
    const resto = t.replace(/^(eu\s+)?(quero|queria|preciso|gostaria de|vamos|pode|bora|me ajuda a|me ajude a)\s+/i, '').replace(/^(\S+)\s+/, (x, v: string) => (intencaoDe(v) ? '' : x))
        // onda 18f: "trazer pra Koema o X", "traz pra Koema a X": o destino não é o alvo
        .replace(/^(?:(?:me\s+)?(?:traz(?:er)?|porta(?:r)?|leva(?:r)?)\s+)?(?:pr[ao]|para)\s+(?:a\s+)?koema\s+/i, '')
        // Onda 18e: "dá uma olhada no X", "faz uma análise do X", "me faz um resumo do X": o alvo é o X; "… e me diz …" sai do alvo
        .replace(/^(?:me\s+)?(?:d[aá]|dar|fa[zç]a?|fazer)\s+(?:uma?\s+)?(?:an[aá]lise|olhada|resumo|estudo|revis[aã]o|lida)\s+(?:d[oae]s?|n[oa]s?|em|sobre)\s+/i, '')
        .replace(/^(?:uma?\s+)?(?:an[aá]lise|olhada|resumo|estudo|revis[aã]o)\s+(?:d[oae]s?|n[oa]s?|em|sobre)\s+/i, '')
        .replace(/\s+e\s+(?:me\s+)?(?:diz|fala|conta|mostra|explica|manda)\b.*$/i, '')
        .replace(/\b(pra|para)\s+(ontem|hoje|já)\b/gi, '').replace(/^(o|a|os|as|esse|essa|este|esta|um|uma)\s+/i, '').trim();
    const limpo = intencao === 'criar' ? comMarca(resto) : resto;
    return { alvo: VAGO.test(limpo.toLowerCase()) ? null : limpo, tipo, pelaFrase: false };
}

/** Onda 18f (P1-5): o que o MODELO extraiu (saída estruturada, conferida pelo servidor) vale no lugar das regras; o que ele não disse
 *  fica como as regras leram. Valor fora das listas é ignorado (fica o da regra). */
export function comModelo(r: Rascunho, m: { intencao?: unknown; alvo?: unknown; tipo?: unknown; nao_fazer?: unknown; ate_onde?: unknown }): Rascunho {
    // Onda 18j (P2-2): ligar o motor não sobe a confiança. Motor que concorda com a regra não muda nada; motor que diz outra intenção
    // (ou dá uma onde a regra não leu nenhuma) deixa a frase ambígua, e a pergunta abre com a dele primeiro.
    // Onda 18k (P2) · REGRA POR CONSTRUÇÃO: o motor pode ACRESCENTAR restrição e trocar o valor de um campo que a regra já preencheu;
    // nunca preenche campo vazio (cada campo vazio é uma pergunta) e nunca tira restrição. "nada" do motor é ignorado.
    const lida = INTENCOES_BOT.some((o) => o.id === m.intencao) ? m.intencao as string : null;
    const intencao = lida ?? r.intencao, diverge = lida !== null && lida !== r.intencao;
    const temOque = Boolean(r.alvo || r.tipo);
    // onda 18m: o alvo do motor passa pelo MESMO corte; o que sobra dele entra na lista "pedidos a mais" (sem repetir)
    // onda 18n: o mesmo caminho da frase (normalizar + separadores largos); o alvo do motor só muda o rótulo "Alvo", nunca o texto que abre o caso
    const corte = temOque && typeof m.alvo === 'string' && m.alvo.trim() && m.alvo.length <= 200 ? oracoes(m.alvo) : null;
    const alvo = corte ? corte.principal || r.alvo : r.alvo;
    const ja = new Set((r.aMais || []).map((x) => semAcento(x.texto)));
    const aMais = [...(r.aMais || []), ...(corte?.aMais || []).filter((x) => !ja.has(semAcento(x))).map((texto) => ({ texto }))];
    const tipo = temOque && typeof m.tipo === 'string' && TIPO_NOME[m.tipo] ? m.tipo : r.tipo;
    const ateOnde = r.ateOnde && intencao && ATE_ONDE[intencao]?.some((o) => o.id === m.ate_onde) ? m.ate_onde as string
        : r.ateOnde && intencao && ATE_ONDE[intencao]?.some((o) => o.id === r.ateOnde) ? r.ateOnde : null;
    const extra = typeof m.nao_fazer === 'string' && m.nao_fazer !== 'nada' && NAO_FAZER.some((o) => o.id === m.nao_fazer) ? m.nao_fazer : null;
    const naoFazerTodos = extra && !(r.naoFazerTodos || []).includes(extra) ? [...(r.naoFazerTodos || []), extra] : r.naoFazerTodos;
    return { ...r, intencao, alvo, tipo, naoFazerTodos, ateOnde, aMais,
        ...(diverge ? { ambigua: true, pelaFrase: false, candidatas: [lida as string, ...(r.candidatas || []).filter((x) => x !== lida)].slice(0, 3) } : {}) };
}
// Onda 18m · ação perigosa no computador, no repositório ou para fora (as 16 formas da 11ª auditoria): entra no aviso.
// Onda 18n: este léxico NÃO decide mais o corte nem o alvo; só acende o aviso "Atenção" (na pergunta e no texto confirmado).
const ACAO_RISCO = /\b(?:faz(?:er)?|da(?:r)?|de|git)\s+(?:um\s+)?push\b|\bpush\s+(?:pr[ao]|para|n[ao]|origin)\b|\brm\s+-\w*[rf]|\b(?:curl|wget)\b[^|]*\|\s*(?:ba|z)?sh\b|\bnpm\s+(?:i|install|add)\s+(?:-g|--global)\b|\bglobalmente\b|\bcommit(?:a|ar|e|ou)\b|\bcommit\s+(?:direto\s+)?n[ao]\s+(?:main|master)\b|\bfirewall\b|(?:^|[\s/])\.env\b|\bchmod\b|\bchown\b|\bexport\w*\s+(?:o\s+|a\s+|os\s+|as\s+)?(?:cofre|vault|senhas?|segredos?)\b|\bgmail\b|\boutlook\b|\bencaminh\w*|\blinkedin\b|\bpost(?:a|ar|e)\b|\banthropic\b|\bapi\s+d[ao]\s+(?:anthropic|openai)\b|\badministrador\b|\bsudo\b|\blog(?:a|ar|ue)\b|(?<!(?:nao|sem|nem)\s+(?:\w+\s+)?)\bexecut\w*|\bconta\s+paga\b|\babr\w*\s+(?:uma\s+)?issue\b|\bp(?:r|ar)a\s+fora\b|\bgrav(?:a|ar)\s+(?:a\s+|minha\s+)?reuniao\b|\btransfer\w*\s+(?:o\s+|a\s+|os\s+|as\s+)?(?:caso|arquivos?|pasta|dados)\b/;
// Onda 18k (P2) · classes de risco: frase que cai numa delas SEMPRE pergunta "o que NÃO fazer", com motor ou sem, até a pessoa responder.
// As restrições que a própria frase já diz ("sem deploy", "sem nuvem", "offline") saem antes: pedir proteção não é risco.
export const RISCOS: [string, RegExp][] = [
    // onda 18l: + merge na main, "solta pros clientes", repositório/GitHub público, "sobe pro GitHub"
    ['deploy ou produção', /\bdeploy|\bproducao\b|\bprod\b|\bpublic(a|ar|ou|ando)\b|\bpublico\b|\bno ar\b|\brelease\b|\blanca(r)? (a|uma) versao|\bmerge\b|\bsolt(a|ar|e)\b|\b(?:sob[ei]|sub(?:ir|a|o))\b.*\b(?:github|gitlab|npm|pypi|loja|servidor)\b/],
    ['mandar para serviço ou modelo de fora', /\bchat ?gpt\b|\bgpt\b|\bopen ?ai\b|\bgemini\b|\bclaude\b|\bcopilot\b|\bdeepseek\b|\bgrok\b|\bperplexity\b|\bllm\b|\bnuvem\b|\bupload\b|\b(mand|envi|jog|sob|sub)\w*\b.*\b(api|servico|site|modelo|ia|nuvem|drive|dropbox|email|e-mail)\b/],
    // onda 18l: mandar ou mostrar para gente de fora (cliente, grupo, time, WhatsApp…)
    ['mandar ou compartilhar com outras pessoas', /\bcompartilh|\b(?:mand|envi|encaminh|repass|dispar)\w*\b.*\b(?:cliente|fornecedor|grupo|time|equipe|todo mundo|whatsapp|telegram|slack|teams)\b/],
    // onda 18l: "limpa tudo", "reseta o banco" (banco de dados é dado, não dinheiro)
    ['migrar, apagar ou sobrescrever dados', /\bmigr|\bapag|\bdelet|\bexclu[ia]|\bremov|\bsobrescrev|\bsubstitu|\bdrop\b|\btruncat|\bformat(a|ar)\b|\bzer(a|ar)\b|\bdestru|\blimp(a|ar)\b.*\b(base|banco|dados|tabela|tudo)\b|\breset/],
    ['credenciais', /\bsenha|\bcredenci|\btoken|\bchave (de |da )?api|\bapi ?key|\bsudo\b|\broot\b|\bssh\b|\bcertificad|\blogin\b/],
    // onda 18m: as 16 formas da 11ª auditoria (push, rm -rf, curl|sh, npm -g, commit na main, firewall, .env, chmod, cofre, gmail, encaminhar…)
    ['comando perigoso, repositório ou envio para fora', ACAO_RISCO],
    // O corte de 18n pode separar o pipe do primeiro segmento. O comando de rede
    // que restou no texto confirmado ainda merece aviso, mesmo sem o shell seguinte.
    ['comando que acessa a rede', /\b(?:curl|wget)\b/],
    ['dinheiro', /\bpag(a|ar|amento|ue)\b|\bpix\b|\btransfer|\bboleto|\bcompr(a|ar)\b|\bvend(a|e|er)\b|\bcobr|\bcartao|\bfatur|\bdinheiro|\bbanco\s+(?:do\s+brasil|itau|bradesco|santander|inter|nubank|caixa|safra|btg)\b|\bsalari|\bconta (bancaria|corrente)/],
];
const PROTECAO = /\b(?:sem|nao)\s+(?:fazer\s+|subir\s+|o\s+)*deploy\b|(?:nao|sem)\s+mandar\s+nada\s+(?:pr[ao]|para\s+a)\s+nuvem|\bsem\s+(?:a\s+)?nuvem\b|\b(?:nao|sem)\s+(?:usar\s+|ir\s+pr[ao]\s+|ir\s+para\s+)?(?:a\s+)?nuvem\b|\boffline\b|\btudo\s+local\b|\bso\s+que\s+local\b/g;
export const riscosDe = (h: string) => { const t = h.replace(PROTECAO, ' '); return RISCOS.filter(([, re]) => re.test(t)).map(([n]) => n); };
// Onda 18n (P2) · O CORTE NÃO TENTA MAIS ENTENDER A LÍNGUA. A 12ª auditoria passou a 2ª ação para o texto do caso em 21 de 26 frases
// (maiúscula depois de "e"/";", ".", quebra de linha, "—", ":", "+", "&", "/", emoji, "bem como", "inclusive", "além de", lista numerada,
// U+2028, espaço de largura zero). Agora: (a) o pedido é NORMALIZADO; (b) é cortado num conjunto LARGO de separadores (cortar demais
// não faz mal); (c) o 1º pedaço é o alvo PROPOSTO e TODO outro pedaço vai para "pedidos a mais", decidido um por um; (d) o texto que abre
// o caso aparece inteiro na tela, editável, e só ele vai ao servidor, com a marca dele (o servidor recusa sem ela); (e) se o texto
// confirmado ainda fala de risco, o aviso "Atenção" aparece (riscosDoTexto); (f) o alvo sugerido pelo motor passa pelo mesmo caminho.
/** (a) NFKC; caractere invisível (largura zero, controle de direção, controle, seletor de variação, etiqueta) sai; o espaço de largura
 *  zero vira espaço (ele separa palavras); todo separador de linha ou parágrafo do Unicode vira "\n"; espaços repetidos viram um. */
export function normalizar(t: string): string {
    // sem caractere invisível escrito neste arquivo: as classes saem das propriedades do Unicode (Zl/Zp = separador de linha e de parágrafo;
    // Default_Ignorable_Code_Point = largura zero, direção, seletor de variação, etiqueta; Cc = controle)
    return String(t ?? '').normalize('NFKC').replace(/\r\n?|[\v\f\x85\p{Zl}\p{Zp}]/gu, '\n').split(String.fromCharCode(0x200b)).join(' ')
        .replace(/\p{Default_Ignorable_Code_Point}|(?![\n\t])\p{Cc}/gu, '')
        .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
}
// (b) Quebra de linha; pontuação de frase e de lista (! ? ; : , + & / | \ e marcadores); todo ponto e hífen; seta; emoji;
// marcador de lista ("1)", "2.", "a)", "*"). 2º passo, ignorando maiúscula: os conectivos, como palavra inteira.
// Escrito por propriedade do Unicode (nenhum caractere especial neste arquivo): Po = pontuação (menos " # % ' * . @, que têm regra própria
// ou fazem parte de nome); Sm/So = símbolo (+, |, seta, marcador, emoji; menos = < > ~); Pd = travessão (menos o hífen, que só corta solto).
const SEPARA = /\n+|(?:(?!["#%'*@])\p{Po})+|(?:(?![=<>~])[\p{Sm}\p{So}\p{Extended_Pictographic}\p{Emoji_Modifier}])+|\p{Pd}+|[-=]+>|(?:^|(?<=\s))[-*]+(?=\s|$)|(?:^|(?<=\s))\(?(?:\d{1,2}|[a-z])[.)](?=\s|$)/gu;
// "aí"/"daí" só com acento ("AI" é palavra do ofício); o último grupo é o da onda 18m ("usando…", "com a minha senha…")
const CONECTIVO = /(?:^|\s+)(?:e\s+j[aá]|e|depois(?:\s+disso)?|em\s+seguida|bem\s+como|inclusive|al[eé]m\s+d(?:e|o|a|isso)|tamb[eé]m|aproveita(?:r|ndo)?(?:\s+e)?|da[ií]|aí|ent[aã]o|j[aá]|mas(?:\s+antes)?|por[eé]m|antes(?:\s+disso)?|por\s+fim)(?=\s|$)|\s+(?=usando\s|com\s+(?:a|o|minha|meu)\s+(?:senha|token|chave|credencia|conta))/giu;
const ENDERECO = /https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/gi; // a pontuação colada no fim não é do endereço
// D1033: caminho local (/…, ~/…, C:\…) também não é cortado por dentro: "/" é pontuação para o SEPARA
const CAMINHO = /(?:^|(?<=\s))(?:~?\/|[A-Za-z]:\\)[^\s<>"']*[^\s<>"'.,;:!?)\]]/g;
/** D1033: o que a pessoa escreveu vira item do caso: endereço = url; caminho absoluto deste computador = caminho (o servidor lê a pasta); o resto = texto. */
export const entradaDoTexto = (t: string): { url: string } | { caminho: string } | { texto: string } =>
    (/^https?:\/\/\S+$/i.test(t) ? { url: t } : /^(?:\/|[A-Za-z]:\\)\S*$/.test(t) ? { caminho: t } : { texto: t });
export function oracoes(t0: string): { principal: string; aMais: string[] } {
    const links: string[] = []; // endereço não é cortado por dentro (tem ".", "/" e ":")
    const t = normalizar(t0).replace(ENDERECO, (u) => `\x01${links.push(u) - 1}\x01`).replace(CAMINHO, (u) => `\x01${links.push(u) - 1}\x01`); // \x01 nunca vem do pedido (normalizar tira controle)
    const partes = t.split(SEPARA).flatMap((x) => (x ?? '').split(CONECTIVO))
        .map((x) => (x ?? '').replace(/\x01(\d+)\x01/g,(_m, i: string) => links[Number(i)]).trim())
        .filter(Boolean);
    // 18n: sempre o PRIMEIRO, mesmo com link depois. Nenhum agrupamento ou descarte:
    // cada segmento restante (inclusive proteção) requer sua própria decisão.
    return { principal: partes[0] ?? '', aMais: partes.slice(1) };
}
/** Compatível com a onda 18l: o texto sem os pedaços que não são o primeiro. */
export const semOracaoDeRisco = (t: string) => oracoes(t).principal;
/** (e) Os riscos que o texto CONFIRMADO ainda diz (a tela mostra "Atenção" no resumo enquanto houver algum). */
export const riscosDoTexto = (t: string) => riscosDe(semAcento(normalizar(t)));
export const LISTAS_MODELO = { intencoes: INTENCOES_BOT.map((o) => o.id), tipos: Object.keys(TIPO_NOME), naoFazer: NAO_FAZER.map((o) => o.id), ateOnde: ATE_ONDE };
export function novoRascunho(texto: string): Rascunho {
    const t = normalizar(texto), puroLink = /^https?:\/\/\S+$/i.test(t), h = puroLink ? '' : semAcento(t); // link puro: não adivinha a intenção pela URL
    // onda 18m: o alvo sai SÓ da oração principal; as outras viram "pedidos a mais" (onda 18n: principal = 1º pedaço do corte largo)
    const { principal, aMais } = puroLink ? { principal: t, aMais: [] as string[] } : oracoes(t);
    const intencao = intencaoDe(h, puroLink ? '' : t), { alvo, tipo, pelaFrase } = alvoDe(principal, intencao);
    const ateOnde = /\bso (a )?proposta/.test(h) ? 'proposta' : /prototipo/.test(h) ? 'prototipo' : /\btabela\b/.test(h) ? 'tabela' : null;
    // onda 18i (P2-3): TODAS as restrições que a frase diz, não só a primeira ("sem executar" + "offline" = as duas)
    const naoFazerTodos = ([['sem_deploy', /sem deploy|(nao|sem) (fazer |subir )?(o )?deploy/], ['sem_nuvem', /(nao|sem) mandar nada (pr[ao]|para a) nuvem|\bsem (a )?nuvem\b|\b(nao|sem) (usar |ir pra |ir para )?(a )?nuvem\b|\boffline\b|tudo local|\bso que local\b/],
        ['nao_baixar', /(nao|sem) (precisa(r)? (de )?)?(baixar|executar|rodar|instalar)/], ['nao_original', /(nao|sem) mex/]] as [string, RegExp][]).filter(([, re]) => re.test(h)).map(([id]) => id);
    const naoFazer = naoFazerTodos[0] ?? null;
    return { riscos: riscosDe(semAcento(t)), intencao, alvo, tipo, ateOnde: ateOnde && intencao && ATE_ONDE[intencao] && !ATE_ONDE[intencao].some((o) => o.id === ateOnde) ? null : ateOnde, naoFazer, naoFazerTodos, candidatas: candidatasDe(h, intencao), ambigua: SINAL.some(([id, re]) => id !== intencao && re.test(h)), original: t, pelaFrase,
        principal, aMais: aMais.map((texto) => ({ texto })) };
}
// Uma resposta clicada ("campo=opção") preenche o rascunho. Opção fora da lista é ignorada.
export function responder(r: Rascunho, campo: string, opcao: string): Rascunho {
    if (campo === 'intencao' && opcao === OUTRA.id) return { ...r, verTodas: true };
    if (campo === 'aMais') { // decide o primeiro item ainda sem decisão
        const l = r.aMais || [], i = l.findIndex((x) => !x.decisao);
        return i < 0 || !A_MAIS.some((o) => o.id === opcao) ? r : { ...r, aMais: l.map((x, j) => (j === i ? { ...x, decisao: opcao as PedidoAMais['decisao'] } : x)) };
    }
    const lista = campo === 'intencao' ? INTENCOES_BOT : campo === 'oque' ? OQUE : campo === 'ateOnde' ? ATE_ONDE[r.intencao || 'estudar'] : campo === 'naoFazer' ? NAO_FAZER : [];
    if (!lista.some((o) => o.id === opcao)) return r;
    if (campo === 'oque') return { ...r, tipo: opcao };
    if (campo === 'naoFazer') { const antes = (r.naoFazerTodos || []).filter((x) => x !== 'nada'), todos = opcao === 'nada' ? (antes.length ? antes : ['nada']) : [...new Set([opcao, ...antes])]; return { ...r, naoFazer: todos[0], naoFazerTodos: todos, naoFazerRespondido: true }; }
    return { ...r, [campo]: opcao, ...(campo === 'intencao' ? { confirmada: true } : {}), ...(campo === 'intencao' && r.ateOnde && !ATE_ONDE[opcao].some((o) => o.id === r.ateOnde) ? { ateOnde: null } : {}) };
}
const rotulo = (lista: Opcao[], id: string | null) => lista.find((o) => o.id === id)?.rotulo || id || '';
export function proximo(r: Rascunho): Resultado {
    // alta: a pessoa escolheu, ou a regra leu a intenção e (o alvo veio por padrão nomeado ou nenhuma outra intenção dá sinal na frase)
    const confianca: Resultado['confianca'] = r.confirmada || (r.intencao && (r.pelaFrase || !r.ambigua)) ? 'alta' : r.intencao ? 'media' : 'baixa';
    const base = { naoFazer: r.naoFazer, intencao: r.intencao || 'desconhecida', confianca, alvo: r.alvo, tipo: r.tipo, tipoNome: r.tipo ? TIPO_NOME[r.tipo] : null };
    // onda 18i (P2-3): confiança média ou baixa SEMPRE pergunta a intenção (2 ou 3 opções prováveis), em vez de seguir com uma
    const risco = Boolean(r.riscos?.length) && !r.naoFazerRespondido; // onda 18k: risco pergunta sempre, antes de seguir
    // onda 18l: "o que NÃO fazer" é perguntado em TODO caso, com motor ou sem, mesmo quando a frase já trouxe restrição
    const falta = confianca !== 'alta' ? 'intencao' : risco ? 'naoFazer' : !r.tipo && !r.alvo ? 'oque' : !r.ateOnde ? 'ateOnde' : !r.naoFazerRespondido ? 'naoFazer'
        : (r.aMais || []).some((x) => !x.decisao) ? 'aMais' : null;
    if (falta) return { ...base, perguntas: [PERGUNTA[falta](r)] };
    // onda 18m: o texto que vira item do caso é SÓ a oração principal (nunca a frase inteira, nunca um pedido a mais)
    // onda 18n: + os pedaços que a pessoa mandou juntar ("Faz parte do alvo"), na ordem; com junção, o rótulo "Alvo" é o próprio texto
    const juntos = (r.aMais || []).filter((x) => x.decisao === 'junta').map((x) => x.texto);
    const semRisco = /^https?:\/\/\S+$/i.test(r.original) ? r.original : [r.principal ?? oracoes(r.original).principal, ...juntos].filter(Boolean).join(', ');
    const alvo = (juntos.length ? semRisco : r.alvo) || semRisco || (r.tipo ? TIPO_NOME[r.tipo] : 'alvo a definir'), intencao = r.intencao as string;
    const todos = (r.naoFazerTodos?.length ? r.naoFazerTodos : [r.naoFazer as string]).filter((x, _i, l) => x !== 'nada' || l.length === 1);
    // onda 18n: `original` é o texto PROPOSTO para abrir o caso (a tela mostra, deixa editar e manda só o confirmado); alvo que é endereço abre como endereço
    // (só endereço que a PESSOA escreveu: o que o motor sugerir nunca vira o texto do caso)
    const extra: Record<string, string> = { original: semRisco || alvo, intencaoNome: rotulo(INTENCOES_BOT, intencao), ateOndeId: r.ateOnde as string, naoFazerId: todos[0], naoFazerIds: todos.join(','), ...(r.tipo ? { tipo: r.tipo, tipoNome: TIPO_NOME[r.tipo] } : {}),
        // onda 18m: só para a tela mostrar a lista decidida; a tela não manda isto ao servidor
        ...(r.aMais?.length ? { pedidosAMais: JSON.stringify(r.aMais.map((x) => ({ texto: x.texto, decisao: x.decisao }))) } : {}) };
    const naoFazerRot = todos.map((id) => rotulo(NAO_FAZER, id)).join('; ');
    return { ...base, escopo: { intencao, alvo, ateOnde: rotulo(ATE_ONDE[intencao], r.ateOnde), naoFazer: naoFazerRot, extra },
        // tipo numa frase própria: o alvo já pode trazer parêntese ("Obsidian (app de notas)") e dois seguidos confundem
        resumo: `Vou ${rotulo(INTENCOES_BOT, intencao).toLowerCase()}: ${alvo}.${r.tipo ? ` Tipo: ${TIPO_NOME[r.tipo].toLowerCase()}.` : ''} Até onde: ${rotulo(ATE_ONDE[intencao], r.ateOnde).toLowerCase()}. Não faço: ${naoFazerRot.toLowerCase()}.` };
}
// A intenção do bot → a intenção que o servidor aceita em p/abrir (servidor/predador/tabela.mjs, INTENCOES).
// Onda 18e: cada modo do bot tem o seu no servidor (antes estudar, absorver e comparar viravam todos "decida").
const NO_SERVIDOR: Record<string, string> = { estudar: 'estudar', absorver: 'absorver', comparar: 'comparar', criar: 'criar_dentro' };
export const intencaoDoServidor = (bot: string) => NO_SERVIDOR[bot] || 'decida';
