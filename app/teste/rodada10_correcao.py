# Rodada 10 · etapa de CORREÇÃO. Uma conferência (ou mais) por item, com o id no nome:
#   TMUX  a ponte de ensaio e tudo o que ela chama de tmux usam um servidor PRÓPRIO; o servidor padrão (o da produção do dono) não ganha nada.
#   M1 WhatsApp: dois nomes (da Caixa de entrada × do serviço central), um estado por nome, igual em Configurações, na barra e em Sobre.
#   M2 seletor de modelo em 768 px cabe na janela; Esc devolve o foco ao botão.   M3 depois da recusa confidencial o compositor sai da nuvem e diz por quê.
#   M4 troca com assinatura reaparece ao recarregar (registro da conversa, em disco) e a marca confidencial mostra de onde veio.
#   M5 Predador despachado sem terminal: "sem sessão aberta", com "Abrir o terminal" e "Parar".   M6 Plugins × Serviços: a mesma régua.
#   M7 jargão: sha256, serviço e porta atrás de "Detalhe técnico"; nomes legíveis no Perfil e na barra.
#   ESP1 conexão: testar, resumo exato, confirmar, ENTRA DESLIGADA.  ESP2 Configurações › Contas e chaves (três blocos, nenhuma chave).  ESP5 "Falta isto" e Ctrl K.
# TUDO simulado: ponte de ensaio (3062, KOEMA_UI_DADOS novo), motor (3063), daemon do WhatsApp (3064) e gateway (3065) de MENTIRA, programas falsos de
# assinatura, configuração MCP fictícia, Chrome SEM JANELA deste teste (9343). Nada em ~/.koema nem em ~/Koema-area; nenhuma pergunta a programa nenhum.
# Fotos em prints/rodada10/r10_7_*: 1280, 768 e 390 px, claro e escuro, com a lateral recolhida (ela mostraria frentes reais do quadro: não há
# variável de ensaio para o quadro, as decisões e a memória; ver relatório).
# Uso: python3 teste/rodada10_correcao.py   (R10_SEM_BUILD=1 reaproveita o build)
import base64, json, os, re, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/rodada10")
PR = os.path.realpath(f"{E}/correcao_{time.strftime('%H%M%S')}"); DADOS = f"{PR}/dados"; TERM = f"{PR}/terminal"; ARQS = f"{PR}/arquivos"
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
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.2)
    return False
koema = lambda: sorted(os.listdir(os.path.expanduser("~/.koema")))
def area(a=os.path.expanduser("~/Koema-area")):
    return sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
le = lambda arq: open(arq, encoding="utf-8").read() if os.path.exists(arq) else ""
antes_koema, antes_area, antes_padrao, antes_ensaio = koema(), area(), TX.padrao(), TX.sessoes()
SEM_PADRAO = not antes_padrao  # onda de tela 1: sem sessão no servidor padrão, a parte da conferência que depende dele é declarada não aplicável

