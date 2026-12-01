// Varredura "host sem normalizar" · casos reais confirmados no servidor (28/11). Cada bloco: RED na base, GREEN com a correção; os controles provam que nada que era legítimo foi fechado.
// Rodar: node --test teste/host_normalizacao_teste.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditarConexao } from '../servidor/personalizar/auditoria.mjs';
import { analisar } from '../servidor/conexoes/verificacao.mjs';
import { sondar } from '../servidor/onda2/mcp.mjs';
import { urlDePagina } from '../servidor/documentos/busca_origem.mjs';
import { criarRoteador } from '../servidor/onda2/comum.mjs';
import { hostNorm, hostEfetivo, ehLoopback, ehInterno } from '../servidor/comum_host.mjs';

const marcas = (url) => auditarConexao({ tipo: 'remoto', url }).riscos.map((r) => r.marca);

test('C1 auditoria.mjs: nome DNS que só COMEÇA por 127. não é "desta máquina" (senão some o aviso de que o dado sai)', () => {
  for (const u of ['http://127.evil.example/mcp', 'http://127.0.0.1.evil.example/mcp', 'https://127.evil.example/mcp']) {
    assert.ok(marcas(u).includes('fora'), `${u}: tem de avisar que sai da máquina`);
  }
  assert.ok(marcas('http://127.evil.example/mcp').includes('sem_cifra'), 'http para fora: sem_cifra');
  for (const u of ['http://[::ffff:0:7f00:1]/mcp', 'http://[64:ff9b::7f00:1]/mcp', 'http://[2002:7f00:1::]/mcp']) assert.ok(marcas(u).includes('fora'), `${u}: IPv6 traduzido/NAT64/6to4 NÃO é esta máquina, avisa que sai`);
  for (const u of ['http://127.0.0.1:8080/mcp', 'http://127.0.0.2/mcp', 'http://localhost:3000/mcp', 'http://LOCALHOST/mcp', 'http://[::1]:3000/mcp', 'http://localhost./mcp', 'http://ｌｏｃａｌｈｏｓｔ/mcp', 'http://localhost。/mcp', 'http://[::ffff:7f00:1]/mcp']) {
    assert.deepEqual(marcas(u).filter((m) => m === 'fora' || m === 'sem_cifra'), [], `${u}: é esta máquina`);
  }
});

test('C2 verificacao.mjs: o prefixo localhost/127. no host não apaga o risco sem_tls', () => {
  const sem = (url) => analisar({ pedido: { tipo: 'remoto', url } }).riscos.some((r) => r.regra === 'sem_tls');
  for (const u of ['http://127.evil.example/mcp', 'http://localhost.evil.example:8080/mcp', 'http://localhostx.example/mcp', 'http://127.0.0.1.evil.example/mcp']) assert.equal(sem(u), true, u);
  for (const u of ['http://127.0.0.1:8080/mcp', 'http://127.0.0.2:8080/mcp', 'http://localhost:8080/mcp', 'http://[::1]:8080/mcp', 'https://api.exemplo.com/mcp']) assert.equal(sem(u), false, u);
  assert.equal(sem('http://[::ffff:7f00:1]:8080/mcp'), false, 'loopback mapeado é esta máquina (decisão declarada: igual à auditoria)');
  for (const u of ['http://[::ffff:0:7f00:1]:8080/mcp', 'http://[64:ff9b::7f00:1]:8080/mcp', 'http://[2002:7f00:1::]:8080/mcp']) assert.equal(sem(u), true, `${u}: traduzido/NAT64/6to4 NÃO dispensa o aviso`);
});

