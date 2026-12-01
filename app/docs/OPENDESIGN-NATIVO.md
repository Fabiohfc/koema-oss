# OpenDesign dentro da Koema

## Entrada e execução

O item `OpenDesign`, imediatamente abaixo de `Criar`, abre `#/opendesign`.
No Electron, a interface original é carregada numa `WebContentsView` filha da
janela da Koema. Não é o gerador de JSON do Criar nem uma página redesenhada.

O destino é fixo: `http://127.0.0.1:7456`. O processo principal verifica
`/api/health` e chama `~/.koema/bin/od-up` se necessário. O renderer não pode
escolher outro endereço ou comando. A integração usa o OpenDesign já instalado
no computador; não instala uma cópia no perfil de cada conversa.

Os projetos continuam em `~/.local/share/open-design`. O perfil Chromium
`persist:koema-opendesign` é separado do perfil da Koema. Alternar de tela oculta
a vista sem destruir o editor; fechar a janela libera seu WebContents.
Fechar a vista não cancela execuções do daemon.

## Tema dos aplicativos integrados

- `src/integracoes/tema.ts`: contrato de cores e validação de tripletos RGB.
- `src/integracoes/observarTema.ts`: observa a classe e as variáveis de tema do
  harness e transmite apenas valores de cor conhecidos.
- `electron/tema-integrado.ts`: aplica e reaplica o tema após navegação;
  `cssTemaOpenDesign` adapta os tokens e superfícies do OpenDesign.

Novos aplicativos podem reutilizar o contrato e o controlador, mas precisam de
um adaptador para seus próprios tokens/seletores. Não há inversão de pixels:
imagens, arquivos e documentos em prévias não são recoloridos. O código do
OpenDesign permanece intacto; os estilos pertencem à integração da Koema.

O OpenDesign desta tag força originalmente a aparência clara. O adaptador
mantém `data-theme` sincronizado com a Koema e cobre as superfícies principais
que o upstream ainda fixa como claras. O teste verifica os dois temas,
navegação, contraste básico de título e a ausência dos tokens da casca no
documento criado.

## Isolamento e limites

A vista não recebe o preload, o token HTTP ou os canais IPC da Koema.
`nodeIntegration` fica desligado, com `contextIsolation` e sandbox Chromium.
Os canais de hospedagem aceitam somente a janela principal autenticada pelo
validador existente. Confirmações da Koema ocultam a vista nativa.

Isso não é uma caixa de isolamento do sistema operacional para os agentes:
o daemon OpenDesign e seus runtimes mantêm as permissões da instalação original.
Serviços externos que exijam conta continuam exigindo sua própria conta.
A hospedagem WebContentsView é desktop; o navegador/mobile não recebe essa
vista nativa. O módulo anterior `Criar por projeto` permanece independente.

## Versão verificada em 24/11/2026

A release estável publicada é `open-design-v0.27.2`, commit
`d9691d7a8ba21ab57c52916dcf07ea87598e04fc`, de 19/11/2026.
Os package.json dessa própria tag ainda informam `0.25.1`.
O lançador agora passa `OD_APP_VERSION` e `OD_RELEASE_CHANNEL` somente quando
o checkout está limpo e numa tag estável exata. Não há alteração arbitrária
da versão no renderer.

A recompilação isolada do daemon produziu 787 arquivos JavaScript idênticos aos
instalados. Evidências da release, comparação, builds, testes e backups estão em
`~/work/tmp_testes/opendesign-nativo-20261124/`.

## Validação

`teste/opendesign_tela.py` verifica a posição na lateral, o contrato de abertura,
largura igual à área disponível em 1280 e 2048 pixels e mudanças de tema.

`teste/opendesign_nativo.cjs` usa uma janela Electron própria e perfil de ensaio:
abre o aplicativo original, lê o projeto demonstrativo existente, exercita sua
calculadora, verifica isolamento da ponte, alternância sem perda de estado,
tema após navegação e destruição da vista. Não gera conteúdo nem apaga projetos.

Para o teste nativo, compilar `electron/opendesign.ts` com esbuild para
`$KOEMA_OD_TESTE/host.cjs`, mantendo `electron` externo, e executar o teste com
o binário Electron de desenvolvimento. `KOEMA_OD_TESTE` deve ser uma pasta
absoluta de ensaio. O teste de tela usa as variáveis de `teste/ensaio_tela.py`.

## Agente Koema

`scripts/koema-opendesign-agent.mjs` é um adaptador de transporte, não outro
modelo ou outro laço de ferramentas. O perfil local `koema` usa o protocolo
JSONL compatível com o parser Codex do OpenDesign; não executa o Codex.
Sua versão é identificada como Koema OpenDesign Adapter.

O adaptador envia o pedido à ponte autenticada da Koema. O servidor cria ou
retoma uma sessão do mesmo `HARNESS` usado pela conversa, com identidade,
memória contínua, seleção de fonte, ferramentas, políticas e registro reais.
O modelo padrão é o padrão do harness. Fontes configuradas com ferramentas e
assinaturas Claude compatíveis com o executor aparecem como escolhas explícitas.
Não há troca automática para nuvem se o modelo local estiver descarregado.

As leituras `opendesign_listar` e `opendesign_ler` ficam limitadas ao projeto.
A escrita é uma operação MCP local virtual, `opendesign/escrever_arquivo`,
submetida ao cartão de aprovação normal do harness. Ela exige hash anterior,
recusa travessia, arquivos ocultos/de controle e links simbólicos, e preserva
pré-imagem. Não executa nem publica o HTML. Não estende o `gravar_arquivo`
geral para HTML nem altera os modos das demais conversas.

O UUID de retomada do OpenDesign aponta para a sessão da Koema e para um único
projeto. Cancelar um run interrompe somente o turno correspondente. Pedidos têm
chave idempotente; resultado incerto não é reenviado automaticamente.
O cabeçalho da integração oferece a conversa e as aprovações do agente.
O cartão da tela Criar inicia o runtime `koema` no projeto e abre o editor
original, em vez de encaminhar para o gerador antigo.

`scripts/instalar-opendesign-agente.mjs` instala o perfil e o lançador local,
preservando outros perfis. `scripts/proteger.mjs` inclui o adaptador no pacote
protegido e no manifesto de integridade.

## Cliques em janela sem borda

O cabeçalho do OpenDesign contém regiões `-webkit-app-region: drag`.
Dentro da Koema, a barra arrastável pertence à janela hospedeira: a vista
embutida força `no-drag` em seu documento e descendentes. Isso evita que o
sistema trate os controles internos como alças de movimentação.
O posicionamento converte coordenadas CSS pelo zoom da janela hospedeira.
O teste nativo usa janela sem borda e verifica ausência de regiões arrastáveis
nos controles e ancestrais, além de exercitar lateral e busca.
