import json
import os
import subprocess
from contextlib import contextmanager
from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"

@contextmanager
def motor():
    assert T.livre(3564), "Porta do motor de ensaio ocupada."
    processo = subprocess.Popen(["node", "teste/_opendesign_fixture.mjs"], cwd=T.RAIZ,
                               env={**os.environ, "PORT": "3564"}, stdout=subprocess.DEVNULL)
    try:
        assert T.espera(lambda: not T.livre(3564), 5)
        yield
    finally:
        processo.terminate()
        processo.wait(timeout=10)

with motor(), T.ensaio("projetos_criacao", inspeciona_casa=False,
              amb={"KOEMA_OPENDESIGN_URL": "http://127.0.0.1:3564"}) as ensaio:
    pagina = ensaio.pg
    pagina.goto(ensaio.B + "/#/criar")
    pagina.get_by_role("link", name="Criar por projeto", exact=False).click()
    pagina.get_by_role("textbox", name="Nome do projeto", exact=True).fill("Projeto integrado de prova")
    pagina.get_by_role("button", name="Criar projeto", exact=True).click()
    expect(pagina.get_by_role("heading", name="Projeto integrado de prova", exact=True)).to_be_visible(timeout=15000)
    projeto_url = pagina.url
    pagina.get_by_label("Adicionar fonte textual").set_input_files({
        "name": "dados.txt", "mimeType": "text/plain", "buffer": b"Receita 120; custo 80. Dados ficticios.",
    })
    expect(pagina.locator(".pc-controles ul")).to_contain_text("fontes/dados.txt")
    pagina.get_by_role("combobox", name="Runtime", exact=True).select_option("codex")
    pagina.get_by_role("combobox", name="Modelo", exact=True).select_option("modelo-fixture")
    campo = pagina.get_by_role("textbox", name="O que você quer criar ou mudar?", exact=True)
    campo.fill("Crie a calculadora com os dados da fonte.")
    pagina.get_by_role("button", name="Executar", exact=True).click()
    dialogo = pagina.get_by_role("alertdialog")
    expect(dialogo).to_contain_text("modelo-fixture")
    dialogo.get_by_role("button", name="Cancelar", exact=True).click()
    assert pagina.locator(".pc-historico li").count() == 0
    pagina.get_by_role("button", name="Executar", exact=True).click()
    pagina.get_by_role("alertdialog").get_by_role("button", name="Executar", exact=True).click()
    arquivo = pagina.get_by_role("button", name="index.html", exact=True)
    expect(arquivo).to_be_enabled(timeout=15000)
    arquivo.click()
    frame = pagina.frame_locator('iframe[title="Prévia do projeto"]')
    expect(frame.get_by_role("heading", name="Ferramenta de ensaio")).to_be_visible()
    frame.get_by_role("button", name="Calcular").click()
    expect(frame.locator("output")).to_have_text("40")
    campo.fill("Mude somente o título.")
    pagina.get_by_role("button", name="Executar", exact=True).click()
    pagina.get_by_role("alertdialog").get_by_role("button", name="Executar", exact=True).click()
    expect(pagina.locator(".pc-historico li")).to_have_count(2, timeout=10000)
    expect(pagina.locator(".pc-estado")).to_contain_text("Concluído", timeout=15000)
    arquivo.click()
    expect(frame.get_by_role("heading", name="Título revisado")).to_be_visible()
    pagina.reload()
    expect(pagina.locator(".pc-historico li")).to_have_count(2, timeout=15000)
    expect(frame.get_by_role("heading", name="Título revisado")).to_be_visible()
    expect(pagina.get_by_role("log", name="Conversa do projeto")).to_contain_text("Arquivo index.html atualizado.")
    expect(pagina.get_by_role("combobox", name="Modelo", exact=True)).to_have_value("modelo-fixture")
    assert pagina.url == projeto_url
    lista = subprocess.run(["node", "scripts/criar-projeto.mjs", "listar", "--base", ensaio.B],
                           cwd=T.RAIZ, check=True, capture_output=True, text=True)
    assert len(json.loads(lista.stdout)["projetos"]) == 1
    for largura in (1440, 768, 390):
        pagina.set_viewport_size({"width": largura, "height": 900})
        assert pagina.evaluate("document.documentElement.scrollWidth") <= largura
        pagina.screenshot(path=f"{ensaio.PR}/projeto-{largura}.png", full_page=True)
    print("PASSOU: projeto, fonte, confirmação/cancelamento, duas execuções, prévia interativa, recarga, CLI e três larguras.", flush=True)

T.fim()