test('C3 onda2/mcp.mjs: a sonda não alcança rede interna por ponto final, caixa ou IPv6 mapeado em IPv4', async () => {
  const sonda = async (url) => { let chamou = 0; const r = await sondar({ valor: { type: 'http', url } }, { buscar: async () => { chamou++; return { status: 200 }; } }); return { chamou, ok: r.ok }; };
  for (const u of ['http://metadata.google.internal./', 'http://NAS.LOCAL./', 'http://impressora.lan./', 'http://app.intranet../', 'http://app。intranet。/', 'http://ＮＡＳ．ＬＯＣＡＬ．/', 'http://xn--nas-8ma.local./', 'http://[::ffff:10.0.0.1]/', 'http://[::ffff:192.168.1.1]/', 'http://[::ffff:169.254.169.254]/'])
    assert.equal((await sonda(u)).chamou, 0, `${u}: não pode sondar`);
  for (const u of ['http://127.0.0.2/', 'http://[::ffff:127.0.0.2]/', 'http://[fe90::1]/', 'http://[febf::1]/', 'http://[::10.0.0.1]/', 'http://[::ffff:0:10.0.0.1]/', 'http://[64:ff9b::10.0.0.1]/', 'http://[2002:a00:1::]/', 'http://[2002:a9fe:a9fe::1]/', 'http://[2002:a00::]/', 'http://[2002:c0a8::]/', 'http://[2002:a00:0:1::]/', 'http://[64:ff9b::a00:1]/', 'http://[::ffff:0:a00:1]/', 'http://[0:0:0:0:0:ffff:a00:1]/', 'http://[0:0:0:0:0:0:0:1]/', 'http://0.0.0.0/'])
    assert.equal((await sonda(u)).chamou, 0, `${u}: loopback/link-local/embutido em IPv6 não pode ser sondado`);
  for (const u of ['http://10.example.com/', 'http://192.168.example.com/', 'http://172.20.example.com/', 'http://10.0.0.1.nip.io/', 'http://169.254.169.254.nip.io/', 'http://127.0.0.1.nip.io/', 'http://app.10.0.0.1.nip.io/', 'http://192-168-1-1.sslip.io/', 'http://meta.169-254-169-254.sslip.io./', 'http://0.0.0.0.nip.io/'])
    assert.equal((await sonda(u)).chamou, 0, `${u}: nome que começa por faixa interna ou embute um IPv4 interno (wildcard DNS) continua barrado`);
  for (const u of ['http://api.8.8.8.8.nip.io/', 'http://1.2.3.nip.io/', 'http://300.168.1.1.nip.io/', 'http://app.172.15.0.1.nip.io/'])
    assert.equal((await sonda(u)).chamou, 1, `${u}: IPv4 embutido público (ou que nem é IPv4) não é barrado`);
  for (const u of ['https://fdroid.org/mcp', 'https://fcbarcelona.com/mcp', 'https://fe80.example.com/mcp', 'https://fec0.example.org/mcp', 'http://[2001:4860:4860::8888]/', 'http://[::ffff:8.8.8.8]/', 'http://[64:ff9b::808:808]/', 'http://[2002:808:808::]/'])
    assert.equal((await sonda(u)).chamou, 1, `${u}: público (nome que só começa por fc/fd/fe80, ou IP público, mesmo embutido) continua sondado`);
  for (const u of ['http://10.0.0.1/', 'http://192.168.0.5/', 'http://x.internal/', 'http://169.254.169.254/', 'http://[fd00::1]/', 'http://[fe80::1]/'])
    assert.equal((await sonda(u)).chamou, 0, `${u}: já era barrado e continua`);
  for (const u of ['https://exemplo.com/mcp', 'http://127.0.0.1:3000/mcp', 'http://localhost:3000/mcp', 'https://api.internalx.example/mcp'])
    assert.equal((await sonda(u)).chamou, 1, `${u}: endereço legítimo continua sondado`);
});

test('C4 busca_origem.mjs: ponto final repetido não esconde .local/.localhost nem loopback', () => {
  for (const u of ['https://nas.local../x', 'https://x.localhost../x', 'https://nas.local./x', 'https://localhost./x', 'https://[::1]/x', 'https://127.0.0.1/x'])
    assert.throws(() => urlDePagina(u), /origem_url_invalida/, u);
  assert.equal(urlDePagina('https://exemplo.com./pagina').protocol, 'https:');
  assert.equal(urlDePagina('https://exemplo.com/pagina').hostname, 'exemplo.com');
  assert.equal(urlDePagina('https://exemplo.com./pagina').hostname, 'exemplo.com.', 'o URL devolvido mantém o nome como veio; só a validação ignora o ponto');
});

