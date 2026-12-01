from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"

with T.ensaio("deck_retomada_fontes", inspeciona_casa=False) as ensaio:
    pagina = ensaio.pg
    pagina.goto(ensaio.B + "/#/criar/deck")
    pagina.get_by_role("button", name="Ou montar à mão", exact=True).click()
    pagina.get_by_label("Nome do deck", exact=True).fill("versao atualizada do ultimo MR do fpa")
    pagina.get_by_label("Roteiro", exact=False).fill("Contexto — O ponto de partida\nO que mudou — Os números e os fatos\nPróximos passos — Quem faz o quê e quando")
    with pagina.expect_response(lambda resposta: resposta.url.endswith("/d/criar/deck")) as criacao:
        pagina.get_by_role("button", name="Criar deck", exact=True).click()
    assert criacao.value.status == 200
    expect(pagina.get_by_text("Este deck foi montado sem IA.", exact=False)).to_be_visible()
    original = pagina.url
    pagina.get_by_role("button", name="Gerar nova versão com fontes", exact=True).click()
    expect(pagina.get_by_role("textbox", name="O que você quer no deck?", exact=True)).to_have_value("versao atualizada do ultimo MR do fpa")
    with pagina.expect_response(lambda resposta: resposta.url.endswith("/d/gerar")) as geracao:
        pagina.get_by_role("button", name="Gerar deck", exact=True).click()
    assert geracao.value.status == 422
    assert geracao.value.json()["precisa_fonte"] is True
    expect(pagina.get_by_text("Selecione ou anexe o relatório", exact=False)).to_be_visible()
    pagina.goto(original)
    expect(pagina.get_by_text("Este deck foi montado sem IA.", exact=False)).to_be_visible()
    assert pagina.locator(".cm-slides li").count() == 3
    pagina.screenshot(path=ensaio.PR + "/deck-sem-ia-identificado.png", full_page=True)
    print("PASSOU: aviso, recriação, fonte obrigatória e original preservado.", flush=True)

T.fim()
