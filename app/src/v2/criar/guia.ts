// Onda 19a · guia do topo do Criar, puro (sem import): a tela e o teste (teste/onda19a_criar_teste.mjs) usam ESTE arquivo.
// Frase → rascunho { formato, para quem, assunto }. O que a frase não disse vira pergunta com opções; o formato sugerido vem primeiro.
// Nada é criado aqui: o fim é um resumo com "Confirmar", que só abre o módulo já preenchido.
export type Opcao = { id: string; rotulo: string };
export type Pergunta = { id: string; texto: string; opcoes: Opcao[] };
export type Rascunho = { formato: string | null; para: string | null; assunto: string; original: string; candidatas: string[] };
export type Resultado = { intencao: string; confianca: 'alta' | 'media' | 'baixa'; perguntas?: Pergunta[]; resumo?: string;
    escopo?: { intencao: string; alvo: string; ateOnde: string; naoFazer: string; extra: Record<string, string> } };

export const FORMATOS: (Opcao & { desc: string })[] = [
    { id: 'lamina', rotulo: 'Lâmina', desc: 'Uma página que comunica uma ideia' }, { id: 'deck', rotulo: 'Deck', desc: 'Vários slides em sequência' },
    { id: 'imagem', rotulo: 'Imagem', desc: 'Foto ou ilustração gerada no motor local' }, { id: 'sistema', rotulo: 'Design system', desc: 'Cores, fontes e logo da marca' },
    { id: 'quadro', rotulo: 'Quadro', desc: 'Ideias em notas, ligadas entre si' }, { id: 'animacao', rotulo: 'Animação', desc: 'Texto e elementos em movimento' },
    { id: 'artefato', rotulo: 'Artefato interativo', desc: 'Protótipo funcional com HTML/CSS/JS' }];
export const PUBLICOS: Opcao[] = [{ id: 'diretoria', rotulo: 'Diretoria' }, { id: 'cliente', rotulo: 'Cliente' }, { id: 'investidores', rotulo: 'Investidores' },
    { id: 'time', rotulo: 'Time interno' }, { id: 'eu', rotulo: 'Só para mim' }];
// formato sem público: a marca e o quadro servem a quem os usa depois
const SEM_PUBLICO = new Set(['sistema', 'quadro']);

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PADROES: [string, RegExp][] = [
    ['sistema', /\b(design\s*system|sistema de design|identidade visual|paleta|cores da marca|brand\w*|manual da marca|tipografia)\b/],
    ['animacao', /\b(anima\w*|em movimento|motion|gif|video curto|vinheta)\b/],
    ['quadro', /\b(quadro|whiteboard|brainstorm\w*|mapa mental|fluxograma|post-?its?|organograma|ideias soltas|mural)\b/],
    ['deck', /\b(deck|slides?|apresenta\w*|pitch|palestra|reuniao de resultados)\b/],
    ['imagem', /\b(imagem|foto\w*|ilustra\w*|desenho|arte|capa|banner|logo novo|wallpaper)\b/],
    ['lamina', /\b(lamina|one[\s-]?pager|uma pagina|resumo executivo|cartaz|kpis?|indicadores?)\b/],
];
const PARA: [string, RegExp][] = [
    ['investidores', /\b(investidor\w*|credor\w*|banco|bancos|\bri\b|mercado)\b/],
    ['diretoria', /\b(diretoria|diretor\w*|board|conselho|ceo|cfo|c-level|lideranca|socios?)\b/],
    ['cliente', /\b(client\w*|produtor\w*|usinas?|parceir\w*)\b/],
    ['time', /\b(time|equipe|interno|colegas|area|gestores)\b/],
    ['eu', /\b(pra mim|para mim|so eu|uso pessoal|meu uso)\b/],
];
// palavras de pedido que sobram nas pontas do assunto ("quero um … para a")
const PONTA = /^(eu|quero|queria|preciso|precisamos|gostaria|vamos|me|ajuda|ajude|cria\w*|faz\w*|faca|mont\w*|gera\w*|desenh\w*|um|uma|uns|umas|novo|nova|pra|para|o|a|os|as|com|sobre|de|do|da|dos|das|e|em|no|na)$/;

