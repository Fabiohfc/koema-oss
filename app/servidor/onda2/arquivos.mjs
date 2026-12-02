// F34 · editar, criar, mover e lixeira. Só dentro de raiz explícita, sem travessia, sem arquivo de segredo, sem seguir
// link simbólico. Nada é apagado: a lixeira é uma pasta dentro da própria raiz (mesmo disco, então mover é atômico) com manifesto.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME, sha, recusa, exigeConfirmacao, tenta } from './comum.mjs';
import { guardaFisicaDocumentos } from '../documentos/privacidade.mjs';
import { motivoDeEscrita } from '../melhorias/protegidos.mjs';
import { exigeArvoreSemLinks } from '../mods/armazenamento.mjs';

export const LIXEIRA = '.koema-lixeira';
const NOME_SEGREDO = /^(\.env(\..*)?|.*\.(pem|key|pass|p12|pfx|kdbx|token|jks|keystore|sess)|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|\.netrc|\.pgpass|\.npmrc|\.git-credentials|\.htpasswd|credentials?(\..*)?|token|secrets?(\..*)?|msal_.*|cookies(\..*)?|known_hosts|authorized_keys)$/i;
const PASTA_VEDADA = /^(\.ssh|\.gnupg|\.azure|\.aws|\.kube|\.git|secrets?|\.koema-lixeira)$/i; // .git: gancho gravado ali vira execução
const MAX = 1 << 20;

// Raízes vêm da configuração da ponte (KOEMA_UI_RAIZES_ESCRITA, separadas por path.delimiter: ":" no POSIX, ";" no Windows). Sem nenhuma, toda escrita é recusada.
export function raizesDe(texto = process.env.KOEMA_UI_RAIZES_ESCRITA || '') {
  return texto.split(path.delimiter).filter(Boolean).map((r) => tenta(() => fs.realpathSync(r.replace(/^~(?=\/|$)/, HOME)), null))
    .filter((r) => r && path.isAbsolute(r) && r !== path.parse(r).root && r !== HOME && tenta(() => fs.statSync(r).isDirectory(), false));
}

