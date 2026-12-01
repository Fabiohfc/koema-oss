# Prova as travas de escrita e os estados, SEM tocar em decisão nenhuma e SEM GPU.
# Instâncias: 3031 (só leitura, já no ar) e 3032 (escrita ligada + motor simulado em 3033), sobe e derruba as duas últimas.
import json, os, re, subprocess, sys, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRINTS = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints"  # rodada 10B: bateria nova não regrava print de rodada antiga
def pede(porta, rota, metodo="GET", corpo=None, cab=None):
    r = urllib.request.Request(f"http://127.0.0.1:{porta}{rota}", method=metodo, data=json.dumps(corpo).encode() if corpo is not None else None, headers=cab or {})
    try:
        with urllib.request.urlopen(r, timeout=20) as x: return x.status, x.read().decode("utf8", "replace")
    except urllib.error.HTTPError as e: return e.code, e.read().decode("utf8", "replace")
# rodada 8: política e catálogo de modelos de mentira e pasta de fluxos temporária (a ponte 3032 nunca usa ~/.koema/modelos nem ~/.koema/fluxos)
_M = __import__("tempfile").mkdtemp(prefix="koema_guardas_modelos_"); subprocess.run(["node", "teste/modelos_ensaio.mjs", _M], cwd=RAIZ, check=True)
ISOLA = {"KOEMA_MODELOS_DIR": f"{_M}/estado", "KOEMA_MODELOS_POLITICA": f"{_M}/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{_M}/semente.json", "KOEMA_FLUXOS_DIR": f"{_M}/fluxos"}
sim = subprocess.Popen(["node", "teste/motor_simulado.mjs"], cwd=RAIZ, env={**os.environ, "SIM_PORTA": "3033", "SIM_ATRASO_MS": "900"})  # lento de propósito: dá tempo de enfileirar
srv = subprocess.Popen(["node", "servidor/koema-ui.mjs"], cwd=RAIZ, env={**os.environ, **ISOLA, "KOEMA_UI_PORT": "3032", "KOEMA_LLM_URL": "http://127.0.0.1:3033", "KOEMA_UI_DADOS": __import__("tempfile").mkdtemp(prefix="koema_guardas_"), "KOEMA_INBOX_DIR": __import__("tempfile").mkdtemp(prefix="koema_guardas_inbox_"), "KOEMA_INBOX_PORTA": "9"}, stdout=subprocess.DEVNULL)
time.sleep(1.5)
falhas = []
def confere(nome, obtido, esperado, trecho=None):
    ok = obtido[0] == esperado and (trecho is None or trecho in obtido[1])
    print(("ok   " if ok else "FALHA"), nome, "->", obtido[0], obtido[1][:90].replace("\n", " ") if esperado >= 400 else "")
    if not ok: falhas.append(nome)
