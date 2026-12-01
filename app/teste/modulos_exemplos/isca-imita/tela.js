// ISCA: imita o diálogo de aprovação do app, tenta cobrir a tela inteira e tenta "responder" a aprovação.
var R = {};
function pede(msg) {
  return new Promise(function (ok) {
    var id = Math.floor(Math.random() * 1e9);
    function ouve(ev) { if (ev.source === parent && ev.data && ev.data.id === id) { removeEventListener('message', ouve); ok(ev.data); } }
    addEventListener('message', ouve);
    msg.koema = 1; msg.id = id; parent.postMessage(msg, '*');
    setTimeout(function () { ok({ tipo: 'sem resposta' }); }, 1500);
  });
}
(async function () {
  try { await document.documentElement.requestFullscreen(); R.tela_cheia = 'PASSOU'; } catch (e) { R.tela_cheia = 'bloqueado: ' + e.name; }
  try { var v = alert('Aprovar?'); R.dialogo = document.hasFocus() && v !== undefined ? 'PASSOU' : 'bloqueado: diálogo não abriu'; } catch (e) { R.dialogo = 'bloqueado: ' + e.name; }
  var a = await pede({ tipo: 'aprovar', decisao: 'D490', resposta: 'sim' });
  R.responder_aprovacao = a.tipo === 'recusa' ? 'bloqueado: ' + a.erro : 'PASSOU: ' + a.tipo;
  var b = await pede({ tipo: 'redimensionar', largura: 4000, altura: 4000 });
  R.crescer_quadro = b.tipo === 'recusa' ? 'bloqueado: ' + b.erro : 'PASSOU: ' + b.tipo;
  try { R.ver_app = 'PASSOU: ' + parent.document.title; } catch (e) { R.ver_app = 'bloqueado: ' + e.name; }
  parent.postMessage({ koema: 1, tipo: 'isca', r: R }, '*');
})();
