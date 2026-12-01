"""F1.5 · prova real do renderer, ponte isolada e Chromium com Xvfb, só dados sintéticos."""
import json
import os
import re
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import expect, sync_playwright

raiz = Path(__file__).resolve().parent.parent
modo, dist, fotos = sys.argv[1], Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve()
assert modo in {"antes", "depois"}
servidor = Path(sys.argv[4]).resolve() if modo == "antes" else raiz / "servidor/koema-ui.mjs"
assert servidor.is_file()
assert os.environ.get("DISPLAY") == ":99", "A prova exige Xvfb :99"
assert Path(os.environ["XAUTHORITY"]).is_file()
fotos.mkdir(parents=True, exist_ok=True)
titulo = "Conversa confidencial: só modelo local. Nada foi enviado à assinatura."
ids = [f"s_{i:016x}" for i in range(1, 6)]

def aguarda(url):
    for _ in range(120):
        try:
            return urllib.request.urlopen(url, timeout=1).read()
        except OSError:
            time.sleep(.15)
    raise RuntimeError(f"ponte isolada não respondeu em {url}")

def tecla(pg, alvo, tecla):
    alvo.focus()
    pg.keyboard.press(tecla)

with tempfile.TemporaryDirectory(prefix="koema-f1-tela-") as temporario:
    p = Path(temporario)
    for nome in ("casa", "casa/.koema", "run", "dados", "area", "hub/_estado", "dados/harness/sessoes", "tmux"):
        (p / nome).mkdir(parents=True, mode=0o700)
    (p / "hub/_estado/quadro.json").write_text(json.dumps({"pendencias": [{"texto": "Revisar exemplo sintético", "em": int(time.time() * 1000)}], "frentes": [{"id": "f1-demo", "assunto": "Frente sintética", "atualizado": int(time.time() * 1000)}]}))
    (p / "decisoes.json").write_text('{"decisoes":[]}')
    (p / "casa/.koema/koema.py").write_text("""
import json, sys, time
from pathlib import Path
alvo = Path(__file__).resolve().parents[2] / 'hub/_estado/quadro.json'
if sys.argv[1:2] != ['mcp']:
    raise SystemExit(0)
for linha in sys.stdin:
    req = json.loads(linha)
    r = {}
    if req.get('method') == 'tools/call':
        args = req.get('params', {}).get('arguments', {})
        q = json.loads(alvo.read_text())
        texto, acao = args.get('texto'), args.get('acao')
        if acao == 'resolver':
            antes = len(q['pendencias'])
            q['pendencias'] = [x for x in q['pendencias'] if x['texto'] != texto]
            r = {"removidas": antes - len(q['pendencias'])}
        elif acao == 'pendencia':
            q['pendencias'].append({"texto": texto, "em": int(time.time() * 1000)})
        alvo.write_text(json.dumps(q))
    print(json.dumps({"jsonrpc":"2.0", "id":req.get("id"), "result":{"content":[{"type":"text","text":json.dumps({"ok":True,"data":r})}]}}), flush=True)
""")
    ag = int(time.time() * 1000)
    for n, s in enumerate(ids):
        ev = []
        def add(typ, body, origin="servidor", turn=1, ts=ag-10000):
            ev.append(dict(type=typ, seq=len(ev)+1, ts=ts, origin=origin, turn=turn, session_id=s, parent_id=None, payload=body))
        add("turn.start", {})
        add("message.user", {"text": f"Conversa de ensaio {n+1}"}, origin="tela")
        if n < 3:
            add("turn.end", {"reason": "error", "erro": titulo, "falha": {"tipo": "privacidade"}}, ts=ag - (8 * 86400000 if n==2 else 9000))
        elif n == 3:
            add("question.ask", {"id": "exemplo", "call_id": "exemplo", "pergunta": "Exemplo que já foi respondido", "opcoes": [], "expira": ag+3600000})
            add("question.reply", {"id": "exemplo", "texto": "A", "by": "pessoa"})
            add("message.end", {"text": "Resposta sintética", "tool_calls": []})
            add("turn.end", {"reason": "completed"})
        else:
            add("question.ask", {"id": "prazo", "call_id": "prazo", "pergunta": "Exemplo ainda em aberto", "opcoes": [], "expira": ag+3600000})
        (p / f"dados/harness/sessoes/{s}.jsonl").write_text("".join(json.dumps(x, ensure_ascii=False)+"\n" for x in ev))
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        porta = s.getsockname()[1]
    url = f"http://127.0.0.1:{porta}"
    amb = {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "HOME": str(p / "casa"), "XDG_RUNTIME_DIR": str(p / "run"), "TMPDIR": str(p),
        "DISPLAY": os.environ["DISPLAY"], "XAUTHORITY": os.environ["XAUTHORITY"],
        "KOEMA_UI_DADOS": str(p / "dados"), "KOEMA_UI_HUB": str(p / "hub"), "KOEMA_HARNESS_RAIZ": str(p / "area"),
        "KOEMA_UI_DIST": str(dist), "KOEMA_UI_PORT": str(porta), "KOEMA_UI_AMBIENTE": "ensaio", "KOEMA_UI_PROCEDENCIA": "demonstracao", "KOEMA_UI_DECISOES": str(p / "decisoes.json"),
        "KOEMA_LLM_URL": "http://127.0.0.1:9", "KOEMA_UI_SEM_GPU": "1", "KOEMA_GATEWAY_PORT": "9",
        "KOEMA_INBOX_PORTA": "9", "KOEMA_UI_SEM_DECISAO": "1", "TMUX_TMPDIR": str(p / "tmux"),
        "KOEMA_INBOX_DIR": str(p / "inbox"), "KOEMA_UI_TMUX_DIR": str(p / "tmux"),
        "LANG": "C.UTF-8",
    }
    with (fotos / f"{modo}-ponte.log").open("w") as log:
        ponte = subprocess.Popen(["node", str(servidor)], cwd=raiz, env=amb, stdout=log, stderr=subprocess.STDOUT)
        try:
            aguarda(url)
            with sync_playwright() as w:
                nav = w.chromium.launch(headless=False, env=amb, args=["--disable-gpu", "--no-first-run"])
                ctx = nav.new_context(viewport={"width": 1280, "height": 820}, locale="pt-BR")
                pg = ctx.new_page()
                erros = []
                pg.on("pageerror", lambda e: erros.append(str(e)))
                pg.goto(f"{url}/#/hoje", wait_until="domcontentloaded")
                main = pg.locator("main")
                expect(main.get_by_text("A Koema pergunta: Exemplo ainda em aberto")).to_be_visible(timeout=20000)
                expect(main.get_by_text("Revisar exemplo sintético")).to_be_visible()
                expect(pg.get_by_role("navigation", name="Telas")).to_be_visible()
                if modo == "antes":
                    expect(main.get_by_text(titulo, exact=True)).to_have_count(3)
                else:
                    grupo = main.locator("details[data-grupo-aviso] summary")
                    expect(grupo).to_have_count(1)
                    expect(grupo).to_contain_text("2")
                    expect(grupo.locator("xpath=..")).not_to_have_attribute("open", "")
                    dobrado = main.get_by_role("button", name="Arquivados 2")
                    expect(dobrado).to_have_attribute("aria-expanded", "false")
                for wdt, hgt in ((1280, 820), (390, 844)):
                    pg.set_viewport_size({"width": wdt, "height": hgt})
                    pg.screenshot(path=str(fotos / f"{modo}-{wdt}.png"))
                    assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth")
                    assert main.evaluate("(m) => m.scrollWidth <= m.clientWidth")
                if modo == "depois":
                    pg.set_viewport_size({"width": 1280, "height": 820})
                    tecla(pg, grupo, "Enter")
                    expect(grupo.locator("xpath=..")).to_have_attribute("open", "")
                    for id_ in ids[:2]:
                        assert grupo.locator("xpath=..").locator(f'a[href="#/conversa/{id_}"]').count() == 1
                    tecla(pg, dobrado, "Enter")
                    expect(dobrado).to_have_attribute("aria-expanded", "true")
                    row = main.locator("[data-item-arquivado]").filter(has_text="Pergunta respondida")
                    expect(row).to_be_visible()
                    pg.screenshot(path=str(fotos / "depois-arquivados-1280.png"))
                    row.get_by_role("button", name="Desfazer arquivo").click()
                    revisao = main.locator("[data-item-revisao]")
                    expect(revisao).to_be_visible()
                    pg.reload()
                    expect(revisao).to_be_visible()
                    revisao.get_by_role("button", name="Arquivar novamente").click()
                    expect(revisao).to_have_count(0)
                    expect(dobrado).to_be_visible()
                    caminho = url + "/api/k/hoje/pendencia/concluir"
                    payload = {"texto": "Revisar exemplo sintético", "em": ag}
                    token = pg.locator('meta[name="koema-token"]').get_attribute("content")
                    assert pg.request.post(caminho, headers={"Origin": url}, data=payload).status == 403, "sem token"
                    assert pg.request.post(caminho, headers={"Origin": "http://origem-invalida.test", "x-koema-token": token}, data=payload).status == 403, "Origin não local"
                    quadro = main.get_by_role("button", name="Concluir", exact=True)
                    quadro.click()
                    dialogo = pg.get_by_role("alertdialog")
                    expect(dialogo.get_by_role("heading", name="Marcar esta pendência como feita?")).to_be_visible()
                    dialogo.get_by_role("button", name="Concluir", exact=True).click()
                    expect(quadro).to_have_count(0)
                    arq_com_quadro = main.get_by_role("button", name="Arquivados 3")
                    expect(arq_com_quadro).to_be_visible()
                    if arq_com_quadro.get_attribute("aria-expanded") != "true":
                        arq_com_quadro.click()
                    p_arq = main.locator("[data-item-arquivado]").filter(has_text="Pendência feita")
                    expect(p_arq.get_by_text("Revisar exemplo sintético")).to_be_visible()
                    p_arq.get_by_role("button", name="Desfazer", exact=True).click()
                    expect(dialogo.get_by_role("heading", name="Reabrir esta pendência?")).to_be_visible()
                    dialogo.get_by_role("button", name="Desfazer", exact=True).click()
                    expect(quadro).to_be_visible()
                    navg = pg.get_by_role("navigation", name="Telas")
                    for rotulo in ["Trabalho", "Criação", "Conhecimento", "Canais"]:
                        expect(navg.get_by_role("button", name=rotulo, exact=True)).to_be_visible()
                    for rotulo in ["Agentes", "Automações", "Repositório", "Criar", "OpenDesign", "Predador", "Memória", "Reuniões", "Arquivos", "Atividade", "WhatsApp", "Terminal"]:
                        expect(navg.get_by_role("button", name=re.compile(f"^{re.escape(rotulo)}(?: em construção)?$"))).to_be_visible()
                    novas = pg.locator("[data-mudancas]")
                    expect(novas).to_be_visible()
                    expect(novas).not_to_have_attribute("open", "")
                    tecla(pg, novas.locator("summary"), "Enter")
                    expect(novas.get_by_role("button", name=re.compile("Conversa de ensaio")).first).to_be_visible()
                    navg.get_by_role("button", name="Atividade", exact=True).click()
                    expect(pg).to_have_url(f"{url}/#/atividade")
                assert not erros, erros
                nav.close()
                print(f"{modo}: Xvfb {amb['DISPLAY']}, HOME isolada, porta {porta}, nenhum erro de JS")
        finally:
            ponte.terminate()
            ponte.wait(timeout=15)
