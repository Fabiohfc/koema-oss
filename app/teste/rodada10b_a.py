# Rodada 10B · item A (A8 a A11: defeitos achados em produção na rodada 9) e as variáveis de ensaio novas. Uma conferência (ou mais) por item.
#   A8  cartão aberto numa janela e respondido de OUTRA: a tela pergunta, o servidor só aceita com a confirmação, e o registro guarda a origem.
#   A9  "arquivos alterados": o nome do arquivo abre a diferença (linhas que saíram e entraram).
#   A10 "Desfazer turno" com um arquivo mexido por fora: prévia com VOLTA / NÃO VOLTA, desfazer parcial; com tudo mexido, a lista fica na tela.
#   A11 passo vazio: uma nova tentativa automática; se repetir, o erro traz o motivo medido na dobra técnica.
#   ISO quadro, decisões, memória e eventos SINTÉTICOS (KOEMA_UI_HUB, KOEMA_UI_DECISOES, KOEMA_UI_EVENTOS): nenhuma foto com dado do dono.
# TUDO simulado: ponte de ensaio (3062, KOEMA_UI_DADOS novo), motor de mentira (3063), Chrome SEM JANELA deste teste (9343), tmux próprio.
# Uso: python3 teste/rodada10b_a.py   (R10_SEM_BUILD=1 reaproveita o build; KOEMA_PRINTS troca a pasta das fotos)
import json, os, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10b"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR") or sys.exit("defina R10_DIR (pasta de rascunho desta rodada): este teste não escolhe pasta sozinho")
PR = os.path.realpath(f"{E}/a_{time.strftime('%H%M%S')}"); DADOS = f"{PR}/dados"; AREA = f"{PR}/Koema-area"; HUB = f"{PR}/hub"
PONTE, MOTOR, CDP = 3062, 3063, 9343
B = f"http://127.0.0.1:{PONTE}"
falhas, filhos = [], []
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
def livre(porta):
    with socket.socket() as s: return s.connect_ex(("127.0.0.1", porta)) != 0
def espera(fn, seg=20):
    fim = time.time() + seg
    while time.time() < fim:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.2)
    return False
le = lambda arq: open(arq, encoding="utf-8").read() if os.path.exists(arq) else None
koema = lambda: sorted(os.listdir(os.path.expanduser("~/.koema")))
def area(a=os.path.expanduser("~/Koema-area")):
    return sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_koema, antes_area, antes_padrao = koema(), area(), TX.padrao()

