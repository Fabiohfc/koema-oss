// Onda30e · prova de unidade dos consertos da auditoria onda29d ("app reprovado no uso real"): Saúde mede de verdade quem responde,
// "Falta isto" só fala em falta quando ninguém responde, o contrato da voz (JSON → áudio) está certo na fonte, o Cofre nomeia o
// serviço do arquivo solto em vez do caminho em claro, uma chave cadastrada é de fato usada por uma fonte, e "Trazer para a Koema"
// usa o MESMO portão de verificação (cartão de veredito) e nunca copia o VALOR de uma chave.
// Rodar: node --test teste/onda30e_telas_verdade_teste.mjs
import { confirmaPelaTela } from './_confirmacao.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarSaude } from '../servidor/saude/saude.mjs';
import { relatorioSoltos, cofreDeMemoria } from '../servidor/cofre/cofre.mjs';
import { carregarNaPartida } from '../servidor/onda2/modelo.mjs';
import { criarFontes } from '../servidor/fontes/fontes.mjs';
import { criarCargaMcp } from '../servidor/personalizar/mcp_massa.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'onda30e-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
let n = 0;
const pasta = () => { const p = path.join(TMP, `c${++n}`); fs.mkdirSync(p, { recursive: true }); return p; };
const SRC = (rel) => fs.readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');

