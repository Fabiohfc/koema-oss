"""Ensaio local das fichas. Executar dentro de unshare -rn, com loopback ativo.

Uso: ONDA19G_PRINTS=/pasta/de/prints python3 teste/onda19g_fichas_tela.py
Não usa a ponte real: toda API é interceptada no navegador.
"""
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.parse import urlparse
from urllib.request import urlopen

from playwright.sync_api import sync_playwright, expect

RAIZ = Path(__file__).resolve().parents[1]
PRINTS = Path(os.environ["ONDA19G_PRINTS"])
URL = "http://127.0.0.1:5197"
AGENTES = ["Koema", "Predador", "Memória", "Reuniões", "Criar", "Automações", "Agentes", "Revisor", "Pesquisa", "Finanças", "Canais", "Terminal"]


def api(route):
    endereco = urlparse(route.request.url)
    if endereco.hostname != "127.0.0.1":
        return route.abort()
    if not endereco.path.startswith("/api/"):
        return route.continue_()
    dados = {
        "/api/k/sala/colegas": {"colegas": []},
        "/api/k/sala/visao": {"trabalhando": [], "parados": [], "esperando": []},
        "/api/k/sala/falas": {"falas": []},
        "/api/k/sala/bots": {"silencio": None, "tetos": {"por_hora": 2, "por_hora_total": 6, "intervalo_min": 60}, "turnos_na_hora": 0, "bots": []},
        "/api/k/p/sobre": {"titulo": "O que eu faço e o que eu recuso", "por_tipo": [], "obra_nova": "O que sai é obra nova.", "nesta_onda": "Não baixo nem executo o alvo.", "peco_ok": [], "com_decisao_propria": [], "nao_faco": [], "intencoes": [], "tipos": [], "niveis": {}, "estado": {"ok": True, "motivos": [], "raiz": ""}, "limites": {"itens": 3, "colado": 20000, "teto_minutos": 10}},
        "/api/k/p/casos": {"casos": []},
    }.get(endereco.path)
    route.fulfill(status=200 if dados is not None else 503, content_type="application/json", body=json.dumps(dados if dados is not None else {"erro": "Não disponível neste ensaio"}))


def sem_corte(page, dialogo):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Rolagem horizontal da página"
    assert dialogo.evaluate("e => e.scrollWidth <= e.clientWidth"), "Rolagem horizontal da ficha"
    caixa = dialogo.bounding_box()
    assert caixa["x"] >= 0 and caixa["x"] + caixa["width"] <= page.viewport_size["width"]
    avatar = dialogo.locator(".av-vivo").bounding_box()
    assert avatar["width"] == avatar["height"] == 112
    dialogo.get_by_text("Criado por Fábio Chagas", exact=True).scroll_into_view_if_needed()
    expect(dialogo.get_by_text("Criado por Fábio Chagas", exact=True)).to_be_visible()
    dialogo.evaluate("e => e.scrollTop = 0")