import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, DAEMON, GATEWAY, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
if not os.path.exists(f"{E}/falsos/claude"): sys.exit("faltam os programas falsos de assinatura: rode antes python3 teste/rodada10_assinaturas.py")
for pasta in (DADOS, f"{TERM}", f"{ARQS}/.koema-lixeira", f"{PR}/area", f"{E}/modelos", f"{E}/chrome_correcao"): os.makedirs(pasta, exist_ok=True)
open(f"{ARQS}/nota.md", "w").write("# nota de ensaio\n"); json.dump({"ensaio": ARQS}, open(f"{DADOS}/raizes.json", "w")); open(f"{PR}/token", "w").write("token-de-ensaio")
open(f"{DADOS}/whatsapp_daemon.log", "w").write("2026-11-12T10:00:00.000Z desconectado: ensaio\n")
MCP = f"{PR}/claude_ficticio.json"; MCP_ANTES = json.dumps({"mcpServers": {}}, indent=2); open(MCP, "w").write(MCP_ANTES); os.chmod(MCP, 0o600)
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
    "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": f"{PR}/Koema-area", "KOEMA_GATEWAY_PORT": str(GATEWAY),
    "KOEMA_INBOX_PORTA": str(DAEMON), "KOEMA_INBOX_TOKEN": f"{PR}/token", "KOEMA_INBOX_DIR": f"{PR}/inbox",
    "KOEMA_MODELOS_DIR": f"{PR}/modelos_estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{PR}/fluxos",
    "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": f"{TERM}:{PR}/area", "KOEMA_ASSINATURAS_BIN": f"{E}/falsos", "KOEMA_ASSINATURAS_BASE": f"{PR}/assin-base",
    "KOEMA_MCP_CLAUDE_JSON": MCP, "KOEMA_PREDADOR_RAIZ": f"{PR}/area/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl"}
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR)}, "motor.log")
    sobe(["node", "teste/daemon_simulado.mjs"], {"DAEMON_PORTA": str(DAEMON)}, "daemon.log")
    sobe(["node", "teste/gateway_simulado.mjs"], {"GW_PORTA": str(GATEWAY)}, "gateway.log")
    sobe(["node", "servidor/koema-ui.mjs"], AMB, "ponte.log")
    if not espera(lambda: not livre(PONTE) and not livre(DAEMON) and not livre(GATEWAY) and not livre(MOTOR)): sys.exit("ponte ou simulados não subiram: veja os .log na pasta desta rodada")
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={E}/chrome_correcao", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log")
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={E}/chrome_correcao" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere(f"a porta {CDP} é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit(f"a porta {CDP} não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]
        pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        def recolhe():  # a lateral mostra frentes REAIS do quadro (não há variável de ensaio para ele): toda foto sai com ela recolhida
            if pg.locator("nav[aria-label='Seções das configurações']").count() == 0 and pg.get_by_role("button", name="Mostrar a lateral").count() == 0:
                pg.locator("body").press("Control+b"); pg.wait_for_timeout(400)
            return pg.get_by_text("Frentes", exact=True).count() == 0 or not pg.get_by_text("Frentes", exact=True).first.is_visible()
        def foto(nome, larguras=((1280, 820), (768, 900), (390, 844)), antes=None):
            if pg.locator("[role=status].k-shell").count(): pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=9000)
            if not recolhe(): confere(f"foto {nome}: lateral recolhida (sem frentes reais na foto)", False)
            for larg, alt in larguras:
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(350)
                    if antes: antes()
                    pg.screenshot(path=f"{OUT}/r10_7_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(250)
        api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch(rota.startsWith('/') ? rota : '/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        def dois(rota, corpo):  # confirmação em dois tempos, pelo texto exato do servidor
            s, d = api(rota, corpo)
            if s != 428: return [s, d, ""]
            # 18/11 (onda 18e): devolver o resumo não confirma mais; a tela abre o diálogo e o clique libera um token de uso único
            api("o2/confirmar/abrir", {"pedido": d.get("pedido")}); _, lib = api("o2/confirmar/liberar", {"pedido": d.get("pedido")})
            return api(rota, {**corpo, "confirmacao": lib.get("token")}) + [d.get("resumo", "")]
        vai = lambda rota: (pg.evaluate("r => { window.location.hash = r }", f"#/{rota}"), pg.wait_for_timeout(600))
        dlg = pg.get_by_role("alertdialog"); corpo = pg.locator("#conteudo"); limpo = lambda t: " ".join(t.split())
        # 18/11: não há mais tela "motor" (cai na Conversa, que não tem barra de estado); a barra existe nas outras telas
        pg.goto(f"{B}/#/hoje"); pg.locator("footer[data-barra-estado] [data-estado-item=central] [data-selo]").wait_for(timeout=20000)

        # ───────── TMUX · servidor próprio do ensaio
        s, d, _ = dois("o2/terminal/abrir", {"lancador": "shell", "pasta": TERM}); nome = d.get("sessao", "")
        confere("TMUX: o terminal aberto pela ponte de ensaio nasce no servidor tmux do ENSAIO e não existe no servidor padrão", s == 200 and nome in TX.sessoes() and nome not in TX.padrao() and os.path.exists(TX.SOQUETE), [s, nome, TX.SOQUETE])
        ag = api("agentes")[1].get("tmux") or []; fora = [x["nome"] for x in api("o2/terminal/sessoes")[1].get("sessoes", []) if not x["do_app"]]
        confere("TMUX: agentes e terminal da ponte de ensaio só enxergam o servidor do ensaio (nenhuma sessão do servidor padrão aparece)", {x["nome"] for x in ag} == TX.sessoes() and not ({x["nome"] for x in ag} & antes_padrao) and fora == [] and (len(antes_padrao) >= 1 or SEM_PADRAO), [sorted(x["nome"] for x in ag), fora, sorted(antes_padrao)])
        if SEM_PADRAO: print("     (NÃO APLICÁVEL nesta execução: o servidor tmux padrão não tem sessão nenhuma, então 'nenhuma sessão do padrão aparece' não tem o que provar; este teste não cria sessão no padrão)")
        # APOSENTADO 18/11: anexar pela TELA em modo escrita pede, desde a onda 28 (B5), a confirmação do app de mesa; o Chrome
        # deste teste não é o app, então o .xterm nunca abre aqui. O canal ao vivo segue coberto por teste/onda28_seg_teste.mjs,
        # teste/rodada10_terminal.py e teste/onda29_caminho_vivo_tela.py. Abrir, listar e encerrar pela ponte (acima/abaixo) continuam valendo.
        s, d, _ = dois("o2/terminal/encerrar", {"sessao": nome}); confere("TMUX: encerrado pela ponte, pelo nome exato; o servidor padrão segue sem nenhuma sessão de teste", s == 200 and nome not in TX.sessoes() and not TX.ganhou(antes_padrao)[0], TX.ganhou(antes_padrao))

        # ───────── M1 · WhatsApp: dois nomes, um estado por nome
        vai("config/whatsapp"); cx = corpo.locator("[data-estado-wa]"); ce = corpo.locator("[data-estado-wa-central]"); cx.wait_for(timeout=20000); ce.wait_for(timeout=20000)
        t = limpo(corpo.inner_text())
        confere("M1: a mesma tela dá NOME diferente a cada fonte (WhatsApp da Caixa de entrada × WhatsApp do serviço central), cada uma com o seu estado", "WhatsApp da Caixa de entrada" in t and "WhatsApp do serviço central" in t and espera(lambda: limpo(cx.inner_text()) == "Desconectado", 8) and limpo(ce.inner_text()) == "Desconectado" and "Serviço do WhatsApp" not in t and "Conexão do WhatsApp neste computador" not in t, [cx.inner_text(), ce.inner_text()])
        foto("m1_whatsapp_antes")
        s, d, res = dois("o2/whatsapp/reconectar", {})
        confere("M1: depois de Reconectar, o WhatsApp da Caixa de entrada diz 'Pronto' e o do serviço central segue 'Desconectado', cada um com o seu nome", s == 200 and espera(lambda: limpo(cx.inner_text()) == "Pronto", 20) and limpo(ce.inner_text()) == "Desconectado", [s, cx.inner_text(), ce.inner_text()])
        confere("M7: a confirmação de reconectar não traz nome de serviço nem porta; eles ficam na linha 'Detalhe técnico'", "8797" not in res.split("\n")[0] and "koema-whatsapp" not in res.split("\n")[0] and res.split("\n")[1].startswith("Detalhe técnico: serviço koema-whatsapp.service"), res[:120])
        foto("m1_whatsapp_reconectado")
        vai("hoje"); barra = pg.locator("footer[data-barra-estado] [data-wa-caixa]"); barra.wait_for(timeout=20000)
        confere("M1: a barra de estado usa o MESMO nome e o MESMO valor ('WhatsApp da Caixa de entrada Pronto'), não mais 'WhatsApp desconectado'", espera(lambda: limpo(barra.inner_text()) == "WhatsApp da Caixa de entrada Pronto", 15) and "desconectado" not in limpo(pg.locator("footer").inner_text()).lower(), limpo(pg.locator("footer").inner_text()))
        selo = pg.locator("footer[data-barra-estado] [data-estado-item=central] [data-selo]")
        confere("M7: a barra diz 'serviço central' e 'núcleo de conversa'; 'gateway' e 'brain' só no título", "gateway" not in selo.inner_text() and "brain" not in selo.inner_text() and "serviço central no ar" in limpo(selo.inner_text()) and "gateway" in selo.get_attribute("title") and "brain" in selo.get_attribute("title"), limpo(selo.inner_text()))
        foto("m1_barra")
        vai("config/sobre"); corpo.get_by_text("Código do serviço central").wait_for(timeout=20000); t = limpo(corpo.inner_text())
        confere("M1: em Sobre o veredito é do 'serviço central' (não mais 'Serviço do WhatsApp')", "serviço do whatsapp" not in t.lower() and "código do serviço central" in t.lower() and "o serviço central" in t.lower(), t[-200:])
        foto("m1_sobre")

        # ───────── M6 · a mesma régua em Plugins e em Serviços e registros
        def conta(): m = re.search(r"(\d+) de (\d+) rodando agora", limpo(corpo.inner_text())); return m.group(0) if m else None
        vai("config/plugins"); espera(lambda: "rodando agora" in corpo.inner_text(), 20); em_plugins = conta(); foto("m6_plugins")
        vai("config/sistema"); espera(lambda: "rodando agora" in corpo.inner_text(), 20); em_servicos = conta()  # sem foto: a lista é a dos serviços reais desta máquina
        confere("M6: Plugins e Serviços e registros contam a mesma coisa com a mesma frase ('N de T rodando agora')", bool(em_plugins) and em_plugins == em_servicos and " no ar, nenhum" not in limpo(corpo.inner_text()), [em_plugins, em_servicos])

        # ───────── M7 · Perfil com frase legível; o nome técnico na dobra
        vai("config/perfil"); espera(lambda: corpo.locator("[data-topo] li").count() > 0 or "Sem registro" in corpo.inner_text(), 20)
        topo = [limpo(x) for x in corpo.locator("[data-topo] li").all_inner_texts()]; tec = [x.text_content() for x in corpo.locator("[data-topo-tecnico] li").all()]
        confere("M7: no Perfil a lista não mostra nome técnico (cli:…, mcp:…); ele fica na dobra 'Detalhe técnico'", (not topo and "Sem registro" in corpo.inner_text()) or (not [x for x in topo if re.search(r"\b(cli|mcp|hook|uso):", x)] and len(tec) == len(topo) and not corpo.locator("[data-topo-tecnico]").is_visible()), topo[:3])
        # sem foto: o Perfil de ensaio lê o registro de eventos REAL (não há variável de ensaio para ele)

        # ───────── ESP2 · Contas e chaves  ·  ESP5 · Falta isto e Ctrl K
        vai("config/contas"); corpo.locator("[data-contas] li").first.wait_for(timeout=20000)
        confere("ESP2: Configurações › Contas e chaves tem os três blocos (Assinaturas, Chaves, Motor local) e 'Entrar' em quem precisa entrar", [corpo.get_by_role("heading", name=n, exact=True).count() for n in ("Assinaturas", "Fontes por chave e servidores locais", "Motor local")] == [1, 1, 1] and corpo.locator("[data-contas]").get_by_role("button", name="Entrar").count() >= 1)
        confere("ESP2 (régua da onda de tela 1): o bloco de chaves é a lista de fontes com o cadastro; o único campo de senha da seção é o da chave, vazio e sem preenchimento automático", "Fontes por chave e servidores locais" in corpo.locator("[data-chaves]").inner_text() and corpo.locator("[data-chaves] input[type=password]").count() == 1 and corpo.locator("[data-chaves] input[type=password]").input_value() == "" and corpo.locator("[data-chaves] input[type=password]").get_attribute("autocomplete") == "off" and corpo.locator("[data-chaves] textarea").count() == 0 and corpo.locator("input[type=password]").count() == 1)
        corpo.locator("[data-contas]").get_by_role("button", name="Entrar").first.click(); dlg.wait_for(timeout=8000); td = dlg.inner_text()
        confere("ESP2: 'Entrar' leva à confirmação de abrir o Terminal com o programa da conta (o login é do próprio programa); cancelar não abre nada", "Abrir um terminal com" in td and "O login é feito por você, lá no terminal" in td, td.replace("\n", " | ")[:160])
        dlg.get_by_role("button", name="Cancelar").click(); dlg.wait_for(state="detached", timeout=8000); confere("ESP2: cancelado, nenhuma sessão nasceu", TX.sessoes() == antes_ensaio, sorted(TX.sessoes()))
        foto("esp2_contas")
        falta = corpo.locator("[data-falta]"); est = api("h/estado")[1]
        confere("ESP5: cartão 'Falta isto' no topo das Configurações, com a escrita desligada e o botão que leva ao ponto (a pasta de escrita do ensaio não existe)", est.get("escrita") is False and falta.count() == 1 and falta.locator("[data-falta-item=escrita]").get_by_role("link", name="Ver como liberar").get_attribute("href") == "#/conversa" and falta.get_by_role("button", name="Verificar de novo").count() == 1, [est.get("escrita"), limpo(falta.inner_text())[:160] if falta.count() else ""])
        foto("esp5_falta", antes=lambda: pg.locator("main").evaluate("e => { e.scrollTop = 0 }"))
        # rodada 10B: fora de Contas e chaves o cartão vira UMA linha que leva até ele (antes ocupava o topo de toda seção)
        pg.goto(f"{B}/#/config/aparencia"); pg.locator("[data-falta-resumo]").wait_for(timeout=8000); pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
        linha = pg.locator("[data-falta-resumo]")
        confere("ESP5 (10B): em outra seção 'Falta isto' é uma linha só (até 30 px de altura em 390 px), sem o cartão, e leva a Contas e chaves",
                pg.locator("[data-falta]").count() == 0 and linha.bounding_box()["height"] <= 30 and linha.get_by_role("link").get_attribute("href") == "#/config/contas", [linha.inner_text(), linha.bounding_box()["height"]])
        pg.screenshot(path=f"{OUT}/r10b_esp5_falta_linha_390_claro.png"); pg.set_viewport_size({"width": 1280, "height": 820})
        vai("motor"); pg.wait_for_timeout(300)
        def paleta(termo):
            pg.keyboard.press("Control+k"); cx2 = pg.get_by_label("Comando rápido").last; cx2.wait_for(timeout=5000); cx2.fill(termo); pg.wait_for_timeout(500)
            ops = [limpo(x) for x in pg.locator("#k-opcoes [role=option]").all_inner_texts()]; return ops
        achados = {}
        for termo, quer in (("adicionar conexão", "Adicionar conexão"), ("contas", "Contas e chaves"), ("predador", "Predador"), ("regras", "Regras"), ("serviços", "Serviços e registros")):
            achados[termo] = [o for o in paleta(termo) if o.startswith(quer)]; pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        confere("ESP5: Ctrl K acha 'adicionar conexão', 'contas', 'Predador' e as seções de Configurações", all(achados.values()), {k: v[:1] for k, v in achados.items()})
        paleta("adicionar conexão"); foto("esp5_paleta", larguras=((1280, 820), (390, 844)))
        pg.keyboard.press("Enter"); pg.wait_for_timeout(700); confere("ESP5: escolher 'Adicionar conexão' na paleta cai em Configurações › Conexões", pg.evaluate("location.hash") == "#/config/mcp", pg.evaluate("location.hash"))

        # ───────── ESP1 · conexão: testar, resumo exato, confirmar, entra desligada
        pedido = {"nome": "r10c-notas", "tipo": "local", "comando": "/usr/bin/env", "args": ["x"], "variaveis": []}
        s, d = api("o2/mcp/testar", pedido); s2, d2 = api("o2/mcp/testar", {**pedido, "comando": "/nao/existe/programa"})
        confere("ESP1: 'testar' sonda sem executar e responde com uma frase (programa existe × não existe); nada é gravado", s == 200 and d.get("ok") is True and "não foi executado" in d.get("frase", "") and s2 == 200 and d2.get("ok") is False and le(MCP) == MCP_ANTES, [d.get("frase"), d2.get("frase")])
        s, d, res = dois("o2/mcp/guardar", pedido); desl = api("o2/mcp/estado")[1].get("desligadas") or []
        confere("ESP1: confirmado pelo resumo exato, a conexão ENTRA DESLIGADA: fica só no app e a configuração (fictícia) do Claude Code não muda", s == 200 and 'Guardar a conexão "r10c-notas" DESLIGADA' in res and [x["nome"] for x in desl] == ["r10c-notas"] and le(MCP) == MCP_ANTES and not os.path.exists(f"{DADOS}/mcp_copias"), [s, res[:80]])
        vai("motor"); vai("config/mcp"); linha = corpo.locator("[data-mcp-desligadas] li"); linha.first.wait_for(timeout=20000)
        confere("ESP1: a tela mostra a conexão como 'desligada', com 'Ligar' e 'Remover'; o formulário tem 'Testar'", "desligada" in linha.first.inner_text() and linha.first.get_by_role("button", name="Ligar “r10c-notas”").count() == 1 and linha.first.get_by_role("button", name="Remover").count() == 1)
        foto("esp1_desligada")
        s, d, res = dois("o2/mcp/ligar", {"nome": "r10c-notas"}); cfg = json.loads(le(MCP))
        confere("ESP1: 'Ligar' é outro clique, com a confirmação de adicionar: só então entra na configuração, com cópia antes e Desfazer", s == 200 and res.startswith('Adicionar a conexão MCP "r10c-notas"') and "r10c-notas" in cfg["mcpServers"] and len(os.listdir(f"{DADOS}/mcp_copias")) == 2 and d.get("desfazer") and not api("o2/mcp/estado")[1].get("desligadas"), [s, res[:60]])
        s, d, _ = dois("o2/mcp/desfazer", d.get("desfazer", {}).get("corpo", {})); confere("ESP1: Desfazer devolve o arquivo fictício ao original", s == 200 and le(MCP) == MCP_ANTES)

        # ───────── M2 · seletor em 768 px  ·  M3 e M4 · recusa confidencial e conversa com assinatura
        pg.set_viewport_size({"width": 768, "height": 900}); vai("conversa"); seletor = pg.locator("button[title^='Modelo desta conversa']"); seletor.wait_for(timeout=20000); seletor.click()
        dialogo = pg.get_by_role("dialog", name="Escolher o modelo"); grupo = dialogo.get_by_role("radiogroup", name="Assinaturas"); grupo.wait_for(timeout=10000); cx3 = dialogo.bounding_box()
        confere("M2: em 768 px a lista do seletor fica inteira dentro da janela, sem rolagem horizontal nem item cortado", cx3["x"] >= 0 and cx3["x"] + cx3["width"] <= 768 and dialogo.evaluate("d => d.scrollWidth <= d.clientWidth") and pg.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), cx3)
        # a conferência acima foi com a lateral à vista (o caso da auditoria); a foto sai com ela recolhida e a lista reaberta
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300); recolhe(); seletor.click(); grupo.wait_for(timeout=8000); cx3 = dialogo.bounding_box()
        confere("M2: com a lateral recolhida a lista também cabe em 768 px", cx3["x"] >= 0 and cx3["x"] + cx3["width"] <= 768, cx3)
        for esc in (False, True):
            pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300); pg.screenshot(path=f"{OUT}/r10_7_m2_seletor_768_{'escuro' if esc else 'claro'}.png")
        pg.evaluate("document.documentElement.classList.toggle('dark', false)")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        confere("menores: Esc fecha a lista e o foco volta ao botão do seletor", dialogo.count() == 0 and (pg.evaluate("document.activeElement && document.activeElement.title") or "").startswith("Modelo desta conversa"))
        pg.set_viewport_size({"width": 1280, "height": 820}); seletor.click(); grupo.wait_for(timeout=8000); item = lambda n: grupo.get_by_role("radio", name=n)
        item("Claude Code conectado").click(); pg.wait_for_timeout(600); campo = pg.locator("textarea[aria-label=Mensagem]")
        campo.fill("oi"); campo.press("Enter"); pg.get_by_text("Resposta da assinatura falsa.").wait_for(timeout=15000); pg.wait_for_timeout(1500)
        sid = pg.evaluate("location.hash").split("/")[-1]; reg = f"{DADOS}/harness/sessoes/{sid}.jsonl"
        confere("M4: a troca com a assinatura é guardada no registro da própria conversa, em disco, dentro da pasta de dados", espera(lambda: '"ui.assinatura"' in le(reg) and "Resposta da assinatura falsa." in le(reg), 8), reg)
        campo.fill("me ajude com o BP"); campo.press("Enter"); pg.get_by_text("Conversa confidencial: só modelo local. Nada foi enviado à assinatura.").wait_for(timeout=10000)
        conf = pg.locator("[data-confidencial]")
        confere("M3: depois da recusa o compositor deixa a assinatura de nuvem (sem 'Nuvem', sem 'assinatura' no seletor) e diz por quê", espera(lambda: conf.count() == 1, 8) and "assinatura" not in seletor.inner_text() and pg.get_by_text("Nuvem", exact=True).count() == 0 and "responde o modelo local" in conf.inner_text(), [seletor.inner_text(), conf.inner_text() if conf.count() else ""])
        confere("M4: a marca confidencial mostra de onde veio (hora + tipo), sem o texto da mensagem", bool(re.search(r"marcada em \d\d:\d\d: mensagem citou plano de negócios", conf.inner_text())) and "BP" not in conf.inner_text(), conf.inner_text())
        seletor.click(); grupo.wait_for(timeout=8000)
        confere("M3: no seletor o item de nuvem fica desligado e SEM ✓, e o bloqueio diz a causa", item("Claude Code conectado").is_disabled() and item("Claude Code conectado").get_attribute("aria-checked") == "false" and item("Claude Code conectado").locator("svg").count() == 0 and "marcada em" in dialogo.locator("[data-bloqueio]").inner_text(), dialogo.locator("[data-bloqueio]").inner_text())
        pg.keyboard.press("Escape"); foto("m3_recusa")
        pg.reload(); pg.wait_for_selector("textarea[aria-label=Mensagem]:not([disabled])", timeout=20000)
        confere("M4: depois de recarregar, a resposta da assinatura reaparece na conversa e a causa da marca continua à vista", espera(lambda: pg.get_by_text("Resposta da assinatura falsa.").count() == 1, 10) and espera(lambda: pg.locator("[data-confidencial]").count() == 1 and "marcada em" in pg.locator("[data-confidencial]").inner_text(), 8))
        foto("m4_recarregado")

        # ───────── M5 · Predador despachado sem terminal
        s, d = api("p/abrir", {"itens": [{"nome": "ideia.txt", "conteudo_base64": base64.b64encode("Ideia de ensaio: um caderno de notas simples, só texto.".encode()).decode()}], "apelido": "r10c"})
        caso = (d.get("caso") or {}).get("id", ""); s1, _ = api("p/nivel", {"caso": caso, "nivel": "0", "porque": "Ideia própria, escrita neste ensaio: nada de terceiros."})
        s2, _, _ = dois("p/plano/aprovar", {"caso": caso}); s3, d3, res = dois("p/despachar", {"caso": caso, "lancador": "claude"})
        confere("M5 (preparo): caso aberto, portão de licença, plano aprovado e estudo despachado pelo servidor, sem abrir terminal", [s, s1, s2, s3] == [200, 200, 200, 200] and TX.sessoes() == antes_ensaio, [s, s1, s2, s3, d3.get("erro", "")])
        vai(f"predador/{caso}"); linhas = pg.locator("section[aria-label='Linha do tempo'] li"); passo = pg.locator("[data-passo]"); passo.wait_for(timeout=20000)
        confere("M5: despachado com o terminal não aberto, a tela diz 'sem sessão aberta' (nunca 'andando') e oferece 'Abrir o terminal' e 'Parar'", espera(lambda: "sem sessão aberta" in linhas.nth(2).inner_text(), 12) and "andando" not in linhas.nth(2).inner_text() and "sem sessão aberta" in passo.inner_text()
            and linhas.nth(2).get_by_role("button", name="Abrir o terminal").count() == 1 and linhas.nth(2).get_by_role("button", name="Parar").count() == 1, limpo(linhas.nth(2).inner_text()))
        t = limpo(corpo.inner_text()); confere("M7: a tela do Predador não diz 'NIVEL.md', 'desta onda' nem 'harness'", not re.search(r"NIVEL\.md|desta onda|nesta onda|harness", t), re.findall(r"NIVEL\.md|desta onda|nesta onda|harness", t)[:3])
        foto("m5_sem_sessao")
        s, d, _ = dois("p/encerrar", {"caso": caso}); confere("M5: 'Parar' pelo servidor fecha o estudo", s == 200, s)

        # ───────── menores
        s, d = api("arquivos?raiz=ensaio"); nomes = [x["nome"] for x in d.get("entradas", [])]
        confere("menores: .koema-lixeira não aparece na lista de Arquivos", s == 200 and "nota.md" in nomes and ".koema-lixeira" not in nomes, nomes)
        vai("terminal"); pg.get_by_role("button", name="Novo terminal", exact=True).click(); menu = pg.get_by_role("dialog", name="Novo terminal"); menu.wait_for(timeout=8000)
        menu.get_by_label("Subpasta").fill(""); menu.get_by_label("Subpasta").press("Enter")
        confere("menores: Enter no campo Subpasta do 'Novo terminal' abre (chega à confirmação do servidor)", espera(lambda: dlg.count() == 1 and "Abrir um terminal com" in dlg.inner_text(), 8), dlg.inner_text()[:80] if dlg.count() else "")
        if dlg.count(): dlg.get_by_role("button", name="Cancelar").click(); dlg.wait_for(state="detached", timeout=8000)
        confere("nenhum erro de script nas telas visitadas", not erros, erros[:3])
        pg.close()
finally:
    for sobra in TX.sessoes() - antes_ensaio:
        if TX.DE_TESTE.match(sobra): TX.tmux("kill-session", "-t", f"={sobra}"); print("sessão deste teste encerrada pelo nome exato:", sobra)
    for p in filhos: derruba(p)
    time.sleep(1)
    confere("TMUX: no fim o servidor do ensaio é derrubado (kill-server só do soquete dele)", TX.derruba(), TX.SOQUETE)
    confere("TMUX: retrato antes/depois: o servidor PADRÃO não ganhou nenhuma sessão de teste e não perdeu nenhuma das que tinha", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), [sorted(antes_padrao), TX.ganhou(antes_padrao)])
    confere("no fim: ponte, simulados e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, DAEMON, GATEWAY, CDP)), [p.pid for p in filhos])
    confere("no fim: ~/.koema com a mesma lista de antes e ~/Koema-area intocada", koema() == antes_koema and area() == antes_area)
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10_7_*  ·  pasta desta rodada: {PR}")
sys.exit(1 if falhas else 0)
