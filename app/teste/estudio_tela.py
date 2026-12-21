# Onda 1b · tela do Estúdio: criar projeto (nome + tipo), conversar, aprovar o cartão da gravação e ver o arquivo na prévia.
# Tudo simulado: motor pede mcp_chamar estudio/escrever_arquivo quando o pedido leva a palavra "estúdio" (motor_simulado_r6.mjs).
# Rodar: R10_DIR=<rascunho> python3 teste/estudio_tela.py
import ensaio_tela as T
from playwright.sync_api import expect

T.PONTE, T.MOTOR, T.CDP = 3572, 3573, 9853
T.B = f"http://127.0.0.1:{T.PONTE}"

with T.ensaio("estudio", inspeciona_casa=False) as ensaio:
    pagina = ensaio.pg
    pagina.goto(ensaio.B + "/#/criar")
    pagina.wait_for_selector("nav.criar-chips a.criar-chip", timeout=20000)  # count() não espera a tela renderizar
    chip = pagina.locator("a.criar-chip", has_text="Estúdio")
    T.confere("entrada «Estúdio» existe na lista de tipos do Criar", chip.count() == 1)
    chip.click()
    pagina.wait_for_selector("[data-estudio] [data-entrada]", timeout=20000)
    # o formulário de criação traz os TIPOS do motor (GET estudio/projetos), não uma lista inventada na tela
    opcoes_tipo = pagina.evaluate("""() => [...document.querySelectorAll('[data-estudio] select')[0].options].map(o => o.textContent)""")
    T.confere("o seletor de tipo traz os KINDS do estudio.mjs com nome em português",
              "Protótipo de interface" in opcoes_tipo and "Apresentação (slides)" in opcoes_tipo and len(opcoes_tipo) >= 13, opcoes_tipo[:3])
    pagina.fill("[data-estudio] input:not([type=checkbox])", "Projeto de Ensaio")
    pagina.get_by_role("button", name="Criar projeto", exact=True).click()
    pagina.wait_for_function("() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)", timeout=20000)
    pagina.wait_for_selector("[data-estudio] textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    T.confere("o projeto abriu com a conversa vazia", pagina.locator("[data-dialogo] [data-papel]").count() == 0)
    # pedido com a palavra-chave do roteiro "estúdio" do motor simulado
    pagina.fill("textarea[aria-label='Pedido para o Estúdio']", "Monte o estúdio de ensaio com um título.")
    pagina.get_by_role("button", name="Enviar pedido", exact=True).click()
    # o turno vira cartão MCP estudio/escrever_arquivo; o MESMO cartão da Conversa aparece aqui
    cartao = pagina.locator("[data-cartao-estudio] section[aria-label='Pedido de aprovação']")
    expect(cartao).to_be_visible(timeout=30000)
    texto_cartao = cartao.inner_text()
    T.confere("o cartão mostra a gravação exata que o Estúdio pediu", "index.html" in texto_cartao and "gravar" in texto_cartao, texto_cartao[:200])
    cartao.get_by_role("button", name="Uma vez", exact=True).click()
    # depois da aprovação o turno termina, o projeto é recarregado e o arquivo entra na lista
    T.confere("o arquivo gravado aparece na lista", T.espera(lambda: pagina.locator("[data-arquivos] button", has_text="index.html").count() > 0, 40))
    # e a prévia em iframe sandbox mostra o documento com o título gravado
    previa = pagina.frame_locator("iframe[title='Prévia do Estúdio']")
    expect(previa.locator("h1")).to_have_text("Estúdio de Ensaio", timeout=20000)
    falas = pagina.locator("[data-dialogo] [data-papel]")
    T.confere("a conversa mostra as duas falas (pedido e resposta do turno)", falas.count() >= 2, falas.count())
    ensaio.foto("estudio_aprovado", larguras=((1280, 820),))
    # Onda 1 real · defeito da corrida C1: o harness PERGUNTA (ferramenta perguntar) e a tela do Estúdio não mostrava o
    # cartão — a pergunta morria 5 min no prazo. Agora o mesmo cartão da Conversa aparece aqui e dá para responder.
    pagina.goto(ensaio.B + "/#/criar")
    pagina.wait_for_selector("nav.criar-chips a.criar-chip", timeout=20000)
    pagina.locator("a.criar-chip", has_text="Estúdio").click()
    pagina.wait_for_selector("[data-estudio] [data-entrada]", timeout=20000)
    pagina.fill("[data-estudio] .est-novo input", "Estúdio que Pergunta")
    pagina.get_by_role("button", name="Criar projeto", exact=True).click()
    pagina.wait_for_function("() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)", timeout=20000)
    pagina.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    pagina.fill("textarea[aria-label='Pedido para o Estúdio']", "Monte o estúdio pergunte qual peça vem primeiro.")
    pagina.get_by_role("button", name="Enviar pedido", exact=True).click()
    pergunta = pagina.locator("[data-estudio] [data-pergunta-estudio] section[aria-label='Pergunta da Koema']")
    expect(pergunta).to_be_visible(timeout=30000)
    T.confere("o cartão de pergunta mostra a pergunta do motor", "Qual peça do estúdio" in pergunta.inner_text())
    pergunta.get_by_role("button", name="Cartaz", exact=True).click()
    T.confere("respondida, a conversa continua com a resposta do dono",
              T.espera(lambda: "Você respondeu" in pagina.locator("[data-dialogo]").inner_text(), 40))
    ensaio.foto("estudio_pergunta", larguras=((1280, 820),))
    # Onda 1 real · defeito da corrida C2: o <question-form> respondido pela tela não virava turno (texto vinha da caixa vazia).
    # projeto próprio: 2º turno na mesma sessão estoura a janela pequena do catálogo simulado (prompt OD + histórico)
    pagina.goto(ensaio.B + "/#/criar")
    pagina.wait_for_selector("nav.criar-chips a.criar-chip", timeout=20000)
    pagina.locator("a.criar-chip", has_text="Estúdio").click()
    pagina.wait_for_selector("[data-estudio] [data-entrada]", timeout=20000)
    pagina.fill("[data-estudio] .est-novo input", "Estúdio com Formulário")
    pagina.get_by_role("button", name="Criar projeto", exact=True).click()
    pagina.wait_for_function("() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)", timeout=20000)
    pagina.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    pagina.fill("textarea[aria-label='Pedido para o Estúdio']", "Monte o estúdio formulário da peça.")
    pagina.get_by_role("button", name="Enviar pedido", exact=True).click()
    form = pagina.locator("[data-question-form]")
    expect(form).to_be_visible(timeout=30000)
    form.get_by_text("Cartaz", exact=True).click()
    pagina.get_by_role("button", name="Enviar respostas", exact=True).click()
    T.confere("respostas do formulário viram turno com o formato do OD",
              T.espera(lambda: "[form answers — discovery]" in pagina.locator("[data-dialogo]").inner_text() and "Que peça?: Cartaz" in pagina.locator("[data-dialogo]").inner_text(), 40))
    ensaio.foto("estudio_formulario", larguras=((1280, 820),))
    print("PASSOU: Estúdio cria projeto, conversa, aprova o cartão e mostra o arquivo na prévia.", flush=True)

T.fim()