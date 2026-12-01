import os
from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"
raiz = os.environ["KOEMA_PROVA_PROJETOS_RAIZ"]
projeto = os.environ["KOEMA_PROVA_PROJETO_ID"]
titulo = os.environ.get("KOEMA_PROVA_TITULO", "Margem de demonstração")

with T.ensaio("projeto_motor_real", inspeciona_casa=False,
              amb={"KOEMA_OPENDESIGN_URL": "http://127.0.0.1:7456",
                   "KOEMA_PROJETOS_RAIZ": raiz}) as ensaio:
    pagina = ensaio.pg
    pagina.goto(ensaio.B + "/#/criar/projeto/" + projeto)
    expect(pagina.get_by_role("button", name="index.html", exact=True)).to_be_enabled(timeout=20000)
    pagina.get_by_role("button", name="index.html", exact=True).click()
    frame = pagina.frame_locator('iframe[title="Prévia do projeto"]')
    expect(frame.get_by_role("heading", name=titulo)).to_be_visible()
    expect(frame.locator("#lucro")).to_contain_text("40")
    frame.get_by_label("Receita (R$)").fill("180")
    frame.get_by_role("button", name="Calcular lucro").click()
    expect(frame.locator("#lucro")).to_contain_text("100")
    pagina.screenshot(path=ensaio.PR + "/projeto-real-desktop.png", full_page=True)
    pagina.set_viewport_size({"width": 390, "height": 844})
    assert pagina.evaluate("document.documentElement.scrollWidth") <= 390
    pagina.screenshot(path=ensaio.PR + "/projeto-real-mobile.png", full_page=True)
    pagina.reload()
    expect(frame.get_by_role("heading", name=titulo)).to_be_visible(timeout=20000)
    print("PASSOU: arquivo do motor real aberto na UI; lucro 40→100; prévia retomada após recarga; mobile sem overflow.", flush=True)

T.fim()