// Resolve contra o disco: o ancestral que existe é resolvido de verdade (link que aponta para fora cai aqui).
export function resolver(caminho, raizes) {
  if (typeof caminho !== 'string' || !caminho || caminho.length > 1024 || caminho.includes('\0')) recusa(400, 'caminho inválido');
  const bruto = caminho.replace(/^~(?=\/|$)/, HOME);
  if (!path.isAbsolute(bruto)) recusa(400, 'o caminho precisa ser absoluto');
  let existe = path.resolve(bruto); const resto = [];
  while (!fs.existsSync(existe)) { resto.unshift(path.basename(existe)); existe = path.dirname(existe); }
  const abs = path.join(fs.realpathSync(existe), ...resto);
  if (guardaFisicaDocumentos()(abs)) recusa(403, 'área privada de Documentos');
  const raiz = raizes.find((r) => abs.startsWith(r + path.sep));
  if (!raiz) recusa(403, raizes.length ? 'fora das pastas liberadas para escrita' : 'nenhuma pasta liberada para escrita nesta instância');
  const partes = path.relative(raiz, abs).split(path.sep);
  if (partes.slice(0, -1).some((p) => PASTA_VEDADA.test(p)) || PASTA_VEDADA.test(partes.at(-1)) || NOME_SEGREDO.test(partes.at(-1))) recusa(403, 'caminho protegido (segredo, .git ou lixeira)');
  const guardaDoApp = motivoDeEscrita(abs); // onda servidor 3: guarda do app (em qualquer cópia dele) não muda pela tela, nem com confirmação
  if (guardaDoApp) recusa(403, guardaDoApp);
  const st = tenta(() => fs.lstatSync(abs), null);
  if (st?.isSymbolicLink()) recusa(403, 'link simbólico não é alterado pela tela');
  return { abs, raiz, st };
}
const novoId = (agora) => `${agora().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
const manifesto = (raiz) => path.join(raiz, LIXEIRA, 'manifesto.jsonl');
// A2: `.koema-lixeira` como link simbólico levaria a cópia (e o manifesto) para fora da raiz autorizada — a trava de
// `resolver()` só confere o arquivo que a pessoa pediu para editar, nunca a própria pasta da lixeira. Confere antes de
// criar/escrever nela (mesma guarda usada em servidor/mods/armazenamento.mjs).
function guarda(raiz, linha) { exigeArvoreSemLinks(path.join(raiz, LIXEIRA)); fs.mkdirSync(path.join(raiz, LIXEIRA, linha.id), { recursive: true }); fs.appendFileSync(manifesto(raiz), JSON.stringify(linha) + '\n'); return path.join(raiz, LIXEIRA, linha.id, path.basename(linha.origem)); }
const paiExiste = (abs) => tenta(() => fs.statSync(path.dirname(abs)).isDirectory(), false) || recusa(409, 'a pasta de destino não existe');
const desfazLixeira = (id) => ({ rota: '/api/k/o2/arquivo/restaurar', corpo: { id } });

export function criarArquivos({ raizes = raizesDe(), agora = Date.now } = {}) {
  return {
    raizes,
    // Só grava se o disco ainda tem o que a tela leu (sha256 do conteúdo lido). A versão anterior vai para a lixeira.
    editar(corpo) {
      const { abs, raiz, st } = resolver(corpo.caminho, raizes);
      if (!st?.isFile()) recusa(404, 'arquivo não existe');
      if (typeof corpo.conteudo !== 'string' || Buffer.byteLength(corpo.conteudo) > MAX || st.size > MAX) recusa(400, 'conteúdo ausente ou acima de 1 MB');
      const atual = fs.readFileSync(abs);
      if (sha(atual) !== corpo.sha256_visto) recusa(409, 'o arquivo mudou no disco desde que a tela leu; abra de novo');
      const novo = Buffer.from(corpo.conteudo), shaNovo = sha(novo);
      // linha "Detalhe técnico: " = parte do texto confirmado que a tela mostra atrás de uma dobra (rodada 10, M7)
      const resumo = `Editar ${abs}: ${atual.length} → ${novo.length} bytes.\nDetalhe técnico: conteúdo novo sha256 ${shaNovo.slice(0, 12)}`;
      exigeConfirmacao(corpo, resumo);
      const id = novoId(agora);
      fs.copyFileSync(abs, guarda(raiz, { id, tipo: 'versao', origem: abs, quando: new Date(agora()).toISOString(), sha_novo: shaNovo }));
      const tmp = `${abs}.koema-tmp-${id}`;
      fs.writeFileSync(tmp, novo, { mode: st.mode & 0o777, flag: 'wx' }); fs.renameSync(tmp, abs);
      return { feito: resumo, sha256: shaNovo, desfazer: desfazLixeira(id) };
    },
    criar(corpo) {
      const { abs, st } = resolver(corpo.caminho, raizes);
      if (st) recusa(409, 'já existe algo nesse caminho');
      paiExiste(abs);
      const pasta = corpo.pasta === true, dado = pasta ? null : Buffer.from(typeof corpo.conteudo === 'string' ? corpo.conteudo : recusa(400, 'falta o conteúdo'));
      if (dado && dado.length > MAX) recusa(400, 'conteúdo acima de 1 MB');
      const resumo = pasta ? `Criar a pasta ${abs}` : `Criar o arquivo ${abs} (${dado.length} bytes).\nDetalhe técnico: sha256 ${sha(dado).slice(0, 12)}`;
      exigeConfirmacao(corpo, resumo);
      if (pasta) fs.mkdirSync(abs); else fs.writeFileSync(abs, dado, { flag: 'wx', mode: 0o644 });
      return { feito: resumo, desfazer: { rota: '/api/k/o2/arquivo/lixeira', corpo: { caminho: abs } } };
    },
    mover(corpo) {
      const de = resolver(corpo.de, raizes), para = resolver(corpo.para, raizes);
      if (!de.st) recusa(404, 'a origem não existe');
      if (para.st) recusa(409, 'já existe algo no destino');
      if (para.abs.startsWith(de.abs + path.sep)) recusa(400, 'destino dentro da própria origem');
      paiExiste(para.abs);
      const resumo = `Mover ${de.abs} → ${para.abs}`;
      exigeConfirmacao(corpo, resumo);
      try { fs.renameSync(de.abs, para.abs); } catch (e) { recusa(409, e.code === 'EXDEV' ? 'origem e destino estão em discos diferentes; mova pelo gerenciador de arquivos' : 'o sistema recusou a mudança'); }
      return { feito: resumo, desfazer: { rota: '/api/k/o2/arquivo/mover', corpo: { de: para.abs, para: de.abs } } };
    },
    lixeira(corpo) {
      const { abs, raiz, st } = resolver(corpo.caminho, raizes);
      if (!st) recusa(404, 'não existe');
      const resumo = `Mandar para a lixeira: ${abs} (${st.isDirectory() ? `pasta com ${fs.readdirSync(abs).length} itens` : `arquivo, ${st.size} bytes`})`;
      exigeConfirmacao(corpo, resumo);
      const id = novoId(agora);
      fs.renameSync(abs, guarda(raiz, { id, tipo: 'lixeira', origem: abs, quando: new Date(agora()).toISOString() }));
      return { feito: resumo, id, desfazer: desfazLixeira(id) };
    },
    // Desfaz lixeira (devolve ao lugar, se o lugar estiver vago) e edição (devolve a versão anterior, se o arquivo ainda for o que a tela gravou).
    restaurar(corpo) {
      const id = /^[0-9a-z]{6,12}-[0-9a-f]{8}$/.test(corpo.id || '') ? corpo.id : recusa(400, 'id inválido');
      for (const raiz of raizes) {
        const linhas = tenta(() => fs.readFileSync(manifesto(raiz), 'utf8'), '').split('\n').filter(Boolean).map((l) => tenta(() => JSON.parse(l), null)).filter((l) => l?.id === id);
        if (!linhas.length) continue;
        const item = linhas[0], guardado = path.join(raiz, LIXEIRA, id, path.basename(item.origem));
        if (linhas.some((l) => l.tipo === 'restaurado') || !fs.existsSync(guardado)) recusa(409, 'esse item já foi restaurado');
        const { abs, st } = resolver(item.origem, raizes); // o manifesto é dado em disco: passa pelas mesmas travas
        if (item.tipo === 'lixeira' && st) recusa(409, 'já existe algo no lugar de origem');
        if (item.tipo === 'versao' && (!st?.isFile() || sha(fs.readFileSync(abs)) !== item.sha_novo)) recusa(409, 'o arquivo mudou depois da edição; restaurar apagaria essa mudança');
        const resumo = item.tipo === 'versao' ? `Desfazer a edição de ${abs} (volta a versão de ${item.quando})` : `Restaurar da lixeira: ${abs}`;
        exigeConfirmacao(corpo, resumo);
        fs.renameSync(guardado, abs);
        fs.appendFileSync(manifesto(raiz), JSON.stringify({ id, tipo: 'restaurado', quando: new Date(agora()).toISOString() }) + '\n');
        return { feito: resumo };
      }
      return recusa(404, 'item não encontrado na lixeira');
    },
  };
}