export function rotulo(lista: Opcao[], id: string | null) { return lista.find((o) => o.id === id)?.rotulo || id || ''; }

export function novoRascunho(frase: string): Rascunho {
    const original = frase.trim().normalize('NFC'), h = semAcento(original);
    const achados = PADROES.filter(([, rx]) => rx.test(h)).map(([id]) => id);
    const para = PARA.find(([, rx]) => rx.test(h))?.[0] || null;
    // assunto: a frase sem as palavras de formato e de público (máscara sobre a versão sem acento, que tem o mesmo tamanho) e sem pedido nas pontas
    let mascara = h;
    for (const [, rx] of [...PADROES, ...PARA]) mascara = mascara.replace(new RegExp(rx.source, 'g'), (m) => ' '.repeat(m.length));
    const fonte = mascara.length === original.length ? original : h;
    const palavras = [...fonte].map((ch, i) => (mascara[i] === ' ' ? ' ' : ch)).join('').split(/\s+/).filter(Boolean);
    while (palavras.length && PONTA.test(semAcento(palavras[0]).replace(/[^\w]/g, ''))) palavras.shift();
    while (palavras.length && PONTA.test(semAcento(palavras[palavras.length - 1]).replace(/[^\w]/g, ''))) palavras.pop();
    const assunto = palavras.join(' ').replace(/^[\s,.:;-]+|[\s,.:;!?-]+$/g, '').slice(0, 160);
    return { formato: achados.length === 1 ? achados[0] : null, para, assunto, original, candidatas: achados };
}

export function responder(r: Rascunho, pergunta: string, opcao: string): Rascunho {
    if (pergunta === 'formato' && FORMATOS.some((f) => f.id === opcao)) return { ...r, formato: opcao };
    if (pergunta === 'para' && PUBLICOS.some((p) => p.id === opcao)) return { ...r, para: opcao };
    return r;
}

/** Resposta do motor local (conferida no servidor) por cima das regras: só preenche o que veio. */
export function comModelo(r: Rascunho, m: { formato?: string | null; para?: string | null; assunto?: string }): Rascunho {
    return { ...r, formato: m.formato || r.formato, para: m.para || r.para, assunto: m.assunto?.trim() || r.assunto, candidatas: m.formato ? [m.formato] : r.candidatas };
}

export function proximo(r: Rascunho): Resultado {
    if (!r.formato) {
        const ordem = [...r.candidatas, ...FORMATOS.map((f) => f.id).filter((id) => !r.candidatas.includes(id))];
        return { intencao: 'formato', confianca: 'baixa', perguntas: [{ id: 'formato', texto: r.candidatas.length > 1 ? `Pode ser ${r.candidatas.map((c) => rotulo(FORMATOS, c)).join(' ou ')}. Qual formato?` : 'Em que formato?', opcoes: ordem.map((id) => ({ id, rotulo: rotulo(FORMATOS, id) })) }] };
    }
    if (!r.para && !SEM_PUBLICO.has(r.formato)) return { intencao: r.formato, confianca: 'media', perguntas: [{ id: 'para', texto: `${rotulo(FORMATOS, r.formato)}, ótimo. Para quem é?`, opcoes: PUBLICOS }] };
    const f = rotulo(FORMATOS, r.formato), p = r.para ? rotulo(PUBLICOS, r.para) : '', assunto = r.assunto || r.original;
    return { intencao: r.formato, confianca: 'alta',
        // Onda 31k: "bruto" leva a frase inteira (r.original) para quem abre o módulo — o Deck usa como pedido real
        // do motor; "formato"/"para" continuam curtos, para o resumo mostrado aqui embaixo.
        escopo: { intencao: r.formato, alvo: assunto, ateOnde: r.para || '', naoFazer: '', extra: { formato: f, para: p, bruto: r.original } },
        resumo: `Sugiro ${f}${p ? ` para ${p.toLowerCase()}` : ''}${assunto ? `, sobre "${assunto}"` : ''}. Confirme para abrir.` };
}

/** O que cada módulo recebe ao abrir pelo guia. */
export type Preenchido = { formato: string; assunto: string; para: string };
