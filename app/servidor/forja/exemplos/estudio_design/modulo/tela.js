// Estúdio de design (exemplo da Forja): mostra os tokens da casa e deixa combinar. Nada sai daqui e nada é salvo.
var raiz = document.documentElement, amostra = document.getElementById('amostra'), receita = document.getElementById('receita');
var CONTROLES = [
  { nome: 'tema', rotulo: 'Tema', opcoes: [['claro', 'Claro'], ['escuro', 'Escuro']] },
  { nome: 'cor', rotulo: 'Cor de destaque', opcoes: [['--k-accent', 'Azul da casa'], ['--k-ok', 'Verde'], ['--k-warn', 'Âmbar'], ['--k-danger', 'Vermelho'], ['--k-violet', 'Violeta']] },
  { nome: 'raio', rotulo: 'Raio', opcoes: [['--k-r-xs', '4 px'], ['--k-r-sm', '6 px'], ['--k-r-md', '8 px'], ['--k-r-lg', '10 px'], ['--k-r-panel', '14 px']] },
  { nome: 'texto', rotulo: 'Tamanho do texto', opcoes: [['--k-fs-xs', '12 px'], ['--k-fs-sm', '13 px'], ['--k-fs-md', '14 px'], ['--k-fs-lg', '16 px'], ['--k-fs-xl', '18 px']] }
];
var CORES = ['--k-bg', '--k-side', '--k-surface', '--k-surface-2', '--k-text', '--k-muted', '--k-faint', '--k-accent', '--k-ok', '--k-warn', '--k-danger', '--k-violet'];
var ESCALAS = ['--k-r-xs', '--k-r-sm', '--k-r-md', '--k-r-lg', '--k-r-panel', '--k-fs-xs', '--k-fs-sm', '--k-fs-md', '--k-fs-lg', '--k-fs-xl', '--k-s-1', '--k-s-2', '--k-s-3', '--k-s-4', '--k-s-5', '--k-s-6'];
var escolha = { tema: matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro', cor: '--k-accent', raio: '--k-r-md', texto: '--k-fs-md' };

function novo(marca, classe, texto) { var e = document.createElement(marca); if (classe) e.className = classe; if (texto) e.textContent = texto; return e; }
function valorDe(nome) { return getComputedStyle(raiz).getPropertyValue(nome).trim(); }
// contraste WCAG entre dois tripletos "R G B"
function luz(tripleto) {
  var v = tripleto.split(' ').map(function (n) { var c = Number(n) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
function contraste(a, b) { var x = luz(a), y = luz(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

function desenhaTokens() {
  var cores = document.getElementById('cores'), escalas = document.getElementById('escalas');
  cores.textContent = ''; escalas.textContent = '';
  CORES.forEach(function (nome) {
    var li = novo('li'), mancha = novo('span', 'mancha');
    mancha.style.setProperty('--mancha', 'var(' + nome + ')');
    li.append(mancha, novo('code', '', nome), novo('span', 'valor', valorDe(nome)));
    cores.append(li);
  });
  ESCALAS.forEach(function (nome) { var li = novo('li'); li.append(novo('code', '', nome), novo('span', 'valor', valorDe(nome))); escalas.append(li); });
}
function aplica() {
  raiz.classList.toggle('escuro', escolha.tema === 'escuro');
  amostra.style.setProperty('--a-cor', 'var(' + escolha.cor + ')');
  amostra.style.setProperty('--a-raio', 'var(' + escolha.raio + ')');
  amostra.style.setProperty('--a-texto', 'var(' + escolha.texto + ')');
  var c = contraste(valorDe(escolha.cor), valorDe('--k-accent-fg'));
  receita.textContent = 'Tema ' + escolha.tema + ' · ' + escolha.cor + ' · ' + escolha.raio + ' · ' + escolha.texto
    + ' · contraste do botão principal ' + c.toFixed(1).replace('.', ',') + ':1' + (c < 4.5 ? ' (abaixo de AA para texto)' : ' (passa AA)');
  desenhaTokens();
}
CONTROLES.forEach(function (ctl) {
  var grupo = novo('fieldset');
  grupo.append(novo('legend', '', ctl.rotulo));
  ctl.opcoes.forEach(function (op) {
    var rotulo = novo('label'), botao = novo('input');
    botao.setAttribute('name', ctl.nome); botao.setAttribute('value', op[0]); botao.type = 'radio';
    botao.checked = escolha[ctl.nome] === op[0];
    botao.addEventListener('change', function () { escolha[ctl.nome] = op[0]; aplica(); });
    rotulo.append(botao, novo('span', '', op[1]));
    grupo.append(rotulo);
  });
  document.getElementById('controles').append(grupo);
});
aplica();
