# Segurança

A Koema roda com os seus poderes no seu computador, então segurança é parte do produto:

- o servidor escuta só em `127.0.0.1`, com token por sessão e conferência de `Host`/`Origin`;
- toda ação que escreve, apaga ou envia passa por cartão de aprovação;
- o navegador do agente sai por um proxy com lista de domínios proibidos e bloqueio de rede privada;
- conteúdo marcado como confidencial nunca é enviado a motor de nuvem.

## Como reportar uma vulnerabilidade

**Não abra issue pública.** Use o [aviso privado de segurança do GitHub](https://github.com/Fabiohfc/koema-oss/security/advisories/new) com:
o que acontece, como reproduzir e o impacto. A resposta inicial sai em até 7 dias.

## Versões cobertas

Correções de segurança saem na `main` e na release mais recente. Versões antigas não recebem patch: atualize.