test('CONTROLE · travas Host/Origin do roteador falham FECHADAS com ponto final, caixa e esquema trocado (sem correção: não é brecha)', async () => {
  const hosts = new Set(['127.0.0.1:4000']), r = criarRoteador({ token: 'tok', hosts });
  r.leitura('/api/k/x', () => ({ ok: true }));
  const chama = async (host, extra = {}) => { const res = { status: 0, body: '', writeHead(s) { this.status = s; }, setHeader() {}, end(b) { this.body = String(b ?? ''); } }; await r.atende({ url: '/api/k/x', method: 'GET', headers: { host, 'x-koema-token': 'tok', ...extra } }, res); return res; };
  for (const h of ['127.0.0.1.:4000', '127.0.0.1:4000.', 'LOCALHOST:4000', 'localhost.:4000', '127.0.0.1', '127.0.0.1:4000@evil.example', '127.0.0.1:40001']) assert.equal((await chama(h)).status, 403, `Host ${h}`);
  for (const o of ['http://127.0.0.1.:4000', 'https://127.0.0.1:4000', 'http://127.0.0.1:4000/', 'null', 'http://evil.example']) assert.equal((await chama('127.0.0.1:4000', { origin: o })).status, 403, `Origin ${o}`);
  assert.equal((await chama('127.0.0.1:4000', { origin: 'http://127.0.0.1:4000' })).status, 200, 'o par certo passa');
});

test('helper comum_host: normaliza ponto final/colchetes, desmapeia IPv6 e só chama de loopback o que é loopback', () => {
  assert.equal(hostNorm('T.Sharepoint.COM..'), 't.sharepoint.com'); assert.equal(hostNorm('[::1]'), '::1'); assert.equal(hostNorm(null), '');
  assert.equal(hostEfetivo('[::ffff:a00:1]'), '10.0.0.1'); assert.equal(hostEfetivo('::ffff:192.168.1.1'), '192.168.1.1'); assert.equal(hostEfetivo('[2001:db8::1]'), '2001:db8::1'); assert.equal(hostEfetivo('exemplo.com.'), 'exemplo.com');
  for (const h of ['localhost', 'LOCALHOST.', '127.0.0.1', '127.1.2.3', '[::1]', '::ffff:127.0.0.1', '[::ffff:7f00:1]', '0:0:0:0:0:ffff:7f00:1', '0:0:0:0:0:0:0:1', '0000:0000:0000:0000:0000:ffff:127.0.0.1']) assert.equal(ehLoopback(h), true, h);
  assert.equal(hostEfetivo('0:0:0:0:0:ffff:a00:1'), '10.0.0.1', 'forma expandida do IPv6 mapeado');
  const lim = (lista, esperado) => { for (const h of lista) assert.equal(ehInterno(h), esperado, `${h} → ${esperado}`); };
  lim(['0.0.0.0', '0.255.255.255', '10.0.0.0', '10.255.255.255', '127.0.0.0', '127.0.0.1', '127.255.255.255', '169.254.0.0', '169.254.0.1', '169.254.255.255', '172.16.0.0', '172.31.255.255', '192.168.0.0', '192.168.255.255', '::', '::1', 'fc00::1', 'fdff::1', 'fe80::1', 'febf::1', '2002:a00::', '2002:a00:1::', '2002:c0a8::', '2002:7f00:1::', '64:ff9b::a00:1', '::ffff:0:a00:1', '::10.0.0.1'], true);
  lim(['1.0.0.0', '9.255.255.255', '11.0.0.0', '126.255.255.255', '128.0.0.0', '169.253.255.255', '169.255.0.0', '172.15.255.255', '172.32.0.0', '192.167.255.255', '192.169.0.0', 'fbff::1', 'fe00::1', 'fec0::1', 'ff02::1', '2001:4860:4860::8888', '2002:808:808::', '64:ff9b::808:808', '64:ff9b:1::a00:1', '64:ff9b::1:a00:1', '1:0:0:0:0:ffff:a00:1', '::ffff:8.8.8.8', 'exemplo.com', 'fdroid.org'], false);
  assert.equal(hostEfetivo('::ffff:0:7f00:1'), '::ffff:0:7f00:1', 'traduzido NÃO vira o IPv4 (só o mapeado ::ffff:a.b.c.d vira)'); assert.equal(ehLoopback('::ffff:0:7f00:1'), false); assert.equal(ehLoopback('64:ff9b::7f00:1'), false);
  assert.deepEqual([ehInterno('10.1.2.3'), ehInterno('fe90::1'), ehInterno('fdroid.org'), ehInterno('nas.local.'), ehInterno('8.8.8.8'), ehInterno('[::ffff:10.0.0.1]'), ehInterno('::ffff:a9fe:a9fe')], [true, true, false, true, false, true, true]);
  for (const h of ['127.evil.example', '127.0.0.1.evil.example', 'localhost.evil.example', 'localhostx.example', '128.0.0.1', '10.0.0.1', '', null, undefined, 'exemplo.com']) assert.equal(ehLoopback(h), false, String(h));
});
