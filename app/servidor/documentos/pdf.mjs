import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { criarExportador } from '../design/exportar.mjs';
import { numeracao } from './listas.mjs';

const limitePdf = 16 * 1024 * 1024;
const assinatura = Buffer.from('%PDF-');
const indisponivel = () => Object.assign(new Error('PDF não disponível'), { status: 503, codigo: 'documentos_indisponiveis' });
const escapar = texto => texto.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const estado = { a_fazer: 'A fazer', em_curso: 'Em curso', concluido: 'Concluído' };

export function htmlDaRevisao(doc) {
  const nums = numeracao(doc.blocos); // N7
  const blocos = doc.blocos.map((b, i) => {
    if (b.tipo === 'marcador' || b.tipo === 'numerado') return '<p class="lista nivel-' + b.nivel + '">' + (b.tipo === 'marcador' ? '• ' : nums[i] + '. ') + escapar(b.texto) + '</p>';
    if (b.tipo === 'referencia') { const r = doc.refs?.[b.blockId]; return '<p class="referencia">' + (r ? 'Tabela em «' + escapar(r.titulo) + '» · ' + r.linhas + ' linhas' : 'Referência a tabela indisponível') + '</p>'; }
    if (b.tipo === 'codigo') return '<pre class="codigo">' + escapar(b.texto) + '</pre>';
    if (b.tipo === 'tabela') {
      const { data, quadro, linhas } = b.tabela;
      const celula = texto => '<td>' + escapar(texto) + '</td>';
      const itens = linhas.map(l => '<tr>' + celula(l.titulo || '(sem título)') +
        (data ? celula(l.data || 'sem data') : '') + (quadro ? celula(estado[l.estado]) : '') + '</tr>').join('');
      return '<section><h2>Tabela</h2><table><thead><tr><th scope="col">Título</th>' +
        (data ? '<th scope="col">' + escapar(data.rotulo) + '</th>' : '') +
        (quadro ? '<th scope="col">Estado</th>' : '') + '</tr></thead><tbody>' + itens + '</tbody></table>' +
        (linhas.length ? '' : '<p>Sem linhas.</p>') + '</section>';
    }
    if (b.tipo === 'ia') return '<section class="ia"><p><em>' + (b.texto.trim() ? 'Gerado por IA · ' + ({ resumo: 'Resumo', pontos: 'Pontos principais', livre: 'Pedido livre' })[b.ia.pedido] : 'Bloco de IA sem conteúdo') + '</em></p>' + b.texto.split('\n').filter(Boolean).map(l => '<p>' + escapar(l) + '</p>').join('') + '</section>';
    if (b.tipo === 'dobra') return '<section class="dobra"><h3>' + escapar(b.texto) + '</h3>' + b.corpo.split('\n').filter(Boolean).map(l => '<p>' + escapar(l) + '</p>').join('') + '</section>';
    if (b.tipo === 'tarefa') return '<p class="tarefa">' + (b.feita ? '☑ ' : '☐ ') + escapar(b.texto) + '</p>';
    const tag = b.tipo === 'subtitulo' ? 'h2' : b.tipo === 'citacao' ? 'blockquote' : 'p';
    return '<' + tag + '>' + escapar(b.texto) + '</' + tag + '>';
  }).join('\n');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Documento</title><style>
@page { size: A4; margin: 19mm 20mm; }
body { color: #171717; font: 11pt/1.42 sans-serif; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 4mm; } h2 { font-size: 14pt; margin: 5mm 0 2mm; }
h1, h2 { break-after: avoid; }
.lista { margin: 1mm 0; } .nivel-1 { margin-left: 6mm; } .nivel-2 { margin-left: 12mm; } .nivel-3 { margin-left: 18mm; }
pre.codigo { font: 9pt/1.35 monospace; white-space: pre-wrap; background: #f3f3f3; padding: 2mm; }
h1, h2, p, blockquote, td, th { white-space: pre-wrap; overflow-wrap: anywhere; }
p, blockquote { min-height: 1.42em; margin: 0 0 3mm; orphans: 2; widows: 2; }
blockquote { border-left: 1.5pt solid #777; margin-left: 0; padding-left: 4mm; }
.revisao { color: #505050; font-size: 10pt; margin-bottom: 6mm; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0 0 4mm; }
thead { display: table-header-group; } tr { break-inside: avoid; }
th, td { text-align: left; border: .5pt solid #777; padding: 2mm; vertical-align: top; }
</style></head><body><header><h1>${escapar(doc.titulo)}</h1><p class="revisao">Revisão ${doc.rev}</p></header>
<main>${blocos}</main></body></html>`;
}

// Uma operação de render por instância da ponte. Sem fila nem caminhos vindos da requisição.
export function criarGeradorPdfDocumento({ exportador = criarExportador, raiz = os.tmpdir() } = {}) {
  let ocupado = false;
  return async doc => {
    if (ocupado) throw indisponivel();
    ocupado = true;
    let tmp;
    try {
      tmp = await fs.mkdtemp(path.join(raiz, 'koema-doc-pdf-'));
      const destino = path.join(tmp, 'documento.pdf');
      const chrome = exportador({ perfil: path.join(tmp, 'chrome'), timeout: 25000 });
      if (!chrome.disponivel().pdf.ok) throw indisponivel();
      await chrome.pdf(htmlDaRevisao(doc), destino, { medirQualidade: false });
      const st = await fs.stat(destino);
      if (!st.isFile() || st.size < 200 || st.size > limitePdf) throw indisponivel();
      const bytes = await fs.readFile(destino);
      if (bytes.length !== st.size || !bytes.subarray(0, assinatura.length).equals(assinatura)) throw indisponivel();
      return bytes;
    } catch { throw indisponivel(); }
    finally {
      try { if (tmp) await fs.rm(tmp, { recursive:true, force:true }); }
      finally { ocupado = false; }
    }
  };
}
