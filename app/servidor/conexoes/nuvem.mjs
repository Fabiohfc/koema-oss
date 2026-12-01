import fs from 'node:fs';
import path from 'node:path';
import { recusa, exigeConfirmacao, limpa, sha, tenta } from '../onda2/comum.mjs';

// Consentimento do servidor não substitui abrir o CASO para a nuvem.
export function criarAberturaNuvem({ arquivo, confidencial = () => false, sessoes = () => [], agora = Date.now } = {}) {
  const le = () => tenta(() => JSON.parse(fs.readFileSync(arquivo, 'utf8')), {});
  const ver = (id) => sessoes().find((s) => s.sessao === id);
  const barra = (id) => {
    if (!ver(id)) return 'Conversa não identificada. Escolha um caso existente em Conexões.';
    if (confidencial(id)) return 'Conversa confidencial: só fontes locais. Nada foi enviado para fora desta máquina.';
    return le()[id]?.aberta === true ? null : 'Este caso está fechado para a nuvem. Abra-o explicitamente em Conexões para usar serviços remotos.';
  };
  return {
    barra,
    listar: () => ({ casos: sessoes().map((s) => ({ id: s.sessao, titulo: limpa(s.titulo || s.sessao).slice(0, 100), confidencial: confidencial(s.sessao), aberta: barra(s.sessao) === null })) }),
    permitir(c = {}) {
      const s = ver(c.sessao); if (!s) recusa(404, 'Escolha um caso existente para definir o acesso à nuvem.');
      if (typeof c.aberta !== 'boolean') recusa(400, 'Informe se o caso deve ficar aberto ou fechado.');
      if (c.aberta && confidencial(c.sessao)) recusa(403, 'Caso confidencial não pode ser aberto para serviços remotos. Use uma conexão local.');
      // B4: o resumo (e o sha do token) passam a incluir o ID real do caso, não só o título — dois casos com o mesmo título
      // não podem mais compartilhar a mesma confirmação (aprovar um nunca abre o outro). Detalhe técnico atrás da dobra (rodada 10, M7).
      if (c.aberta) exigeConfirmacao(c, `Abrir o caso "${limpa(s.titulo || s.sessao)}" para conexões remotas. Os argumentos de ferramentas podem conter dados desta conversa e sair deste computador para cada serviço consentido. Escritas continuam pedindo cartão. Você pode fechar este acesso em Conexões.\nDetalhe técnico: caso ${sha(c.sessao).slice(0, 8)}`);
      const d = le(); if (c.aberta) d[c.sessao] = { aberta: true, em: new Date(agora()).toISOString() }; else delete d[c.sessao];
      fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${arquivo}.tmp`, JSON.stringify(d), { mode: 0o600 }); fs.renameSync(`${arquivo}.tmp`, arquivo);
      return { feito: `Caso ${c.aberta ? 'aberto para conexões remotas' : 'fechado para conexões remotas'}.` };
    },
  };
}
