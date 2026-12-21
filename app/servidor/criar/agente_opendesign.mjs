import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { recusa, semLinkDoSistema } from '../onda2/comum.mjs';
import { nomeProibido } from '../harness/ferramentas.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const EXTENSOES = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.md', '.txt', '.csv', '.yaml', '.yml']);
const sha = texto => crypto.createHash('sha256').update(texto).digest('hex');

export function criarAgenteOpenDesign({ arquivo, raizProjetos, harness, modelos, selecionarModelo, enviar = (sessao, pedido, origem) => harness().enviar(sessao, pedido, origem) }) {
    const ler = () => {
        try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); }
        catch (erro) { if (erro.code === 'ENOENT') return { threads: {}, execucoes: {} }; throw erro; }
    };
    const salvar = estado => {
        fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
        fs.writeFileSync(arquivo + '.tmp', JSON.stringify(estado), { mode: 0o600 });
        fs.renameSync(arquivo + '.tmp', arquivo);
    };
    const projeto = cwd => {
        if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) recusa(400, 'Informe a pasta do projeto OpenDesign.');
        const base = fs.realpathSync(raizProjetos), normal = path.resolve(cwd), real = fs.realpathSync(normal);
        if (real !== semLinkDoSistema(normal) || path.dirname(real) !== base || !fs.statSync(real).isDirectory()) recusa(403, 'A integração só atende pastas de projetos do OpenDesign, sem links simbólicos.');
        return real;
    };
    const daSessao = sessao => Object.values(ler().threads).find(thread => thread.sessao === sessao) || null;
    const alvo = (thread, nome, escrever = false) => {
        const raiz = projeto(thread.raiz);
        if (typeof nome !== 'string' || !nome || nome.length > 400 || nome.includes('\\') || nome.includes('\0') || path.isAbsolute(nome)
            || nome.split('/').some(parte => !parte || parte === '.' || parte === '..' || parte.startsWith('.'))) recusa(403, 'Caminho relativo de projeto inválido.');
        if (nomeProibido(nome)) recusa(403, 'Arquivo de controle ou credencial recusado.');
        if (!EXTENSOES.has(path.extname(nome).toLowerCase())) recusa(415, 'Tipo de arquivo não atendido nesta operação.');
        let atual = raiz;
        for (const parte of nome.split('/')) {
            atual = path.join(atual, parte);
            try { if (fs.lstatSync(atual).isSymbolicLink()) recusa(403, 'Link simbólico recusado.'); }
            catch (erro) { if (erro.code !== 'ENOENT' || !escrever) throw erro; }
        }
        return atual;
    };
    const sessaoObrigatoria = contexto => daSessao(contexto?.sessao) || recusa(403, 'Esta conversa não está vinculada ao OpenDesign.');
    let reservando = false;
    const canceladas = new Set();
    return {
        daSessao,
        modelos,
        catalogoMcp(sessao) {
            if (!daSessao(sessao)) return null;
            return { nome: 'opendesign', estado: 'conectado', local: true, ferramentas: [{
                nome: 'escrever_arquivo', descricao: 'Cria ou edita arquivo textual somente no projeto desta conversa, após aprovação da Koema.',
                parametros: { type: 'object', properties: { caminho: { type: 'string' }, conteudo: { type: 'string' }, shaAnterior: { type: ['string', 'null'] } }, required: ['caminho', 'conteudo', 'shaAnterior'] },
            }] };
        },
        sessoes() {
            return Object.values(ler().threads).slice(-20).reverse().map(thread => ({
                sessao: thread.sessao, projeto: path.basename(thread.raiz),
                status: harness().desde(thread.sessao).projecoes.status,
            }));
        },
        async executar(entrada, origem) {
            if (reservando) recusa(409, 'Outra criação está sendo iniciada.');
            reservando = true;
            try {
                const raiz = projeto(entrada.cwd);
                if (!UUID.test(entrada.chave || '')) recusa(400, 'Identificador de execução inválido.');
                if (typeof entrada.prompt !== 'string' || !entrada.prompt.trim() || entrada.prompt.length > 120000) recusa(400, 'Pedido vazio ou acima de 120 mil caracteres.');
                const estado = ler(), repetida = estado.execucoes[entrada.chave];
                const digest = sha(JSON.stringify([raiz, entrada.prompt, entrada.modelo, entrada.thread || null]));
                if (repetida) {
                    if (repetida.digest !== digest) recusa(409, 'Identificador já usado com outro pedido.');
                    return repetida;
                }
                if (harness().estado().ocupado) recusa(409, 'A Koema está executando outro turno. Aguarde antes de enviar.');
                const modelo = (await modelos()).find(item => item.id === entrada.modelo);
                if (canceladas.has(entrada.chave)) recusa(409, 'Execução cancelada antes de iniciar.');
                if (!modelo) recusa(422, 'Escolha um modelo disponível no harness da Koema.');
                let thread;
                if (entrada.thread) {
                    if (!UUID.test(entrada.thread)) recusa(400, 'Conversa inválida.');
                    thread = estado.threads[entrada.thread];
                    if (!thread || thread.raiz !== raiz) recusa(403, 'A conversa pertence a outro projeto ou não existe.');
                } else {
                    const sessao = harness().novaSessao().sessao;
                    thread = { id: crypto.randomUUID(), sessao, raiz, criado: new Date().toISOString() };
                    estado.threads[thread.id] = thread;
                    salvar(estado);
                    harness().definirModo(sessao, 'escrita_aprovada', {}, origem);
                }
                await selecionarModelo(thread.sessao, modelo);
                if (canceladas.has(entrada.chave)) recusa(409, 'Execução cancelada antes de iniciar.');
                const pedido = `Projeto OpenDesign: ${path.basename(raiz)}.
Você é a própria Koema, executando pelo seu harness com memória e ferramentas reais.
Use opendesign_listar e opendesign_ler para consultar este projeto.
Para criar ou editar arquivos, use mcp_chamar com servidor="opendesign", ferramenta="escrever_arquivo" e argumentos={caminho,conteudo,shaAnterior}. Para um arquivo novo, shaAnterior=null. Para editar, leia primeiro e use o sha256 retornado.
Essa escrita passa pela aprovação real da Koema; não afirme que criou antes do resultado.
Não use gravar_arquivo para este projeto: essa ferramenta pertence à pasta geral da Koema.
Não publique nem envie dados a terceiros sem autorização.

PEDIDO DO OPENDESIGN:
${entrada.prompt}`;
                const execucao = { chave: entrada.chave, digest, thread: thread.id, sessao: thread.sessao, criado: new Date().toISOString(), estado: 'iniciando' };
                estado.execucoes[entrada.chave] = execucao;
                salvar(estado);
                try {
                    const turno = enviar(thread.sessao, pedido, origem, modelo);
                    Object.assign(execucao, { turno: turno.turno, estado: 'enviado' });
                } catch (erro) {
                    Object.assign(execucao, { estado: 'erro', erro: erro.message });
                    salvar(estado);
                    throw erro;
                }
                salvar(estado);
                return execucao;
            } finally { reservando = false; }
        },
        estado(chave, desde = 0) {
            const execucao = ler().execucoes[chave];
            if (!execucao) recusa(404, 'Execução não encontrada.');
            if (!execucao.turno) return { ...execucao, concluida: execucao.estado === 'erro', eventos: [] };
            const estado = harness().desde(execucao.sessao, desde);
            const turno = estado.projecoes.turnos.find(item => item.turno === execucao.turno);
            return { ...execucao, ultimoSeq: estado.ultimo_seq, status: estado.projecoes.status,
                concluida: !!turno?.fim, motivo: turno?.estado, erro: turno?.erro || null,
                eventos: estado.eventos.filter(evento => evento.turn === execucao.turno),
            };
        },
        parar(chave) {
            if (!UUID.test(chave || '')) recusa(400, 'Identificador inválido.');
            canceladas.add(chave);
            if (canceladas.size > 500) canceladas.delete(canceladas.values().next().value);
            const execucao = ler().execucoes[chave];
            if (!execucao?.turno) return { parado: false, cancelamentoRegistrado: true };
            const estado = harness().desde(execucao.sessao).projecoes;
            if (estado.turnos.at(-1)?.turno !== execucao.turno || estado.status === 'idle') return { parado: false };
            harness().parar(execucao.sessao);
            return { parado: true };
        },
        leituras() {
            return {
                // porta OD general-orchestration.md:92-94 — oferecer somente ferramentas disponíveis nesta conversa.
                opendesign_listar: {
                    oculta: sessao => !daSessao(sessao),
                    descricao: 'Lista arquivos textuais do projeto OpenDesign desta conversa.',
                    parametros: {}, resumo: resultado => `${resultado.arquivos.length} arquivos do projeto`,
                    roda: (_args, contexto) => {
                        const thread = sessaoObrigatoria(contexto), raiz = projeto(thread.raiz), arquivos = [];
                        const percorrer = (pasta, profundidade = 0) => {
                            if (profundidade > 8 || arquivos.length >= 300) return;
                            for (const entrada of fs.readdirSync(pasta, { withFileTypes: true })) {
                                if (entrada.name.startsWith('.') || entrada.isSymbolicLink() || entrada.name === 'node_modules' || nomeProibido(entrada.name)) continue;
                                const caminho = path.join(pasta, entrada.name);
                                if (entrada.isDirectory()) percorrer(caminho, profundidade + 1);
                                else if (entrada.isFile() && EXTENSOES.has(path.extname(entrada.name))) arquivos.push(path.relative(raiz, caminho));
                                if (arquivos.length >= 300) break;
                            }
                        };
                        percorrer(raiz);
                        return { projeto: path.basename(raiz), arquivos };
                    } },
                opendesign_ler: {
                    oculta: sessao => !daSessao(sessao),
                    descricao: 'Lê um arquivo do projeto. Retorna sha256 para edição sem sobrescrever alterações concorrentes.',
                    parametros: { caminho: { type: 'string' }, de: { type: 'integer' } },
                    obrigatorios: ['caminho'], resumo: resultado => `${resultado.caminho}: ${resultado.texto.length} caracteres`,
                    roda: (args, contexto) => {
                        const arquivoAlvo = alvo(sessaoObrigatoria(contexto), args.caminho);
                        if (!fs.statSync(arquivoAlvo).isFile() || fs.statSync(arquivoAlvo).size > 1024 * 1024) recusa(413, 'Arquivo muito grande.');
                        const texto = fs.readFileSync(arquivoAlvo, 'utf8'), de = Math.max(0, Number.isSafeInteger(args.de) ? args.de : 0);
                        return { caminho: args.caminho, sha256: sha(texto), total: texto.length, de, texto: texto.slice(de, de + 2500) };
                    } },
            };
        },
        confere(args, contexto) {
            const thread = sessaoObrigatoria(contexto);
            if (args.ferramenta !== 'escrever_arquivo') recusa(400, 'Ferramenta OpenDesign desconhecida.');
            const dados = args.argumentos || {};
            alvo(thread, dados.caminho, true);
            if (typeof dados.conteudo !== 'string' || Buffer.byteLength(dados.conteudo) > 256 * 1024 || dados.conteudo.includes('\0')) recusa(413, 'Conteúdo inválido ou muito grande.');
            if (dados.shaAnterior !== null && !/^[a-f0-9]{64}$/.test(dados.shaAnterior || '')) recusa(400, 'Informe shaAnterior, ou null para arquivo novo.');
            return { servidor: 'opendesign', ferramenta: 'escrever_arquivo', sessao: thread.sessao, argumentos: { ...dados },
                resumo: `OpenDesign: gravar ${dados.caminho} no projeto ${path.basename(thread.raiz)} (${Buffer.byteLength(dados.conteudo)} bytes). Não publica nem executa o arquivo.\n\n${dados.conteudo}` };
        },
        async chamar(pedido) {
            const thread = sessaoObrigatoria({ sessao: pedido.sessao }), dados = pedido.argumentos;
            const arquivoAlvo = alvo(thread, dados.caminho, true);
            const antes = fs.existsSync(arquivoAlvo) ? fs.readFileSync(arquivoAlvo, 'utf8') : null;
            if ((antes === null ? null : sha(antes)) !== dados.shaAnterior) recusa(409, 'O arquivo mudou. Leia novamente antes de editar.');
            const respaldo = path.join(path.dirname(arquivo), 'pre-imagens', crypto.randomUUID());
            fs.mkdirSync(path.dirname(respaldo), { recursive: true, mode: 0o700 });
            if (antes !== null) fs.writeFileSync(respaldo, antes, { mode: 0o600 });
            fs.mkdirSync(path.dirname(arquivoAlvo), { recursive: true });
            alvo(thread, dados.caminho, true);
            const temporario = arquivoAlvo + `.koema-${crypto.randomUUID()}.tmp`;
            fs.writeFileSync(temporario, dados.conteudo, { flag: 'wx', mode: 0o600 });
            try {
                const atual = fs.existsSync(arquivoAlvo) ? fs.readFileSync(arquivoAlvo, 'utf8') : null;
                if ((atual === null ? null : sha(atual)) !== dados.shaAnterior) recusa(409, 'Edição concorrente detectada.');
                fs.renameSync(temporario, arquivoAlvo);
            } finally { if (fs.existsSync(temporario)) fs.unlinkSync(temporario); }
            return { ok: true, texto: JSON.stringify({ caminho: dados.caminho, sha256: sha(dados.conteudo), gravado: true }) };
        },
    };
}

export function registrarAgenteOpenDesign(roteador, agente) {
    const base = '/api/k/d/opendesign/agente';
    roteador.leitura(`${base}/modelos`, async () => ({ modelos: (await agente.modelos()).map(({ id, nome }) => ({ id, nome })) }));
    roteador.leitura(`${base}/sessoes`, () => ({ sessoes: agente.sessoes() }));
    roteador.leitura(`${base}/estado`, query => agente.estado(query.get('chave'), Number(query.get('desde')) || 0));
    roteador.escrita(`${base}/executar`, (corpo, contexto) => agente.executar(corpo, contexto?.origem));
    roteador.escrita(`${base}/parar`, corpo => agente.parar(corpo.chave));
}
