# Rodada 10 · item 3 · Terminal: abrir direto pela tela, item "Koema" no seletor, os 14 lançadores do catálogo e o cartão do Predador na Conversa.
#   (A) "Claude Code" abre com UM clique na barra + a confirmação do servidor; a tela do programa aparece e o processo vive no painel do tmux;
#   (B) item "Koema" no seletor: o harness não tem linha de comando, o item leva a uma conversa nova na tela Conversa e diz isso em uma linha;
#   (C) cada lançador de LANCADORES: instalado = habilitado; não instalado = desabilitado com o motivo. Abrem DE VERDADE (sessão kapp-teste-*, pasta
#       do scratch, nada digitado no programa, encerrados pela tela pelo nome exato): shell, claude, claude-8, claude-astra, codex.
#       NÃO abrem de verdade (só catálogo + confirmação do servidor CANCELADA, nenhuma sessão nasce): claude-local (porta 8091), claude-p/codex-p/
#       opencode-p (ssh para outra máquina), hermes/hermes-agent (podem subir serviço), opencode e gemini (atualização automática ligada por padrão:
#       abrir dispara `npm install -g`, e encerrar no meio pode quebrar a instalação);
#   (D) Conversa: "engole isto", "absorve" ou "faz o REA" mostra o cartão "Abrir como caso do Predador?"; um clique leva o texto à caixa do alvo; nenhum caso nasce.
# Nada do que já existia some: abas, sessões k-* em leitura (sem Encerrar), pasta e subpasta, xterm, reanexar ao recarregar, encerrar só as do app.
# Ponte de ensaio (3062, KOEMA_UI_DADOS), motor simulado (3063), Chrome SEM JANELA deste teste (9343). Nenhuma pergunta enviada a programa nenhum.
# Fotos em prints/rodada10/r10_3_*: 1280 e 390 px, claro e escuro; terminal com "@" na tela não é fotografado (pode ser conta).
# Uso: python3 teste/rodada10_terminal.py   (R10_SEM_BUILD=1 reaproveita o build)
import glob, json, os, re, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/rodada10")
PR = f"{E}/terminal_{time.strftime('%H%M%S')}"; AREA = f"{PR}/area"; PASTA = f"{E}/terminal"  # pasta nova a cada rodada; nada é apagado
PONTE, MOTOR, CDP = 3062, 3063, 9343
B = f"http://127.0.0.1:{PONTE}"
AO_VIVO = ["shell", "claude", "claude-8", "claude-astra", "codex"]
SO_CATALOGO = {"claude-local": "usa a porta 8091 (proibida)", "claude-p": "faz ssh para outra máquina", "codex-p": "faz ssh para outra máquina", "opencode-p": "faz ssh para outra máquina",
    "hermes": "pode subir serviço em segundo plano", "hermes-agent": "pode subir serviço em segundo plano",
    "opencode": "atualização automática ligada: abrir dispara instalação", "gemini": "atualização automática ligada: abrir dispara instalação"}
FRASE = "engole isto: uma fila de tarefas com teto e recusa explicada"
falhas, filhos, tabela = [], [], []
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
import tmux_ensaio as TX  # servidor tmux PRÓPRIO do ensaio: nada deste teste nasce no servidor padrão (o da produção do dono)
tmux, sessoes = TX.tmux, TX.sessoes; antes_padrao = TX.padrao()
koema = lambda: sorted(os.listdir(os.path.expanduser("~/.koema")))
def area(a=os.path.expanduser("~/Koema-area")):  # retrato de ~/Koema-area: a pasta e cada item (nome, tamanho, data); None = não existe
    return [(".", 0, os.lstat(a).st_mtime_ns)] + sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_size, os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_area = area()
antes_koema, antes_tmux = koema(), sessoes(); DE_ENSAIO = re.compile(r"kapp-teste-[a-f0-9]{8}$")
so_as_de_antes = lambda: not [x for x in sessoes() - antes_tmux if DE_ENSAIO.match(x)] and antes_tmux <= sessoes()  # sessão k-* que outro agente abrir no meio não conta

