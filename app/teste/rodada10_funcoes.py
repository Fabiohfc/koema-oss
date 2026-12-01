# Rodada 10 · item 4 · tela para o que já tinha servidor. Uma conferência (ou mais) por função, com o id no nome:
#   F06 nuvem na conversa (só confere o que o item 1 entregou) · F34 arquivos: editar, criar, mover, lixeira · F44 microfone · F68 microfone na
#   faixa do topo · F45 câmera · F46 leitura de tela · S15 Sentidos e voz · F51 verificar com uma inferência real · F58a reconectar o WhatsApp ·
#   S02 Perfil · F54 sonda de integrações · S17 Plugins nas Configurações · F61 selo gateway/brain.
# TUDO com efeito simulado: ponte de ensaio (3062, KOEMA_UI_DADOS numa pasta nova desta rodada), motor simulado (3063), WhatsApp de mentira
# (3064), gateway de mentira (3065), Chrome SEM JANELA deste teste (9343, sem permissão de microfone nem câmera). Sentido nenhum abre
# dispositivo; arquivo só em pasta do rascunho; nenhum serviço de verdade é tocado (systemctl só em leitura, para provar que nada mudou).
# Fotos em prints/rodada10/r10_4_*: 1280 e 390 px, claro e escuro.
# Uso: python3 teste/rodada10_funcoes.py   (R10_SEM_BUILD=1 reaproveita o build)
import hashlib, json, os, re, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX  # servidor tmux PRÓPRIO do ensaio (a ponte de ensaio nunca fala com o padrão)
antes_padrao = TX.padrao()
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/rodada10")
PR = os.path.realpath(f"{E}/funcoes_{time.strftime('%H%M%S')}"); DADOS = f"{PR}/dados"; ESC = f"{PR}/escrita"; LEI = f"{PR}/leitura"  # pasta nova a cada rodada; nada é apagado
PONTE, MOTOR, DAEMON, GATEWAY, CDP = 3062, 3063, 3064, 3065, 9343
B = f"http://127.0.0.1:{PONTE}"
falhas, filhos = [], []
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
def livre(porta):
    with socket.socket() as s: return s.connect_ex(("127.0.0.1", porta)) != 0
def espera(fn, seg=20):
    fim = time.time() + seg
    while time.time() < fim:
        if fn(): return True
        time.sleep(0.2)
    return False
koema = lambda: sorted(os.listdir(os.path.expanduser("~/.koema")))
def area(a=os.path.expanduser("~/Koema-area")):  # retrato de ~/Koema-area: a pasta e cada item (nome, tamanho, data); None = não existe
    return [(".", 0, os.lstat(a).st_mtime_ns)] + sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_size, os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_area = area()
le = lambda arq: open(arq, encoding="utf-8").read() if os.path.exists(arq) else ""
linhas = lambda arq: [json.loads(l) for l in le(arq).splitlines() if l.strip()]
sha12 = lambda t: hashlib.sha256(t.encode()).hexdigest()[:12]
# leitura do estado dos serviços de verdade (só `show`): no fim tem de estar igual
servico = lambda u: subprocess.run(["systemctl", "--user", "show", u, "-p", "ActiveState", "-p", "MainPID", "-p", "ActiveEnterTimestamp"], capture_output=True, text=True).stdout
antes_koema, antes_wa, antes_cam = koema(), servico("koema-whatsapp.service"), servico("koema-camera-ia.service")

