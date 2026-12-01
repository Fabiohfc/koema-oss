// Camada 1 · `servidor/plataforma/do_app.mjs` é um singleton de módulo (uma variável `chave` em escopo de módulo)
// compartilhado EM TEMPO DE EXECUÇÃO entre dois processos de entrada diferentes: `koema-ui.mjs` (lê a chave) e
// `plataforma/entrada_app.mjs` (grava a chave, recebida do pai pelo utilityProcess, e só então importa koema-ui.mjs
// NO MESMO PROCESSO). Se cada bundle inlinasse sua PRÓPRIA cópia de do_app.mjs, a gravação de um nunca seria vista
// pela leitura do outro — a confirmação forte do app empacotado (Electron → utilityProcess.fork) ficaria sempre
// vazia, em silêncio. Por isso do_app.mjs sai como ARQUIVO PRÓPRIO (servidor/plataforma/do_app.mjs), e os dois
// bundles o importam de fora (external), apontando para esse mesmo arquivo — como no código-fonte original, onde
// os dois importam o mesmo caminho e o cache de módulos do Node garante a única instância.
import path from 'node:path';

const ALVO = /(^|[\\/])do_app\.mjs$/;

/** `relativoDoBundle` é o especificador que deve aparecer no `import` do arquivo de SAÍDA deste bundle, por
 *  exemplo './plataforma/do_app.mjs' quando o bundle é koema-ui.mjs, ou './do_app.mjs' quando é entrada_app.mjs. */
export function pluginExternalizarDoApp(relativoDoBundle) {
  return {
    name: 'koema-externaliza-do_app',
    setup(build) {
      build.onResolve({ filter: ALVO }, () => ({ path: relativoDoBundle, external: true }));
    },
  };
}