import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
for pasta in ("dados", "Koema-area", "terminal/sub_r10", "modelos", "fluxos", "inbox", "chrome"): os.makedirs(f"{E}/{pasta}", exist_ok=True)
os.makedirs(AREA); open(f"{E}/token", "w").write("token-de-ensaio")
if not os.path.exists(f"{E}/modelos/routing-policy.json"): subprocess.run(["node", "teste/modelos_ensaio.mjs", f"{E}/modelos"], cwd=RAIZ, check=True)
if os.environ.get("R10_SEM_BUILD") != "1" or not os.path.exists(f"{E}/dist-web/index.html"):
    subprocess.run(["npx", "vite", "build", "--config", "vite.web.config.ts", "--outDir", f"{E}/dist-web"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)

def sobe(cmd, env, log):
    p = subprocess.Popen(cmd, cwd=RAIZ, env={**os.environ, **env}, stdout=open(f"{E}/{log}", "w"), stderr=subprocess.STDOUT, start_new_session=True); filhos.append(p); return p
def derruba(p):
    try: os.killpg(p.pid, signal.SIGTERM)
    except ProcessLookupError: pass
    try: p.wait(timeout=8)
    except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.wait(timeout=5)
paineis = []  # PID do programa de cada terminal aberto: no fim nenhum pode estar vivo
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR)}, "motor.log")
    sobe(["node", "servidor/koema-ui.mjs"], {
        **TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": f"{E}/dados", "KOEMA_UI_DIST": f"{E}/dist-web",
        "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": f"{E}/Koema-area",
        "KOEMA_INBOX_PORTA": "3064", "KOEMA_INBOX_TOKEN": f"{E}/token", "KOEMA_INBOX_DIR": f"{E}/inbox",
        "KOEMA_MODELOS_DIR": f"{E}/modelos/estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{E}/fluxos",
        "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": PASTA, "KOEMA_ASSINATURAS_BASE": f"{E}/assin-base",
        "KOEMA_PREDADOR_RAIZ": f"{AREA}/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl"}, "ponte_terminal.log")
    if not espera(lambda: not livre(PONTE)): sys.exit("a ponte de teste não subiu: veja ponte_terminal.log na pasta do ensaio")
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={E}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log na pasta do ensaio")
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={E}/chrome" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere("a porta 9343 é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit("a porta 9343 não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]; pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        def foto(nome, alvo=None):
            pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=8000)  # o aviso de resultado some sozinho em 5 s: a foto espera
            for larg, alt in ((1280, 820), (390, 844)):
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(350)
                    if alvo is not None: alvo.scroll_into_view_if_needed()
                    pg.screenshot(path=f"{OUT}/r10_3_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth, document.getElementById('conteudo').scrollWidth, document.getElementById('conteudo').clientWidth]")
                confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1] and sw[2] <= sw[3], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(250)
        api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch('/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        dlg = pg.get_by_role("alertdialog"); menu = pg.get_by_role("dialog", name="Novo terminal"); outros = pg.get_by_role("button", name="Novo terminal", exact=True)
        ligado = pg.locator("p[role=status]", has_text=re.compile(r"^\s*ligado")); tela = lambda: pg.locator(".xterm-rows").inner_text() if pg.locator(".xterm-rows").count() else ""
        item = lambda i: menu.locator(f"button[data-lancador='{i}']")

        pg.goto(f"{B}/#/terminal"); outros.wait_for(timeout=20000)
        cat = api("o2/terminal/catalogo")[1]; lanc = {l["id"]: l for l in cat["lancadores"]}
        fora = [s for s in api("o2/terminal/sessoes")[1]["sessoes"] if not s["do_app"]]
        confere("catálogo: os 14 lançadores de LANCADORES, na ordem do servidor", len(lanc) == 14 and set(AO_VIVO) | set(SO_CATALOGO) | {"dsh"} == set(lanc), list(lanc))
        confere("nada sumiu: sessões que já existiam são abas de leitura, sem Encerrar", pg.get_by_role("tab").count() == len(fora) and pg.locator("[role=tablist]").get_by_text("leitura").count() == len(fora) and pg.locator("button[aria-label^='Encerrar o terminal']").count() == 0, f"{len(fora)} de fora")

        # (A) barra: "Claude Code" direto, em destaque; o resto atrás de "Outros"
        direto = pg.get_by_role("button", name="Claude Code", exact=True)
        confere("A: 'Claude Code' é um botão da barra, sem abrir menu; não existe mais lista fechada que nasce em Shell", direto.count() == 1 and direto.is_enabled() and menu.count() == 0 and pg.locator("select[aria-label='O que abrir']").count() == 0)
        foto("a_barra")

        # (B) e (C) menu "Outros": Koema + os outros 13; não instalado desabilitado com o motivo
        outros.click(); menu.wait_for(timeout=8000); linhas = menu.get_by_role("list", name="O que abrir").get_by_role("button")
        rotulos = [" ".join(t.split()) for t in linhas.all_inner_texts()]
        confere("B: 'Koema' é o primeiro item do seletor e diz, em uma linha, que abre na Conversa", rotulos[0].startswith("Koema") and "na tela Conversa" in rotulos[0] and "não no terminal" in rotulos[0], rotulos[0])
        confere("C: o seletor lista os outros 13 lançadores pelo nome do catálogo (Claude Code está na barra, não repetido)", [item(i).count() for i in lanc if i != "claude"] == [1] * 13 and item("claude").count() == 0 and len(rotulos) == 14, rotulos)
        hab = {i: item(i).is_enabled() for i in lanc if i != "claude"}; hab["claude"] = direto.is_enabled()
        confere("C: instalado aparece habilitado; não instalado aparece desabilitado (não some)", all(hab[i] == l["instalado"] for i, l in lanc.items()), {i: (l["instalado"], hab[i]) for i, l in lanc.items() if hab[i] != l["instalado"]})
        ausentes = [i for i, l in lanc.items() if not l["instalado"]]
        confere("C: cada não instalado diz o motivo em uma linha", all("Não instalado nesta máquina: falta ~/.local/bin/" + i in " ".join(item(i).inner_text().split()) for i in ausentes) and ausentes == ["dsh"], ausentes)
        s, d = api("o2/terminal/abrir", {"lancador": "dsh", "pasta": PASTA}); confere("C: o servidor também recusa o não instalado", s == 409 and "não está instalado" in d.get("erro", ""), [s, d.get("erro")])
        confere("nada sumiu: pasta permitida e subpasta continuam no menu", menu.locator("[data-raiz]").inner_text().endswith("/terminal") and menu.get_by_label("Subpasta").count() == 1)
        foto("b_menu"); foto("c_nao_instalado", item("dsh"))
        menu.get_by_role("button", name=re.compile("^Koema")).click(); pg.wait_for_url("**/#/conversa", timeout=8000); pg.get_by_label("Mensagem").wait_for(timeout=20000)
        confere("B: 'Koema' leva a uma conversa nova (sem sessão criada, caixa de mensagem pronta); nenhum terminal nasce", pg.get_by_label("Mensagem").is_enabled() and pg.evaluate("location.hash") == "#/conversa" and so_as_de_antes(), pg.evaluate("location.hash"))
        pg.goto(f"{B}/#/terminal"); outros.wait_for(timeout=20000); confere("B: ao voltar ao Terminal o menu está fechado", menu.count() == 0)

        def pede(i, sub=""):  # o clique no lançador; devolve o texto da confirmação do servidor (nada abriu ainda)
            if i == "claude": direto.click()
            else:
                outros.click(); menu.wait_for(timeout=8000)
                if sub: menu.get_by_label("Subpasta").fill(sub)
                item(i).click()
            dlg.get_by_text("Abrir um terminal com").first.wait_for(timeout=8000); return dlg.inner_text()
        def linha(i, abriu, como): tabela.append((i, "sim" if lanc[i]["instalado"] else "não", "sim" if hab[i] else "não", abriu, como))

        # (A) + (C) abrir de verdade, um por vez: um clique no lançador + a confirmação; nada é digitado no programa
        for i in AO_VIVO:
            if not lanc[i]["instalado"]: linha(i, "não", "não instalado"); confere(f"C: {i} instalado", False); continue
            sub = "sub_r10" if i == "shell" else ""; t = pede(i, sub); onde = PASTA + ("/" + sub if sub else "")
            ok_txt = f"Abrir um terminal com {lanc[i]['nome']} ({lanc[i]['comando']}) na pasta {onde}." in t and so_as_de_antes()
            if i == "claude": confere("A: um clique em 'Claude Code' chega à confirmação do servidor, com o comando e a pasta exatos; nada abriu ainda", ok_txt, t.replace("\n", " | ")[:220]); foto("d_confirmacao")
            dlg.get_by_role("button", name="Abrir o terminal").click()
            # B5: quem abriu o terminal nesta janela recebeu o passe dele na confirmação de abrir; anexar não repete o cartão
            espera(lambda: len([x for x in sessoes() - antes_tmux if DE_ENSAIO.match(x)]) == 1, 6); novas = [x for x in sessoes() - antes_tmux if DE_ENSAIO.match(x)]
            nome = novas[0] if novas else ""
            if nome:
                pid, cmd, morto = (tmux("display-message", "-p", "-t", f"={nome}:", "#{pane_pid}\t#{pane_current_command}\t#{pane_dead}").stdout.strip().split("\t") + ["", "", ""])[:3]
                if pid.isdigit(): paineis.append(int(pid))
            espera(lambda: ligado.count() == 1 and len(tela().strip()) > 3, 30); pg.wait_for_timeout(1500); txt = tela()
            vivo = bool(nome) and tmux("has-session", "-t", f"={nome}").returncode == 0 and pid.isdigit() and os.path.exists(f"/proc/{pid}") and morto == "0"
            mostra = ligado.count() == 1 and len(txt.strip()) > 3 and pg.evaluate("location.hash") == f"#/terminal/{nome}"
            confere(f"C: {i} abre pela tela: sessão {nome or '(nenhuma)'}, processo vivo no painel ({cmd if nome else '-'}), a tela mostra saída", ok_txt and vivo and mostra, f"{len(txt.strip())} caracteres na tela")
            linha(i, "sim, de verdade" if vivo and mostra else "NÃO ABRIU", f"sessão {nome}, processo {cmd if nome else '-'} vivo, {len(txt.strip())} caracteres na tela" if nome else "a sessão não nasceu ou morreu na hora")
            if i == "shell": confere("nada sumiu: a subpasta escolhida no menu é onde o terminal abre", tmux("display-message", "-p", "-t", f"={nome}:", "#{@kapp_pasta}").stdout.strip() == onde)
            if i == "claude":
                confere("A: o foco nasce no terminal (dá para responder ao programa sem clicar)", "xterm-helper-textarea" in (pg.evaluate("document.activeElement && document.activeElement.className") or ""))
                pg.reload(); pg.wait_for_selector(".xterm-rows", timeout=20000)
                dlg.get_by_role("button", name="Anexar").wait_for(timeout=8000); dlg.get_by_role("button", name="Anexar").click()  # B5: recarregar perde o passe (só vive na memória da janela); reanexar em escrita pede o cartão uma vez
                espera(lambda: ligado.count() == 1 and len(tela().strip()) > 3, 20)
                confere("nada sumiu: recarregar reanexa à mesma sessão, com a tela do programa", pg.evaluate("location.hash") == f"#/terminal/{nome}" and ligado.count() == 1 and len(tela().strip()) > 3)
                # reanexar não pode deixar a tela do programa desenhada por cima do retrato antigo: o que a janela mostra é o que o painel tem
                limpa = lambda t: [l.replace("\xa0", " ").rstrip() for l in t.splitlines() if l.replace("\xa0", " ").strip()]
                igual = lambda: limpa(tela()) == limpa(tmux("capture-pane", "-p", "-t", f"={nome}:").stdout)
                confere("A: depois de reanexar, a tela na janela é igual à do painel do tmux (sem desenho por cima)", espera(igual, 8), [limpa(tela())[-3:], limpa(tmux("capture-pane", "-p", "-t", f"={nome}:").stdout)[-3:]])
            if i in ("claude", "shell") and nome:
                if "@" in tela(): print(f"     ({i}: a tela do programa tem '@' (pode ser conta): não fotografada)")
                else: foto("e_claude_aberto" if i == "claude" else "f_shell_subpasta")
            if nome:  # encerrar pela tela, pelo nome exato; as de fora seguem
                pg.locator(f"button[aria-label='Encerrar o terminal {nome}']").click(); dlg.get_by_text(re.compile(f"^Encerrar o terminal {nome} ")).wait_for(timeout=8000)
                dlg.get_by_role("button", name="Encerrar").click(); dlg.wait_for(state="detached", timeout=8000)
                confere(f"{i}: encerrado pela tela pelo nome exato; as outras sessões seguem", espera(lambda: so_as_de_antes(), 8), sorted(sessoes() ^ antes_tmux))
            pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=8000)

        # (C) os que NÃO abrem de verdade: habilitados, o clique chega à confirmação do servidor com o comando exato, e a confirmação é CANCELADA
        for i, motivo in SO_CATALOGO.items():
            if not lanc[i]["instalado"]: linha(i, "não", "não instalado"); continue
            t = pede(i); certo = f"Abrir um terminal com {lanc[i]['nome']} ({lanc[i]['comando']}) na pasta {PASTA}." in t
            dlg.get_by_role("button", name="Cancelar").click(); dlg.wait_for(state="detached", timeout=8000); pg.keyboard.press("Escape")
            confere(f"C: {i} habilitado; o clique chega à confirmação com o comando exato; cancelada, nenhuma sessão nasce", certo and so_as_de_antes() and menu.count() == 0)
            linha(i, "não verificado ao vivo", f"catálogo + confirmação cancelada ({motivo})")
        linha("dsh", "não", "não instalado: desabilitado com o motivo; o servidor recusa (409)")

        # (D) cartão do Predador na Conversa
        pg.goto(f"{B}/#/conversa"); caixa = pg.get_by_label("Mensagem"); caixa.wait_for(timeout=20000); cartao = pg.get_by_role("region", name="Abrir como caso do Predador?")
        caixa.fill("o que precisa de mim agora?"); confere("D: texto comum não mostra o cartão", cartao.count() == 0)
        for gatilho in ("absorve esta ideia", "Faz o REA deste app", FRASE):
            caixa.fill(gatilho); confere(f"D: '{gatilho[:14]}…' mostra o cartão", cartao.count() == 1 and "nenhum caso é aberto sozinho" in cartao.inner_text())
        foto("g_cartao_predador", cartao)
        cartao.get_by_role("button", name="Levar ao Predador").click(); pg.wait_for_url("**/#/predador", timeout=8000)
        alvo = pg.get_by_label("Alvo: solte um arquivo ou pasta, cole um link ou escreva a ideia"); alvo.wait_for(timeout=20000)
        confere("D: um clique leva à tela do Predador com o texto na caixa do alvo", alvo.input_value() == FRASE, alvo.input_value()[:60])
        confere("D: a Conversa não abriu caso nem enviou mensagem", glob.glob(f"{AREA}/predador/*_*") == [] and pg.get_by_role("region", name="Reconhecimento").count() == 0)
        foto("h_predador_caixa", alvo)
        pg.goto(f"{B}/#/hoje"); pg.goto(f"{B}/#/predador"); alvo.wait_for(timeout=20000); confere("D: o texto é entregue uma vez (voltar à tela não repete)", alvo.input_value() == "")
        confere("sem erro de script na página", not erros, erros)
        pg.close()

    print("\nlançador         instalado  habilitado  abriu                    como provado")
    for l in tabela: print(f"{l[0]:<16} {l[1]:<10} {l[2]:<11} {l[3]:<24} {l[4]}")
    confere("tabela: uma linha por lançador do catálogo (14)", len(tabela) == 14, len(tabela))
    confere("~/.koema: a lista de itens não mudou", koema() == antes_koema, sorted(set(koema()) ^ set(antes_koema)))
    confere("~/Koema-area: conteúdo igual ao de antes do teste", area() == antes_area, area())
finally:
    for sobra in sessoes() - antes_tmux:  # só o que nasceu neste teste e tem o prefixo do ensaio, pelo nome exato
        if DE_ENSAIO.match(sobra): tmux("kill-session", "-t", f"={sobra}"); print("sobra encerrada pelo nome exato:", sobra)
    for p in filhos: derruba(p)
    time.sleep(1)
    confere("no fim: nenhuma sessão kapp-teste-* e as que já existiam intactas", so_as_de_antes(), sorted(sessoes() ^ antes_tmux))
    confere("tmux isolado: o servidor do ensaio foi derrubado (kill-server só do soquete dele)", TX.derruba(), TX.SOQUETE)
    confere("tmux isolado: o servidor PADRÃO não ganhou nenhuma sessão de teste (retrato antes/depois)", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), TX.ganhou(antes_padrao))
    confere("no fim: nenhum programa aberto nos terminais de ensaio continua vivo (por PID)", not [x for x in paineis if os.path.exists(f"/proc/{x}")], paineis)
    confere("no fim: ponte, motor e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10_3_*  ·  pasta do ensaio: {E}  ·  esta rodada: {PR}")
sys.exit(1 if falhas else 0)
