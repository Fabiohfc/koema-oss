import json
import os
import shutil
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = "https://maquina.exemplo.ts.net"
saida = Path(os.environ["KOEMA_PROVA_INSTALADO"])
estado = Path.home() / ".koema/celular/estado.json"
assert json.loads(estado.read_text()).get("convite") is None, "Já há convite pendente; não substituir."
codigo = subprocess.run(
    ["node", str(Path.home() / ".local/share/koema-celular/entrada.mjs"), "--convidar"],
    check=True, capture_output=True, text=True,
).stdout.strip()

with sync_playwright() as playwright:
    navegador = playwright.chromium.launch(
        executable_path=shutil.which("google-chrome") or shutil.which("google-chrome-stable"),
        headless=True,
    )
    contexto = navegador.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    pagina = contexto.new_page()
    try:
        pagina.goto(base)
        pagina.get_by_label("Código de acesso").fill(codigo)
        pagina.get_by_role("button", name="Conectar este aparelho").click()
        pagina.wait_for_selector('meta[name="koema-token"]', state="attached")
        modo = pagina.evaluate("""async () => {
            const token = document.querySelector('meta[name="koema-token"]').content;
            const response = await fetch('/api/k/o2/confirmar/modo', {headers: {'x-koema-token': token}});
            return {status: response.status, ...await response.json()};
        }""")
        assert modo["status"] == 200 and modo["http_libera"] is True, modo
        pagina.goto(base + "/#/criar/deck/2026-11-17-versao-atualizada-do-ultimo-mr-do-fpa")
        expect(pagina.get_by_text("Este deck foi montado sem IA.", exact=False)).to_be_visible(timeout=20000)
        expect(pagina.get_by_role("button", name="Gerar nova versão com fontes", exact=True)).to_be_enabled()
        pagina.screenshot(path=str(saida / "mobile-instalado.png"), full_page=True)
        pagina.get_by_role("button", name="Gerar nova versão com fontes", exact=True).click()
        expect(pagina.get_by_role("textbox", name="O que você quer no deck?", exact=True)).to_have_value(
            "versao atualizada do ultimo MR do fpa", timeout=20000
        )
        print(json.dumps({"instalado": True, "https_validado": True, "aprovacao_mobile_disponivel": True,
                          "deck_antigo_identificado": True, "recriacao_com_pedido_preservado": True}))
    finally:
        if pagina.url.startswith(base):
            pagina.evaluate("fetch('/_celular/sair', {method:'POST'})")
        contexto.close()
        navegador.close()
