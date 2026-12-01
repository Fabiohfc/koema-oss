// C3 · runtime que a PÁGINA do artefato usa para falar com a Koema. A página roda em origem opaca (CSP sandbox, connect-src 'none'): não alcança a API do app.
// A única porta é window.parent.postMessage → o visualizador (mesma origem do app, com o token) responde por mensagem. Fora do visualizador (aba própria) o pai é a própria janela: recusa.
// Mensagens: página→pai {koema:1, id, metodo, args}; pai→página {koema:2, id, resultado | erro}. Só vale resposta que veio do pai (e.source === window.parent).
export const RUNTIME_JS = `(function(){var W=window,P=W.parent,pend={},n=0,T=W.koemaTimeoutMs||8000;
function chamar(m,a){return new Promise(function(ok,no){if(!P||P===W){no(new Error('Indisponível: abra esta página pelo visualizador da Koema.'));return}var id=++n,t=setTimeout(function(){delete pend[id];no(new Error('Tempo esgotado ao falar com a Koema.'))},T);pend[id]={ok:ok,no:no,t:t};P.postMessage({koema:1,id:id,metodo:m,args:a||{}},'*')})}
function b64(u){var s='',i;for(i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s)}
function txt(b){try{var s=atob(b),u=new Uint8Array(s.length),i;for(i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return new TextDecoder('utf-8').decode(u)}catch(e){return null}}
W.addEventListener('message',function(e){var d=e&&e.data;if(!d||d.koema!==2||e.source!==P)return;var p=pend[d.id];if(!p)return;delete pend[d.id];clearTimeout(p.t);if(d.erro)p.no(new Error(String(d.erro)));else p.ok(d.resultado)});
W.koema={db:{colecoes:function(){return chamar('db.colecoes')},listar:function(c){return chamar('db.listar',{colecao:c})},ler:function(c,d){return chamar('db.ler',{colecao:c,doc:d})},gravar:function(c,d,x,r){return chamar('db.gravar',{colecao:c,doc:d,dados:x,rev:r})},mesclar:function(c,d,x){return chamar('db.mesclar',{colecao:c,doc:d,dados:x})},apagar:function(c,d){return chamar('db.apagar',{colecao:c,doc:d})}},arquivos:{listar:function(){return chamar('arquivos.listar')},gravar:function(n,c){var a={nome:n};if(typeof c==='string')a.texto=c;else a.base64=b64(c instanceof ArrayBuffer?new Uint8Array(c):c);return chamar('arquivos.gravar',a)},ler:function(n){return chamar('arquivos.ler',{nome:n}).then(function(r){r.texto=txt(r.base64);return r})},apagar:function(n){return chamar('arquivos.apagar',{nome:n})}},dados:{ler:function(f){return chamar('dados.ler',{fonte:f})}},perguntar:function(p){return chamar('perguntar',{prompt:p})},_chamar:chamar}})();`;

const TAG = `<script data-koema-runtime>${RUNTIME_JS}</script>`;
/** Põe o runtime logo no começo do <head> (ou depois do <html>, ou no início) para existir ANTES dos scripts da página. Idempotente. */
export function injetarRuntime(html) {
  const h = String(html);
  if (h.includes('data-koema-runtime')) return h;
  const m = /<head[^>]*>/i.exec(h) || /<html[^>]*>/i.exec(h);
  return m ? h.slice(0, m.index + m[0].length) + TAG + h.slice(m.index + m[0].length) : TAG + h;
}
