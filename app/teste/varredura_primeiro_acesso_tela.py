import json
from pathlib import Path
from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"

def antes(ensaio):
    casa = Path(ensaio.PR) / "casa"
    projeto = casa / "trabalhos/antigos/projeto-profundo"
    projeto.mkdir(parents=True)
    (projeto / "AGENTS.md").write_text("# Preferência\nTabelas curtas para o projeto Norte.")
    registro = casa / ".codex-alternativo/sessions/2026/11/demo.jsonl"
    registro.parent.mkdir(parents=True)
    registro.write_text("\n".join(json.dumps(evento) for evento in [
        {"type": "session_meta", "payload": {"id": "sintetica"}},
        {"type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "O projeto Norte usa o protocolo verde."}]}},
        {"type": "response_item", "payload": {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "Registrado: protocolo verde."}]}},
    ]))
    segredo = casa / ".ssh"
    segredo.mkdir()
    (segredo / "MEMORY.md").write_text("SEGREDO_SINTETICO_NAO_IMPORTAR")

with T.ensaio("varredura_primeiro_acesso", antes=antes, portatil=True, inspeciona_casa=False) as ensaio:
    pagina = ensaio.pg
    assert ensaio.api("o2/primeira/passo", {"passo": "memorias"})[0] == 200
    pagina.reload()
    busca = pagina.get_by_role("region", name="Busca de memórias no computador")
    expect(busca).to_be_visible(timeout=15000)
    expect(busca.get_by_role("button", name="Procurar no computador", exact=True)).to_be_enabled()
    busca.get_by_role("button", name="Procurar no computador", exact=True).click()
    dialogo = pagina.get_by_role("alertdialog")
    expect(dialogo).to_be_visible()
    assert ensaio.api("h/memoria-fontes/varredura")[1]["status"] == "nao_iniciada"
    dialogo.get_by_role("button", name="Procurar", exact=True).click()
    assert ensaio.espera(lambda: ensaio.api("h/memoria-fontes/varredura")[1]["status"] == "concluida", 20)
    expect(pagina.locator("input[id^='fonte-desc_']")).to_have_count(2, timeout=10000)
    for caixa in pagina.locator("input[id^='fonte-desc_']").all():
        caixa.check()
    pagina.get_by_role("button", name="Importar o que está marcado", exact=True).click()
    expect(dialogo).to_be_visible()
    expect(dialogo).not_to_contain_text("SEGREDO_SINTETICO")
    dialogo.get_by_role("button", name="Importar", exact=True).click()
    expect(pagina.locator("[data-resultado-memoria]")).to_contain_text("Trouxe", timeout=10000)
    memoria = "\n".join(arquivo.read_text() for arquivo in (Path(ensaio.DADOS) / "memoria").rglob("*.md"))
    assert "protocolo verde" in memoria
    assert "SEGREDO_SINTETICO_NAO_IMPORTAR" not in memoria
    pagina.set_viewport_size({"width": 390, "height": 844})
    assert pagina.evaluate("document.documentElement.scrollWidth") <= 390
    pagina.screenshot(path=ensaio.PR + "/importacao-mobile.png", full_page=True)
    print("PASSOU: consentimento antes da busca, perfil alternativo, projeto aninhado, JSONL importado com prévia, segredo excluído.", flush=True)

T.fim()
