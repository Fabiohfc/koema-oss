import path from 'node:path';
import { aliasesFisicos, cruza, dentro, montagensAtuais } from './montagens.mjs';

export const SEGMENTO_DOCUMENTOS_PRIVADO = '.koema-documentos-v1';
export const eSegmentoDocumentosPrivado = nome => typeof nome === "string" && nome.toLowerCase() === SEGMENTO_DOCUMENTOS_PRIVADO;
export const emDocumentosPrivados = caminho => path.resolve(caminho).split(path.sep).some(eSegmentoDocumentosPrivado);
export const caminhoDocumentosPrivados = dados => path.resolve(dados, 'documentos', SEGMENTO_DOCUMENTOS_PRIVADO);

// A origem de um bind de um slot pode ter o segmento reservado só no lado
// do dispositivo. Inversamente, um bind sob o cofre também reserva a origem.
export function guardaFisicaDocumentos(montagens, incluirAncestrais = false) {
  if (process.platform !== 'linux') return emDocumentosPrivados;
  try {
    montagens ??= montagensAtuais();
    const reservadas = montagens.filter(m => emDocumentosPrivados(m.ponto) || emDocumentosPrivados(m.raiz))
      .flatMap(m => aliasesFisicos(m.ponto, montagens));
    const compara = incluirAncestrais ? cruza : dentro;
    return p => emDocumentosPrivados(p) || reservadas.some(raiz => compara(p, raiz));
  } catch {
    return () => true;
  }
}
