// Onda 18e (P1-4) · cena rodada em processo filho com NODE_EXTRA_CA_CERTS (o certificado de teste passa a ser confiável só nele):
// envio por STARTTLS até o fim, com a confirmação pelo token do clique. Imprime JSON { r, linhas }.
import fs from 'node:fs';
import { smtpFalso } from './_smtp_falso.mjs';
import { criarConectores } from '../servidor/conectores/conectores.mjs';
import { confirmaPelaTela } from './_confirmacao.mjs';
const [dir] = process.argv.slice(2);
const m = new Map(), cofre = { nome: 'SIMULADO', simulado: true, guardar: async (i, s) => { m.set(i, s); return { ok: true }; }, ler: async (i) => (m.has(i) ? { ok: true, segredo: m.get(i) } : { ok: false, motivo: 'sem' }), apagar: async () => ({ ok: true }) };
const f = smtpFalso({ key: fs.readFileSync(`${dir}/k.pem`), cert: fs.readFileSync(`${dir}/c.pem`) }), porta = await f.sobe();
const c = criarConectores({ dadosDir: dir, cofreInstancia: cofre });
c._interno.set('email', { ligado: true, soLeitura: false, config: { smtp: { host: '127.0.0.1', port: porta, tls: false } } });
await c._interno.cofre.guardar('email', 'remetente@teste\nsegredo-de-teste');
const r = await confirmaPelaTela((x) => c.email.enviar(x), { para: 'dest@teste', assunto: 'Olá', texto: 'corpo' });
f.srv.close();
console.log(JSON.stringify({ r, linhas: f.linhas }));
