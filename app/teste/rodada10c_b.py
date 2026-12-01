# Rodada 10C · item B (D512): modo "Controle total" no compositor, na TELA. A régua do servidor está em teste/controle_total_teste.mjs.
#   B1 seletor com três modos; o terceiro diz o que libera e o que nunca libera; escolha do prazo
#   B2 ligar pede o texto exato (diálogo); cancelar não liga; a rota sem confirmação é recusada (428) e com texto errado também (409)
#   B3 selo no compositor com o tempo que resta, também em 390 px
#   B4 gravar, editar e mover na pasta permitida do ensaio SEM cartão; o turno diz por quê; Desfazer turno devolve tudo
#   B5 fuga por ".." recusada; terminal do app: comando seguro sem cartão; sudo, comando composto e download ABREM cartão com o motivo
#   B6 a conversa lê a tela de um terminal do app e a resposta diz de qual terminal leu (base do item C)
#   B7 desligar na tela; sair da conversa encerra o "até fechar a conversa"; o registro guarda a origem da janela que ligou
# TUDO simulado e sintético: ponte de ensaio (3062, KOEMA_UI_DADOS novo), motor de mentira (3063), Chrome SEM JANELA deste teste (9343, com
# conferência de identidade), tmux próprio, quadro/decisões/memória/eventos sintéticos. As pastas "permitidas" são as do ensaio, nunca as de quem roda.
# Uso: R10_DIR=<pasta de rascunho> python3 teste/rodada10c_b.py   (R10_SEM_BUILD=1 reaproveita o build; KOEMA_PRINTS troca a pasta das fotos)
import json, os, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10c"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR") or sys.exit("defina R10_DIR (pasta de rascunho desta rodada): este teste não escolhe pasta sozinho")
PR = os.path.realpath(f"{E}/b_{time.strftime('%H%M%S')}"); DADOS = f"{PR}/dados"; AREA = f"{DADOS}/Koema-area"; WORK = f"{DADOS}/work"; HUB = f"{PR}/hub"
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
casa = os.path.expanduser
koema = lambda: sorted(os.listdir(casa("~/.koema")))
def area(a=casa("~/Koema-area")):
    return sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_koema, antes_area, antes_padrao, antes_work = koema(), area(), TX.padrao(), [os.path.exists(casa(f"~/work/{n}")) for n in ("ct", "sub", "fora.md")]

