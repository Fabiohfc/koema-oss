// Onda 19d (seção 16) · "Desconectar" de uma conta por programa (Claude Code, Codex, Gemini). O app NÃO faz logout e não toca na credencial
// do programa (ela é dele): só ESQUECE a conta aqui. Conta esquecida some do catálogo (logo, do seletor da conversa) e a rota de conversa a
// recusa. Sair de verdade é no próprio programa (ex.: `claude` › /logout, `codex logout`); "Conectar de novo" só tira o esquecimento.
// Guarda só os ids, em <dados>/contas_esquecidas.json.
import fs from 'node:fs';
import path from 'node:path';
import { recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta } from '../onda2/comum.mjs';

const ID = /^[a-z][a-z0-9-]{0,31}$/;
export const COMO_SAIR = 'O app só esquece a conta: ele não faz logout e não apaga a credencial, que é do programa. Para sair de verdade, abra o programa no Terminal e use o comando de sair dele (por exemplo /logout no Claude Code, ou `codex logout`).';

export function comEsquecidas(assinaturas, { arquivo, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao } = {}) {
  if (!arquivo) throw new Error('comEsquecidas: informe o arquivo');
  const le = () => { const d = tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), null); return Array.isArray(d) ? d.filter((x) => typeof x === 'string' && ID.test(x)) : []; };
  const grava = (d) => { fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo); };
  const barra = (corpo) => { if (le().includes(corpo?.assinatura)) recusa(409, 'esta conta foi desconectada do app: conecte de novo em Modelos e contas'); };
  const conta = async (id) => (typeof id === 'string' && ID.test(id) ? (await assinaturas.catalogo()).assinaturas.find((a) => a.id === id) : null) ?? recusa(404, 'conta desconhecida');
  return { ...assinaturas,
    async catalogo(q) { const c = await assinaturas.catalogo(q), e = le(); return { ...c, assinaturas: c.assinaturas.filter((a) => !e.includes(a.id)), esquecidas: c.assinaturas.filter((a) => e.includes(a.id)).map((a) => ({ id: a.id, nome: a.nome })), como_sair: COMO_SAIR }; },
    ...(assinaturas.contasEnxame ? {
      contasEnxame() { const e = le(); return assinaturas.contasEnxame().filter(a => !e.includes(a.id)); },
      executarEnxame(id, pedido) {
        barra({ assinatura: id });
        return assinaturas.executarEnxame(id, pedido);
      },
    } : {}),
    conversar(corpo, opc) { barra(corpo); return assinaturas.conversar(corpo, opc); },
    fluxo(corpo, opc) { barra(corpo); return assinaturas.fluxo(corpo, opc); },
    async esquecer(c = {}) {
      const a = await conta(c.id);
      exigeConfirmacao(c, `Desconectar "${a.nome}" do app: ela some do seletor de modelos e a conversa deixa de usá-la. ${COMO_SAIR}`);
      grava([...new Set([...le(), a.id])]);
      return { feito: `Contas: "${a.nome}" desconectada do app (o login no programa não foi tocado)`, id: a.id };
    },
    async lembrar(c = {}) { const a = await conta(c.id); grava(le().filter((x) => x !== a.id)); return { feito: `Contas: "${a.nome}" voltou a aparecer no app`, id: a.id }; },
  };
}

export function registrarEsquecidas(roteador, a, P = '/api/k/a') {
  roteador.escrita(`${P}/esquecer`, (c) => a.esquecer(c));
  roteador.escrita(`${P}/lembrar`, (c) => a.lembrar(c));
  return a;
}
