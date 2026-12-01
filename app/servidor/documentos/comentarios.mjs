// N9 · comentários persistentes na linha de uma tabela de Documentos (estilo AppFlowy). Ficam fora das revisões da página: salvar,
// restaurar ou mudar a linha não os apaga. Arquivo próprio na pasta do perfil de Documentos (0600, troca atômica, relido com validação).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, ID = /^c_[0-9a-f]{16}$/, TETO = 2000;
const falha = (status, codigo) => Object.assign(new Error(codigo), { status, codigo });
const valido = (c) => c && ID.test(c.id) && UUID.test(c.opId) && UUID.test(c.docId) && UUID.test(c.linhaId) && typeof c.texto === 'string' && Number.isSafeInteger(c.em);
const publico = ({ opId: _o, ...c }) => c;

export function criarComentariosLinha({ pasta, lerDoc, agora = Date.now }) {
  const arq = path.join(pasta, 'comentarios-linhas.json');
  const ler = () => {
    let bruto;
    try { bruto = fs.readFileSync(arq, 'utf8'); } catch (e) { if (e?.code === 'ENOENT') return []; throw e; }
    let d; try { d = JSON.parse(bruto); } catch { throw falha(503, 'documentos_indisponiveis'); }
    if (d?.versao !== 1 || !Array.isArray(d.itens) || !d.itens.every(valido)) throw falha(503, 'documentos_indisponiveis');
    return d.itens;
  };
  const grava = (itens) => {
    const tmp = `${arq}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ versao: 1, itens })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, arq);
  };
  return {
    listar({ docId, linhaId }) {
      if (!UUID.test(docId ?? '') || !UUID.test(linhaId ?? '')) throw falha(400, 'entrada_invalida');
      return { itens: ler().filter((c) => c.docId === docId && c.linhaId === linhaId).sort((a, b) => a.em - b.em).map(publico) };
    },
    comentar(c) {
      if (!c || typeof c !== 'object' || Object.keys(c).some((k) => !['opId', 'docId', 'linhaId', 'texto'].includes(k))) throw falha(400, 'entrada_invalida');
      if (!UUID.test(c.opId ?? '') || !UUID.test(c.docId ?? '') || !UUID.test(c.linhaId ?? '')) throw falha(400, 'entrada_invalida');
      const texto = typeof c.texto === 'string' ? c.texto.replace(/\r\n?/g, '\n').trim() : '';
      if (!texto || texto.length > 2000 || texto.includes('\u0000')) throw falha(400, 'entrada_invalida');
      const itens = ler(), mesmo = itens.find((x) => x.opId === c.opId);
      if (mesmo) {
        if (mesmo.docId !== c.docId || mesmo.linhaId !== c.linhaId || mesmo.texto !== texto) throw falha(409, 'op_id_reutilizado');
        return publico(mesmo);
      }
      let doc; try { doc = lerDoc(c.docId); } catch { throw falha(404, 'nao_encontrado'); }
      if (!doc.blocos.some((b) => b.tipo === 'tabela' && b.tabela.linhas.some((l) => l.linhaId === c.linhaId))) throw falha(404, 'nao_encontrado');
      if (itens.length >= TETO) throw falha(413, 'limite_documento');
      const novo = { id: 'c_' + crypto.randomBytes(8).toString('hex'), opId: c.opId, docId: c.docId, linhaId: c.linhaId, texto, em: agora() };
      grava([...itens, novo]);
      return publico(novo);
    },
  };
}
