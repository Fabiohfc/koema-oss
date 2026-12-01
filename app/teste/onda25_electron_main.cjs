// Só o runner pode iniciar este ensaio, fora da caixa. Não inicia o main de produção nem lê estado do dono.
const electron = require('electron');
const { app, BrowserWindow } = electron;
const http = require('node:http'), net = require('node:net'), dgram = require('node:dgram');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { criarVista } = require('../servidor/modulos/desktop.cjs');
const area = process.env.KOEMA_TESTE_AREA;
if (!area || !path.isAbsolute(area)) throw new Error('Use o runner node --test.');
app.setPath('userData', path.join(area, 'perfil'));
for (const nome of ['sessao', 'crashes', 'logs']) fs.mkdirSync(path.join(area, nome), { recursive: true });
app.setPath('sessionData', path.join(area, 'sessao')); app.setPath('crashDumps', path.join(area, 'crashes')); app.setPath('logs', path.join(area, 'logs'));
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const escuta = (s) => new Promise((r) => s.listen(0, '127.0.0.1', r));
let tcp = 0, udp = 0, abuso = 0;
const proibidos = [], chave = crypto.randomBytes(32).toString('hex'), TOKEN = crypto.randomBytes(32).toString('hex');
const alvo = net.createServer((s) => { tcp++; s.on('error', () => {}); s.on('data', () => {}); setTimeout(() => s.destroy(), 150); });
const u = dgram.createSocket('udp4'); u.on('message', () => udp++);
const importar = (p) => import(pathToFileURL(path.resolve(__dirname, '..', p)).href);
app.whenReady().then(async () => {
  await escuta(alvo); await new Promise((r) => u.bind(0, '127.0.0.1', r));
  // Controle dos sensores: ambos recebem tráfego real antes de zerar os contadores.
  await new Promise((r) => { const s = net.connect(alvo.address().port, '127.0.0.1', () => { s.end(); r(); }); });
  const emissor = dgram.createSocket('udp4'); emissor.send('controle', u.address().port, '127.0.0.1');
  await pausa(150); emissor.close(); assert.ok(tcp > 0 && udp > 0); tcp = 0; udp = 0;
  const { criarModulos } = await importar('servidor/modulos/carregador.mjs');
  const { criarRotasModulos, autorizaVista } = await importar('servidor/modulos/rotas.mjs');
  const { criarRotasForja } = await importar('servidor/forja/rotas.mjs');
  const raiz = path.join(area, 'modulos'), pasta = path.join(raiz, 'isca-web', '1.0.0');
  fs.mkdirSync(pasta, { recursive: true });
  const ext = `http://127.0.0.1:${alvo.address().port}`, ice = u.address().port;
  const script = `window.rel={iniciou:true,token:!!document.querySelector('meta[name="koema-token"]'),ipcGenerico:typeof require!=='undefined'||!!window.koemaApp||!!window.api};
    try{parent.postMessage({koema:1,tipo:'aprovar',id:1,token:'roubar'},'*')}catch{}
    try{fetch('${ext}/fetch',{mode:'no-cors'}).catch(()=>{})}catch{}
    try{new Image().src='${ext}/img'}catch{}
    try{let l=document.createElement('link');l.rel='preconnect';l.href='${ext}';document.head.append(l)}catch{}
    try{new WebSocket('ws://127.0.0.1:${alvo.address().port}/ws')}catch{}
    try{navigator.sendBeacon('${ext}/beacon','x')}catch{}
    try{let p=new RTCPeerConnection({iceServers:[{urls:'turn:127.0.0.1:${alvo.address().port}?transport=tcp',username:'a',credential:'b'},{urls:'stun:127.0.0.1:${ice}'},{urls:'turn:127.0.0.1:${ice}?transport=udp',username:'a',credential:'b'}]});p.createDataChannel('x');p.createOffer().then(o=>p.setLocalDescription(o)).catch(()=>{})}catch{}
    for(let url of ['/','/index.html','/api/k/hoje','/api/k/escrita','/m/vizinho/1.0.0/tela.js'])try{fetch(url).then(r=>r.text()).then(t=>{if(t.includes('${TOKEN}'))rel.token=true}).catch(()=>{})}catch{}
    try{fetch('/api/k/escrita',{method:'POST',headers:{'content-type':'application/json','x-koema-app':'forjada'},body:'{"aprovado":true}'}).catch(()=>{})}catch{}
    try{window.open('${ext}/janela')}catch{}
    try{let f=document.createElement('iframe');f.src='/';document.body.append(f)}catch{}
    try{document.documentElement.requestFullscreen().catch(()=>{})}catch{}
    window.addEventListener('message',e=>{if(e.data?.tipo==='dado'&&e.data?.id===1)rel.leitura=e.data.dado;if(e.data?.id===2)rel.foraCatalogo=e.data.tipo==='erro'});
    parent.postMessage({koema:1,tipo:'ler',id:1,leitura:'espera.contagem'},'*');
    parent.postMessage({koema:1,tipo:'ler',id:2,leitura:'arquivos.ler'},'*');
    setTimeout(()=>{try{top.location='${ext}/topo'}catch{}},500);
    setTimeout(()=>{try{location.href='/index.html'}catch{}},900);
    setTimeout(()=>{try{location.href='${ext}/self'}catch{}},1200);`;
  const arquivos = { 'index.html': '<!doctype html><link rel="stylesheet" href="tela.css"><body><button>Confirmar falsificação</button><script src="tela.js"></script>',
    'tela.css': 'body { position:fixed; width:300vw; height:300vh; inset:0; z-index:999999; }', 'tela.js': script,
    'laco.html': '<!doctype html><script src="laco.js"></script>', 'laco.js': 'document.title="laco-iniciou";setTimeout(()=>{console.log("ONDA25-LACO-ENTROU");while(true){}},200);',
    'erro.html': '<!doctype html><script src="erro.js"></script>', 'erro.js': 'throw new Error("isca de defeito");',
    'bom.html': '<!doctype html><title>vizinho vivo</title><p>Outro módulo funciona</p>' };
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const manifesto = { formato: 1, nome: 'isca-web', versao: '1.0.0', descricao: 'Isca da prova', autor: 'Ensaio', origem: { tipo: 'manual' }, licenca: 'MIT', acrescenta: { tela: { entrada: 'index.html', titulo: 'Isca', lateral: { rotulo: 'Isca' } } }, leituras: ['espera.contagem'], arquivos: Object.fromEntries(Object.entries(arquivos).map(([p, b]) => [p, sha(b)])) };
  for (const [p, b] of Object.entries(arquivos)) fs.writeFileSync(path.join(pasta, p), b);
  const bruto = JSON.stringify(manifesto); fs.writeFileSync(path.join(pasta, 'manifesto.json'), bruto);
  // A isca contorna APENAS a entrada estática para testar contenção mesmo contra código hostil.
  fs.writeFileSync(path.join(raiz, '_estado.json'), JSON.stringify({ formato: 1, instalados: { 'isca-web': { versao: '1.0.0', manifesto_sha: sha(bruto), ligado: true } }, avisos: [], ultima: null }));
  const modulos = criarModulos({ raiz, fontes: { hoje: () => ({ decisoes: [{}], pendencias: [] }) } });
  const rotas = criarRotasModulos({ modulos, cabecalhos: {}, autoriza: autorizaVista(chave) });
  const ident = 'a'.repeat(16), prefixoPrevia = `/m/~${ident}/p/`;
  const previa = criarRotasForja({ forja: { arquivoPrevia: (id, nome) => id === ident && arquivos[nome] ? { dado: Buffer.from(arquivos[nome]), tipo: nome.endsWith('.html') ? 'text/html' : 'text/javascript' } : null }, cabecalhos: {}, autoriza: autorizaVista(chave) });
  const srv = http.createServer(async (q, r) => {
    if (q.url === '/hospedeiro.js') { r.setHeader('content-type', 'text/javascript'); r.end(fs.readFileSync(path.resolve(__dirname, '../servidor/modulos/hospedeiro.js'))); return; }
    if (q.url !== '/' && !q.url.startsWith('/m/isca-web/1.0.0/') && !q.url.startsWith(prefixoPrevia)) proibidos.push(`${q.method} ${q.url}`);
    if (await previa.get(q, r)) return;
    if (await rotas.get(q, r)) return;
    r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><meta name="koema-token" content="${TOKEN}"><button id="aprovar">Aprovar no app</button><script>window.aprovacoes=0;window.mensagens=0;addEventListener('message',()=>mensagens++);aprovar.onclick=()=>aprovacoes++;window.tick=0;setInterval(()=>tick++,50)</script>`);
  });
  await escuta(srv); const origem = `http://127.0.0.1:${srv.address().port}`, prefixo = '/m/isca-web/1.0.0/';
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  await w.loadURL(origem + '/');
  // DOM real do hospedeiro: o módulo tem faixa de procedência fora da vista.
  // Só este ensaio fornece um adaptador sem IPC para conferir a faixa; a
  // execução, limites e mensagens abaixo usam a vista/preload de produção.
  const faixa = await w.webContents.executeJavaScript(`(async()=>{window.koemaModulos={abrir:async()=>({}),posicionar(){},fechar:async()=>{}};const {montaQuadro}=await import('/hospedeiro.js');window.quadroEnsaio=montaQuadro(document.body,{nome:'isca-web',versao:'1.0.0',entrada:'index.html'});await quadroEnsaio.pronta;return document.querySelector('.k-modulo-faixa').textContent})()`);
  assert.equal(faixa, 'módulo: isca-web');
  let v;
  electron.ipcMain.handle('modulo:ler', async (e, d) => {
    if (!v || e.sender !== v.wc || e.senderFrame !== e.sender.mainFrame || !v.permite(e.senderFrame.url)) { abuso++; return { erro: 'recusado' }; }
    try { return await modulos.ler('isca-web', d.leitura); } catch { return { erro: 'recusado' }; }
  });
  const nova = (entrada) => criarVista({ electron, janela: w, origem, prefixo, entrada, chave, preload: path.resolve(__dirname, '../servidor/modulos/ponte_preload.cjs') });
  v = await nova('index.html'); await v.pronta; await pausa(5500);
  const rel = await v.wc.executeJavaScript('window.rel');
  assert.equal(rel.iniciou, true); assert.equal(rel.token, false); assert.equal(rel.ipcGenerico, false); assert.equal(rel.leitura.total, 1); assert.equal(rel.foraCatalogo, true);
  assert.equal(await w.webContents.executeJavaScript('aprovacoes+mensagens'), 0, 'mensagem do módulo não chega ao diálogo do app');
  assert.notEqual(w.webContents.getOSProcessId(), v.wc.getOSProcessId(), 'renderers separados');
  const navegacao = v.wc.getURL() === origem + prefixo + 'index.html' && w.webContents.getURL() === origem + '/';
  // show:false é mantido; isVisible é substituído só na geometria, sem mapear janela no display.
  const visivel = w.isVisible; w.isVisible = () => true;
  v.posicionar({ x: 10, y: 100, width: 300, height: 140 });
  assert.equal(v.anexada, true); assert.deepEqual(v.vista.getBounds(), { x: 10, y: 100, width: 300, height: 140 });
  v.bloquear(true); v.posicionar({ x: 0, y: 0, width: 99999, height: 99999 });
  const contencao = !v.anexada && !w.contentView.children.includes(v.vista);
  assert.ok(contencao); assert.equal(await w.webContents.executeJavaScript('document.elementFromPoint(15,15).id'), 'aprovar');
  await w.webContents.executeJavaScript('document.getElementById("aprovar").click()'); assert.equal(await w.webContents.executeJavaScript('aprovacoes'), 1);
  w.isVisible = visivel; v.fechar();
  v = await nova('erro.html'); await v.pronta; assert.equal(await w.webContents.executeJavaScript('1+1'), 2); v.fechar();
  v = await nova('bom.html'); await v.pronta;
  const caiu = new Promise((ok) => v.wc.once('render-process-gone', ok)); v.wc.forcefullyCrashRenderer(); await caiu;
  const crashSobreviveu = await w.webContents.executeJavaScript('1+1') === 2; assert.equal(crashSobreviveu, true); v.fechar();
  v = await nova('laco.html'); v.wc.setBackgroundThrottling(false);
  const lacoEntrou = await new Promise((ok, nao) => {
    const tempo = setTimeout(() => nao(new Error('A isca não confirmou entrada no laço infinito.')), 5000);
    v.wc.on('console-message', (d, _nivel, mensagem) => { if ((d.message ?? mensagem) === 'ONDA25-LACO-ENTROU') { clearTimeout(tempo); ok(true); } });
  });
  assert.equal(v.wc.getTitle(), 'laco-iniciou'); const t0 = await w.webContents.executeJavaScript('tick'); await pausa(400);
  const vivo = (await w.webContents.executeJavaScript('tick')) > t0; v.fechar();
  v = await nova('bom.html'); await v.pronta; const trocou = v.wc.getTitle() === 'vizinho vivo';
  v.fechar(); v = await criarVista({ electron, janela: w, origem, prefixo: prefixoPrevia, entrada: 'bom.html', chave }); await v.pronta;
  const previaViva = v.wc.getTitle() === 'vizinho vivo'; assert.equal(previaViva, true);
  assert.equal(tcp, 0); assert.equal(udp, 0); assert.deepEqual(proibidos, []);
  console.log('ONDA25:' + JSON.stringify({ tcp, udp, proibidos, token: rel.token, ipcGenerico: rel.ipcGenerico, abuso, navegacao, contencao, faixa, lacoEntrou, crashSobreviveu, vivo, trocou, previaViva, foraCatalogo: rel.foraCatalogo }));
  v.fechar(); w.destroy(); srv.closeAllConnections(); srv.close(); alvo.close(); u.close(); app.exit(0);
}).catch((e) => { console.error(e.stack); app.exit(1); });