import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, DAEMON, GATEWAY, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
if not os.path.exists(f"{E}/falsos/claude"): sys.exit("faltam os programas falsos de assinatura: rode antes python3 teste/rodada10_assinaturas.py")
for pasta in ("Koema-area", "terminal", "modelos", "fluxos", "inbox", "chrome"): os.makedirs(f"{E}/{pasta}", exist_ok=True)
for pasta in (DADOS, f"{ESC}/sub", LEI): os.makedirs(pasta)
open(f"{E}/token", "w").write("token-de-ensaio")
open(f"{ESC}/nota.md", "w").write("# Nota de ensaio\n\nlinha original\n"); open(f"{ESC}/config.txt", "w").write("servidor = exemplo\ntoken = abcdefghijklmnop\n"); open(f"{LEI}/so_leitura.txt", "w").write("este arquivo fica fora da pasta de escrita\n")
json.dump({"escrita": ESC, "leitura": LEI}, open(f"{DADOS}/raizes.json", "w"))
open(f"{DADOS}/whatsapp_daemon.log", "w").write("2026-11-12T10:00:00.000Z desconectado: ensaio\n")
if not os.path.exists(f"{E}/modelos/routing-policy.json"): subprocess.run(["node", "teste/modelos_ensaio.mjs", f"{E}/modelos"], cwd=RAIZ, check=True)
if os.environ.get("R10_SEM_BUILD") != "1" or not os.path.exists(f"{E}/dist-web/index.html"):
    subprocess.run(["npx", "vite", "build", "--config", "vite.web.config.ts", "--outDir", f"{E}/dist-web"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)

def sobe(cmd, env, log):
    p = subprocess.Popen(cmd, cwd=RAIZ, env={**os.environ, **env}, stdout=open(f"{PR}/{log}", "w"), stderr=subprocess.STDOUT, start_new_session=True); filhos.append(p); return p
def derruba(p):
    try: os.killpg(p.pid, signal.SIGTERM)
    except ProcessLookupError: pass
    try: p.wait(timeout=8)
    except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.wait(timeout=5)
AMB = {**TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": DADOS, "KOEMA_UI_DIST": f"{E}/dist-web",
    "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": f"{E}/Koema-area", "KOEMA_GATEWAY_PORT": str(GATEWAY),
    "KOEMA_INBOX_PORTA": str(DAEMON), "KOEMA_INBOX_TOKEN": f"{E}/token", "KOEMA_INBOX_DIR": f"{E}/inbox",
    "KOEMA_MODELOS_DIR": f"{E}/modelos/estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{E}/fluxos",
    "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": f"{E}/terminal", "KOEMA_ASSINATURAS_BIN": f"{E}/falsos", "KOEMA_ASSINATURAS_BASE": f"{E}/assin-base",
    "KOEMA_PREDADOR_RAIZ": f"{PR}/area/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl"}
daemon = lambda rota="status": json.loads(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{DAEMON}/{rota}", data=b"{}"), timeout=5).read())
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR)}, "motor.log")
    sobe(["node", "teste/daemon_simulado.mjs"], {"DAEMON_PORTA": str(DAEMON)}, "daemon.log")
    sobe(["node", "teste/gateway_simulado.mjs"], {"GW_PORTA": str(GATEWAY)}, "gateway.log")
    ponte = sobe(["node", "servidor/koema-ui.mjs"], {**AMB, "KOEMA_UI_RAIZES_ESCRITA": ESC}, "ponte.log")
    if not espera(lambda: not livre(PONTE) and not livre(DAEMON) and not livre(GATEWAY) and not livre(MOTOR)): sys.exit("ponte ou simulados não subiram: veja os .log na pasta desta rodada")
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={E}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log")
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={E}/chrome" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere("a porta 9343 é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit("a porta 9343 não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]
        # conta qualquer pedido de microfone, câmera ou captura de tela feito pela página: tem de terminar em zero
        ctx.add_init_script("window.__midia = 0; if (navigator.mediaDevices) for (const k of ['getUserMedia', 'getDisplayMedia']) { const o = navigator.mediaDevices[k]; if (o) navigator.mediaDevices[k] = function () { window.__midia++; return o.apply(this, arguments); }; }")
        pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200])); midia = [0]
        def vai(rota, recarrega=False):
            midia[0] += pg.evaluate("window.__midia || 0") if recarrega else 0
            pg.goto(f"{B}/#/{rota}"); (recarrega and pg.reload()); pg.wait_for_timeout(500)
        def foto(nome, alvo=None):
            pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=9000)  # o aviso de resultado some sozinho em 5 s: a foto espera
            for larg, alt in ((1280, 820), (390, 844)):
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(350)
                    if alvo is not None and alvo.count() and alvo.first.is_visible(): alvo.first.scroll_into_view_if_needed()
                    pg.screenshot(path=f"{OUT}/r10_4_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth, document.getElementById('conteudo').scrollWidth, document.getElementById('conteudo').clientWidth]")
                confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1] and sw[2] <= sw[3], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(250)
        api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch(rota.startsWith('/') ? rota : '/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        dlg = pg.get_by_role("alertdialog"); aviso = pg.locator("[role=status].k-shell"); corpo = pg.locator("#conteudo")
        botao = lambda onde, nome: onde.get_by_role("button", name=nome, exact=True)
        def some_aviso(): aviso.first.wait_for(state="detached", timeout=9000)
        def confirma(texto, rotulo):  # espera o diálogo com o texto do servidor, confere que é exato e aperta o botão
            dlg.get_by_text(texto, exact=True).wait_for(timeout=8000); botao(dlg, rotulo).click(); dlg.wait_for(state="detached", timeout=8000)
        escritas = lambda: linhas(f"{DADOS}/escritas.jsonl")

        # ── F61 · selo gateway/brain na barra de estado
        vai("motor"); selo = pg.locator("footer [data-selo]"); selo.wait_for(timeout=20000); espera(lambda: "no ar" in selo.inner_text(), 15)
        st = api("/api/status")[1]; t = " ".join(selo.inner_text().split())
        confere("F61: a barra de estado mostra um ponto com gateway e brain, com o que o gateway respondeu", st == {"gateway": "online", "brain": "disconnected", "whatsapp": "disconnected", "canvasSockets": 0} and t == "serviço central no ar núcleo de conversa desligado" and "gateway" in (selo.get_attribute("title") or "") and "brain" in (selo.get_attribute("title") or "") and selo.locator(".k-dot").count() == 1, t)  # M7: nome em português; técnico no título
        confere("F61: o que a barra já mostrava continua (placa de vídeo e WhatsApp)", pg.locator("footer").get_by_text("Placa de vídeo").count() == 1 and pg.locator("footer").get_by_text("WhatsApp").count() == 1)
        foto("f61_selo", selo)
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
        nome = pg.locator("footer b[title]").first
        confere("F61: em 390 px o selo continua à vista (gateway escrito; o brain segue no nome falado) e o nome do modelo não é espremido", selo.is_visible() and selo.evaluate("e => e.getBoundingClientRect().right <= window.innerWidth") and "central no ar" in " ".join(selo.inner_text().split()) and selo.get_attribute("aria-label") == "Serviço central no ar, núcleo de conversa desligado" and nome.evaluate("e => e.scrollWidth <= e.clientWidth"), [selo.get_attribute("aria-label"), nome.inner_text()])
        pg.set_viewport_size({"width": 1280, "height": 820})

        # ── F54 · sonda de integrações · S17 · seção Plugins nas Configurações
        vai("config/plugins"); lista = corpo.locator("[data-plugins] li"); lista.first.wait_for(timeout=20000)
        pl = api("/api/plugins")[1]["plugins"]; txt = [" ".join(x.split()) for x in lista.all_inner_texts()]
        confere("F54: uma linha por integração sondada, com nome, versão, tipo, porta e no ar/fora do ar (igual à tela antiga)", len(txt) == len(pl) == 3 and all(x["name"] in t and x["kind"] in t and ("no ar" if x["up"] else "fora do ar") in t and (not x["version"] or x["version"] in t) and (not x["port"] or f"porta {x['port']}" in t) for x, t in zip(pl, txt)), txt)
        confere("F54: a frase em destaque conta o que está no ar", corpo.get_by_text("2 de 3 no ar", exact=True).count() == 1)
        pedidos = lambda: le(f"{PR}/gateway.log").count("GET /api/plugins"); n0 = pedidos()
        botao(corpo, "Consultar agora").click(); confere("F54: 'Consultar agora' sonda de novo na hora (a tela antiga tinha o botão de atualizar)", espera(lambda: pedidos() > n0, 6), [n0, pedidos()])
        sv = api("servicos")[1].get("unidades") or []; vivos = [u for u in sv if u["nome"].startswith("koema") and u["nome"].endswith(".service") and u["estado"] == "active" and u.get("detalhe") == "running"]
        todos = [u for u in sv if u["nome"].startswith("koema") and u["nome"].endswith(".service")]; fim = len([u for u in todos if u["estado"] == "active" and u.get("detalhe") != "running"])
        frase = f"{len(vivos)} de {len(todos)} rodando agora" + (f" · {fim} {'rodou e terminou bem' if fim == 1 else 'rodaram e terminaram bem'}" if fim else "")  # M6: a mesma régua de Serviços e registros
        confere("F54: além da sonda, os serviços da Koema vivos agora (a mais que a tela antiga)", corpo.get_by_text(frase, exact=True).count() == 1, frase)
        itens = pg.locator("nav[aria-label='Seções das configurações'] a").all_inner_texts()
        confere("S17: 'Plugins' é uma seção das Configurações, no grupo Integrações; nenhuma seção antiga sumiu", "Plugins" in itens and {"Aparência", "Conversa", "Regras", "Modelos", "Sessões", "Atalhos", "WhatsApp", "Conexões (MCP)", "Habilidades", "Serviços e registros", "Repositórios", "Sobre e versão", "Perfil", "Sentidos e voz"} <= set(itens), itens)
        pg.get_by_label("Buscar nas configurações").fill("integrações"); pg.wait_for_timeout(200)
        confere("S17: a busca das Configurações acha a seção", "Plugins" in pg.locator("nav[aria-label='Seções das configurações'] a").all_inner_texts()); pg.get_by_label("Buscar nas configurações").fill("")
        foto("s17_plugins")

        # ── S02 · Perfil
        vai("config/perfil"); pf = api("perfil")[1]; mapa = corpo.locator("[data-mapa] span"); mapa.first.wait_for(timeout=20000)
        ns = [int(x) for x in mapa.evaluate_all("l => l.map((e) => e.dataset.n)")]
        confere("S02: mapa de 52 semanas, um quadrado por dia (364), com as contagens do servidor", len(ns) == 364 and ns == [d["n"] for d in pf["dias"]], [len(ns), sum(ns)])
        cobre = max(1, -(-(time.time() * 1000 - pf["desde"]) // 86400e3)); dito = corpo.locator("[data-cobre]").inner_text()
        confere("S02: a janela real é dita ('O arquivo cobre N dias')", f"O arquivo cobre {int(cobre)} dia" in dito and "não há registro" in dito, dito[:90])
        d = lambda n: f"{n} {'dia' if n == 1 else 'dias'}"
        confere("S02: sequências (atual e maior)", corpo.get_by_text(re.compile(rf"Sequência atual: {d(pf['sequencia_atual'])} seguidos · maior: {d(pf['maior_sequencia'])}")).count() == 1, [pf["sequencia_atual"], pf["maior_sequencia"]])
        topo = [" ".join(x.split()) for x in corpo.locator("[data-topo] li").all_inner_texts()]
        confere("S02: ferramentas mais usadas, na ordem e com a contagem do servidor", len(topo) == len(pf["top_acoes"]) and all(str(a["vezes"]) in t.replace(".", "") for a, t in zip(pf["top_acoes"], topo)) and all(a["nome"] in t for a, t in zip(pf["top_acoes"], [x.text_content() for x in corpo.locator("[data-topo-tecnico] li").all()])), topo[:3])  # M7: frase legível na lista; o nome técnico fica na dobra
        confere("S02: o total em destaque é o do servidor", corpo.get_by_text(re.compile(r"ações em")).first.inner_text().replace(".", "").startswith(str(pf["total"])), pf["total"])
        foto("s02_perfil")

        # ── S15 · Sentidos e voz · F44 microfone · F68 faixa do topo · F45 câmera · F46 leitura de tela
        vai("config/sentidos"); linha = lambda i: corpo.locator(f"[data-sentido={i}]"); chave = lambda i: linha(i).get_by_role("switch"); linha("microfone").wait_for(timeout=20000)
        topo_s = lambda i: pg.locator(f"header [data-sentido={i}]:visible, nav [data-sentido={i}]:visible"); est = lambda: api("o3/sentidos")[1]["sentidos"]
        s0 = est()
        confere("S15: os três sentidos, cada um com o que ligar faz (frase do servidor) e a chave desligada", all(linha(i).count() == 1 and f"Ligar: {s0[i]['efeito']}." in linha(i).inner_text() and chave(i).get_attribute("aria-checked") == "false" and "Estado: desligado." in linha(i).inner_text() for i in ("microfone", "camera", "tela")))
        confere("S15: destaque 'Tudo desligado' e a linha de voz (Telegram) só de leitura", corpo.get_by_text("Tudo desligado", exact=True).count() == 1 and corpo.get_by_text("Voz: notas de voz do Telegram").count() == 1)
        confere("S15: abrir as telas não ligou nada (a tela nunca liga sozinha) e a faixa do topo está sem aviso", not any(s0[i]["ligado"] for i in s0) and not [l for l in escritas() if "sentidos" in l.get("rota", "")] and pg.locator("[data-sentido]:visible").count() == 3)
        foto("s15_sentidos_desligados")
        RES_MIC = 'Ligar Microfone: o app passa a poder ouvir pelo microfone desta máquina. Fica um indicador visível "ligado desde HH:MM" até você desligar.'
        chave("microfone").click(); dlg.get_by_text(RES_MIC, exact=True).wait_for(timeout=8000); foto("f44_confirmacao")
        botao(dlg, "Cancelar").click(); dlg.wait_for(state="detached"); confere("F44: ligar o microfone pede a confirmação do servidor (texto exato); cancelar não liga", not est()["microfone"]["ligado"] and chave("microfone").get_attribute("aria-checked") == "false")
        chave("microfone").click(); confirma(RES_MIC, "Ligar microfone"); espera(lambda: chave("microfone").get_attribute("aria-checked") == "true", 6)
        m = est()["microfone"]; hhmm = m["indicador"].replace("ligado desde ", "")
        confere("F44: confirmado, o microfone fica ligado e a linha diz 'Ligado desde HH:MM'", m["ligado"] and re.fullmatch(r"\d\d:\d\d", hhmm) and f"Estado: ligado desde {hhmm}." in linha("microfone").inner_text(), m["indicador"])
        confere("F44: nada foi aberto no sistema (o microfone não tem serviço; nenhum efeito registrado)", linhas(f"{DADOS}/sentidos_ensaio.jsonl") == [])
        confere("F68: nas Configurações a faixa do topo já mostra o aviso do microfone", topo_s("microfone").count() == 1)
        some_aviso(); vai("motor"); ind = pg.locator("header button[data-sentido=microfone]"); ind.wait_for(timeout=20000)
        confere("F68: em qualquer tela a faixa do topo mostra 'Microfone ligado desde HH:MM'", " ".join(ind.inner_text().split()) == f"Microfone: ligado desde {hhmm}" and pg.locator("header [data-sentido]").count() == 1, ind.inner_text())
        foto("f68_faixa_microfone", ind)
        vai("conversa"); confere("F68: o aviso também está na Conversa (que não tem barra de estado)", espera(lambda: ind.count() == 1, 10))
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
        confere("F68: em 390 px o aviso continua (só o ícone, com o nome para leitor de tela)", ind.is_visible() and ind.get_attribute("aria-label") == f"Microfone: ligado desde {hhmm}. Desligar agora", ind.get_attribute("aria-label"))
        pg.set_viewport_size({"width": 1280, "height": 820})
        ind.click(); confere("F68: um clique no aviso corta na hora, sem diálogo", espera(lambda: not est()["microfone"]["ligado"] and ind.count() == 0, 6) and dlg.count() == 0)
        some_aviso()

        vai("config/sentidos"); linha("camera").wait_for(timeout=20000)
        RES_CAM = 'Ligar Câmera: sobe a câmera-IA (koema-camera-ia.service: câmera virtual com desfoque e enquadramento). Fica um indicador visível "ligado desde HH:MM" até você desligar.'
        chave("camera").click(); confirma(RES_CAM, "Ligar câmera"); espera(lambda: est()["camera"]["ligado"], 6)
        confere("F45: ligar a câmera pede a confirmação do servidor e o efeito cai no registro DO ENSAIO (não no systemd)", est()["camera"]["ligado"] and [l.get("ligar") for l in linhas(f"{DADOS}/sentidos_ensaio.jsonl")] == ["koema-camera-ia.service"] and "Estado: ligado desde" in linha("camera").inner_text())
        confere("F45: o serviço de câmera de verdade não foi tocado", servico("koema-camera-ia.service") == antes_cam, antes_cam.split()[0:1])
        confere("F45: o aviso da câmera aparece na faixa do topo", topo_s("camera").count() == 1); some_aviso(); foto("f45_camera_ligada")
        chave("camera").click(); espera(lambda: not est()["camera"]["ligado"], 6)
        confere("F45: desligar é na hora, sem diálogo, e também fica só no registro do ensaio", dlg.count() == 0 and [l.get("desligar") for l in linhas(f"{DADOS}/sentidos_ensaio.jsonl")] == [None, "koema-camera-ia.service"] and servico("koema-camera-ia.service") == antes_cam)
        some_aviso()
        # leitura de tela: em uso por OUTRO programa (observação de mentira) e a última captura por um agente
        json.dump({"tela": {"em_uso": True, "por": ["programa-de-ensaio"], "desde": None, "ultima_captura": {"em": int(time.time() * 1000) - 125000, "ferramenta": "tela_screenshot"}, "fonte": "ensaio"}}, open(f"{DADOS}/sentidos_observado.json", "w"))
        espera(lambda: "em uso fora do app" in linha("tela").inner_text(), 10); t = " ".join(linha("tela").inner_text().split())
        confere("F46: a tela diz quando outro programa está capturando e quando foi a última captura por um agente (hora e ferramenta)", "Estado: desligado neste app, mas em uso fora do app (programa-de-ensaio)." in t and "Última captura de tela por um agente: há 2 min, pela ferramenta tela_screenshot." in t and chave("tela").get_attribute("aria-checked") == "false", t[-170:])
        fora = topo_s("tela"); n_antes = len(escritas())
        confere("F46: em uso fora do app vira aviso âmbar que leva às Configurações (não é botão de cortar)", fora.count() == 1 and fora.evaluate("e => e.tagName") == "A" and fora.get_attribute("href") == "#/config/sentidos")
        foto("f46_tela_fora_do_app")
        RES_TELA = 'Ligar Leitura de tela: o app passa a poder capturar a sua tela. Fica um indicador visível "ligado desde HH:MM" até você desligar.'
        chave("tela").click(); confirma(RES_TELA, "Ligar leitura de tela"); espera(lambda: est()["tela"]["ligado"], 6)
        confere("F46: ligar a leitura de tela pede a confirmação do servidor; ligada, a faixa vira botão de cortar", est()["tela"]["ligado"] and espera(lambda: pg.locator("header button[data-sentido=tela]:visible").count() == 1, 8) and len(escritas()) == n_antes + 1)
        some_aviso(); os.remove(f"{DADOS}/sentidos_observado.json"); foto("s15_sentidos_tela_ligada")
        chave("tela").click(); espera(lambda: not est()["tela"]["ligado"], 6); some_aviso()
        confere("S15: no fim tudo desligado de novo, pela tela", not any(est()[i]["ligado"] for i in ("microfone", "camera", "tela")) and espera(lambda: corpo.get_by_text("Tudo desligado", exact=True).count() == 1, 8))
        ligar = [l for l in escritas() if l.get("rota", "").endswith("sentidos/ligar") and l.get("status") == 200]
        confere("S15: só ligou o que foi clicado e confirmado neste teste (3 vezes: microfone, câmera, tela)", len(ligar) == 3, len(ligar))

        # ── F51 · verificar com uma inferência real. Onda uso diário (avaliação da prévia, D): com motor SIMULADO a tela não oferece a verificação
        # como se fosse real: o botão fica desligado com o motivo. O que a rota faz (travas de escrita, motor do ensaio, recusa com fila viva)
        # continua conferido aqui, pela rota. O resultado NA TELA com motor real fica para a prova em produção.
        vai("motor"); ver = corpo.locator("[data-verificar]"); ver.wait_for(timeout=20000); bt = botao(ver, "Verificar com uma inferência real")
        confere("F51: com motor simulado o botão fica no cartão, DESLIGADO, com o motivo, e nada roda", espera(lambda: bt.is_disabled() and "motor SIMULADO" in ver.inner_text(), 8) and not [l for l in escritas() if l.get("rota", "").endswith("motor/verificar")], ver.inner_text()[-120:])
        s, r = api("o2/motor/verificar", {}); res = r.get("resultado", {})
        confere("F51: pela rota: respondeu, com o tempo e o modelo que respondeu", s == 200 and res.get("ok") is True and (res.get("respondeu") or res.get("modelo")) == "simulado-teste" and isinstance(res.get("ms"), (int, float)), [s, res])
        reg = [l for l in escritas() if l.get("rota", "").endswith("motor/verificar")]
        confere("F51: passou pelas travas de escrita (registro da ponte) e foi ao motor simulado, nunca à porta 8091", len(reg) == 1 and reg[0]["status"] == 200 and "simulado-teste respondeu" in reg[0]["feito"] and AMB["KOEMA_LLM_URL"].endswith(str(MOTOR)), reg[-1:])
        s, r = api("o2/motor/verificar"); confere("F51: a rota não responde a GET (só escrita, com token)", s == 405, s)
        foto("f51_verificado", ver)
        json.dump([{"pasta": "/qualquer/bakeoff_ensaio"}], open(f"{DADOS}/filas_ensaio.json", "w"))
        s, r = api("o2/motor/verificar", {})
        confere("F51: com fila de teste de modelos viva, recusa explicada (qual fila) e nenhum pedido ao motor", s == 423 and "há teste de modelos em fila (bakeoff_ensaio): a verificação usaria a placa de vídeo no meio da medição" in r.get("erro", "") and [l["status"] for l in escritas() if l.get("rota", "").endswith("motor/verificar")] == [200, 423], [s, r.get("erro", "")[:150]])
        foto("f51_recusa_fila", ver); os.remove(f"{DADOS}/filas_ensaio.json")

        # ── F58a · reconectar o WhatsApp (daemon de mentira)
        vai("config/whatsapp"); wa = corpo.get_by_text("WhatsApp da Caixa de entrada", exact=True).first.locator("xpath=ancestor::div[contains(@class,'k-rowline')][1]"); wa.wait_for(timeout=20000)
        rec = botao(wa, "Reconectar"); chip = wa.locator("[data-estado-wa]")
        confere("F58a: a seção WhatsApp mostra o estado da conexão e o botão Reconectar; o que já havia continua (aviso e pareamento)", espera(lambda: chip.inner_text().strip() == "Desconectado", 8) and rec.is_enabled() and corpo.get_by_text("Avisar no meu WhatsApp quando alguém pedir resposta").count() >= 1 and corpo.get_by_text("Ligações").count() >= 1, chip.inner_text())
        RES_WA = "Reiniciar o WhatsApp da Caixa de entrada: o programa que lê e envia as mensagens neste computador."  # M7: serviço e porta ficam em "Detalhe técnico"
        rec.click(); dlg.get_by_text(RES_WA, exact=True).wait_for(timeout=8000); t = dlg.inner_text()
        confere("F58a: a confirmação é o texto do servidor, com o estado de agora, e diz que não dá para desfazer", "Estado agora: desconectado." in t and "Não dá para desfazer um reinício." in t and "A sessão salva é reaproveitada;" in t and "8797" not in t and "koema-whatsapp.service" in (dlg.locator("[data-tecnico]").text_content() or ""), t.replace("\n", " | ")[:200])
        foto("f58a_confirmacao")
        botao(dlg, "Cancelar").click(); dlg.wait_for(state="detached"); confere("F58a: cancelar não reinicia nada", daemon()["reinicios"] == 0)
        rec.click(); dlg.get_by_text(RES_WA, exact=True).wait_for(timeout=8000); botao(dlg, "Reconectar").click(); dlg.wait_for(state="detached", timeout=8000)
        confere("F58a: confirmado, o reinício vai ao daemon DE MENTIRA (uma vez) e o estado na tela vira Pronto", espera(lambda: daemon()["reinicios"] == 1 and chip.inner_text().strip() == "Pronto", 15), [daemon()["reinicios"], chip.inner_text()])
        confere("F58a: o serviço de WhatsApp de verdade não foi reiniciado (mesmo processo, mesma hora de início)", servico("koema-whatsapp.service") == antes_wa)
        confere("F58a: o reset do gateway (que parearia outro aparelho) nunca foi pedido", "whatsapp/reset" not in le(f"{PR}/gateway.log") and "GET /api/status" in le(f"{PR}/gateway.log"))
        some_aviso(); foto("f58a_whatsapp", wa)
        open(f"{DADOS}/whatsapp_daemon.log", "a").write("2026-11-12T10:05:00.000Z qr: código novo\n")
        confere("F58a: com pareamento pendente não há o que reconectar: botão desligado e a tela diz o que falta", espera(lambda: chip.inner_text().strip() == "Esperando o pareamento" and rec.is_disabled() and "Falta parear pelo celular" in wa.inner_text(), 15), wa.inner_text()[:120])
        s, r = api("o2/whatsapp/reconectar", {}); confere("F58a: o servidor também recusa com o código na tela", s == 409 and r.get("precisa_pareamento") is True and daemon()["reinicios"] == 1, [s, r.get("erro", "")[:50]])

        # ── F34 · arquivos: criar, editar, desfazer, mover, lixeira, restaurar; sem pasta liberada os botões ficam e a tela diz por quê
        vai("arquivos"); ap = corpo.locator("[data-acoes-pasta]"); aa = corpo.locator("[data-acoes-arquivo]"); ap.wait_for(timeout=20000)
        item = lambda nome: corpo.get_by_role("button", name=re.compile(rf"^{re.escape(nome)}\b")); feitos = corpo.locator("[data-feitos]")
        def nome_e_confirma(botao_tela, nome, resumo, rotulo, cancela=False):
            botao_tela.click(); dlg.locator("textarea").fill(nome); botao(dlg, "Continuar").click(); dlg.get_by_text(resumo, exact=True).wait_for(timeout=8000)
            botao(dlg, "Cancelar" if cancela else rotulo).click(); dlg.wait_for(state="detached", timeout=8000)
        confere("F34: a pasta de escrita abre com os botões de criar ligados e a tela diz que a escrita está liberada", espera(lambda: botao(ap, "Novo arquivo").is_enabled() and botao(ap, "Nova pasta").is_enabled(), 10) and "Escrita liberada nesta pasta" in corpo.locator("[data-escrita=sim]").inner_text())
        foto("f34_lista")
        VAZIO = f"Criar o arquivo {ESC}/novo.md (0 bytes)."  # M7: o sha256 fica em "Detalhe técnico"
        nome_e_confirma(botao(ap, "Novo arquivo"), "novo.md", VAZIO, "Criar", cancela=True); confere("F34 criar: o servidor devolve o texto exato; cancelar não cria", not os.path.exists(f"{ESC}/novo.md"))
        nome_e_confirma(botao(ap, "Novo arquivo"), "novo.md", VAZIO, "Criar"); espera(lambda: os.path.exists(f"{ESC}/novo.md"), 5)
        confere("F34 criar: confirmado, o arquivo nasce vazio no disco e abre na tela", le(f"{ESC}/novo.md") == "" and os.path.isfile(f"{ESC}/novo.md") and espera(lambda: botao(aa, "Editar").count() == 1 and botao(aa, "Editar").is_enabled(), 8))
        some_aviso()
        TEXTO = "# Título de ensaio\n\ntexto escrito pela tela\n"; caixa = corpo.get_by_label("Conteúdo de novo.md")
        botao(aa, "Editar").click(); caixa.fill(TEXTO); foto("f34_editor")
        RES_ED = f"Editar {ESC}/novo.md: 0 → {len(TEXTO.encode())} bytes."
        botao(aa, "Salvar").click(); dlg.get_by_text(RES_ED, exact=True).wait_for(timeout=8000); foto("f34_confirmacao")
        confere("M7: o código de conferência do conteúdo não aparece no diálogo; fica atrás de 'Detalhe técnico'", "sha256" not in dlg.inner_text() and f"conteúdo novo sha256 {sha12(TEXTO)}" in (dlg.locator("[data-tecnico]").text_content() or ""))
        confere("F34 editar: nada é gravado antes da confirmação", le(f"{ESC}/novo.md") == "")
        botao(dlg, "Salvar").click(); dlg.wait_for(state="detached", timeout=8000); espera(lambda: le(f"{ESC}/novo.md") == TEXTO, 5)
        man = linhas(f"{ESC}/.koema-lixeira/manifesto.jsonl")
        confere("F34 editar: confirmado pelo texto exato, o disco tem o texto novo e a versão anterior ficou na lixeira", le(f"{ESC}/novo.md") == TEXTO and [l["tipo"] for l in man] == ["versao"] and espera(lambda: corpo.get_by_text("texto escrito pela tela").count() == 1 and caixa.count() == 0, 8))
        some_aviso(); foto("f34_feito_desfazer", feitos)
        botao(feitos, "Desfazer").first.click(); confirma(f"Desfazer a edição de {ESC}/novo.md (volta a versão de {man[0]['quando']})", "Desfazer"); espera(lambda: le(f"{ESC}/novo.md") == "", 5)
        confere("F34 desfazer: a edição volta atrás pela tela, também com a confirmação do servidor", le(f"{ESC}/novo.md") == ""); some_aviso()
        item("novo.md").click(); botao(aa, "Editar").wait_for(timeout=8000); open(f"{ESC}/novo.md", "w").write("mexido por fora\n")
        botao(aa, "Editar").click(); caixa.fill("texto que não pode entrar"); botao(aa, "Salvar").click(); aviso.get_by_text("o arquivo mudou no disco").wait_for(timeout=8000)
        confere("F34 editar: se o arquivo mudou no disco depois de aberto, a tela não grava por cima", le(f"{ESC}/novo.md") == "mexido por fora\n" and dlg.count() == 0); some_aviso()
        botao(corpo, "Fechar o arquivo").click(); dlg.get_by_text("Descartar as mudanças?").wait_for(timeout=8000); botao(dlg, "Cancelar").click()
        confere("F34 editar: fechar com mudança não salva pergunta antes; cancelar mantém o texto", caixa.input_value() == "texto que não pode entrar")
        pg.evaluate("location.hash = '#/motor'"); dlg.get_by_text("Descartar as mudanças?").wait_for(timeout=8000); botao(dlg, "Cancelar").click(); pg.wait_for_timeout(300)
        confere("F34 editar: sair da tela com mudança não salva também pergunta", pg.evaluate("location.hash") == "#/arquivos" and caixa.count() == 1)
        botao(aa, "Cancelar edição").click(); botao(dlg, "Descartar").click(); confere("F34 editar: descartar fecha a edição sem gravar", espera(lambda: caixa.count() == 0, 5) and le(f"{ESC}/novo.md") == "mexido por fora\n")
        # mover
        item("nota.md").click(); botao(aa, "Mover ou renomear").wait_for(timeout=8000)
        nome_e_confirma(botao(aa, "Mover ou renomear"), "sub/nota2.md", f"Mover {ESC}/nota.md → {ESC}/sub/nota2.md", "Mover")
        confere("F34 mover: o arquivo muda de lugar e de nome, com a confirmação do servidor", espera(lambda: os.path.exists(f"{ESC}/sub/nota2.md") and not os.path.exists(f"{ESC}/nota.md"), 5) and "linha original" in le(f"{ESC}/sub/nota2.md")); some_aviso()
        # lixeira e restaurar
        item("sub").click(); item("nota2.md").click(); botao(aa, "Lixeira").wait_for(timeout=8000); tam = os.path.getsize(f"{ESC}/sub/nota2.md")
        botao(aa, "Lixeira").click(); confirma(f"Mandar para a lixeira: {ESC}/sub/nota2.md (arquivo, {tam} bytes)", "Mandar para a lixeira"); espera(lambda: not os.path.exists(f"{ESC}/sub/nota2.md"), 5)
        man = linhas(f"{ESC}/.koema-lixeira/manifesto.jsonl"); guardado = f"{ESC}/.koema-lixeira/{man[-1]['id']}/nota2.md"
        confere("F34 lixeira: o arquivo sai da pasta e fica guardado na lixeira da própria pasta (nada é apagado)", not os.path.exists(f"{ESC}/sub/nota2.md") and man[-1]["tipo"] == "lixeira" and "linha original" in le(guardado)); some_aviso()
        botao(feitos, "Desfazer").first.click(); confirma(f"Restaurar da lixeira: {ESC}/sub/nota2.md", "Desfazer")
        confere("F34 lixeira: 'Desfazer' restaura o arquivo no lugar", espera(lambda: "linha original" in le(f"{ESC}/sub/nota2.md"), 5)); some_aviso()
        # pasta: mover (renomear), criar e mandar para a lixeira
        nome_e_confirma(botao(ap, "Mover esta pasta"), "sub2", f"Mover {ESC}/sub → {ESC}/sub2", "Mover")
        confere("F34 mover: a pasta aberta também muda de nome, e a tela volta para a pasta de cima", espera(lambda: os.path.isdir(f"{ESC}/sub2") and not os.path.exists(f"{ESC}/sub"), 5) and espera(lambda: item("sub2").count() == 1, 8)); some_aviso()
        nome_e_confirma(botao(ap, "Nova pasta"), "pasta_r10", f"Criar a pasta {ESC}/pasta_r10", "Criar"); confere("F34 criar: pasta nova", espera(lambda: os.path.isdir(f"{ESC}/pasta_r10"), 5)); some_aviso()
        item("pasta_r10").click(); botao(ap, "Pasta para a lixeira").wait_for(timeout=8000); espera(lambda: botao(ap, "Pasta para a lixeira").is_enabled(), 8)
        botao(ap, "Pasta para a lixeira").click(); confirma(f"Mandar para a lixeira: {ESC}/pasta_r10 (pasta com 0 itens)", "Mandar para a lixeira")
        confere("F34 lixeira: a pasta aberta vai para a lixeira", espera(lambda: not os.path.exists(f"{ESC}/pasta_r10"), 5)); some_aviso()
        # o que não pode: segredo mascarado, pasta só de leitura
        item("config.txt").click(); botao(aa, "Editar").wait_for(timeout=8000)
        confere("F34 editar: arquivo com segredo mascarado não é editável (salvar gravaria a máscara) e a tela diz isso", botao(aa, "Editar").is_disabled() and "Há um segredo mascarado neste texto" in aa.inner_text() and "abcdefghijklmnop" not in corpo.inner_text() and botao(aa, "Lixeira").is_enabled())
        foto("f34_segredo_mascarado"); botao(corpo, "Fechar o arquivo").click()
        botao(corpo.get_by_label("Pasta atual"), "leitura").click(); item("so_leitura.txt").wait_for(timeout=8000)
        confere("F34: fora da pasta liberada os botões continuam na tela, desligados, e a tela diz onde a escrita vale", espera(lambda: botao(ap, "Novo arquivo").is_disabled() and botao(ap, "Nova pasta").is_disabled(), 8) and f"Esta pasta é só de leitura. Escrita liberada em: {ESC}." in corpo.locator("[data-escrita=nao]").inner_text())
        item("so_leitura.txt").click(); botao(aa, "Editar").wait_for(timeout=8000)
        confere("F34: arquivo de pasta só de leitura abre, com Editar, Mover e Lixeira desligados", botao(aa, "Editar").is_disabled() and botao(aa, "Mover ou renomear").is_disabled() and botao(aa, "Lixeira").is_disabled() and corpo.get_by_text("este arquivo fica fora da pasta de escrita").count() == 1)
        s, r = api("o2/arquivo/criar", {"caminho": f"{LEI}/x.md", "conteudo": "x"}); confere("F34: o servidor também recusa escrita fora da pasta liberada", s == 403 and "fora das pastas liberadas" in r.get("erro", "") and not os.path.exists(f"{LEI}/x.md"), [s, r.get("erro")])
        foto("f34_so_leitura")
        confere("F34: nada do que a tela já fazia sumiu (busca, 'no conteúdo', caminho da pasta, leitura do arquivo)", corpo.get_by_label("Buscar arquivos").count() == 1 and corpo.get_by_text("no conteúdo").count() == 1 and corpo.get_by_label("Pasta atual").count() == 1)

        # ── F06 · nuvem na conversa (entregue pelo item 1: aqui só a conferência de que a função está coberta)
        n_ent = le(f"{E}/falsos/claude.entradas.log").count("\n")
        vai("conversa"); seletor = pg.locator("button[title^='Modelo desta conversa']"); seletor.wait_for(timeout=20000); dialogo = pg.get_by_role("dialog", name="Escolher o modelo")
        grupo = dialogo.get_by_role("radiogroup", name="Assinaturas"); seletor.click(); grupo.wait_for(timeout=8000)
        nuvem = grupo.get_by_role("radio", name="Claude Code conectado")
        confere("F06: na conversa dá para escolher um provedor de nuvem (grupo Assinaturas), ao lado do Automático e do modelo local", nuvem.is_enabled() and "nuvem" in nuvem.first.inner_text() and dialogo.get_by_role("radio", name="Automático").count() == 1 and dialogo.get_by_role("radio", name="Motor simulado").count() == 1)
        nuvem.first.click(); pg.wait_for_timeout(600); campo = pg.locator("textarea[aria-label=Mensagem]"); campo.fill("me ajude com o BP"); campo.press("Enter")
        pg.get_by_text("Conversa confidencial: só modelo local. Nada foi enviado à assinatura.").wait_for(timeout=10000)
        confere("F06: a trava de confidencial segura o envio (nada chegou ao programa da assinatura)", le(f"{E}/falsos/claude.entradas.log").count("\n") == n_ent)
        # segunda mensagem, sem palavra confidencial, com a assinatura ainda escolhida: o texto da primeira não pode chegar ao programa
        campo.fill("e agora?"); campo.press("Enter"); pg.wait_for_timeout(4000); novo = le(f"{E}/falsos/claude.entradas.log").split("\n")[n_ent:]
        recusas = pg.get_by_text("Conversa confidencial: só modelo local. Nada foi enviado à assinatura.").count()
        confere("F06: o texto confidencial recusado não sai da máquina nem junto de uma mensagem seguinte", "BP" not in "\n".join(novo), novo)
        print("ACHADO F06 (item 1):", "depois da recusa a conversa ficou travada para a nuvem (a segunda mensagem também foi recusada)" if recusas >= 2 and not [l for l in novo if l.strip()]
            else "depois da recusa, uma segunda mensagem SEM palavra confidencial foi à assinatura (sem o texto recusado): a marca só gruda na conversa depois de uma resposta do modelo local", flush=True)
        # Observação sobre o item 1 (não é conferência deste item): logo depois da recusa, antes de qualquer resposta do modelo local, o seletor
        # ainda mostra a nuvem como escolhível? O envio está travado de qualquer jeito (conferência acima); isto só vai para o relatório.
        seletor.click(); grupo.wait_for(timeout=8000); pg.wait_for_timeout(1500)
        print("ACHADO F06 (item 1):", "o seletor já mostra a nuvem desligada logo depois da recusa" if grupo.get_by_role("radio", name="Claude Code conectado").is_disabled() else "logo depois da recusa o seletor AINDA mostra a nuvem como escolhível", flush=True)
        pg.keyboard.press("Escape")

        # ── ponte reiniciada SEM KOEMA_UI_RAIZES_ESCRITA: os botões ficam, desligados, e a tela diz por quê; sentido ligado volta a desligado
        vai("config/sentidos"); linha("microfone").wait_for(timeout=20000); chave("microfone").click(); confirma(RES_MIC, "Ligar microfone"); espera(lambda: est()["microfone"]["ligado"], 6)
        confere("antes do reinício: microfone ligado (para provar que o estado não sobrevive)", est()["microfone"]["ligado"]); midia[0] += pg.evaluate("window.__midia || 0")
        derruba(ponte); espera(lambda: livre(PONTE), 10)
        ponte = sobe(["node", "servidor/koema-ui.mjs"], AMB, "ponte_sem_escrita.log"); espera(lambda: not livre(PONTE), 20)
        vai("arquivos", recarrega=True); ap.wait_for(timeout=20000); espera(lambda: corpo.locator("[data-escrita=nao]").count() == 1, 10)
        confere("S15: reiniciou o serviço local, todos os sentidos voltam a desligado e o aviso some", not any(est()[i]["ligado"] for i in ("microfone", "camera", "tela")) and pg.locator("header [data-sentido]").count() == 0)
        dito = corpo.locator("[data-escrita=nao]").inner_text()
        confere("F34 sem a variável: 'Novo arquivo' e 'Nova pasta' continuam na tela, desligados", botao(ap, "Novo arquivo").count() == 1 and botao(ap, "Novo arquivo").is_disabled() and botao(ap, "Nova pasta").is_disabled())
        confere("F34 sem a variável: a tela diz por que a escrita está desligada", "Escrita desligada: nenhuma pasta foi liberada para escrita neste serviço (a variável KOEMA_UI_RAIZES_ESCRITA está vazia)." in dito, dito[-200:])
        item("config.txt").click(); botao(aa, "Editar").wait_for(timeout=8000)
        confere("F34 sem a variável: no arquivo aberto, Editar, Mover e Lixeira aparecem desligados", botao(aa, "Editar").is_disabled() and botao(aa, "Mover ou renomear").is_disabled() and botao(aa, "Lixeira").is_disabled())
        s, r = api("o2/arquivo/criar", {"caminho": f"{ESC}/y.md", "conteudo": "y"}); confere("F34 sem a variável: o servidor recusa toda escrita de arquivo", s == 403 and "nenhuma pasta liberada" in r.get("erro", "") and not os.path.exists(f"{ESC}/y.md"), [s, r.get("erro")])
        foto("f34_sem_variavel")

        midia[0] += pg.evaluate("window.__midia || 0")
        confere("sentidos: a página nunca pediu microfone, câmera nem captura de tela ao navegador", midia[0] == 0, midia[0])
        confere("sem erro de script na página", not erros, erros)
        pg.close()

    confere("~/.koema: a lista de itens não mudou", koema() == antes_koema, sorted(set(koema()) ^ set(antes_koema)))
    confere("~/Koema-area: conteúdo igual ao de antes do teste", area() == antes_area, area())
    confere("serviços de verdade intactos: koema-whatsapp e koema-camera-ia com o mesmo estado, processo e hora de início", servico("koema-whatsapp.service") == antes_wa and servico("koema-camera-ia.service") == antes_cam)
finally:
    for p in filhos: derruba(p)
    time.sleep(1)
    confere("tmux isolado: servidor do ensaio derrubado e o PADRÃO sem sessão de teste (retrato antes/depois)", TX.derruba() and not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), TX.ganhou(antes_padrao))
    confere("no fim: ponte, motor, daemon, gateway e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, DAEMON, GATEWAY, CDP)), [p.pid for p in filhos])
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10_4_*  ·  pasta desta rodada: {PR}")
sys.exit(1 if falhas else 0)