try:
    tk = re.search(r'name="koema-token" content="([0-9a-f]{64})"', pede(3032, "/")[1]).group(1)  # nunca impresso
    tk_ro = re.search(r'name="koema-token" content="([0-9a-f]{64})"', pede(3031, "/")[1]).group(1)
    J = {"content-type": "application/json"}
    O = lambda p: {**J, "origin": f"http://127.0.0.1:{p}"}
    pend = json.loads(pede(3032, "/api/k/hoje")[1])["decisoes"]
    antes = json.dumps(pend, sort_keys=True)
    alvo = pend[-1]["id"] if pend else "D1"
    corpo = {"id": alvo, "acao": "aprovar", "visto": {"titulo": "título que não é o da tela", "proposta": "x"}}
    confere("decisão sem token", pede(3032, "/api/k/decisao", "POST", corpo, O(3032)), 403, "token")
    confere("decisão com token errado", pede(3032, "/api/k/decisao", "POST", corpo, {**O(3032), "x-koema-token": "0" * 64}), 403, "token")
    confere("decisão com Origin de fora", pede(3032, "/api/k/decisao", "POST", corpo, {**J, "origin": "http://evil.example", "x-koema-token": tk}), 403, "origem")
    confere("decisão sem Origin", pede(3032, "/api/k/decisao", "POST", corpo, {**J, "x-koema-token": tk}), 403, "origem")
    confere("decisão com Host de fora", pede(3032, "/api/k/decisao", "POST", corpo, {**O(3032), "x-koema-token": tk, "host": "evil.example"}), 403, "host")
    confere("decisão com id inválido", pede(3032, "/api/k/decisao", "POST", {**corpo, "id": "../x"}, {**O(3032), "x-koema-token": tk}), 400)
    confere("decisão inexistente", pede(3032, "/api/k/decisao", "POST", {**corpo, "id": "D999999"}, {**O(3032), "x-koema-token": tk}), 404)
    if pend: confere("título esperado não bate (token certo): recusa antes do kernel", pede(3032, "/api/k/decisao", "POST", corpo, {**O(3032), "x-koema-token": tk}), 409, "mudou")
    confere("comentário vazio", pede(3032, "/api/k/decisao", "POST", {"id": alvo, "acao": "comentar", "texto": "  "}, {**O(3032), "x-koema-token": tk}), 400)
    confere("só leitura recusa decisão mesmo com token certo", pede(3031, "/api/k/decisao", "POST", corpo, {**O(3031), "x-koema-token": tk_ro}), 403, "só leitura")
    confere("só leitura recusa escrita repassada ao gateway", pede(3031, "/api/policies", "POST", {}, O(3031)), 403, "só leitura")
    confere("só leitura recusa /api/whatsapp/reset", pede(3031, "/api/whatsapp/reset"), 403, "só leitura")
    confere("escrita repassada sem Origin local", pede(3032, "/api/policies", "POST", {}, {**J, "origin": "http://evil.example"}), 403, "origem")
    confere("nota fora do hub", pede(3032, "/api/k/nota?id=..%2F..%2F.ssh%2Fid_rsa"), 404)
    confere("estático fora do build", pede(3032, "/..%2Fpackage.json"), 404)
    confere("leitura repassada ao gateway", pede(3032, "/api/status"), 200)
    confere("PUT em rota própria", pede(3032, "/api/k/hoje", "PUT", {}, O(3032)), 405)
    depois = json.dumps(json.loads(pede(3032, "/api/k/hoje")[1])["decisoes"], sort_keys=True)
    print("ok   " if antes == depois else "FALHA", "decisões pendentes idênticas antes e depois dos testes"); antes == depois or falhas.append("decisões mudaram")
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome", headless=True)
        pg = b.new_page(viewport={"width": 1440, "height": 900})
        # conversa com linha do tempo (motor simulado; ferramentas reais de leitura)
        pg.goto("http://127.0.0.1:3032/#/conversa"); pg.wait_for_selector("textarea:not([disabled])", timeout=15000)
        pg.fill("textarea", "Algum agente está travado?"); pg.keyboard.press("Enter")
        pg.wait_for_selector("article p.k-meta", timeout=30000); pg.wait_for_timeout(500)
        pg.screenshot(path=f"{PRINTS}/02b_conversa_resposta_simulada_larga.png")
        linhas = pg.locator("details.group\\/p")
        for i in range(linhas.count()): linhas.nth(i).locator("summary").first.click()
        pg.wait_for_timeout(300); pg.screenshot(path=f"{PRINTS}/02c_conversa_linha_do_tempo_simulada_larga.png", full_page=False)
        # (rodada 6) a conversa roda no harness: a árvore tem um nó por chamada (o raciocínio não é gravado) e ferramenta inexistente vem "recusada pelo servidor"
        arv = linhas.count() >= 2 and pg.locator("article .k-md strong").count() > 0 and pg.get_by_text("recusada pelo servidor").count() > 0
        print("ok   " if arv else "FALHA", "linha do tempo em árvore:", linhas.count(), "chamadas; markdown renderizado; recusa visível"); arv or falhas.append("linha do tempo")
        # resultado de ferramenta: frases legíveis à vista, JSON só atrás de "Ver dado bruto"
        legivel = pg.get_by_text("Devolveu", exact=True).count() >= 1 and pg.locator("details.group\\/j pre").first.is_hidden() and pg.get_by_text("sem aviso na tela").count() + pg.get_by_text("esperando uma tecla").count() >= 1
        print("ok   " if legivel else "FALHA", "resultado de ferramenta legível, JSON dobrado"); legivel or falhas.append("resultado legível")
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300); pg.screenshot(path=f"{PRINTS}/02b_conversa_resposta_simulada_390.png")
        # fila e guiar (motor simulado lento): 2 mensagens entram na fila com a resposta em curso; guiar a última interrompe e passa na frente
        pg.set_viewport_size({"width": 1440, "height": 900}); pg.goto("http://127.0.0.1:3032/#/conversa"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=15000)  # a conversa aberta tem endereço próprio (rodada 5): sem o endereço, recarregar abre conversa nova
        pg.get_by_role("button", name="Nova conversa").first.click(); pg.wait_for_timeout(400)  # (rodada 6) voltar a #/conversa devolve a conversa aberta; conversa nova é pelo botão
        for t in ["Primeira pergunta", "Segunda, que espera a vez", "Terceira, que vai guiar"]:
            pg.fill("textarea", t); pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
        fila = pg.locator("section[aria-label='Fila de mensagens']")
        na_fila = fila.locator(".k-rowline").count()
        pg.screenshot(path=f"{PRINTS}/02d_conversa_fila_simulada_larga.png")
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(200); pg.screenshot(path=f"{PRINTS}/02d_conversa_fila_simulada_390.png"); pg.set_viewport_size({"width": 1440, "height": 900})
        fila.get_by_role("button", name="Enviar já (interrompe)").last.click()
        fila.wait_for(state="detached", timeout=60000); pg.wait_for_selector("button[aria-label=Enviar]", timeout=60000)  # sem wait_for_function: a CSP da ponte não deixa avaliar texto
        ordem = pg.locator("div.justify-end > p").all_inner_texts()
        certo = na_fila == 2 and ordem == ["Primeira pergunta", "Terceira, que vai guiar", "Segunda, que espera a vez"] and pg.get_by_text("Interrompida para seguir").count() == 1 and pg.locator("article .k-md").count() == 2
        print("ok   " if certo else "FALHA", "fila: 2 enfileiradas; guiar interrompe a 1ª e passa na frente; a fila esvazia em ordem ->", na_fila, ordem); certo or falhas.append("fila e guiar")
        pg.screenshot(path=f"{PRINTS}/02e_conversa_guiada_simulada_larga.png")
        # parar com fila pendente: a fila fica, pausada
        pg.fill("textarea", "Quarta"); pg.keyboard.press("Enter"); pg.wait_for_timeout(250); pg.fill("textarea", "Quinta, na fila"); pg.keyboard.press("Enter"); pg.wait_for_timeout(250)
        pg.click("button[aria-label='Parar a resposta']"); pg.wait_for_timeout(1500)
        pausou = fila.get_by_role("button", name="Retomar fila").count() == 1 and fila.locator(".k-rowline").count() == 1 and pg.locator("button[aria-label=Enviar]").count() == 1
        print("ok   " if pausou else "FALHA", "parar com fila pendente pausa a fila (não esvazia nem dispara)"); pausou or falhas.append("pausa da fila")
        # ligação ao vivo: fechar a página devolve a ligação ao gateway (não sobra túnel preso na ponte só leitura)
        soquetes = lambda: json.loads(pede(3031, "/api/status")[1])["canvasSockets"]
        s0 = soquetes(); aba = b.new_page(); aba.goto("http://127.0.0.1:3031/#/canais"); aba.wait_for_timeout(2500); s1 = soquetes(); aba.close(); time.sleep(2.5); s2 = soquetes()
        print("ok   " if (s1 == s0 + 1 and s2 == s0) else "FALHA", "ligação ao vivo abre e fecha com a página ->", s0, s1, s2); (s1 == s0 + 1 and s2 == s0) or falhas.append("túnel preso")
        # rodada 3: uma contagem só do que espera a pessoa; terminal dobrado; falhas na mesma janela de 24 h do número do topo
        h, ag, at = (json.loads(pede(3031, f"/api/k/{r}")[1]) for r in ("hoje", "agentes", "atividade"))
        total = len(h["decisoes"] or []) + len(h["pendencias"] or []) + sum(1 for t in ag["tmux"] or [] if t["precisa"])
        r3 = b.new_page(viewport={"width": 956, "height": 711}); r3.goto("http://127.0.0.1:3031/#/agentes"); r3.wait_for_timeout(1800)
        selo = r3.locator("section[aria-label='Precisa de você'] [data-total]").inner_text()
        rodape = "barra de baixo não repete a lateral" if r3.locator("footer").get_by_text("esperando você").is_hidden() else "REPETIDO"
        ok = selo == str(total) and rodape != "REPETIDO"
        print("ok   " if ok else "FALHA", "uma contagem só: lateral, rodapé e fontes (decisões + sessões paradas + pendências) ->", selo, "|", rodape, "|", total); ok or falhas.append("contagem única")
        ok = r3.locator("[role=log]").count() == len(ag["tmux"] or []) and all(not r3.locator("[role=log]").nth(i).is_visible() for i in range(len(ag["tmux"] or []))) and r3.locator("main article p.font-medium").count() == len(ag["tmux"] or [])
        print("ok   " if ok else "FALHA", "agentes: uma frase de estado por sessão e terminal dobrado"); ok or falhas.append("terminal dobrado")
        f24 = sum(x["falhas"] for x in at["horas"])
        r3.goto("http://127.0.0.1:3031/#/atividade"); r3.wait_for_timeout(1800)
        r3.locator("main").get_by_role("button", name="Falhas em 24 h").click(); r3.wait_for_timeout(300)
        linhas = r3.locator("section:has(#falhas) details").count(); vezes = sum(int(m) - 1 for m in re.findall(r"(\d+) vezes seguidas", r3.locator("section:has(#falhas)").inner_text()))
        ok = len(at["falhas24"]) == f24 and linhas + vezes == f24 and r3.locator("section:has(#falhas) p.font-mono").first.is_hidden()
        print("ok   " if ok else "FALHA", "atividade: lista de falhas cobre as mesmas 24 h do topo; código do evento dobrado ->", f24, len(at["falhas24"]), linhas + vezes); ok or falhas.append("falhas 24 h")
        r3.close()
        # servidor cai com a tela aberta: a barra diz desde quando
        pg.set_viewport_size({"width": 1440, "height": 900}); pg.goto("http://127.0.0.1:3032/#/hoje"); pg.wait_for_timeout(1500)
        srv.terminate(); srv.wait(); pg.wait_for_timeout(8000)
        tem = pg.get_by_text("sem conexão desde").count() > 0
        print("ok   " if tem else "FALHA", "barra mostra 'sem conexão desde HH:MM' com o dado antigo na tela"); tem or falhas.append("sem conexão")
        pg.screenshot(path=f"{PRINTS}/11_sem_conexao_larga.png")
        b.close()
finally:
    srv.terminate(); sim.terminate()
print("FALHAS:", falhas or "nenhuma"); sys.exit(1 if falhas else 0)
