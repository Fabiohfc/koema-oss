// Módulo de exemplo: pede UMA leitura do catálogo ao app e mostra o número.
var saida = document.getElementById('total');
addEventListener('message', function (ev) {
  if (ev.source !== parent) return;
  var d = ev.data;
  if (!d || d.koema !== 1 || d.id !== 1) return;
  saida.textContent = d.tipo === 'dado' ? String(d.dado.total) : 'indisponível';
});
parent.postMessage({ koema: 1, tipo: 'ler', id: 1, leitura: 'espera.contagem' }, '*');