// ── 1 · Saúde › "Motor de IA" mede de verdade (achado onda29d: "certo" sempre fora da primeira conversa) ──────────────────────────
test('saúde › motor de IA: ninguém responde vira falha, com instrução', async () => {
  const d = pasta();
  const s = criarSaude({ dados: d, porta: 3031, arquivoPorta: path.join(d, 'porta.json'), quemResponde: async () => ({ modeloLocal: false, modeloNome: null, assinatura: null, fonte: null }) });
  const v = await s.verificar({ completo: false });
  const motor = v.itens.find((i) => i.id === 'motor');
  assert.equal(motor.estado, 'falha');
  assert.match(motor.frase, /Ninguém responde agora/);
  assert.ok(motor.instrucao, 'devia dizer o que fazer');
});
test('saúde › motor de IA: modelo local carregado vira certo, com o nome', async () => {
  const d = pasta();
  const s = criarSaude({ dados: d, porta: 3031, arquivoPorta: path.join(d, 'porta.json'), quemResponde: async () => ({ modeloLocal: true, modeloNome: 'llama-x', assinatura: null, fonte: null }) });
  const motor = (await s.verificar({ completo: false })).itens.find((i) => i.id === 'motor');
  assert.equal(motor.estado, 'ok'); assert.match(motor.frase, /modelo local carregado \(llama-x\)/);
});
test('saúde › motor de IA: sem modelo local mas com assinatura conectada vira certo, dizendo qual', async () => {
  const d = pasta();
  const s = criarSaude({ dados: d, porta: 3031, arquivoPorta: path.join(d, 'porta.json'), quemResponde: async () => ({ modeloLocal: false, modeloNome: null, assinatura: 'Claude Code', fonte: null }) });
  const motor = (await s.verificar({ completo: false })).itens.find((i) => i.id === 'motor');
  assert.equal(motor.estado, 'ok'); assert.match(motor.frase, /responde pela assinatura conectada \(Claude Code\)/);
});
test('saúde › motor de IA: sem modelo local e sem assinatura, mas com fonte ligada, vira certo, dizendo qual', async () => {
  const d = pasta();
  const s = criarSaude({ dados: d, porta: 3031, arquivoPorta: path.join(d, 'porta.json'), quemResponde: async () => ({ modeloLocal: false, modeloNome: null, assinatura: null, fonte: 'OpenRouter' }) });
  const motor = (await s.verificar({ completo: false })).itens.find((i) => i.id === 'motor');
  assert.equal(motor.estado, 'ok'); assert.match(motor.frase, /responde pela fonte "OpenRouter"/);
});
test('saúde › motor de IA: sem `quemResponde` nenhum, diz que não sabe medir (nunca finge "certo")', async () => {
  const d = pasta();
  const s = criarSaude({ dados: d, porta: 3031, arquivoPorta: path.join(d, 'porta.json') });
  const motor = (await s.verificar({ completo: false })).itens.find((i) => i.id === 'motor');
  assert.equal(motor.estado, 'atencao'); assert.doesNotMatch(motor.frase, /^certo$/);
});
test('saúde › a fonte usada pela ponte (koema-ui.mjs) chama motor(), ASSINATURAS.catalogo() e FONTES.listar() antes de decidir', () => {
  const src = SRC('servidor/koema-ui.mjs');
  assert.match(src, /quemRespondeNaSaude\s*=\s*async\s*\(\)\s*=>\s*\{/);
  assert.match(src, /ASSINATURAS\.catalogo\(\)\.then/);
  assert.match(src, /FONTES\.listar\(\)\.then/);
  assert.match(src, /quemResponde:\s*quemRespondeNaSaude/);
});

// ── 2 · "Falta isto" (Modelo.tsx) só fala em falta quando ninguém responde ─────────────────────────────────────────────────────────
test('tela › "Falta isto" não lista o motor como falta quando há assinatura ou fonte (só quando ninguém responde)', () => {
  const src = SRC('src/v2/Modelo.tsx');
  assert.doesNotMatch(src, /Motor local sem modelo carregado: a Koema não responde até um subir/, 'a frase antiga (mentira com assinatura do lado) não pode sobrar no código');
  assert.match(src, /!q\.modeloLocal && !q\.assinatura && !q\.fonte/, 'o item "motor" só entra em Falta quando os três faltam');
  assert.match(src, /Ninguém responde agora: sem modelo local carregado, sem assinatura conectada e sem fonte ligada/);
});
test('tela › Modelos e contas, barra de estado e rodapé da lateral dizem quem responde (não só "sem modelo")', () => {
  assert.match(SRC('src/v2/Modelo.tsx'), /Sem modelo local carregado: responde pela assinatura conectada/);
  assert.match(SRC('src/App.tsx'), /assinatura \$\{quem\.assinatura\}/);
  assert.match(SRC('src/components/layout/Sidebar.tsx'), /responde pela assinatura \$\{quemR\.assinatura\}/);
});
test('tela › a tela REAL de Modelos e contas é src/v2/Contas.tsx (embute Motor.tsx); lá também diz quem responde sem motor local', () => {
  const config = SRC('src/v2/Config.tsx'), contas = SRC('src/v2/Contas.tsx'), motor = SRC('src/v2/Motor.tsx');
  assert.match(config, /const Contas = lazy\(\(\) => import\('\.\/Contas'\)\)/, 'Config.tsx usa src/v2/Contas.tsx, não o Contas() de Modelo.tsx');
  assert.match(contas, /const Motor = lazy\(\(\) => import\('\.\/Motor'\)\)/);
  assert.match(motor, /useQuemResponde/);
  assert.match(motor, /A Koema responde pela sua assinatura conectada/);
  assert.doesNotMatch(motor, /titulo="Motor local fora do ar" sub="O programa que carrega os modelos neste computador não respondeu\."/, 'o aviso de motor fora do ar não pode mais ficar mudo sobre quem responde no lugar dele');
});

// ── 3 · Voz: contrato cliente×servidor (achado onda29d: "Failed to load because no supported source was found.") ──────────────────
test('voz › o servidor de "falar" devolve JSON com audio_base64 (nunca bytes crus)', async () => {
  const { criarVoz } = await import('../servidor/voz/voz.mjs');
  const d = pasta(), base = path.join(d, 'srv');
  fs.mkdirSync(base, { recursive: true });
  for (const f of ['python', 'voz.py']) fs.writeFileSync(path.join(base, f), '');
  const audio = Buffer.from('ogg-de-mentira');
  const voz = criarVoz({ tmp: path.join(base, 'tmp'), python: path.join(base, 'python'), modulo: path.join(base, 'voz.py'),
    executar: async (_c, args) => { if (args[2] === 'falar') fs.writeFileSync(args[3], audio); return { ok: true, codigo: 0, saida: JSON.stringify({ ok: true, segundos: 1 }), erro: '' }; } });
  const r = await voz.falar({ texto: 'oi' });
  assert.equal(r.mime, 'audio/ogg');
  assert.equal(Buffer.from(r.audio_base64, 'base64').toString(), audio.toString());
  assert.equal(typeof r.audio_base64, 'string');
});
test('tela › Voz.tsx decodifica audio_base64 em vez de ler o corpo da resposta como áudio direto (o bug era `r.blob()` sobre JSON)', () => {
  const src = SRC('src/v2/Voz.tsx');
  assert.match(src, /atob\(/, 'precisa decodificar o base64 do servidor');
  assert.doesNotMatch(src, /await r\.blob\(\)/, 'não pode mais tratar o corpo (JSON) da resposta como blob de áudio direto (o bug original)');
  assert.match(src, /O navegador não conseguiu tocar o áudio/, 'erro do navegador sempre em português, nunca a mensagem nativa crua');
});
test('tela › Voz.tsx exporta um "Ouvir" pronto para a Conversa ligar (a própria tela promete o botão nas respostas)', () => {
  const src = SRC('src/v2/Voz.tsx');
  assert.match(src, /export function BotaoOuvir/);
  assert.doesNotMatch(SRC('src/v2/Voz.tsx'), /Botão "Ouvir" sob qualquer resposta da Koema · lê o texto em voz alta\./, 'não pode mais prometer o botão como se já existisse na Conversa');
});

// ── 4 · Cofre: nome do serviço (nunca o caminho em claro) + contagem sem contradição ────────────────────────────────────────────────
test('cofre › relatório de soltos nomeia o programa/serviço pelo nome do arquivo, sem abrir nada', () => {
  const casa = pasta();
  fs.mkdirSync(path.join(casa, '.koema'), { recursive: true });
  fs.writeFileSync(path.join(casa, '.koema', 'openai.env'), 'OPENAI_API_KEY=sk-nao-interessa');
  fs.writeFileSync(path.join(casa, '.koema', 'token_misterioso.secret'), 'x');
  const r = relatorioSoltos({ casa });
  const openai = r.achados.find((a) => a.caminho.endsWith('openai.env'));
  assert.equal(openai.servico, 'OpenAI');
  const misterioso = r.achados.find((a) => a.caminho.endsWith('token_misterioso.secret'));
  assert.equal(misterioso.servico, 'não identificado pelo nome do arquivo');
  // nunca o conteúdo: só caminho, tamanho, permissão e data
  for (const a of r.achados) assert.ok(!('conteudo' in a) && !('valor' in a));
});
test('tela › Cofre.tsx mostra o serviço e dobra o caminho atrás de Detalhe técnico (nunca o caminho solto)', () => {
  const src = SRC('src/v2/Cofre.tsx');
  assert.match(src, /No cofre do app:/);
  assert.match(src, /não abri nenhum/);
  assert.match(src, /<Detalhe rotulo="Detalhe técnico">.*a\.caminho/s);
  assert.doesNotMatch(src, /font-mono text-koema-text break-all">\{a\.caminho\}/, 'o caminho não pode mais aparecer num span solto, fora de um fold (o jeito antigo)');
});

// ── 5 · Cofre → Fontes: a chave cadastrada é DE FATO usada por uma fonte de modelo (ponta a ponta, sem rede real) ───────────────────
test('cofre→fontes › a chave cadastrada vai para o cofre e é lida de volta para autenticar a fonte (Authorization: Bearer)', async () => {
  const d = pasta(), cofre = cofreDeMemoria();
  const vistos = [];
  const fontes = criarFontes({ arquivo: path.join(d, 'fontes.json'), cofre, buscar: async (url, opt) => { vistos.push({ url, headers: opt.headers }); return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'modelo-x' }] }) }; } });
  const add = await confirmaPelaTela(fontes.adicionar, { nome: 'OpenRouter de teste', tipo: 'api', protocolo: 'openai', base: 'https://openrouter.ai/api/v1', chave: 'chave-secreta-1234' });
  const id = add.fonte.id;
  assert.equal(add.fonte.tem_chave, true);
  await fontes.ligar({ id, ligada: true });
  const r = await fontes.testar({ id });
  assert.equal(r.teste.ok, true, r.teste.motivo || '');
  assert.equal(vistos.length, 1);
  assert.equal(vistos[0].headers.authorization, 'Bearer chave-secreta-1234', 'a chave cadastrada precisa ser a mesma usada na chamada real');
});

