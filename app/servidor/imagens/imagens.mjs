// Imagens · geração LOCAL por pedido de texto. O motor roda por chamada (carrega, gera, sai): sem porta, sem modelo residente.
// Fila de um por vez; portão antes de CADA imagem (não disputa a placa de vídeo com teste de modelos de texto);
// biblioteca em disco com um registro de proveniência ao lado de cada imagem. Só `node:`; nenhuma dependência nova.
// O pedido é um elemento da lista de argumentos do motor: nunca passa por shell, nunca vira opção.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { recusa, limpa, tenta } from '../onda2/comum.mjs';
import { mataGrupo } from '../plataforma/processo.mjs';


// Só 1:1 foi medida (13/11/2026); as outras são da especificação, com lados múltiplos de 64, e ainda não foram geradas.
export const PROPORCOES = { '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 864], '3:2': [1216, 832] };
export const LIMITES = { pedidoChars: 1500, quantidade: 4, fila: 8, tempoMs: 15 * 60_000, portaoMs: 30_000, guardados: 50, pagina: 24, paginaMax: 100 };
export const MODELO = { nome: 'z-image-turbo', difusao: 'z_image_turbo-Q8_0.gguf', vae: 'diffusion_pytorch_model.safetensors', llm: 'Qwen3-4B-Q4_K_M.gguf', passos: 8, cfg: '1.0' };
export const ESTADOS = ['na_fila', 'gerando', 'pronto', 'falhou', 'cancelado'];
export const RECUSA_CONFIDENCIAL = 'Pedido confidencial: só geração local. Nada saiu desta máquina.';
const ID = /^(\d{4})(\d{2})\d{2}-\d{4}-[0-9a-f]{4}$/;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const OCIOSA = /aguardando|espera|PAUSA|parada|FIM/; // a mesma leitura do gerar_teste.sh: última linha da fila diz que ela não está rodando
const PARADA_EXPLICITA = /^(?:\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\s+)?PARADA\b/;

// Executor padrão: lista de argumentos (sem shell), grupo de processo próprio para o cancelamento alcançar filhos e netos.
export const executarPadrao = (cmd, args, { env, timeout = LIMITES.tempoMs, sinal, aoTexto } = {}) => new Promise((ok) => {
  let cauda = '', tempo = false, fim = false;
  const filho = spawn(cmd, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const mata = () => { mataGrupo(filho.pid, 'SIGTERM'); setTimeout(() => { if (!fim) mataGrupo(filho.pid, 'SIGKILL'); }, 3000).unref(); };
  const relogio = setTimeout(() => { tempo = true; mata(); }, timeout);
  sinal?.addEventListener('abort', mata, { once: true });
  const le = (d) => { const s = String(d); cauda = (cauda + s).slice(-4000); tenta(() => aoTexto?.(s)); };
  filho.stdout.on('data', le); filho.stderr.on('data', le);
  const acaba = (codigo) => { if (fim) return; fim = true; clearTimeout(relogio); sinal?.removeEventListener('abort', mata); ok({ ok: codigo === 0, codigo, tempo, saida: cauda }); };
  filho.on('error', (e) => acaba(e.code || 'erro')); filho.on('close', (c, s) => acaba(c ?? s));
});

// Portão padrão: não gerar com teste de modelos de texto rodando. Olha (1) processo com `--alias bench` e (2) a última linha
// de cada fila.log. As filas vêm de KOEMA_IMAGEM_FILAS (caminhos separados por ":") ou, sem ela, de <home>/work/bakeoff_*/fila.log
// (a mesma convenção que a tela "Motor local" lê). Nada achado = livre.
export function portaoPadrao({ proc = '/proc', ambiente = process.env, filas } = {}) {
  const lista = () => filas ?? (ambiente.KOEMA_IMAGEM_FILAS ? ambiente.KOEMA_IMAGEM_FILAS.split(path.delimiter).filter(Boolean)
    : tenta(() => fs.readdirSync(path.join(os.homedir(), 'work')), []).filter((d) => d.startsWith('bakeoff_')).map((d) => path.join(os.homedir(), 'work', d, 'fila.log')));
  return async () => {
    for (const pid of tenta(() => fs.readdirSync(proc), []).filter((x) => /^\d+$/.test(x))) {
      const c = tenta(() => fs.readFileSync(path.join(proc, pid, 'cmdline'), 'utf8').split('\0'), []);
      if (c.some((a, i) => a === '--alias' && c[i + 1] === 'bench')) return { livre: false, motivo: `há um teste de modelos de texto rodando (processo ${pid})` };
    }
    for (const f of lista()) {
      const ultima = tenta(() => fs.readFileSync(f, 'utf8').trimEnd().split('\n').at(-1), '');
      if (ultima && !OCIOSA.test(ultima) && !PARADA_EXPLICITA.test(ultima)) return { livre: false, motivo: `a fila de testes ${path.basename(path.dirname(f))} está em rodada` };
    }
    return { livre: true, motivo: null };
  };
}

export function criarImagens({ executar = executarPadrao, relogio = Date.now, dados, portao, ambiente = process.env, marcas = () => [],
  raiz = ambiente.KOEMA_IMAGEM_RAIZ || path.join(os.homedir(), '.koema/imagem'),
  motor = ambiente.KOEMA_IMAGEM_MOTOR || path.join(raiz, 'motor/bin', process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli'), // Windows: o stable-diffusion.cpp vem como .exe (sem shell, só .exe roda)
  modelos = ambiente.KOEMA_IMAGEM_MODELOS || path.join(raiz, 'modelos'),
  biblioteca = ambiente.KOEMA_IMAGENS_BIBLIOTECA || path.join(os.homedir(), 'Koema-area', 'imagens'),
  modelo = {}, limites = {}, espera = (ms) => new Promise((r) => setTimeout(r, ms)), sorteio = () => crypto.randomInt(2 ** 31) } = {}) {
  const L = { ...LIMITES, ...limites }, M = { ...MODELO, ...modelo };
  portao ??= portaoPadrao({ ambiente });
  // Imagem pela metade nunca aparece na biblioteca: nasce aqui e só é movida quando o motor termina bem.
  const parciais = dados ? path.join(dados, 'imagens_parciais') : path.join(biblioteca, '.parciais');
  const pecas = () => [['motor', motor], ['difusao', path.join(modelos, M.difusao)], ['vae', path.join(modelos, M.vae)], ['llm', path.join(modelos, M.llm)]].map(([papel, caminho]) => ({ papel, caminho, presente: fs.existsSync(caminho) }));
  const faltaMotor = () => {
    const f = pecas().filter((p) => !p.presente);
    return f.length ? `falta ${f.map((p) => `${p.papel} (${p.caminho})`).join(', ')}. O que instalar: o programa stable-diffusion.cpp (sd-cli, com Vulkan) em ${path.dirname(motor)} e os arquivos ${M.difusao}, ${M.vae} e ${M.llm} em ${modelos}; ou aponte KOEMA_IMAGEM_RAIZ, KOEMA_IMAGEM_MOTOR e KOEMA_IMAGEM_MODELOS para onde eles estão. O app não baixa nada sozinho` : null;
  };
  // A pasta de cima é do dono: o módulo só cria a própria subpasta.
  const faltaBiblioteca = () => (fs.existsSync(biblioteca) || fs.existsSync(path.dirname(biblioteca)) ? null : `a pasta ${path.dirname(biblioteca)} não existe: crie-a ou ajuste KOEMA_IMAGENS_BIBLIOTECA`);
  const envMotor = () => ({ ...Object.fromEntries(['HOME', 'PATH', 'LANG', 'USER', 'XDG_RUNTIME_DIR', 'XDG_CACHE_HOME'].filter((k) => ambiente[k]).map((k) => [k, ambiente[k]])), LD_LIBRARY_PATH: path.dirname(motor) });
  let versao;
  const versaoMotor = async () => (versao ??= await Promise.resolve().then(() => executar(motor, ['--version'], { env: envMotor(), timeout: 10_000 })).then((r) => (r.ok && String(r.saida).trim().split('\n')[0].slice(0, 120)) || null, () => null));
  const shaModelo = () => tenta(() => fs.readFileSync(path.join(raiz, 'SHA256SUMS'), 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).find(([, arq]) => arq && path.basename(arq) === M.difusao)?.[0], null) ?? null;

  const trabalhos = new Map();
  const naFila = () => [...trabalhos.values()].filter((t) => t.estado === 'na_fila');
  const fim = (t, estado, erro = null) => { t.estado = estado; t.erro = erro; t.motivo = null; t.progresso = null; t.terminado = new Date(relogio()).toISOString(); };
  const dois = (n) => String(n).padStart(2, '0');
  function novoId() {
    const d = new Date(relogio());
    for (;;) {
      const id = `${d.getFullYear()}${dois(d.getMonth() + 1)}${dois(d.getDate())}-${dois(d.getHours())}${dois(d.getMinutes())}-${crypto.randomBytes(2).toString('hex')}`;
      if (!fs.existsSync(caminhoDe(id))) return id;
    }
  }
  const caminhoDe = (id, ext = 'png') => { const m = ID.exec(id); return path.join(biblioteca, `${m[1]}-${m[2]}`, `${id}.${ext}`); };
  const move = (de, para) => { try { fs.renameSync(de, para); } catch (e) { if (e.code !== 'EXDEV') throw e; fs.copyFileSync(de, para); fs.rmSync(de); } };

  async function umaImagem(t, i) {
    const id = novoId(), parcial = path.join(parciais, `${id}.png`), semente = (t.semente + i) % 2 ** 31, t0 = relogio();
    fs.mkdirSync(parciais, { recursive: true, mode: 0o700 });
    // A linha medida em MEDICAO.md, como LISTA. Pedido que começa com "-" ganha um espaço na frente para nunca ser lido como opção.
    const args = ['--diffusion-model', path.join(modelos, M.difusao), '--vae', path.join(modelos, M.vae), '--llm', path.join(modelos, M.llm),
      '-p', t.pedido.startsWith('-') ? ` ${t.pedido}` : t.pedido, '--cfg-scale', M.cfg, '--steps', String(M.passos), '-H', String(t.altura), '-W', String(t.largura), '-s', String(semente), '-v', '-o', parcial];
    t.controle = new AbortController();
    const aoTexto = (s) => { for (const m of s.matchAll(/\|\s*(\d+)\/(\d+) - [^\r\n]*?(?:s\/it|it\/s)/g)) if (t.progresso) Object.assign(t.progresso, { passo: Number(m[1]), passos: Number(m[2]) }); };
    let r;
    try { r = await executar(motor, args, { env: envMotor(), timeout: L.tempoMs, sinal: t.controle.signal, aoTexto }); } catch (e) { r = { ok: false, codigo: 'erro', saida: e.message }; }
    t.controle = null;
    const valida = r.ok && tenta(() => { const b = Buffer.alloc(4); const fd = fs.openSync(parcial, 'r'); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.equals(PNG); }, false);
    if (t.estado === 'cancelado' || !valida) {
      fs.rmSync(parcial, { force: true });
      if (t.estado === 'cancelado') return false;
      const cauda = limpa(String(r.saida || '').replace(/\r/g, '\n').trim().split('\n').slice(-3).join(' | ').slice(-300));
      fim(t, 'falhou', r.tempo ? `o motor passou de ${Math.round(L.tempoMs / 60_000)} min e foi encerrado` : r.codigo === 'ENOENT' ? `não consegui executar o motor em ${motor}` : r.ok ? 'o motor terminou sem erro, mas não deixou uma imagem válida' : `o motor falhou (código ${r.codigo}): ${cauda || 'sem mensagem'}`);
      return false;
    }
    const ficha = { id, criada: new Date(relogio()).toISOString(), onde: 'local', servico: null,
      modelo: M.nome, arquivo_modelo: M.difusao, sha256_modelo: shaModelo(), motor: await versaoMotor(),
      pedido: t.pedido, proporcao: t.proporcao, largura: t.largura, altura: t.altura, passos: M.passos, semente,
      segundos: Math.round((relogio() - t0) / 100) / 10, mae: t.mae, referencias: [], acao: t.acao, conversa: t.conversa, marca: t.marca, trabalho: t.id };
    fs.mkdirSync(path.dirname(caminhoDe(id)), { recursive: true });
    move(parcial, caminhoDe(id));
    fs.writeFileSync(caminhoDe(id, 'json'), JSON.stringify(ficha, null, 2) + '\n');
    fs.appendFileSync(path.join(biblioteca, 'indice.jsonl'), JSON.stringify(ficha) + '\n');
    t.imagens.push(id);
    return true;
  }
  async function faz(t) {
    for (let i = t.imagens.length; i < t.quantidade; i++) {
      for (;;) { // portão antes de CADA imagem; em espera o trabalho fica na fila com o motivo à vista
        if (t.estado === 'cancelado') return;
        const p = await Promise.resolve().then(portao).catch((e) => ({ livre: false, motivo: `não consegui ler o estado da placa (${limpa(e.message)})` }));
        if (p?.livre === true) break;
        t.motivo = `aguardando a placa de vídeo: ${p?.motivo || 'ocupada'}`;
        await espera(L.portaoMs);
      }
      if (t.estado === 'cancelado') return;
      t.estado = 'gerando'; t.motivo = null; t.progresso = { imagem: i + 1, de: t.quantidade, passo: 0, passos: M.passos };
      if (!await umaImagem(t, i)) return;
      if (t.estado === 'cancelado') return;
      if (i + 1 < t.quantidade) { t.estado = 'na_fila'; t.progresso = null; } // volta ao portão antes da próxima
    }
    fim(t, 'pronto');
  }
  let girando = null;
  // shortcut: a fila mora na memória; reiniciou a ponte, os pedidos pendentes somem (a biblioteca fica). Gravar em disco se isso incomodar.
  const gira = () => (girando ??= (async () => {
    for (let t; (t = naFila()[0]);) await faz(t).catch((e) => { console.error(e); fim(t, 'falhou', 'falha interna ao gerar'); });
    const velhos = [...trabalhos.values()].filter((t) => t.terminado);
    for (const t of velhos.slice(0, Math.max(0, velhos.length - L.guardados))) trabalhos.delete(t.id);
  })().finally(() => { girando = null; if (naFila().length) gira(); }));

  const TEXTO = { na_fila: 'na fila', gerando: 'gerando', pronto: 'pronto', falhou: 'falhou', cancelado: 'cancelado' };
  const vista = (t) => ({ id: t.id, estado: t.estado, texto: t.motivo ? `${TEXTO[t.estado]}: ${t.motivo}` : TEXTO[t.estado], motivo: t.motivo,
    posicao: t.estado === 'na_fila' ? naFila().indexOf(t) + 1 : null, progresso: t.progresso, pedido: t.pedido, proporcao: t.proporcao, quantidade: t.quantidade,
    semente: t.semente, imagens: [...t.imagens], erro: t.erro, onde: 'local', criado: t.criado, terminado: t.terminado ?? null });
  const idValido = (id) => (typeof id === 'string' && ID.test(id) ? id : recusa(400, 'id de imagem inválido'));
  const lerIndice = () => tenta(() => fs.readFileSync(path.join(biblioteca, 'indice.jsonl'), 'utf8'), '').split('\n').map((l) => tenta(() => JSON.parse(l), null)).filter((f) => f && typeof f.id === 'string' && ID.test(f.id));

  return {
    limites: L,
    async estado() {
      const p = pecas(), falta = faltaMotor(), fb = faltaBiblioteca();
      const g = await Promise.resolve().then(portao).catch(() => null);
      return { gerar: { disponivel: !falta && !fb, motivo: falta || fb ? `não disponível: ${falta || fb}` : null },
        motor: { caminho: motor, presente: p[0].presente, versao: p[0].presente ? await versaoMotor() : null },
        modelo: { nome: M.nome, passos: M.passos, arquivos: p.slice(1).map(({ papel, caminho, presente }) => ({ papel, arquivo: path.basename(caminho), presente })) },
        biblioteca: { pasta: biblioteca, existe: fs.existsSync(biblioteca), motivo: fb ? `não disponível: ${fb}` : null },
        portao: g ? { livre: g.livre === true, motivo: g.livre === true ? null : `aguardando a placa de vídeo: ${g.motivo}` } : { livre: false, motivo: 'não consegui ler o estado da placa' },
        fila: { esperando: naFila().length, gerando: [...trabalhos.values()].filter((t) => t.estado === 'gerando').map((t) => t.id), teto: L.fila },
        onde: { local: true, nuvem: 'não disponível: o caminho de nuvem ainda não existe neste app' },
        proporcoes: Object.entries(PROPORCOES).map(([nome, [largura, altura]]) => ({ nome, largura, altura })),
        limites: { pedido_caracteres: L.pedidoChars, quantidade: L.quantidade } };
    },
    // corpo: { pedido, proporcao?, quantidade?, semente?, onde?, confidencial?, conversa?, acao?, mae? }
    async gerar(corpo) {
      const pedido = typeof corpo.pedido === 'string' ? corpo.pedido.replace(/[\x00-\x1f\x7f]+/g, ' ').trim() : '';
      if (!pedido) recusa(400, 'falta o pedido');
      if (pedido.length > L.pedidoChars) recusa(413, `pedido grande demais (${pedido.length} caracteres; teto ${L.pedidoChars})`);
      const marca = [...new Set([...(corpo.confidencial === true ? ['marcado como confidencial'] : []), ...tenta(() => marcas(pedido, corpo), ['detector de confidencial falhou'])])];
      // Ponto de extensão da nuvem: hoje tudo é local. Marcado como confidencial, qualquer destino fora da máquina é 403.
      if (corpo.onde != null && corpo.onde !== 'local') recusa(...(marca.length ? [403, RECUSA_CONFIDENCIAL, { marcas: marca }] : [501, 'geração na nuvem ainda não existe neste app: use "local"']));
      const proporcao = corpo.proporcao ?? '1:1';
      if (typeof proporcao !== 'string' || !Object.hasOwn(PROPORCOES, proporcao)) recusa(400, `proporção fora da lista: ${Object.keys(PROPORCOES).join(', ')}`);
      const quantidade = corpo.quantidade ?? 1;
      if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > L.quantidade) recusa(400, `quantidade de 1 a ${L.quantidade}`);
      if (corpo.semente != null && (!Number.isInteger(corpo.semente) || corpo.semente < 0 || corpo.semente >= 2 ** 31)) recusa(400, 'semente: inteiro de 0 a 2147483647');
      const falta = faltaMotor() || faltaBiblioteca();
      if (falta) recusa(503, `geração local não disponível: ${falta}`);
      if (naFila().length >= L.fila) recusa(429, `fila cheia (${L.fila} pedidos esperando): espere um terminar ou cancele`);
      if (!fs.existsSync(biblioteca)) fs.mkdirSync(biblioteca, { mode: 0o700 });
      const [largura, altura] = PROPORCOES[proporcao];
      const t = { id: `t${crypto.randomBytes(6).toString('hex')}`, estado: 'na_fila', motivo: null, erro: null, progresso: null, imagens: [], pedido, proporcao, largura, altura, quantidade,
        semente: corpo.semente ?? sorteio(), marca, acao: corpo.acao === 'variar' ? 'variar' : 'gerar', mae: typeof corpo.mae === 'string' && ID.test(corpo.mae) ? corpo.mae : null,
        conversa: typeof corpo.conversa === 'string' && /^[\w.-]{1,80}$/.test(corpo.conversa) ? corpo.conversa : null, criado: new Date(relogio()).toISOString() };
      trabalhos.set(t.id, t);
      const posicao = naFila().indexOf(t) + 1;
      gira();
      // `feito` vai para o log de escritas: tamanhos, nunca o texto do pedido
      return { feito: `gerar ${quantidade} imagem(ns) ${proporcao}, local (pedido de ${pedido.length} caracteres)`, trabalho: t.id, posicao, semente: t.semente, onde: 'local' };
    },
    trabalho(id) { return vista(trabalhos.get(id) ?? recusa(404, 'trabalho não encontrado (a fila não sobrevive ao reinício da ponte)')); },
    trabalhos: () => [...trabalhos.values()].map(vista),
    async cancelar(corpo) {
      const t = trabalhos.get(corpo.id) ?? recusa(404, 'trabalho não encontrado');
      if (t.terminado) recusa(409, `o trabalho já terminou (${TEXTO[t.estado]})`);
      const controle = t.controle;
      fim(t, 'cancelado');
      controle?.abort(); // mata o grupo do processo do motor
      return { feito: `cancelar trabalho ${t.id}`, imagens_prontas: t.imagens.length };
    },
    // Lista paginada, da mais nova para a mais antiga. shortcut: relê o índice inteiro a cada página; trocar por leitura do fim do arquivo se passar de dezenas de milhares.
    biblioteca({ pagina, por, busca } = {}) {
      const n = (v, padrao, max) => { const x = Number.parseInt(v ?? padrao, 10); return Number.isInteger(x) && x >= 1 ? Math.min(x, max) : padrao; };
      const termo = typeof busca === 'string' ? busca.trim().toLowerCase() : '';
      const todos = lerIndice().reverse().filter((f) => !termo || String(f.pedido || '').toLowerCase().includes(termo));
      const tam = n(por, L.pagina, L.paginaMax), paginas = Math.max(1, Math.ceil(todos.length / tam)), pg = n(pagina, 1, paginas);
      return { total: todos.length, pagina: pg, por: tam, paginas, itens: todos.slice((pg - 1) * tam, pg * tam), pasta: biblioteca };
    },
    // Só arquivo de dentro da biblioteca, e o caminho sai do id validado (nada do pedido entra em caminho).
    arquivo(id) {
      const caminho = caminhoDe(idValido(id)), st = tenta(() => fs.statSync(caminho), null);
      if (!st?.isFile()) recusa(404, 'imagem não encontrada na biblioteca');
      return { caminho, tipo: 'image/png', bytes: st.size, ficha: tenta(() => JSON.parse(fs.readFileSync(caminhoDe(id, 'json'), 'utf8')), null) };
    },
    encerrarTudo() { for (const t of trabalhos.values()) if (!t.terminado) { const c = t.controle; fim(t, 'cancelado'); c?.abort(); } },
    ocioso: () => girando ?? Promise.resolve(),
  };
}