if os.path.exists(os.path.expanduser("~/work/PAUSA_CARGA_PESADA")): sys.exit("PAUSA_CARGA_PESADA existe: nada pesado roda agora")
import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
for pasta in (DADOS, AREA, f"{HUB}/_estado", f"{PR}/terminal", f"{E}/modelos", f"{PR}/chrome"): os.makedirs(pasta, exist_ok=True)
# fontes sintéticas: um quadro com UMA pendência de mentira, uma nota de memória de mentira, eventos vazios, nenhuma decisão
json.dump({"pendencias": [{"id": "p1", "texto": "PENDENCIA-SINTETICA-10B", "estado": "aberta"}], "frentes": []}, open(f"{HUB}/_estado/quadro.json", "w"))
open(f"{HUB}/nota_sintetica.md", "w").write("---\ntags: [reference]\ndate: 2026-11-13\n---\n# NOTA-SINTETICA-10B\n")
open(f"{PR}/eventos.jsonl", "w").write(""); json.dump({}, open(f"{DADOS}/raizes.json", "w"))
if not os.path.exists(f"{E}/modelos/routing-policy.json"): subprocess.run(["node", "teste/modelos_ensaio.mjs", f"{E}/modelos"], cwd=RAIZ, check=True)
if os.environ.get("R10_SEM_BUILD") != "1" or not os.path.exists(f"{E}/dist-web/index.html"):
    subprocess.run(["npx", "vite", "build", "--config", "vite.web.config.ts", "--outDir", f"{E}/dist-web"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)

def sobe(cmd, env, log):
    p = subprocess.Popen(cmd, cwd=RAIZ, env={**os.environ, **env}, stdout=open(f"{PR}/{log}", "a"), stderr=subprocess.STDOUT, start_new_session=True); filhos.append(p); return p
def derruba(p):
    try: os.killpg(p.pid, signal.SIGTERM)
    except ProcessLookupError: pass
    try: p.wait(timeout=8)
    except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.wait(timeout=5)
AMB = {**TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": DADOS, "KOEMA_UI_DIST": f"{E}/dist-web",
    "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": AREA, "KOEMA_INBOX_PORTA": "9", "KOEMA_INBOX_DIR": f"{PR}/inbox",
    "KOEMA_MODELOS_DIR": f"{PR}/modelos_estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{PR}/fluxos",
    "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": f"{PR}/terminal", "KOEMA_PREDADOR_RAIZ": f"{PR}/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl",
    "KOEMA_UI_HUB": HUB, "KOEMA_UI_DECISOES": f"{PR}/decisoes_nao_existe.json", "KOEMA_UI_EVENTOS": f"{PR}/eventos.jsonl"}
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR)}, "motor.log")
    sobe(["node", "servidor/koema-ui.mjs"], AMB, "ponte.log")
    if not espera(lambda: not livre(PONTE) and not livre(MOTOR)): sys.exit("ponte ou motor simulado não subiram: veja os .log na pasta desta rodada")
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={PR}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log")
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={PR}/chrome" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere(f"a porta {CDP} é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit(f"a porta {CDP} não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]
        pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        def foto(nome, pagina=None, larguras=((1280, 820), (390, 844))):
            q = pagina or pg
            for larg, alt in larguras:
                q.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    q.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); q.wait_for_timeout(300)
                    q.screenshot(path=f"{OUT}/r10b_a_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = q.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
            q.set_viewport_size({"width": 1280, "height": 820}); q.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); q.wait_for_timeout(200)
        api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch('/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        cartao = lambda q: q.get_by_role("group", name="Pedido de aprovação")
        dlg = lambda q: q.get_by_role("alertdialog")
        def manda(texto):
            pg.locator("textarea[aria-label='Mensagem']").fill(texto); pg.keyboard.press("Enter")
        def parado(): return api(f"h/sessao?id={S}&desde=0")[1]["projecoes"]["status"] == "idle"
        registro = lambda: [json.loads(l) for l in (le(f"{DADOS}/harness/aprovacoes.jsonl") or "").splitlines() if l.strip()]

        # ---------- ISO: fontes sintéticas ----------
        pg.goto(f"{B}/#/hoje"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1500)
        hoje = api("hoje")[1]
        confere("ISO: 'hoje' lê o quadro SINTÉTICO (pendência de mentira) e nenhuma decisão; a fonte declarada fica na pasta do ensaio",
                not hoje.get("decisoes") and str((hoje.get("fontes") or {}).get("quadro", "")).startswith(PR) and "PENDENCIA-SINTETICA-10B" in json.dumps(hoje, ensure_ascii=False), (hoje.get("fontes"), len(hoje.get("pendencias", []))))
        mem = api("memoria?q=sintetica")[1]
        confere("ISO: a busca de memória lê o hub SINTÉTICO (fonte na pasta do ensaio)", str(mem.get("fonte", "")).startswith(PR), mem.get("fonte"))
        foto("iso_hoje")

        # ---------- A8: dois clientes ----------
        st, nova = api("h/sessao/nova", {}); S = nova.get("sessao"); api("h/modo", {"sessao": S, "modo": "escrita_aprovada"})
        pg.goto(f"{B}/#/conversa/{S}"); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
        manda("crie dois arquivos"); cartao(pg).wait_for(timeout=15000)
        pg2 = ctx.new_page(); pg2.set_viewport_size({"width": 1280, "height": 820}); pg2.goto(f"{B}/#/conversa/{S}"); cartao(pg2).wait_for(timeout=15000)
        cartao(pg2).get_by_role("button", name="Uma vez", exact=True).click(); dlg(pg2).wait_for(timeout=8000)
        txt = dlg(pg2).inner_text()
        confere("A8: respondendo de OUTRA janela, a tela pergunta antes (diz a conversa e quem abriu) e nada é gravado ainda",
                "aberto em outra janela" in txt and "crie dois arquivos" in txt and "automação" in txt and not os.path.exists(f"{AREA}/par/a.txt"), txt[:160].replace("\n", " | "))
        foto("a8_outra_janela", pg2)
        dlg(pg2).get_by_role("button", name="Responder daqui mesmo").click()
        confere("A8: confirmado, o primeiro arquivo é gravado", espera(lambda: os.path.exists(f"{AREA}/par/a.txt"), 10))
        pg2.close()
        cartao(pg).get_by_role("button", name="Uma vez", exact=True).wait_for(timeout=10000); cartao(pg).get_by_role("button", name="Uma vez", exact=True).click()
        confere("A8: a janela que abriu o pedido responde sem pergunta extra e o segundo arquivo é gravado", espera(lambda: os.path.exists(f"{AREA}/par/b.txt"), 10) and dlg(pg).count() == 0)
        resp = [r for r in registro() if r.get("tipo") == "resposta"]
        o1, o2 = (resp[0].get("origem") or {}), (resp[1].get("origem") or {}) if len(resp) > 1 else {}
        confere("A8: o registro de aprovação guarda a origem de cada resposta: ids diferentes, tipo 'automação' (Chrome sem janela), e só a de fora leva a marca",
                len(resp) == 2 and o1.get("id") and o2.get("id") and o1["id"] != o2["id"] and o1.get("tipo") == o2.get("tipo") == "automação" and o1.get("fora_da_conversa") is True and "fora_da_conversa" not in o2,
                [{k: (v[:6] + "…" if k == "id" else v) for k, v in o.items()} for o in (o1, o2)])
        espera(parado, 15)

        # ---------- A9: diferença por arquivo ----------
        manda("segunda versão: dois arquivos")
        for _ in range(2):
            cartao(pg).get_by_role("button", name="Uma vez", exact=True).wait_for(timeout=15000); cartao(pg).get_by_role("button", name="Uma vez", exact=True).click(); pg.wait_for_timeout(700)
        confere("A9 (preparo): o segundo turno substituiu os dois arquivos", espera(lambda: "versão 2 do b" in (le(f"{AREA}/par/b.txt") or ""), 10) and espera(parado, 15))
        secao = pg.get_by_role("region", name="Arquivos alterados neste turno").last
        secao.get_by_role("button", name="par/a.txt").click()
        dif = pg.get_by_role("region", name="Diferença de par/a.txt").last; dif.get_by_text("linhas a mais").wait_for(timeout=8000)
        t = dif.inner_text()
        confere("A9: o nome do arquivo é um botão e abre a diferença: o que saiu, o que entrou, a contagem e o estado",
                "2 linhas a mais, 1 a menos" in t and "como o turno deixou" in t and "versão 1 do a" in t and "versão 2 do a" in t and "linha nova" in t, t[:200].replace("\n", " | "))
        cores = dif.evaluate("e => [...e.querySelectorAll('pre > span')].map(s => [s.textContent.trim().slice(0, 1), getComputedStyle(s).color])")
        confere("A9: linha que saiu e linha que entrou têm cor diferente E sinal escrito (não depende só da cor)", len({c for s, c in cores if s in '+-'}) == 2 and {s for s, _ in cores} >= {'+', '-'}, cores[:4])
        foto("a9_diferenca")

        # ---------- A10: desfazer parcial ----------
        open(f"{AREA}/par/b.txt", "w").write("mexido por fora\n")
        secao.get_by_role("button", name="Desfazer turno").click(); dlg(pg).wait_for(timeout=8000); t = dlg(pg).inner_text()
        confere("A10: a prévia traz as DUAS listas: VOLTA (a.txt) e NÃO VOLTA (b.txt, com o motivo)",
                "1 de 2 arquivos voltam" in t and "VOLTA:" in t and "NÃO VOLTA:" in t and "a.txt: volta à versão anterior" in t and "b.txt: não volta: mudou por fora" in t, t[:260].replace("\n", " | "))
        foto("a10_previa_parcial")
        dlg(pg).get_by_role("button", name="Desfazer o que volta").click()
        confere("A10: confirmado, o intacto voltou à versão 1 e o mexido por fora ficou como estava", espera(lambda: "versão 1 do a" in (le(f"{AREA}/par/a.txt") or ""), 10) and le(f"{AREA}/par/b.txt") == "mexido por fora\n")
        confere("A10: o turno diz 'desfeito em parte: 1 de 2 não voltou' e o arquivo que ficou mostra o motivo", espera(lambda: "desfeito em parte: 1 de 2 não voltou" in secao.inner_text() and "não volta: mudou por fora" in secao.inner_text(), 8), secao.inner_text()[:200].replace("\n", " | "))
        foto("a10_desfeito_em_parte")
        open(f"{AREA}/par/a.txt", "w").write("também mexido por fora\n")
        pg.get_by_role("region", name="Arquivos alterados neste turno").first.get_by_role("button", name="Desfazer turno").click(); dlg(pg).wait_for(timeout=8000); t = dlg(pg).inner_text()
        confere("A10: com TODOS mexidos por fora, a lista com o motivo fica na tela (não é aviso que some) e nada é desfeito",
                "Nada deste turno pode voltar" in t and "NÃO VOLTA:" in t and "a.txt" in t and "b.txt" in t and dlg(pg).get_by_role("button", name="Desfazer").count() == 0, t[:200].replace("\n", " | "))
        foto("a10_nada_volta", larguras=((1280, 820),))
        dlg(pg).get_by_role("button", name="Entendi").click(); dlg(pg).wait_for(state="detached", timeout=8000)
        confere("A10: nada foi tocado no disco", le(f"{AREA}/par/a.txt") == "também mexido por fora\n" and le(f"{AREA}/par/b.txt") == "mexido por fora\n")

        # ---------- A11: passo vazio ----------
        manda("vazio uma vez");
        confere("A11: vazio na primeira tentativa → o harness tenta de novo sozinho e a resposta aparece, sem erro na tela",
                espera(lambda: pg.get_by_text("Respondi na segunda tentativa").count() > 0, 15) and pg.get_by_text("terminou sem devolver resposta").count() == 0)
        espera(parado, 10)
        manda("sempre vazio"); alerta = pg.get_by_text("terminou sem devolver resposta, mesmo depois de uma nova tentativa automática")
        confere("A11: vazio duas vezes → o erro diz que já houve nova tentativa", espera(lambda: alerta.count() > 0, 15))
        tec = pg.locator("[role=alert] details[data-tecnico]").last; tec.locator("summary").click(); t = tec.inner_text()
        confere("A11: a dobra 'Detalhe técnico' traz o motivo MEDIDO (só raciocínio), as tentativas e a parada do motor", "só raciocinou" in t and "Tentativas: 2" in t and "tokens gerados: 50" in t and "stop" in t, t[:200].replace("\n", " | "))
        ev = [json.loads(l) for l in (le(f"{DADOS}/harness/sessoes/{S}.jsonl") or "").splitlines() if l.strip()]
        vz = [e for e in ev if e["type"] == "step.empty"]
        confere("A11: o registro da conversa tem um evento por passo vazio (1 no turno recuperado, 2 no que falhou)", [e["payload"]["tentativa"] for e in vz] == [1, 1, 2], [e["payload"]["tentativa"] for e in vz])
        foto("a11_vazio")

        hub_real = os.path.expanduser("~/.claude/koema-memory")
        confere("ISO: nenhuma resposta de leitura desta sessão citou o hub real do dono como fonte", hub_real not in json.dumps([api("hoje")[1], api("memoria?q=a")[1]]))
        confere("nenhum erro de script nas telas visitadas", not erros, erros[:3])
        pg.close()
finally:
    for p in filhos: derruba(p)
    time.sleep(1)
    TX.derruba()
    confere("TMUX: o servidor PADRÃO não ganhou nenhuma sessão de teste e não perdeu nenhuma das que tinha", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), sorted(antes_padrao))
    confere("no fim: ponte, motor simulado e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
    confere("no fim: ~/.koema com a mesma lista de antes e ~/Koema-area intocada", koema() == antes_koema and area() == antes_area)
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10b_a_*  ·  pasta desta rodada: {PR}")
sys.exit(1 if falhas else 0)