if os.path.exists(casa("~/work/PAUSA_CARGA_PESADA")): sys.exit("PAUSA_CARGA_PESADA existe: nada pesado roda agora")
import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
for pasta in (AREA, f"{WORK}/sub", f"{HUB}/_estado", f"{E}/modelos", f"{PR}/chrome"): os.makedirs(pasta, exist_ok=True)
json.dump({"pendencias": [{"id": "p1", "texto": "PENDENCIA-SINTETICA-10C", "estado": "aberta"}], "frentes": []}, open(f"{HUB}/_estado/quadro.json", "w"))
open(f"{HUB}/nota_sintetica.md", "w").write("---\ntags: [reference]\ndate: 2026-11-13\n---\n# NOTA-SINTETICA-10C\n")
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
# sem KOEMA_HARNESS_RAIZ: em ensaio a pasta de trabalho e as pastas permitidas do Controle total ficam em <dados>/Koema-area e <dados>/work
AMB = {**TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": DADOS, "KOEMA_UI_DIST": f"{E}/dist-web",
    "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_INBOX_PORTA": "9", "KOEMA_INBOX_DIR": f"{PR}/inbox",
    "KOEMA_MODELOS_DIR": f"{PR}/modelos_estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{PR}/fluxos",
    "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": WORK, "KOEMA_PREDADOR_RAIZ": f"{PR}/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl",
    "KOEMA_UI_HUB": HUB, "KOEMA_UI_DECISOES": f"{PR}/decisoes_nao_existe.json", "KOEMA_UI_EVENTOS": f"{PR}/eventos.jsonl"}
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR), "SIM_WORK": WORK}, "motor.log")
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
        def foto(nome, larguras=((1280, 820), (390, 844))):
            for larg, alt in larguras:
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                    pg.screenshot(path=f"{OUT}/r10c_b_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(200)
        api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch('/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
        dlg = lambda: pg.get_by_role("alertdialog")
        proj = lambda s: api(f"h/sessao?id={s}&desde=999999999")[1]["projecoes"]
        def manda(texto):
            pg.locator("textarea[aria-label='Mensagem']").fill(texto); pg.keyboard.press("Enter")
        parado = lambda: proj(S)["status"] == "idle"
        def turno(texto):
            n = len(proj(S)["turnos"]); manda(texto)
            return espera(lambda: len(proj(S)["turnos"]) > n and parado(), 20)
        botao_modo = lambda: pg.get_by_title("O que a Koema pode fazer nesta conversa")
        selo = lambda: pg.locator("[data-selo-controle]")
        painel = lambda: pg.get_by_role("dialog", name="Permissão desta conversa")
        tela_term = lambda nome: TX.tmux("capture-pane", "-p", "-t", f"={nome}:").stdout

        pg.goto(f"{B}/#/hoje"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1200)
        hoje = api("hoje")[1]
        confere("ISO: 'hoje' lê o quadro SINTÉTICO e a fonte declarada fica na pasta do ensaio", str((hoje.get("fontes") or {}).get("quadro", "")).startswith(PR) and "PENDENCIA-SINTETICA-10C" in json.dumps(hoje, ensure_ascii=False))
        est = api("h/estado")[1]
        confere("ISO: as pastas permitidas do Controle total são as do ENSAIO (nenhuma de quem roda)", est.get("controle", {}).get("pastas") == [AREA, WORK] and est["controle"]["disponivel"] is True, est.get("controle"))

        # ---------- B1: seletor ----------
        S = api("h/sessao/nova", {})[1]["sessao"]
        pg.goto(f"{B}/#/conversa/{S}"); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
        botao_modo().click(); painel().wait_for(timeout=8000)
        radios = painel().get_by_role("radio"); nomes = [radios.nth(i).inner_text() for i in range(radios.count())]
        confere("B1: o seletor tem três modos, com 'Só leitura' marcado por padrão", radios.count() == 3 and [n.split("\n")[0] for n in nomes] == ["Só leitura", "Escreve com aprovação", "Controle total"] and radios.nth(0).get_attribute("aria-checked") == "true" and radios.nth(2).get_attribute("aria-checked") == "false", [n.split("\n")[0] for n in nomes])
        t3 = nomes[2] if len(nomes) > 2 else ""
        confere("B1: a linha do Controle total diz o que libera e o que NUNCA libera", all(x in t3 for x in ("Sem pedir", "Nunca libera", "sudo", "publicar", "instalar ou baixar", "credencial", "produção do app", "terminais do app")), t3[:200].replace("\n", " | "))
        opcoes = painel().locator("select option").all_inner_texts()
        confere("B1: escolha do prazo: até fechar a conversa (padrão), 1 hora, 8 horas, até fechar o app", opcoes == ["até fechar a conversa", "1 hora", "8 horas", "até fechar o app"] and painel().locator("select").input_value() == "conversa", opcoes)
        foto("b1_seletor")

        # ---------- B2: ligar em dois tempos ----------
        if painel().count() == 0: botao_modo().click(); painel().wait_for(timeout=8000)
        painel().locator("select").select_option("1h"); radios.nth(2).click(); dlg().wait_for(timeout=8000)
        txt = dlg().inner_text()
        confere("B2: ligar abre o diálogo com o texto do servidor: prazo, pastas do ensaio e o que sempre pede cartão", all(x in txt for x in ("1 hora", WORK, "Sempre com cartão", "sudo", "confidencial", "Desfazer turno")), txt[:160].replace("\n", " | "))
        foto("b2_confirmar")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
        confere("B2: cancelar o diálogo NÃO liga (servidor: só leitura; sem selo)", proj(S)["modo"] == "leitura" and selo().count() == 0)
        st1, r1 = api("h/modo", {"sessao": S, "modo": "controle_total", "prazo": "1h"}); st2, _ = api("h/modo", {"sessao": S, "modo": "controle_total", "prazo": "1h", "confirmacao": "sim, pode"})
        confere("B2: pela rota, ligar sem confirmação é recusado (428 com o texto) e com texto errado também (409); nada ligou", st1 == 428 and "Ligar o Controle total" in r1.get("resumo", "") and st2 == 409 and proj(S)["modo"] == "leitura", (st1, st2))
        botao_modo().click(); painel().wait_for(timeout=8000); painel().locator("select").select_option("1h"); painel().get_by_role("radio").nth(2).click(); dlg().wait_for(timeout=8000)
        dlg().get_by_role("button", name="Ligar Controle total").click()
        confere("B2: confirmado, o servidor registra o modo com prazo de 1 h", espera(lambda: proj(S)["modo"] == "controle_total", 10) and abs(proj(S)["controle"]["ate"] - proj(S)["controle"]["desde"] - 3600_000) < 5000)

        # ---------- B3: selo ----------
        confere("B3: selo no compositor com o tempo que resta", espera(lambda: selo().count() == 1 and "Controle total" in selo().inner_text() and ("resta 1 h" in selo().inner_text() or "resta 60 min" in selo().inner_text() or "resta 59 min" in selo().inner_text()), 10), selo().inner_text() if selo().count() else None)
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300); cx = selo().bounding_box()
        confere("B3: em 390 px o selo continua visível e dentro da janela", bool(cx) and cx["x"] >= 0 and cx["x"] + cx["width"] <= 390 and cx["width"] > 60, cx)
        pg.set_viewport_size({"width": 1280, "height": 820})
        foto("b3_selo")

        # ---------- B4: arquivo sem cartão e desfazer ----------
        confere("B4: gravar, editar e mover na pasta permitida do ensaio terminam SEM cartão", turno("grave no work") and not [a for a in proj(S)["aprovacoes"]] and le(f"{WORK}/ct/movida.md") == "linha um\nlinha 2\n" and not os.path.exists(f"{WORK}/ct/nota.md"), le(f"{WORK}/ct/movida.md"))
        aviso = pg.locator("[data-sem-cartao=controle]")
        confere("B4: o turno diz por que passou sem cartão (Controle total, 3 ações)", espera(lambda: aviso.count() > 0 and "3 ações" in aviso.last.inner_text(), 10), aviso.last.inner_text() if aviso.count() else None)
        traj = api(f"h/trajetoria?id={S}")[1]
        confere("B4: a trajetória registra as três escritas como automáticas por Controle total", [a["por"] for t in traj.get("turnos", []) for a in t.get("automaticas", [])] == ["controle_total"] * 3)
        foto("b4_sem_cartao")
        pg.get_by_role("region", name="Arquivos alterados neste turno").last.get_by_role("button", name="Desfazer turno").click(); dlg().wait_for(timeout=8000)
        td = dlg().inner_text(); dlg().get_by_role("button", name="Desfazer turno").click()
        confere("B4: Desfazer turno devolve tudo (o criado e movido some dos dois lugares)", espera(lambda: not os.path.exists(f"{WORK}/ct/movida.md") and not os.path.exists(f"{WORK}/ct/nota.md"), 10) and "movida.md" in td, td[:200].replace("\n", " | "))
        espera(parado, 10)

        # ---------- B5: fuga e terminal ----------
        confere("B5: fuga por '..' é recusada pelo servidor, sem cartão e sem arquivo", turno("fuja") and not os.path.exists(f"{DADOS}/fora.md") and "fora das pastas permitidas" in json.dumps(proj(S)["chamadas"][-1], ensure_ascii=False) and not [a for a in proj(S)["aprovacoes"]])
        st, pv = api("o2/terminal/abrir", {"lancador": "shell", "pasta": WORK}); st, ab = api("o2/terminal/abrir", {"lancador": "shell", "pasta": WORK, "confirmacao": pv.get("resumo")}); T = ab.get("sessao", "")
        confere("B5 (preparo): terminal do app aberto no tmux do ENSAIO, dentro da pasta permitida", st == 200 and T.startswith("kapp-teste-") and T in TX.sessoes() and T not in TX.padrao(), T)
        espera(lambda: TX.tmux("display-message", "-p", "-t", f"={T}:", "#{pane_current_path}").stdout.strip() == WORK, 10) # o shell leva um instante para entrar na pasta
        # Onda núcleo 2 (aperto): NADA do que vai ao shell do dono passa sem cartão, nem o comando que o classificador reconhece como seguro
        manda(f"no terminal {T} rode a lista"); cartao().wait_for(timeout=15000); tc = cartao().inner_text()
        confere("B5 (núcleo 2): até o comando seguro (ls -la) ABRE cartão no terminal do dono, com o motivo", "pede cartão mesmo em Controle total" in tc and "ls -la" in tc and "todo envio ao terminal do dono pede cartão" in tc, tc[:300].replace("\n", " | "))
        cartao().get_by_role("button", name="Negar", exact=True).click(); espera(parado, 15)
        confere("B5 (núcleo 2): negado, 'ls -la' não chegou ao terminal", "ls -la" not in tela_term(T))
        for palavra, motivo, comando in (("sudo", "sudo", "sudo ls"), ("composto", "composto", "rm -rf sub"), ("baixe", "instala ou baixa", "curl")):
            manda(f"no terminal {T} {palavra}"); cartao().wait_for(timeout=15000); tc = cartao().inner_text()
            botoes = [b.strip() for b in cartao().get_by_role("button").all_inner_texts()]
            confere(f"B5: '{comando}' ABRE cartão mesmo em Controle total, com o motivo, e só deixa negar ou aprovar uma vez", "pede cartão mesmo em Controle total" in tc and motivo in tc and comando in tc and "Nesta sessão" not in botoes and "Sempre" not in botoes and "Uma vez" in botoes, botoes)
            if palavra == "sudo": foto("b5_cartao_sudo")
            cartao().get_by_role("button", name="Negar", exact=True).click(); espera(parado, 15)
            confere(f"B5: negado, '{comando}' não chegou ao terminal", comando not in tela_term(T))

        # ---------- B6: ler a tela do terminal ----------
        ok6 = turno(f"leia o terminal {T}"); ult = proj(S)["mensagens"][-1]["texto"]; ch = proj(S)["chamadas"][-1]
        confere("B6: a conversa lê a tela do terminal do app e a resposta diz de qual terminal leu", ok6 and T in ult and "aberto por você no app" in ult and ch.get("resumo") == f"lido do terminal {T} (aberto por você no app)" and proj(S)["contaminada"] is True, ult)
        manda(f"no terminal {T} rode a lista"); cartao().wait_for(timeout=15000)
        confere("B6 (núcleo 2): depois de ler conteúdo de fora, o envio ao terminal continua pedindo cartão (só 'negar' e 'uma vez')", "Nesta sessão" not in [b.strip() for b in cartao().get_by_role("button").all_inner_texts()])
        cartao().get_by_role("button", name="Negar", exact=True).click(); espera(parado, 15)

        # ---------- C1: botão da tela Terminal leva o terminal para a conversa (sem foto: a tela do shell mostra o prompt de quem roda) ----------
        pg.goto(f"{B}/#/terminal/{T}"); perg = pg.locator("[data-perguntar]"); perg.wait_for(timeout=20000); perg.click()
        campo = pg.locator("textarea[aria-label='Mensagem']"); campo.wait_for(timeout=10000)
        confere("C1: 'Perguntar à Koema sobre este terminal' abre conversa NOVA com o terminal citado no campo", pg.evaluate("location.hash").startswith("#/conversa") and T in campo.input_value() and "aberto por mim no app" in campo.input_value(), campo.input_value()[:120])
        campo.press("End"); campo.type("diga o que há nela"); pg.keyboard.press("Enter")
        resp = pg.get_by_text(f"Li a tela do terminal {T}")
        confere("C1: enviada, a Koema lê a tela daquele terminal (conversa em só leitura) e a resposta diz de qual terminal leu", espera(lambda: resp.count() > 0, 20), None)
        confere("C1: o Controle total da primeira conversa (prazo de 1 h) continua valendo só nela", proj(S)["modo"] == "controle_total")
        pg.goto(f"{B}/#/conversa/{S}"); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000); espera(lambda: selo().count() == 1, 10)

        # ---------- B7: desligar, fim da conversa, registro ----------
        selo().click(); painel().wait_for(timeout=8000)
        confere("B7: com o modo ligado o painel mostra desde quando, o prazo, o que resta e 'Desligar agora'", "Ligado às" in painel().inner_text() and "1 hora" in painel().inner_text() and painel().get_by_role("button", name="Desligar agora").count() == 1)
        painel().get_by_role("button", name="Desligar agora").click()
        confere("B7: desligado na tela, a conversa volta ao modo anterior e o selo some", espera(lambda: proj(S)["modo"] == "leitura" and selo().count() == 0, 10) and "desligado na tela" in (proj(S).get("controle_fim") or {}).get("motivo", ""))
        botao_modo().click(); painel().wait_for(timeout=8000)
        confere("B7: o painel diz quando e por que o Controle total terminou", "O Controle total terminou às" in painel().inner_text(), painel().inner_text()[-120:].replace("\n", " | "))
        foto("b7_desligado")
        if painel().count() == 0: botao_modo().click(); painel().wait_for(timeout=8000)
        painel().locator("select").select_option("conversa"); painel().get_by_role("radio").nth(2).click(); dlg().wait_for(timeout=8000); dlg().get_by_role("button", name="Ligar Controle total").click()
        confere("B7 (preparo): ligado de novo, agora 'até fechar a conversa'", espera(lambda: proj(S)["modo"] == "controle_total" and proj(S)["controle"]["prazo"] == "conversa", 10))
        S2 = api("h/sessao/nova", {})[1]["sessao"]; pg.goto(f"{B}/#/conversa/{S2}"); pg.wait_for_timeout(1500)
        confere("B7: sair da conversa encerra o Controle total dela; a outra conversa nasce em só leitura, sem selo", espera(lambda: proj(S)["modo"] == "leitura", 10) and "conversa foi fechada" in proj(S)["controle_fim"]["motivo"] and proj(S2)["modo"] == "leitura" and selo().count() == 0, proj(S).get("controle_fim"))
        ev = [json.loads(l) for l in (le(f"{DADOS}/harness/sessoes/{S}.jsonl") or "").splitlines() if l.strip()]
        liga = [e for e in ev if e["type"] == "session.meta" and e["payload"].get("mode") == "controle_total"]
        esc = [json.loads(l) for l in (le(f"{DADOS}/escritas.jsonl") or "").splitlines() if l.strip()]
        notas = [n for n in esc if n.get("rota") == "/api/k/h/modo" and n.get("status") == 200 and "controle_total" in n.get("feito", "")]
        confere("B7: ligar fica no registro da conversa e no registro de escritas, com a origem da janela (id e tipo) e as pastas", len(liga) == 2 and all(e["origin"] == "tela" and e["payload"]["origem"]["tipo"] == "automação" and e["payload"]["origem"]["id"] != "sem-id" and e["payload"]["pastas"] == [AREA, WORK] for e in liga)
                and len(notas) == 2 and all(n["origem"]["id"] == liga[0]["payload"]["origem"]["id"] for n in notas), [(e["payload"]["prazo"], e["payload"]["origem"]["tipo"]) for e in liga])
        confere("nenhum erro de script nas telas visitadas", not erros, erros[:3])
        pg.close()
finally:
    for p in filhos: derruba(p)
    time.sleep(1)
    TX.derruba()
    confere("TMUX: o servidor PADRÃO não ganhou nenhuma sessão de teste e não perdeu nenhuma das que tinha", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), sorted(antes_padrao))
    confere("no fim: ponte, motor simulado e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
    confere("no fim: ~/.koema com a mesma lista de antes, ~/Koema-area intocada e nada deste teste em ~/work", koema() == antes_koema and area() == antes_area and [os.path.exists(casa(f"~/work/{n}")) for n in ("ct", "sub", "fora.md")] == antes_work)
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10c_b_*  ·  pasta desta rodada: {PR}")
sys.exit(1 if falhas else 0)