def main():
    PRINTS.mkdir(parents=True, exist_ok=True)
    log = (PRINTS / "onda19g_vite.log").open("w")
    # Popen recebe o node diretamente: pid é o próprio processo, sem shell intermediário.
    processo = subprocess.Popen(["node", str(RAIZ / "node_modules/vite/bin/vite.js"), "preview", "--outDir", "dist-web", "--config", str(RAIZ / "vite.web.config.ts"), "--host", "127.0.0.1", "--port", "5197", "--strictPort"], cwd=RAIZ, stdout=log, stderr=log)
    print(f"Node PID do ensaio: {processo.pid}", flush=True)
    try:
        for _ in range(60):
            if processo.poll() is not None:
                raise RuntimeError("Vite não iniciou; consulte onda19g_vite.log")
            try:
                with urlopen(URL, timeout=1):
                    break
            except OSError:
                time.sleep(0.25)
        else:
            raise RuntimeError("Vite local não respondeu")
        with sync_playwright() as p:
            navegador = p.chromium.launch(headless=True, channel="chrome")  # Chrome instalado: o navegador embutido do playwright não vem na máquina
            try:
                contexto = navegador.new_context(reduced_motion="reduce", service_workers="block")
                contexto.route("**/*", api)
                contexto.route_web_socket("**/*", lambda ws: None)  # onda 22: socket de mentira, sem servidor (fechar aqui dentro trava o playwright síncrono)
                page = contexto.new_page()
                for largura in [390, 768, 1280]:
                    page.set_viewport_size({"width": largura, "height": 900})
                    page.unroute("**/api/k/sala/colegas")  # a largura anterior deixou um colega de mentira: cada largura começa com a Sala vazia
                    page.goto("about:blank")  # troca só de âncora não recarrega o app: sair da página garante estado novo
                    page.goto(URL + "/#/agentes/sala", wait_until="domcontentloaded")
                    expect(page.locator("[data-sala-vazia]")).to_be_visible()
                    page.screenshot(path=str(PRINTS / f"sala_{largura}.png"), full_page=True)
                    for nome, slug in [("Predador", "sala_ficha"), ("Koema", "koema_ficha")]:
                        entrada = page.get_by_role("button", name=f"Ver ficha de {nome}", exact=True)
                        entrada.focus()
                        page.keyboard.press("Enter")
                        dialogo = page.get_by_role("dialog", name=nome, exact=True)
                        expect(dialogo.get_by_role("heading", name=nome, exact=True)).to_be_visible()
                        for secao in ["Quem é", "De onde vem a inspiração", "Como foi feito", "Como chamar"]:
                            expect(dialogo.get_by_role("heading", name=secao, exact=True)).to_have_count(1)
                        page.keyboard.press("Shift+Tab")
                        assert dialogo.evaluate("e => e.contains(document.activeElement)"), "Foco saiu da ficha"
                        page.keyboard.press("Tab")
                        assert dialogo.evaluate("e => e.contains(document.activeElement)"), "Foco saiu da ficha"
                        sem_corte(page, dialogo)
                        page.screenshot(path=str(PRINTS / f"{slug}_{largura}.png"))
                        dialogo.evaluate("e => e.scrollTop = e.scrollHeight")
                        page.screenshot(path=str(PRINTS / f"{slug}_fim_{largura}.png"))
                        page.keyboard.press("Escape")
                        expect(dialogo).to_have_count(0)
                        expect(entrada).to_be_focused()
                    # Todos os 12 pontos de entrada também funcionam com clique.
                    for nome in AGENTES:
                        page.get_by_role("button", name=f"Ver ficha de {nome}", exact=True).click()
                        expect(page.get_by_role("dialog", name=nome, exact=True)).to_be_visible()
                        page.keyboard.press("Escape")
                    # O caminho anterior de adicionar colega segue disponível; entrada real de teclado.
                    page.get_by_role("link", name="Adicionar Predador: Estuda e absorve", exact=True).click()
                    campo = page.locator("[data-form-colega] input").first
                    expect(campo).to_be_visible()
                    campo.focus()
                    page.keyboard.press("Control+A")
                    page.keyboard.type("colega-teste")
                    expect(campo).to_have_value("colega-teste")
                    # Mesmo ponto de entrada no cabeçalho conversacional do Predador.
                    page.goto(URL + "/#/predador", wait_until="domcontentloaded")
                    entrada = page.get_by_role("button", name="Ver ficha de Predador", exact=True)
                    expect(entrada).to_be_visible()
                    page.screenshot(path=str(PRINTS / f"bot_conversa_{largura}.png"), full_page=True)
                    entrada.focus()
                    page.keyboard.press("Enter")
                    dialogo = page.get_by_role("dialog", name="Predador", exact=True)
                    expect(dialogo.get_by_role("heading", name="Predador", exact=True)).to_be_visible()
                    sem_corte(page, dialogo)
                    page.screenshot(path=str(PRINTS / f"bot_conversa_ficha_{largura}.png"))
                    page.keyboard.press("Escape")
                    expect(entrada).to_be_focused()
                    # Colega cadastrado: a ficha e a conversa seguem acessíveis separadamente.
                    page.route("**/api/k/sala/colegas", lambda route: route.fulfill(json={"colegas": [{"id": "predador", "nome": "Predador", "papel": "Estuda referências", "origem": "subagente", "motor": "local:", "local": True}]}))
                    page.goto(URL + "/#/agentes/sala", wait_until="domcontentloaded")
                    if largura < 1024:
                        page.get_by_role("button", name="Lista de agentes", exact=True).click()
                    lista = page.get_by_role("complementary", name="Colegas da Sala")
                    entrada = lista.get_by_role("button", name="Ver ficha de Predador", exact=True)
                    expect(entrada).to_be_visible()
                    page.screenshot(path=str(PRINTS / f"sala_com_colega_{largura}.png"), full_page=True)
                    entrada.focus()
                    page.keyboard.press("Enter")
                    expect(page.get_by_role("dialog", name="Predador", exact=True)).to_be_visible()
                    page.keyboard.press("Escape")
                    lista.get_by_role("button", name="Conversar com Predador", exact=False).click()
                    cabecalho = page.locator(".av-conversa-cabecalho")
                    expect(cabecalho.locator("h2", has_text="Predador")).to_be_visible()  # o título é o próprio botão da ficha: o nome acessível é "Ver ficha de Predador"
                    cabecalho.get_by_role("button", name="Ver ficha de Predador", exact=True).first.click()
                    expect(page.get_by_role("dialog", name="Predador", exact=True)).to_be_visible()
                    page.keyboard.press("Escape")
                    page.unroute("**/api/k/sala/colegas")
                print("Tela OK: 12 fichas; Enter, títulos, foco, Esc, retorno do foco, 390/768/1280 e cadastro preservado.")
            finally:
                navegador.close()
    finally:
        if processo.poll() is None:
            processo.terminate()
        processo.wait(timeout=10)
        log.close()
        print(f"Node PID encerrado: {processo.pid}", flush=True)


if __name__ == "__main__":
    main()
