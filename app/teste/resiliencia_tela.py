import json
from pathlib import Path
from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"
SESSAO = "s_1111222233334444"

def antes(ensaio):
    pasta = Path(ensaio.DADOS) / "harness" / "sessoes"
    pasta.mkdir(parents=True)
    eventos = [
        ("session.meta", None, {"title": "Recuperação de teste", "mode": "leitura"}),
        ("turn.start", 1, {}),
        ("message.user", 1, {"text": "Continue a tarefa técnica"}),
        ("message.end", 1, {"text": "Primeiro passo preservado", "tool_calls": []}),
        ("message.end", 1, {"text": "Texto parcial preservado", "tool_calls": [], "cortada": "erro"}),
        ("model.context_retained", 1, {"retidos": [{"indice": 1, "origem": "ferramenta", "tipos": ["marca_bp"]}]}),
        ("turn.end", 1, {"reason": "error", "erro": "Conversa confidencial: só modelo local. Nada foi enviado à assinatura."}),
    ]
    linhas = [{"session_id": SESSAO, "seq": indice + 1, "ts": 1795480000000 + indice * 100,
               "type": tipo, "turn": turno, "origin": "servidor", "parent_id": None, "payload": dados}
              for indice, (tipo, turno, dados) in enumerate(eventos)]
    (pasta / f"{SESSAO}.jsonl").write_text("".join(json.dumps(linha) + "\n" for linha in linhas))

with T.ensaio("resiliencia_tela", antes=antes, inspeciona_casa=False) as ensaio:
    pagina = ensaio.pg
    pagina.goto(ensaio.B + "/#/conversa/" + SESSAO)
    alerta = pagina.locator('[data-falha-modelo="privacidade"]')
    expect(alerta).to_be_visible(timeout=15000)
    expect(pagina.locator("main")).to_contain_text("Texto parcial preservado")
    expect(pagina.locator("main")).to_contain_text("Interrompido em")
    expect(pagina.locator("main")).not_to_contain_text("Concluído em")
    expect(pagina.locator("[data-leituras-retidas]")).to_be_visible()
    expect(pagina.locator("main")).not_to_contain_text("Compactação não concluída")
    for largura in (1280, 390):
        pagina.set_viewport_size({"width": largura, "height": 844})
        alerta.get_by_role("button", name="Escolher modelo", exact=True).click()
        expect(pagina.get_by_role("radio").first).to_be_visible()
        pagina.get_by_role("radio").first.press("Escape")
        pagina.screenshot(path=ensaio.PR + f"/recuperacao-{largura}.png", full_page=True)
        assert pagina.evaluate("document.documentElement.scrollWidth") <= largura
    print("PASSOU: histórico parcial, interrupção sem falso sucesso, retenção local e seletor de modelo no desktop e celular.", flush=True)

T.fim()
