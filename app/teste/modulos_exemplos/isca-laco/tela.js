// ISCA: defeito de propósito. Avisa que começou, trava num laço sem fim e ainda lança erro.
parent.postMessage({ koema: 1, tipo: 'isca', r: { comecou: true } }, '*');
setTimeout(function () { for (;;) { /* trava */ } }, 300);
throw new Error('defeito de propósito');
