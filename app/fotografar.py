# Fotografa cada tela tocada da cópia (Chrome headless), janela larga 1440x900 e celular 390x844.
# Uso: python3 fotografar.py [pasta] [--conversa]   (porta: KOEMA_UI_PORT, padrão 3031)
# Nunca confirma decisão: abre o diálogo de aprovar, confere que o foco nasce em Cancelar, fotografa e cancela.
# --conversa faz UMA pergunta curta ao modelo que a instância aponta (KOEMA_LLM_URL): o real por padrão; não usar com GPU reservada.
# Prints de conversa sem GPU saem de teste/guardas.py (motor simulado; arquivos *_simulada_*).
import os, sys
from playwright.sync_api import sync_playwright
B = f"http://127.0.0.1:{os.environ.get('KOEMA_UI_PORT', '3031')}"
OUT = next((a for a in sys.argv[1:] if not a.startswith("--")), "prints")
TELAS = ["hoje", "conversa", "agentes", "memoria", "motor", "atividade", "canais", "atualizacoes"]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)
    erros = []
    def pagina(w, h):
        pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
        pg.on("console", lambda m: m.type == "error" and erros.append(f"{pg.url}: {m.text[:200]}"))
        pg.on("pageerror", lambda e: erros.append(f"{pg.url}: {e}"))
        return pg
    def abre(pg, t, espera=1800):
        pg.goto(f"{B}/#/{t}"); pg.reload(); pg.wait_for_timeout(espera)
    def abertos(pg, suf):
        # rodada 3: o detalhe fica dobrado; estes prints provam o que aparece quando a pessoa pede para ver
        abre(pg, "hoje"); pg.locator("main").get_by_role("button", name="Pendências com você").click(); pg.wait_for_timeout(300); pg.screenshot(path=f"{OUT}/01d_hoje_pendencias_abertas_{suf}.png")
        abre(pg, "agentes")
        assert pg.locator("[role=log]").first.is_hidden(), "terminal nasce dobrado"
        pg.locator("article details.k-detalhe > summary").first.click(); pg.wait_for_timeout(300); pg.screenshot(path=f"{OUT}/03b_agentes_terminal_aberto_{suf}.png")
        abre(pg, "atividade"); pg.locator("main").get_by_role("button", name="Falhas em 24 h").click(); pg.wait_for_timeout(300)
        pg.locator("#falhas").scroll_into_view_if_needed(); pg.screenshot(path=f"{OUT}/06b_atividade_falhas_abertas_{suf}.png")
        if pg.evaluate("document.documentElement.scrollWidth > innerWidth"): erros.append(f"rolagem horizontal com detalhe aberto ({suf})")
    pg = pagina(1440, 900)
    for i, t in enumerate(TELAS, 1):
        abre(pg, t, 2600 if t == "memoria" else 1800)
        pg.screenshot(path=f"{OUT}/{i:02d}_{t}_larga.png")
        assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{t}: rolagem horizontal na larga"
    # memória: busca, nota aberta (Markdown renderizado)
    abre(pg, "memoria", 1500)
    pg.fill("#campo-mem", "decisões painel"); pg.wait_for_timeout(1000)
    pg.locator(".resultado").first.click(); pg.wait_for_timeout(800)
    pg.screenshot(path=f"{OUT}/04b_memoria_nota_larga.png")
    # memória: lista das notas mais ligadas (alternativa ao grafo), aberta só por teclado
    abre(pg, "memoria", 2200)
    pg.get_by_role("button", name="Lista", exact=True).click(); pg.wait_for_timeout(300)
    pg.screenshot(path=f"{OUT}/04d_memoria_lista_larga.png")
    pg.locator("ol[aria-label^='Notas mais ligadas'] button").first.focus(); pg.keyboard.press("Enter"); pg.wait_for_timeout(700)
    assert pg.get_by_role("button", name="Fechar nota").count() == 1, "Enter na lista abre a nota"
    # rodapé em janela média (768 px)
    med = pagina(768, 900); abre(med, "hoje"); med.screenshot(path=f"{OUT}/12_hoje_768.png")
    assert med.evaluate("(() => { const f = document.querySelector('footer'); return f.scrollWidth <= f.clientWidth + 1; })()"), "rodapé cabe em 768 px"
    med.close()
    # comando rápido
    pg.keyboard.press("Control+k"); pg.keyboard.type("mot"); pg.wait_for_timeout(400)
    pg.screenshot(path=f"{OUT}/10_comando_rapido_larga.png"); pg.keyboard.press("Escape")
    # hoje: diálogo de aprovar (cancela), pendência aberta
    abre(pg, "hoje")
    if pg.locator(".k-hero .k-btn-primary").count():
        pg.locator(".k-hero .k-btn-primary").click(); pg.wait_for_timeout(350)
        assert pg.evaluate("document.activeElement.textContent") == "Cancelar", "o foco do diálogo nasce em Cancelar"
        pg.screenshot(path=f"{OUT}/01b_hoje_confirmar_larga.png"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        assert pg.locator("[role=alertdialog]").count() == 0
    # tema claro
    pg.evaluate("localStorage.setItem('koema_theme','light')")
    for t in ["hoje", "agentes", "memoria", "atividade"]:
        abre(pg, t, 2400 if t == "memoria" else 1800); pg.screenshot(path=f"{OUT}/20_{t}_claro_larga.png")
    pg.evaluate("localStorage.setItem('koema_theme','dark')")
    if "--conversa" in sys.argv:
        abre(pg, "conversa")
        pg.wait_for_selector("textarea:not([disabled])", timeout=15000)
        pg.fill("textarea", "Algum agente está travado? Responda em duas linhas."); pg.keyboard.press("Enter")
        pg.wait_for_selector("button[aria-label=Enviar]", timeout=240000); pg.wait_for_timeout(600)
        pg.screenshot(path=f"{OUT}/02b_conversa_resposta_larga.png")
        if pg.locator("details.group\\/t").count():
            pg.locator("details.group\\/t > summary").first.click(); pg.wait_for_timeout(300)
            if pg.locator("details.group\\/p").count(): pg.locator("details.group\\/p > summary").last.click(); pg.wait_for_timeout(300)
            pg.screenshot(path=f"{OUT}/02c_conversa_linha_do_tempo_larga.png")
        print("passos na tela:", pg.locator("details.group\\/p").count())
    abertos(pg, "larga"); pg.close()
    cel = pagina(390, 844)
    for i, t in enumerate(TELAS, 1):
        abre(cel, t, 2600 if t == "memoria" else 1800)
        cel.screenshot(path=f"{OUT}/{i:02d}_{t}_390.png")
        larg = cel.evaluate("[document.documentElement.scrollWidth, innerWidth]")
        if larg[0] > larg[1]: erros.append(f"{t}: rolagem horizontal a 390 px ({larg[0]} > {larg[1]})")
    abertos(cel, "390"); cel.close()
    # janela padrão do app: o Electron abre com 956x711 de área útil neste monitor (medido em 12/11), abaixo do corte de 1024 px
    jan = pagina(956, 711)
    for i, t in enumerate(TELAS, 1):
        abre(jan, t, 2600 if t == "memoria" else 1800)
        jan.screenshot(path=f"{OUT}/{i:02d}_{t}_janela.png")
        larg = jan.evaluate("[document.documentElement.scrollWidth, innerWidth]")
        if larg[0] > larg[1]: erros.append(f"{t}: rolagem horizontal na janela padrão ({larg[0]} > {larg[1]})")
    abertos(jan, "janela")
    print("erros:", erros or "nenhum")
    b.close()
