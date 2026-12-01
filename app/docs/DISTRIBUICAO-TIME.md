# Distribuição do harness para o time

## Requisitos desta entrega

- Mesma Koema: identidade, princípios, parceria com a pessoa, história de construção e conhecimento geral compartilhado.
- Separação por instalação: memórias, conversas, projetos, credenciais, preferências pessoais e permissões.
- Instalador Windows executável, primeira execução guiada e configuração adequada ao computador.
- Descoberta consentida de memórias e registros em locais não padrão, com progresso, retomada, prévia, proveniência e importação sem alterar originais.
- Não afirmar cobertura completa quando houver locais sem acesso, exclusões, formatos desconhecidos ou limites atingidos.
- Configurar e verificar o modelo Inkling solicitado sem destruir a configuração anterior.

## Modelo verificado nesta máquina

Repositório: `DavidAU/Inkling-2-Mini-26B-Heretic-Uncensored-Turbo-Brilliance-50X-V2-AGI-NEO-GGUF`.

- Revisão fixa: `d41db62659b4fec755bb4acc27903508221914a9`.
- Q6_K: 23.490.083.680 bytes.
- SHA-256 do Q6_K: `179ad23f405b433b8d70770983d563a0576fc32e0b74f19e74e5d5bbd56acf36`.
- Projetor BF16: SHA-256 `2c165c78790e78a3f45a2d1e9e931083e52ee69d45ff2a0dc9c281fdf1a666e7`.
- Motor isolado: llama.cpp b12670 Vulkan, contexto configurado de 32.768, um slot, sem MTP.
- Template original do arquivo, com `reasoning_effort=off` e `enable_thinking=false`; a identidade vem do harness.
- Testes reais: português, chamada estruturada de ferramenta, visão e chamada pelo motor compartilhado.
- Catálogo do app confirmou o modelo carregado. O modelo padrão anterior não foi removido.

Essas provas não equivalem a um benchmark amplo, a suporte em todo hardware ou à capacidade máxima de contexto anunciada pelo autor.

## Descoberta e importação

O serviço `importacao/varredura.mjs` percorre locais oferecidos pelo app
depois de autorização explícita. A busca inicial só lê metadados de arquivos.
Ela encontra projetos aninhados, perfis alternativos e memórias Markdown,
além de registros reconhecidos de agentes.

Credenciais, navegadores, caches, diretórios de sistema e links ficam de fora.
As exclusões e locais sem acesso limitam a cobertura; nunca significam que
não existe memória em outro lugar. O resultado parcial permanece retomável.

Registros JSONL atuais do Codex e do Claude são lidos sem importar raciocínio
ou chamadas como ações. Mensagens longas são preservadas em partes com
proveniência. Registros inválidos não são silenciosamente importados pela
metade. Gemini/OpenClaw usam apenas estruturas textuais reconhecidas;
bancos de dados não conferidos aparecem como não importáveis, sem cópia cega.

A importação exige autorização separada. O token fica vinculado à identidade
do lote conferido, não só ao número de arquivos.

## Entrega 1.1.0

O instalador Windows x64 está em `Downloads/Koema-Time-1.1.0`, acompanhado
de `LEIA-ME.txt` e `SHA256SUMS.txt`.

- Artefato: `Koema-1.1.0-x64.exe`, 580.333.667 bytes.
- SHA-256: `3667b6ef3a49520dede1971e6a3552870c993b1ffbabaa8c20881a24a0241f66`.
- 335 testes automatizados aprovados; um teste de pacote Linux não se aplica
  porque esta entrega é Windows.
- Cinco baterias de tela aprovadas contra o servidor protegido do pacote:
  primeira execução, varredura/importação, contexto contínuo, OpenDesign e Criar.
- Backend Windows executado sob Wine: guia começa em boas-vindas, sem nome
  de outra pessoa; busca não iniciada sem consentimento; catálogo e prévia
  de memória funcionam em uma instalação sem política pessoal de roteamento.
- OpenDesign Windows oficial e adaptador protegido executados sob Wine:
  descoberta do agente, HTML/CSS, execução e retomada aprovados. Nesse ensaio,
  o backend de resposta era uma fixture, não uma chamada de modelo real.
- O teste separado do Inkling utilizou inferência real e o harness real.
- Integridade dos seis arquivos de código protegido e dos fuses do host
  conferida; arquivos pessoais de sessão e credenciais não entram no pacote.

O OpenDesign usa o daemon CLI original e sua interface estática; o servidor
Next standalone, não usado nesse modo, foi excluído para evitar dependências
duplicadas e caminhos excessivamente longos no Windows. As licenças e os
avisos do componente original acompanham o runtime.

O app não precisa do Node nem dos scripts pessoais do computador de
desenvolvimento para iniciar seus serviços e a integração Windows.
Cada usuário ainda escolhe seu motor/conta e fornece seus próprios acessos
no guia. Os pesos do Inkling não são incluídos no instalador.

### Limites da validação

Não houve homologação em Windows físico. A simulação completa do instalador
em Wine não concluiu; o ambiente fornece implementações incompletas de
componentes Windows, incluindo PowerShell. A validação Wine dos componentes
e do backend não é apresentada como homologação da instalação inteira.

O executável não tem certificado de assinatura digital do publicador.
O hash confere a cópia, não substitui assinatura; políticas corporativas
podem exigir homologação pelo TI. Não se recomenda desativar proteções.