// ── 5b · Criar › Lâmina: sem modelo local, mas com assinatura/fonte, nasce no modo que funciona (não fixo em "Local") ────────────────
test('tela › Criar.tsx escolhe nuvem sozinha quando falta modelo local e há nuvem disponível (nunca trava em "Local")', () => {
  const src = SRC('src/v2/criar/Criar.tsx');
  assert.match(src, /modeloDestinoTocado\.current &&/, 'só decide sozinha enquanto a pessoa não escolheu');
  assert.match(src, /sobre\.dado\.modelos\.local !== true && sobre\.dado\.modelos\.nuvem === true\) setModeloDestino\('nuvem'\)/);
  assert.match(src, /criar-modelo-destino/, 'a escolha precisa estar visível, fora do fold fechado');
  assert.doesNotMatch(src, /<label>Modelo<select value=\{modeloDestino\}/, 'o seletor de modelo não pode mais morar só dentro do <details> fechado');
});

// ── 6 · "Trazer para a Koema": mesmo portão de verificação, nunca copia o VALOR de uma chave ─────────────────────────────────────────
test('mcp › previa de um arquivo de outro agente passa pela verificação (cartão de veredito) e nunca leva o valor da chave', () => {
  const d = pasta(), arquivoClaude = path.join(d, 'claude.json'), arquivoCodex = path.join(d, 'codex_config.toml');
  fs.writeFileSync(arquivoClaude, JSON.stringify({ mcpServers: {} })); // "configuração do Claude Code" desta instância: vazia (o item vem de outro agente)
  const SEGREDO = 'sk-valor-que-nunca-pode-sair-daqui';
  fs.writeFileSync(arquivoCodex, `[mcp_servers.notas]\ncommand = "notas-cli"\nargs = ["--modo", "leitura"]\n\n[mcp_servers.notas.env]\nAPI_KEY = "${SEGREDO}"\n`);
  const carga = criarCargaMcp({ arquivo: arquivoClaude, desligadas: path.join(d, 'mcp_desligadas.json'), cargas: path.join(d, 'cargas') });
  const p = carga.previa({ arquivo: arquivoCodex });
  assert.equal(p.itens.length, 1);
  const item = p.itens[0];
  assert.equal(item.estado, 'nova');
  assert.ok(item.verificacao, 'precisa do cartão de veredito da verificação (servidor/conexoes/verificacao.mjs)');
  assert.ok(item.auditoria, 'precisa da auditoria da conexão');
  assert.match(item.linha, /API_KEY/, 'o NOME da variável de ambiente aparece na descrição');
  const bruto = JSON.stringify(p);
  assert.ok(!bruto.includes(SEGREDO), 'o valor da chave não pode aparecer em lugar nenhum da prévia devolvida à tela');
});
test('mcp › "Trazer para a Koema" do PRÓPRIO Claude Code: sem `trazer_do_agente`, vira "já existe" (autobloqueio); com a flag, vira "nova"', () => {
  // achado ao vivo nesta onda (teste/onda30e_telas_verdade_tela.py): o arquivo que a Koema lê para "trazer" de Claude Code é o MESMO arquivo
  // que o servidor usa como "a configuração do Claude Code" — toda conexão de lá bate com ela mesma e, sem o ajuste, nunca vira "nova".
  const d = pasta(), arquivoClaude = path.join(d, 'claude.json');
  fs.writeFileSync(arquivoClaude, JSON.stringify({ mcpServers: { 'notas-x': { command: '/usr/bin/env', args: ['true'] } } }));
  const carga = criarCargaMcp({ arquivo: arquivoClaude, desligadas: path.join(d, 'mcp_desligadas.json'), cargas: path.join(d, 'cargas') });
  const semFlag = carga.previa({ arquivo: arquivoClaude });
  assert.equal(semFlag.itens[0].estado, 'ja_existe', 'sem a flag, o autoconflito trava (é o bug achado na tela)');
  const comFlag = carga.previa({ arquivo: arquivoClaude, trazer_do_agente: true });
  assert.equal(comFlag.itens[0].estado, 'nova', 'com a flag, "Trazer para a Koema" do próprio Claude Code funciona');
});
test('tela › "Trazer para a Koema" (em Mcp(), Sistema.tsx) abre o painel de carga já apontado para o arquivo do agente', () => {
  const sistema = SRC('src/v2/Sistema.tsx'), personalizar = SRC('src/v2/Personalizar.tsx');
  assert.match(sistema, /Trazer para a Koema/);
  assert.match(sistema, /onTrazer\(o, fontes\[o\]\)/);
  assert.match(personalizar, /trazer = \(origem: string, caminho: string\)/);
  assert.match(personalizar, /pz\/\$\{especie\}\/previa.*arquivo: prefil\.caminho/, 'o prefil precisa cair na MESMA rota de prévia (mesmo portão), não num caminho novo');
  assert.match(personalizar, /trazer_do_agente/, 'a auto-conexão de \'ja existe\' contra o próprio arquivo do Claude Code precisa de um jeito de dizer "isto é um trazer, não um conflito"');
});
