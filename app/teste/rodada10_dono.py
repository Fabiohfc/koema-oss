# Rodada 10 · item 6 · o que o dono apontou ao usar o app em produção (rodada 9). Uma conferência (ou mais) por item, com a letra no nome:
#   A token: a ponte reinicia com a janela aberta e, SEM recarregar, a leitura protegida e o terminal seguem (a tela busca o token novo uma vez);
#     sem conseguir o token novo, a tela diz "A ponte reiniciou… recarregue a janela" em vez de estado velho.
#   B terminal: "Novo terminal" abre Shell e Claude Code de fato (kapp-teste-*; nada é digitado no Claude Code; encerrados pelo nome exato); sessão
#     de fora (criada por ESTE teste, nome no manifesto de ensaio) liga em leitura de verdade; quando não liga, a linha de estado diz por quê; "Cancelar" no menu.
#   C <select>: a lista de todo <select> abre legível no escuro e no claro (uma regra por token), com teclado (setas, Enter, Esc) e nome acessível.
#   D fila de teste rodando: uma linha diz o que trava, o que destrava e quando se sabe; assinaturas (nuvem) seguem oferecidas.
#   E contas: bloco "Contas e assinaturas" em Configurações › Modelos (estado + motivo) e "Conectar", que abre o Terminal com o lançador da conta.
#   F Predador na navegação principal em toda largura (Alt 7 no fim, sétima coluna no celular), caixa do alvo em destaque e "até onde vai hoje".
#   G adicionar pelo app: conexão MCP na configuração do Claude Code (arquivo FICTÍCIO, confirmação exata, cópia antes, Desfazer, segredo não
#     entra nem volta) e pedido de habilidade que vira decisão (SIMULADO no ensaio: nenhuma decisão real nasce).
# TUDO simulado: ponte de ensaio (3062, KOEMA_UI_DADOS novo), motor simulado (3063), programas FALSOS de assinatura, configuração MCP fictícia,
# decisão simulada, Chrome SEM JANELA deste teste (9343; perfil no scratch). Nenhuma pergunta a programa nenhum; nada em ~/.koema nem em ~/Koema-area.
# Fotos em prints/rodada10/r10_6_*: 1280 e 390 px, claro e escuro. Terminal com "@" na tela não é fotografado (pode ser conta).
# Uso: python3 teste/rodada10_dono.py   (R10_SEM_BUILD=1 reaproveita o build)
import hashlib, json, os, re, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/rodada10")
HORA = time.strftime('%H%M%S'); PR = os.path.realpath(f"{E}/dono_{HORA}"); DADOS = f"{PR}/dados"; TERM = f"{PR}/terminal"; ARQS = f"{PR}/arquivos"  # pasta nova a cada rodada; nada é apagado
PONTE, MOTOR, CDP = 3062, 3063, int(os.environ.get("R10_CDP", 9343))
B = f"http://127.0.0.1:{PONTE}"; FORA = f"r10fora-{HORA}"; SEGREDO = "sk-" + "r10ficticio" * 3  # chave FALSA, só para provar que env de servidor existente não volta
falhas, filhos, paineis = [], [], []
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
def area(a=os.path.expanduser("~/Koema-area")):
    return [(".", 0, os.lstat(a).st_mtime_ns)] + sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_size, os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
le = lambda arq: open(arq, encoding="utf-8").read() if os.path.exists(arq) else ""
linhas = lambda arq: [json.loads(l) for l in le(arq).splitlines() if l.strip()]
def decisoes_reais():  # só leitura: títulos das decisões de verdade, para provar que nenhuma nasceu deste teste
    for p in ("/var/lib/koema-decisoes/estado/decisoes.json", os.path.expanduser("~/.claude/koema-memory/_estado/decisoes.json")):
        try: return [d.get("titulo", "") for d in json.load(open(p)).get("decisoes", [])]
        except Exception: pass
    return []
antes_area, antes_koema, antes_tmux = area(), koema(), sessoes(); DE_ENSAIO = re.compile(r"kapp-teste-[a-f0-9]{8}$")
do_app = lambda: sorted(x for x in sessoes() - antes_tmux if DE_ENSAIO.match(x))

import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
if not os.path.exists(f"{E}/falsos/claude"): sys.exit("faltam os programas falsos de assinatura: rode antes python3 teste/rodada10_assinaturas.py")
for pasta in ("modelos", "chrome_dono"): os.makedirs(f"{E}/{pasta}", exist_ok=True)
for pasta in (DADOS, f"{TERM}/sub", f"{TERM}2", f"{ARQS}/pasta", f"{PR}/area", f"{PR}/fora"): os.makedirs(pasta)
open(f"{ARQS}/pasta/prova_r10.md", "w").write("# prova da leitura protegida\n"); json.dump({"ensaio": ARQS}, open(f"{DADOS}/raizes.json", "w"))
open(f"{PR}/manifesto.tsv", "w").write(f"# manifesto de ensaio\n{FORA}\n")
MCP = f"{PR}/claude_ficticio.json"; MCP_ANTES = json.dumps({"numStartups": 3, "mcpServers": {"existente": {"type": "stdio", "command": "/usr/bin/true", "args": [], "env": {"CHAVE_API": SEGREDO}}}}, indent=2)
open(MCP, "w").write(MCP_ANTES); os.chmod(MCP, 0o600)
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
    "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": f"{PR}/Koema-area",
    "KOEMA_MODELOS_DIR": f"{PR}/modelos_estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{PR}/fluxos",
    "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": f"{TERM}:{TERM}2", "KOEMA_UI_TERMINAL_MANIFESTO": f"{PR}/manifesto.tsv",
    "KOEMA_ASSINATURAS_BIN": f"{E}/falsos", "KOEMA_ASSINATURAS_BASE": f"{PR}/assin-base", "KOEMA_MCP_CLAUDE_JSON": MCP,
    "KOEMA_PREDADOR_RAIZ": f"{PR}/area/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl"}
sobe_ponte = lambda: sobe(["node", "servidor/koema-ui.mjs"], AMB, "ponte.log")
try:
    # sessão "de fora": criada por este teste (não é k-* de ninguém), só um shell numa pasta do rascunho; o nome está no manifesto de ensaio
    tmux("new-session", "-d", "-s", FORA, "-x", "100", "-y", "28", "-c", f"{PR}/fora", "--", "/usr/bin/env", "bash", "--norc")
    tmux("send-keys", "-t", f"={FORA}:", "echo sessao-de-fora-r10", "Enter")
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR), "SIM_EXTRA": "simulado-rapido"}, "motor.log")
    ponte = sobe_ponte()
    if not espera(lambda: not livre(PONTE) and not livre(MOTOR)): sys.exit("ponte ou motor simulado não subiram: veja os .log na pasta desta rodada")
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={E}/chrome_dono", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log")
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={E}/chrome_dono" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere(f"a porta {CDP} é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit(f"a porta {CDP} não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]
        pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        pedidos = []; pg.on("response", lambda r: pedidos.append((r.status, r.request.method, r.url.replace(B, ""))))
        def temas(nome, larguras=((1280, 820), (390, 844)), antes=None):  # fotos nas duas larguras e nos dois temas; `antes` roda a cada troca (ex.: reabrir uma lista)
            for larg, alt in larguras:
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(350)
                    if antes: antes()
                    pg.screenshot(path=f"{OUT}/r10_6_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth, (document.getElementById('conteudo') || document.body).scrollWidth, (document.getElementById('conteudo') || document.body).clientWidth]")
                confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1] and sw[2] <= sw[3], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(250)
        def foto(nome, alvo=None):
            if pg.locator("[role=status].k-shell").count(): pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=9000)  # o aviso some sozinho em 5 s: a foto espera
            temas(nome, antes=(lambda: alvo.first.scroll_into_view_if_needed()) if alvo is not None else None)
        api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch('/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        token = lambda: pg.evaluate("document.querySelector('meta[name=koema-token]').content")
        vai = lambda rota: (pg.evaluate("r => { window.location.hash = r }", f"#/{rota}"), pg.wait_for_timeout(500))  # troca de tela SEM recarregar a página
        dlg = pg.get_by_role("alertdialog"); aviso = pg.locator("[role=status].k-shell"); corpo = pg.locator("#conteudo")
        menu = pg.get_by_role("dialog", name="Novo terminal"); outros = pg.get_by_role("button", name="Novo terminal", exact=True); item = lambda i: menu.locator(f"button[data-lancador='{i}']")
        estado_term = pg.locator("#conteudo p[role=status]").first; tela = lambda: pg.locator(".xterm-rows").inner_text() if pg.locator(".xterm-rows").count() else ""
        ligado = lambda: estado_term.count() == 1 and " ".join(estado_term.inner_text().split()).startswith("ligado")
        def some_aviso():
            if aviso.count(): aviso.first.wait_for(state="detached", timeout=9000)
        def reinicia_ponte():
            global ponte
            derruba(ponte); espera(lambda: livre(PONTE), 8); ponte = sobe_ponte(); return espera(lambda: not livre(PONTE), 15) and espera(lambda: urllib.request.urlopen(f"{B}/api/k/h/estado", timeout=3).status == 200, 15)
        def encerra(nome):  # pela tela, pelo nome exato
            pg.locator(f"button[aria-label='Encerrar o terminal {nome}']").click(); dlg.get_by_text(re.compile(f"^Encerrar o terminal {nome} ")).wait_for(timeout=8000)
            dlg.get_by_role("button", name="Encerrar").click(); dlg.wait_for(state="detached", timeout=8000); return espera(lambda: nome not in sessoes(), 8)
        def abre_terminal(clica, rotulo):  # um clique no lançador + a confirmação do servidor; devolve (texto da confirmação, sessão nova)
            antes = set(do_app()); clica(); dlg.wait_for(timeout=8000); t = dlg.inner_text(); dlg.get_by_role("button", name=rotulo).click(); dlg.wait_for(state="detached", timeout=8000)
            espera(lambda: len(set(do_app()) - antes) == 1, 8); novas = sorted(set(do_app()) - antes); nome = novas[0] if novas else ""
            if nome:
                pid = tmux("display-message", "-p", "-t", f"={nome}:", "#{pane_pid}").stdout.strip()
                if pid.isdigit(): paineis.append(int(pid))
            return t, nome

        # ───────────────────────── A · token: a ponte reinicia com a janela aberta
        pg.goto(f"{B}/#/arquivos"); corpo.get_by_text("pasta", exact=True).first.wait_for(timeout=20000)
        t0 = token(); pg.evaluate("window.__sem_recarga = 'r10'")
        confere("A: antes de reiniciar, a página tem o token da ponte (64 hexadecimais) e a leitura protegida responde", bool(re.fullmatch(r"[0-9a-f]{64}", t0)) and api("arquivos?raiz=ensaio&caminho=pasta")[0] == 200)
        confere("A: a ponte de teste reiniciou (mesma porta, mesmos dados)", reinicia_ponte(), ponte.pid)
        s403 = api("arquivos?raiz=ensaio&caminho=pasta")
        confere("A: o defeito existe no servidor como antes: o token antigo volta 403 'token ausente ou inválido' (o servidor não foi afrouxado)", s403[0] == 403 and "token" in s403[1].get("erro", ""), s403)
        del pedidos[:]
        corpo.get_by_text("pasta", exact=True).first.click()  # leitura protegida PELA TELA (cliente do app), sem recarregar
        ok_leitura = espera(lambda: corpo.get_by_text("prova_r10.md").count() > 0, 10); t1 = token()
        r403 = [x for x in pedidos if x[0] == 403 and x[2].startswith("/api/k/arquivos")]; idx = [x for x in pedidos if x[2].startswith("/index.html")]
        confere("A: SEM recarregar, a leitura protegida pela tela funciona depois do reinício (a lista da pasta aparece)", ok_leitura and pg.evaluate("window.__sem_recarga") == "r10", [len(r403), len(idx)])
        confere("A: o caminho foi o previsto: 403 de token, UMA busca do HTML da ponte, token novo na página e a chamada repetida com sucesso", len(r403) >= 1 and len(idx) == 1 and t1 != t0 and bool(re.fullmatch(r"[0-9a-f]{64}", t1)) and any(x[0] == 200 and x[2].startswith("/api/k/arquivos?") and "caminho=pasta" in x[2] for x in pedidos), [len(r403), len(idx), t1 != t0])
        confere("A: o token nunca vai em endereço (nenhum pedido da página leva o token na URL)", not [x for x in pedidos if t0 in x[2] or t1 in x[2]])
        foto("a_leitura_depois_do_reinicio")
        # terminal shell depois de OUTRO reinício, ainda sem recarregar: a escrita (abrir) e o canal (WebSocket) usam o token renovado
        confere("A: segunda partida da ponte com a mesma janela", reinicia_ponte(), ponte.pid); del pedidos[:]
        vai("terminal"); outros.wait_for(timeout=20000); outros.click(); menu.wait_for(timeout=8000)
        confere("B: o menu 'Novo terminal' tem o botão Cancelar de volta, e ele fecha o menu sem abrir nada", menu.get_by_role("button", name="Cancelar", exact=True).count() == 1)
        foto("b_menu_com_cancelar")
        menu.get_by_role("button", name="Cancelar", exact=True).click(); confere("B: Cancelar fechou o menu; nenhuma sessão nasceu", menu.count() == 0 and not do_app())
        outros.click(); menu.wait_for(timeout=8000); menu.get_by_label("Subpasta").fill("sub")
        txt, shell = abre_terminal(lambda: item("shell").click(), "Abrir o terminal")
        espera(lambda: ligado() and len(tela().strip()) > 1, 20)
        confere("A: SEM recarregar, depois do reinício o terminal shell abre pela tela (escrita protegida + canal com o token novo)", bool(shell) and ligado() and pg.evaluate("window.__sem_recarga") == "r10" and token() != t1, [shell, " ".join(estado_term.inner_text().split())[:60] if estado_term.count() else "sem linha de estado"])
        confere("B: Shell abre de fato: confirmação do servidor com o comando e a pasta exatos, sessão kapp-teste-* viva", f"na pasta {TERM}/sub." in txt and "Abrir um terminal com Shell" in txt and shell in sessoes(), txt.replace("\n", " | ")[:200])
        pg.keyboard.type("echo r10-$((40+2))-ok"); pg.keyboard.press("Enter")
        confere("B: o shell responde ao que é digitado na tela (ida e volta pelo canal)", espera(lambda: "r10-42-ok" in tela(), 8), tela()[-80:])
        # a foto não leva usuário nem nome da máquina: o prompt do shell de ensaio é trocado antes (é um shell; no Claude Code nada é digitado)
        pg.keyboard.type("PS1='ensaio$ '; clear; echo r10-$((40+3))-ok"); pg.keyboard.press("Enter"); espera(lambda: "r10-43-ok" in tela() and "@" not in tela(), 8)
        if "@" in tela(): print("     (Shell: a tela tem '@' (usuário e máquina): não fotografada)")
        else: foto("b_shell_aberto")

        # ───────────────────────── B · Claude Code de fato (nada é digitado nele) e sessão de fora em leitura
        direto = pg.get_by_role("button", name="Claude Code", exact=True)
        if direto.count() and direto.is_enabled():
            txt, cl = abre_terminal(lambda: direto.click(), "Abrir o terminal")
            espera(lambda: ligado() and len(tela().strip()) > 3, 30); pg.wait_for_timeout(1500)
            pid = tmux("display-message", "-p", "-t", f"={cl}:", "#{pane_pid}\t#{pane_dead}").stdout.strip().split("\t") if cl else ["", "1"]
            confere("B: Claude Code abre de fato: sessão kapp-teste-* com o programa vivo no painel e a tela dele na janela (nada digitado)", bool(cl) and "Abrir um terminal com Claude Code" in txt and pid[0].isdigit() and os.path.exists(f"/proc/{pid[0]}") and pid[1] == "0" and ligado() and len(tela().strip()) > 3 and pg.evaluate("location.hash") == f"#/terminal/{cl}", [cl, len(tela().strip())])
            if "@" in tela(): print("     (Claude Code: a tela do programa tem '@' (pode ser conta): não fotografada)")
            else: foto("b_claude_aberto")
            if cl: confere("B: Claude Code encerrado pela tela, pelo nome exato", encerra(cl), cl); some_aviso()
        else: confere("B: Claude Code instalado para abrir pela tela", False, "o botão não existe ou está desligado")
        abas = [" ".join(t.split()) for t in pg.get_by_role("tab").all_inner_texts()]
        confere("B: a sessão de fora do manifesto de ensaio aparece como aba 'leitura', sem Encerrar; nenhuma k-* de outro agente entra no ensaio", len([a for a in abas if a.startswith(FORA) and a.endswith("leitura")]) == 1 and not [a for a in abas if a.startswith("k-")] and pg.locator(f"button[aria-label='Encerrar o terminal {FORA}']").count() == 0, abas)
        pg.get_by_role("tab", name=re.compile(f"^{FORA}")).click()
        liga_fora = espera(lambda: ligado() and "sessao-de-fora-r10" in tela(), 15); linha_fora = " ".join(estado_term.inner_text().split())
        confere("B: a sessão de fora LIGA para leitura de verdade (a tela dela aparece) e a linha diz que é só leitura", liga_fora and "só leitura" in linha_fora, linha_fora[:110])
        tmux("send-keys", "-t", f"={FORA}:", "echo chegou-ao-vivo", "Enter")
        confere("B: o que acontece na sessão de fora chega ao vivo à tela", espera(lambda: "chegou-ao-vivo" in tela(), 8))
        antes_fora = tmux("capture-pane", "-p", "-t", f"={FORA}:").stdout; pg.locator(".xterm").click(); pg.keyboard.type("echo NAO-DEVE-CHEGAR"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1200)
        confere("B: leitura é leitura: o que é digitado na tela NÃO chega à sessão de fora", tmux("capture-pane", "-p", "-t", f"={FORA}:").stdout == antes_fora and "NAO-DEVE-CHEGAR" not in antes_fora)
        foto("b_sessao_de_fora_leitura")
        # quando não liga, a linha diz por quê: a ponte reinicia e a tela é impedida de buscar o token novo
        pg.route("**/index.html", lambda r: r.abort()); confere("A: terceira partida da ponte (com a busca do token bloqueada pelo teste)", reinicia_ponte(), ponte.pid)
        if shell: pg.get_by_role("tab", name=re.compile("^Shell")).first.click()
        nao_ligou = espera(lambda: estado_term.count() == 1 and "não ligou:" in estado_term.inner_text(), 12); linha_erro = " ".join(estado_term.inner_text().split())
        confere("A: sem conseguir o token novo, a tela diz o que fazer ('A ponte reiniciou… recarregue a janela') em vez de 'token inválido' ou estado velho", nao_ligou and "A ponte reiniciou" in linha_erro and "recarregue a janela" in linha_erro and "token" not in linha_erro, linha_erro[:150])
        confere("B: quando um terminal não liga, a linha de estado diz por quê em uma linha", nao_ligou and len(linha_erro.split(" · ")[0]) < 130 and linha_erro.count(".") <= 1, linha_erro.split(" · ")[0])
        foto("a_nao_ligou_com_motivo")
        pg.unroute("**/index.html"); pg.get_by_role("tab", name=re.compile(f"^{FORA}")).click()
        confere("A: liberada a busca, a mesma janela se recupera sozinha no próximo pedido (sem recarregar)", espera(lambda: ligado(), 12) and pg.evaluate("window.__sem_recarga") == "r10")
        if shell:
            pg.get_by_role("tab", name=re.compile("^Shell")).first.click(); espera(lambda: ligado(), 12)
            confere("B: Shell encerrado pela tela, pelo nome exato; a sessão de fora segue viva", encerra(shell) and FORA in sessoes(), shell); some_aviso()

        # ───────────────────────── C · <select>: lista legível nos dois temas, teclado e nome acessível
        vai("config/modelos"); sel = pg.get_by_label("Modelo das conversas novas"); sel.wait_for(timeout=20000)
        confere("C: o navegador desenha a lista pela página (appearance: base-select), então ela segue os tokens e sai nas fotos", pg.evaluate("CSS.supports('appearance', 'base-select')") and sel.evaluate("e => getComputedStyle(e).appearance") == "base-select")
        for d in ("tab", "his"): pg.locator("button[aria-expanded=false]", has_text=re.compile("Tipo de trabalho|Escolhas feitas")).first.click(); pg.wait_for_timeout(250)
        def cores(esc):  # por <select> à vista: fundo e letra de cada opção, e o contraste entre os dois
            pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(250)
            return pg.evaluate("""() => { const lum = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
                const tok = (n) => 'rgb(' + getComputedStyle(document.documentElement).getPropertyValue(n).trim().split(/\\s+/).join(', ') + ')';
                return [...document.querySelectorAll('select')].map((s) => { const o = [...s.options].find((x) => !x.disabled) || s.options[0], e = getComputedStyle(o), a = lum(e.color), b = lum(e.backgroundColor);
                    return { nome: s.getAttribute('aria-label'), fundo: e.backgroundColor, letra: e.color, contraste: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 10) / 10, token: e.backgroundColor === tok('--k-surface') && e.color === tok('--k-text') }; }); }""")
        for esc in (True, False):
            cs = cores(esc)
            confere(f"C: tema {'escuro' if esc else 'claro'}: em todo <select> da tela a opção usa o fundo e a letra dos tokens, com contraste de leitura (>= 7:1)", len(cs) >= 4 and all(c["token"] and c["contraste"] >= 7 and c["nome"] for c in cs), [(c["nome"], c["contraste"]) for c in cs])
        aberto = lambda: sel.evaluate("e => e.matches(':open')")
        sel.focus(); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
        confere("C: teclado: Enter abre a lista", aberto())
        pg.keyboard.press("Escape"); pg.wait_for_timeout(250); confere("C: teclado: Esc fecha a lista sem mudar a escolha (e sem sair das Configurações)", not aberto() and sel.input_value() == "auto" and pg.evaluate("location.hash") == "#/config/modelos")
        pg.keyboard.press("Enter"); pg.wait_for_timeout(250); pg.keyboard.press("ArrowDown"); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
        confere("C: teclado: seta para baixo e Enter escolhem a opção seguinte", not aberto() and sel.input_value() != "auto", sel.input_value()); some_aviso()
        sel.select_option("auto"); pg.wait_for_timeout(500); some_aviso()
        confere("C: nome acessível: o <select> é uma caixa de escolha com o rótulo dele", pg.get_by_role("combobox", name="Modelo das conversas novas").count() == 1)
        def reabre():
            if not aberto(): sel.click(); pg.wait_for_timeout(350)
        temas("c_select_modelo_aberto", antes=reabre); confere("C: a lista fica aberta para a foto (escuro e claro, 1280 e 390)", aberto()); pg.keyboard.press("Escape")
        tabela = pg.locator("select[aria-label^='Modelo para ']").first
        if tabela.count():
            def reabre2():
                if not tabela.evaluate("e => e.matches(':open')"): tabela.scroll_into_view_if_needed(); tabela.click(); pg.wait_for_timeout(350)
            temas("c_select_tabela_aberto", larguras=((1280, 820),), antes=reabre2); pg.keyboard.press("Escape")
        vai("config/sistema"); pg.locator("summary", has_text="Abrir os registros").click(timeout=20000); nivel = pg.get_by_label("Nível"); nivel.wait_for(timeout=20000)
        def reabre3():
            if not nivel.evaluate("e => e.matches(':open')"): nivel.scroll_into_view_if_needed(); nivel.click(); pg.wait_for_timeout(350)
        temas("c_select_registros_aberto", larguras=((1280, 820),), antes=reabre3); pg.keyboard.press("Escape")
        cs = cores(True); confere("C: a mesma regra vale em outra tela (Serviços e registros), no escuro", len(cs) >= 2 and all(c["token"] and c["contraste"] >= 7 for c in cs), [(c["nome"], c["contraste"]) for c in cs]); cores(False)
        vai("terminal"); outros.wait_for(timeout=20000); outros.click(); menu.wait_for(timeout=8000); pasta_sel = menu.get_by_label("Pasta permitida")
        def reabre4():
            if not menu.count(): outros.click(); menu.wait_for(timeout=8000)
            if not pasta_sel.evaluate("e => e.matches(':open')"): pasta_sel.click(); pg.wait_for_timeout(350)
        temas("c_select_terminal_aberto", larguras=((1280, 820),), antes=reabre4); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        if menu.count(): menu.get_by_role("button", name="Cancelar", exact=True).click()

        # ───────────────────────── D · fila de teste de modelos rodando: a tela diz o que trava e o que não depende disso
        json.dump([{"pasta": "/qualquer/bakeoff_ensaio"}], open(f"{DADOS}/filas_ensaio.json", "w"))
        vai("motor"); pg.locator("button[aria-expanded]", has_text="Modelos instalados").click()
        lista = corpo.locator("section", has_text="Modelos instalados").last; linha_d = lista.locator("p[role=status]", has_text="travado").first; linha_d.wait_for(timeout=15000); td = " ".join(linha_d.inner_text().split())
        usar = lista.get_by_role("button", name="Usar este")
        confere("D: Motor local: com a fila rodando, 'Usar este' fica desligado (a trava existe)", usar.count() >= 1 and all(not usar.nth(i).is_enabled() for i in range(usar.count())), usar.count())
        partes = ["travado", "teste de modelos em fila (ensaio)", "Destrava sozinho quando a fila terminar", "não traz previsão de fim", "assinaturas (nuvem) não dependem desta trava"]
        confere("D: Motor local: uma linha no topo do bloco diz o que trava, o que destrava, quando se sabe e que as assinaturas não dependem disso", all(x in td for x in partes) and linha_d.evaluate("e => e.parentElement.firstElementChild === e"), td)
        foto("d_motor_fila_rodando", linha_d)
        vai("config/modelos"); trava = corpo.locator("[data-trava]"); trava.wait_for(timeout=20000); contas = corpo.locator("[data-contas]"); corpo.locator("[data-contas-link]").wait_for(timeout=20000)
        confere("D: Configurações › Modelos: a mesma linha aparece no topo, antes do caminho para as contas", all(x in " ".join(trava.inner_text().split()) for x in partes) and trava.evaluate("(e) => !!(e.compareDocumentPosition(document.querySelector('[data-contas-link]')) & Node.DOCUMENT_POSITION_FOLLOWING)"))
        foto("d_config_fila_rodando", trava)
        # esp. 2 (correção): as contas moram em Configurações › Contas e chaves; Modelos guarda o link
        corpo.locator("[data-contas-link] a").click(); contas.locator("li").first.wait_for(timeout=20000)
        confere("esp2: o link de Modelos leva a Configurações › Contas e chaves, com os três blocos (Assinaturas, Chaves, Motor local)", pg.evaluate("location.hash") == "#/config/contas" and [corpo.get_by_role("heading", name=n, exact=True).count() for n in ("Assinaturas", "Fontes por chave e servidores locais", "Motor local")] == [1, 1, 1])
        confere("esp2 (régua da onda de tela 1): o bloco de chaves é a lista de fontes com o cadastro; o campo da chave é do tipo senha, nasce vazio e sem preenchimento automático", "Fontes por chave e servidores locais" in corpo.locator("[data-chaves]").inner_text() and corpo.locator("[data-chaves] input[type=password]").count() == 1 and corpo.locator("[data-chaves] input[type=password]").input_value() == "" and corpo.locator("[data-chaves] input[type=password]").get_attribute("autocomplete") == "off" and corpo.locator("[data-chaves] textarea").count() == 0)
        confere("D: com a fila rodando, as contas de assinatura continuam oferecidas (conectada segue conectada; 'Entrar' segue ligado)", contas.locator("[data-conta=claude]").get_by_text("conectado", exact=True).count() == 1 and contas.get_by_role("button", name="Entrar").first.is_enabled())
        vai("conversa"); seletor = pg.locator("button[title^='Modelo desta conversa']"); seletor.wait_for(timeout=20000); seletor.click(); dialogo = pg.get_by_role("dialog", name="Escolher o modelo"); dialogo.get_by_role("radiogroup", name="Assinaturas").wait_for(timeout=10000)
        confere("D: no seletor da conversa, com a fila rodando, o modelo local não carregado fica desligado e a assinatura conectada segue disponível", dialogo.get_by_role("radio", name=re.compile("Simulado rápido")).is_disabled() and dialogo.get_by_role("radio", name=re.compile("^Claude Code")).first.is_enabled())
        link = dialogo.get_by_role("link", name="Gerenciar contas…")
        confere("E: o seletor tem a entrada 'Gerenciar contas…'", link.count() == 1)
        foto("e_seletor_conectar", link);
        if not dialogo.is_visible(): seletor.click(); dialogo.wait_for(timeout=8000)
        link.click(); pg.wait_for_timeout(600)
        confere("E: a entrada do seletor leva a Configurações › Contas e chaves", pg.evaluate("location.hash") == "#/config/contas")
        os.remove(f"{DADOS}/filas_ensaio.json"); vai("motor"); vai("config/modelos"); corpo.locator("[data-contas-link]").wait_for(timeout=20000); pg.wait_for_timeout(600)
        confere("D: sem fila, a linha da trava some", corpo.locator("[data-trava]").count() == 0)
        vai("config/contas"); contas.locator("li").first.wait_for(timeout=20000)

        # ───────────────────────── E · Contas e assinaturas: estado, motivo e como conectar
        cat = api("a/catalogo")[1]; ids = [a["id"] for a in cat["assinaturas"]]; precisa = [a for a in cat["assinaturas"] if a["estado"] == "precisa_entrar"]
        t_contas = " ".join(contas.inner_text().split())
        confere("E: bloco 'Assinaturas' em Configurações › Contas e chaves, com uma linha por conta do catálogo do servidor", contas.get_by_role("heading", name="Assinaturas").count() == 1 and [contas.locator(f"[data-conta='{i}']").count() for i in ids] == [1] * len(ids) and len(ids) >= 2, ids)
        confere("E: 'Conectar' aparece em quem precisa entrar e em conta de nuvem sem estado conhecido; conta conectada e conta local não têm o botão", all((contas.locator(f"[data-conta='{a['id']}']").get_by_role("button", name="Entrar").count() == 1) == (a["estado"] == "precisa_entrar" or (a["estado"] == "desconhecido" and a["nuvem"])) for a in cat["assinaturas"]))
        confere("E: cada conta mostra o estado (conectado / precisa entrar) e, se não conectada, o motivo", all(({"conectado": "conectado", "precisa_entrar": "precisa entrar", "desconhecido": "não sei ainda"}[a["estado"]] in contas.locator(f"[data-conta='{a['id']}']").inner_text()) and (a["estado"] == "conectado" or a.get("motivo", "") in " ".join(contas.locator(f"[data-conta='{a['id']}']").inner_text().split())) for a in cat["assinaturas"]) and len(precisa) >= 1, [(a["id"], a["estado"]) for a in cat["assinaturas"]])
        confere("E: as não suportadas aparecem como 'não suportada', com o motivo do servidor", all("não suportada" in contas.locator(f"[data-conta='{x['id']}']").inner_text() and x["motivo"] in " ".join(contas.locator(f"[data-conta='{x['id']}']").inner_text().split()) for x in cat["nao_suportadas"]), [x["id"] for x in cat["nao_suportadas"]])
        confere("E: a tela explica em uma linha como conectar (o app não faz login nem pede senha; abre o Terminal)", "O app não faz login nem pede senha" in t_contas and "abre o Terminal" in t_contas and "Conta nova entra do mesmo jeito" in t_contas)
        confere("E: nenhum campo de senha, chave ou token na tela das contas", contas.locator("input").count() == 0)
        foto("e_contas", contas)
        alvo = precisa[0]; lanc = {l["id"]: l for l in api("o2/terminal/catalogo")[1]["lancadores"]}[alvo["id"]]
        contas.locator(f"[data-conta='{alvo['id']}']").get_by_role("button", name="Entrar").click(); dlg.wait_for(timeout=8000); td = dlg.inner_text()
        confere("E: 'Conectar' chega à confirmação da rota de terminal, com o lançador daquela conta e a pasta exatos, e diz que o login é feito lá", f"Abrir um terminal com {lanc['nome']} ({lanc['comando']}) na pasta {TERM}." in td and "O login é feito por você, lá no terminal" in td and not do_app(), td.replace("\n", " | ")[:230])
        foto("e_conectar_confirmacao")
        dlg.get_by_role("button", name="Cancelar").click(); dlg.wait_for(state="detached", timeout=8000)
        confere("E: cancelar a confirmação não abre nada", not do_app() and pg.evaluate("location.hash") == "#/config/contas")
        # confirmando com o Shell no lugar do programa da conta (mesma função da tela), para provar a chegada ao Terminal sem abrir programa de assinatura
        s1, d1 = api("o2/terminal/abrir", {"lancador": "shell", "pasta": TERM}); s2, d2 = api("o2/terminal/abrir", {"lancador": "shell", "pasta": TERM, "confirmacao": d1.get("resumo")})
        if s2 == 200:
            pid = tmux("display-message", "-p", "-t", f"={d2['sessao']}:", "#{pane_pid}").stdout.strip(); pid.isdigit() and paineis.append(int(pid))
            vai(f"terminal/{d2['sessao']}"); confere("E: a sessão aberta por essa rota aparece ligada na tela Terminal", espera(lambda: ligado(), 15), d2["sessao"]); encerra(d2["sessao"]); some_aviso()
        else: confere("E: a rota de terminal abre com a confirmação exata", False, [s1, s2])

        # ───────────────────────── F · Predador na navegação principal e caixa do alvo em destaque
        vai("hoje"); lateral = pg.locator("aside nav[aria-label=Telas]"); lateral.wait_for(timeout=20000)
        bp = lateral.get_by_role("button", name="Predador")
        confere("F: 1280 px: Predador está na lateral (navegação principal), com o atalho no título", bp.count() == 1 and bp.is_visible() and bp.get_attribute("title") == "Predador (Alt 7)", bp.get_attribute("title"))
        rotas = []
        for n in range(1, 8): pg.keyboard.press(f"Alt+{n}"); pg.wait_for_timeout(350); rotas.append(pg.evaluate("location.hash").split("/")[1])
        confere("F: Alt 1 a 6 continuam nas seis telas de sempre, na mesma ordem; o atalho novo (Alt 7) entra no fim e abre o Predador", rotas == ["conversa", "hoje", "agentes", "memoria", "motor", "atividade", "predador"], rotas)
        alvo_s = corpo.locator("section[aria-label=Alvo]"); alvo_s.wait_for(timeout=20000); caixa = alvo_s.get_by_role("textbox").first
        confere("F: a caixa do alvo é o bloco em destaque da tela (o único cartão de destaque) e vem primeiro", "k-hero" in alvo_s.get_attribute("class") and corpo.locator(".k-hero").count() == 1 and alvo_s.evaluate("e => e.parentElement.firstElementChild === e") and caixa.is_visible())
        tt = " ".join(alvo_s.locator("[data-tipos]").inner_text().split()); sobre = api("p/sobre")[1]
        confere("F: a tela diz os tipos aceitos (arquivo, pasta, link, app, texto) e como reconhece cada um (tabela do servidor)", "arquivo, pasta, link, app ou texto" in tt and all(t["nome"] in tt for t in sobre["tipos"]), tt[:120])
        ao = " ".join(alvo_s.locator("[data-ate-onde]").inner_text().split())
        confere("F: a tela diz até onde o fluxo vai hoje: o que roda sozinho, onde espera o OK e que baixar/executar pedem decisão própria", all(x in ao for x in ["Até onde vai hoje", "até a proposta conferida", "Sozinha eu reconheço", "Espero o seu OK para 3 passos", "aprovar o plano de estudo", "despachar o estudo", "Baixar e executar o alvo não acontecem aqui", "decisão própria"]), ao)
        confere("F: nada sumiu: o bloco 'O que eu faço e o que eu recuso', intenção, escolher arquivo e Reconhecer continuam", corpo.get_by_role("heading", name=sobre["titulo"]).count() == 1 and alvo_s.get_by_role("radiogroup", name="Intenção").count() == 1 and alvo_s.get_by_role("button", name="Escolher arquivo").count() == 1 and alvo_s.get_by_role("button", name="Reconhecer").count() == 1)
        foto("f_predador_alvo")
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(400)
        barra = pg.locator("nav[aria-label=Telas]:not(aside nav)").last; bs = barra.get_by_role("button"); nomes = [b.get_attribute("aria-label") for b in bs.all()]
        cabem = barra.evaluate("n => [...n.querySelectorAll('button')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.width >= 44 && [...b.querySelectorAll('span')].every((s) => s.scrollWidth <= s.clientWidth + 1); })")
        confere("F: 390 px: a barra de baixo tem as seis telas de sempre e o Predador no fim; nenhum destino saiu", nomes == ["Conversa", "Precisa de você", "Agentes", "Memória", "Motor local", "Atividade", "Predador"], nomes)
        confere("F: 390 px: os sete botões cabem na largura, com alvo de toque de 44 px e rótulo sem corte", cabem, barra.evaluate("n => [...n.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().width))"))
        vai("hoje"); barra.get_by_role("button", name="Predador").click(); pg.wait_for_timeout(500)
        confere("F: 390 px: um toque na barra abre o Predador, com a caixa do alvo à vista", pg.evaluate("location.hash") == "#/predador" and caixa.is_visible())
        pg.set_viewport_size({"width": 1280, "height": 820})
        vai("config/atalhos"); confere("F: a lista de atalhos das Configurações diz Alt 1 a 7, com o Predador no fim", corpo.get_by_text("Conversa, Precisa de você, Agentes, Memória, Motor local, Atividade, Predador", exact=True).count() == 1)

        # ───────────────────────── G · adicionar pelo app: conexão MCP (arquivo fictício) e pedido de habilidade (decisão simulada)
        est = api("o2/mcp/estado")[1]
        confere("G: a ponte de ensaio aponta para a configuração FICTÍCIA do rascunho (nunca ~/.claude.json)", est.get("arquivo") == MCP and est.get("simulado") is True and not MCP.startswith(os.path.expanduser("~/.claude")), est)
        vai("config/mcp"); novo = corpo.locator("[data-mcp-novo]"); novo.wait_for(timeout=20000)
        confere("G: a lista de conexões lê o arquivo fictício (mostra 'existente') e não mostra o segredo dele", corpo.get_by_text("existente", exact=True).count() == 1 and SEGREDO not in pg.content())
        novo.get_by_role("button", name="Adicionar conexão").click(); f = novo.locator("form"); f.wait_for(timeout=8000)
        f.get_by_label("Nome da conexão").fill("r10-notas"); f.get_by_label("Programa da conexão").fill("/usr/bin/node"); f.get_by_label("Variáveis de ambiente, só os nomes").fill("NOTAS_DIR")
        f.get_by_label("Argumentos, um por linha").fill("servidor.mjs\n--porta=1")
        foto("g_mcp_formulario", f)
        f.get_by_label("Argumentos, um por linha").fill(f"servidor.mjs\n--token={SEGREDO}")  # a chave falsa não entra em foto
        f.get_by_role("button", name="Conferir e adicionar").click(); aviso.first.wait_for(timeout=8000)
        confere("G: argumento com cara de segredo é recusado antes de qualquer confirmação; o arquivo não muda", "parece conter chave ou token" in aviso.first.inner_text() and dlg.count() == 0 and le(MCP) == MCP_ANTES, aviso.first.inner_text()[:120]); some_aviso()
        f.get_by_label("Argumentos, um por linha").fill("servidor.mjs\n--porta=1")
        # esp. 1 (correção): testar → resumo exato → confirmar → ENTRA DESLIGADA (o arquivo do Claude Code não muda); Ligar é outro clique
        f.get_by_role("button", name="Testar").click(); f.locator("[data-teste]").wait_for(timeout=8000)
        confere("esp1: 'Testar' sonda sem executar e responde em uma frase; nada é gravado", f.locator("[data-teste]").get_attribute("data-teste") == "ok" and "Ele não foi executado no teste." in f.locator("[data-teste]").inner_text() and le(MCP) == MCP_ANTES, f.locator("[data-teste]").inner_text())
        f.get_by_role("button", name="Conferir e adicionar").click(); dlg.wait_for(timeout=8000); td = dlg.inner_text()
        confere("esp1: a confirmação diz que a conexão entra DESLIGADA e que nada muda no Claude Code agora", 'Guardar a conexão "r10-notas" DESLIGADA, só neste app' in td and "Nada muda na configuração do Claude Code agora" in td, td.replace("\n", " | ")[:200])
        dlg.get_by_role("button", name="Guardar desligada", exact=True).click(); dlg.wait_for(state="detached", timeout=8000); desl = novo.locator("[data-mcp-desligadas] li"); desl.first.wait_for(timeout=8000)
        confere("esp1: ENTRA DESLIGADA: aparece na lista com 'desligada' e 'Ligar'; o arquivo fictício do Claude Code segue byte a byte igual", desl.count() == 1 and "desligada" in desl.first.inner_text() and le(MCP) == MCP_ANTES and not os.path.exists(f"{DADOS}/mcp_copias") and "r10-notas" in le(f"{DADOS}/mcp_desligadas.json"), desl.first.inner_text().replace("\n", " ")[:160])
        foto("g_mcp_desligada", novo); some_aviso()
        novo.get_by_role("button", name="Ligar “r10-notas”").click(); dlg.wait_for(timeout=8000); td = dlg.inner_text()
        esperado = f'Adicionar a conexão MCP "r10-notas" à configuração do Claude Code ({MCP}), neste computador: programa /usr/bin/node com os argumentos "servidor.mjs" "--porta=1"; variáveis de ambiente por referência (o valor não passa pelo app): NOTAS_DIR.'
        confere("G: a confirmação mostra o texto exato do servidor (428): arquivo, programa, argumentos, variáveis só pelo nome, e a cópia antes", esperado in td and f"uma cópia do arquivo inteiro fica em {DADOS}/mcp_copias" in td and le(MCP) == MCP_ANTES and not os.path.exists(f"{DADOS}/mcp_copias"), td.replace("\n", " | ")[:260])
        foto("g_mcp_confirmacao")
        dlg.get_by_role("button", name="Adicionar", exact=True).click(); dlg.wait_for(state="detached", timeout=8000); corpo.get_by_text("r10-notas", exact=True).first.wait_for(timeout=8000); novo.locator("[data-mcp-desligadas]").wait_for(state="detached", timeout=8000)
        cfg = json.loads(le(MCP)); copias = [x for x in os.listdir(f"{DADOS}/mcp_copias") if x.endswith(".bak")]
        confere("G: gravado no arquivo fictício: a conexão nova (variável como referência ${NOME}) e o resto intacto", cfg["mcpServers"]["r10-notas"] == {"type": "stdio", "command": "/usr/bin/node", "args": ["servidor.mjs", "--porta=1"], "env": {"NOTAS_DIR": "${NOTAS_DIR}"}} and cfg["numStartups"] == 3 and cfg["mcpServers"]["existente"]["env"]["CHAVE_API"] == SEGREDO)
        confere("G: a cópia de antes existe e é o arquivo original, byte a byte", len(copias) == 1 and le(f"{DADOS}/mcp_copias/{copias[0]}") == MCP_ANTES, copias)
        confere("G: a tela lista a conexão nova e oferece Desfazer; o segredo do servidor que já existia não aparece na tela nem no registro de escritas", novo.get_by_role("button", name="Desfazer “r10-notas”").count() == 1 and SEGREDO not in pg.content() and SEGREDO not in le(f"{DADOS}/escritas.jsonl") and "r10-notas" in le(f"{DADOS}/escritas.jsonl"))
        foto("g_mcp_adicionada", novo)
        novo.get_by_role("button", name="Desfazer “r10-notas”").click(); dlg.wait_for(timeout=8000); td = dlg.inner_text()
        confere("G: Desfazer também confirma pelo texto exato (restaurar a cópia)", f"restaurar a configuração do Claude Code ({MCP}) para a cópia {copias[0]}" in td, td.replace("\n", " | ")[:200])
        dlg.get_by_role("button", name="Desfazer", exact=True).click(); dlg.wait_for(state="detached", timeout=8000); corpo.get_by_text("r10-notas", exact=True).wait_for(state="detached", timeout=8000)
        confere("G: desfeito: o arquivo fictício voltou a ser o original, byte a byte", le(MCP) == MCP_ANTES); some_aviso()
        # habilidade: a tela monta o pedido e ele vira decisão (SIMULADA aqui)
        titulos_antes = decisoes_reais()
        vai("config/skills"); hab = corpo.locator("[data-habilidade-nova]"); hab.wait_for(timeout=20000)
        confere("G: Habilidades tem 'Adicionar habilidade' e diz que instalar vira decisão do dono (o app não instala)", hab.get_by_role("button", name="Adicionar habilidade").count() == 1 and "vira decisão sua no painel" in hab.inner_text() and "Nada é instalado por aqui" in hab.inner_text())
        hab.get_by_role("button", name="Adicionar habilidade").click(); f = hab.locator("form"); f.wait_for(timeout=8000)
        f.get_by_label("Nome da habilidade").fill("r10-habilidade-ensaio"); f.get_by_label("Origem da habilidade").fill("https://exemplo.invalid/habilidades/r10"); f.get_by_label("Por que instalar").fill("prova da rodada 10: pedido de ensaio")
        ped = " ".join(f.locator("[data-pedido]").inner_text().split())
        confere("G: a tela mostra o PEDIDO pronto (nome, origem, por quê), que também dá para copiar", "Nome: r10-habilidade-ensaio" in ped and "Origem: https://exemplo.invalid/habilidades/r10" in ped and "Por quê: prova da rodada 10" in ped and f.get_by_role("button", name="Copiar o pedido").is_enabled())
        foto("g_habilidade_pedido", f)
        f.get_by_role("button", name="Registrar como decisão").click(); dlg.wait_for(timeout=8000); td = dlg.inner_text()
        confere("G: registrar pede a confirmação pelo texto exato, que diz que nada é baixado nem instalado agora", "Registrar este pedido no painel de decisões:" in td and "Instalar a habilidade r10-habilidade-ensaio" in td and "Nada é baixado nem instalado agora" in td and not os.path.exists(f"{DADOS}/decisoes_ensaio.jsonl"), td.replace("\n", " | ")[:200])
        foto("g_habilidade_confirmacao")
        dlg.get_by_role("button", name="Registrar no painel").click(); dlg.wait_for(state="detached", timeout=8000); fim = hab.locator("[data-pedido-feito]"); fim.wait_for(timeout=8000)
        anot = linhas(f"{DADOS}/decisoes_ensaio.jsonl")
        confere("G: no ensaio o registro é SIMULADO e a tela diz isso; o pedido fica anotado na pasta do ensaio", "SIMULADO" in fim.inner_text() and len(anot) == 1 and anot[0]["titulo"] == "Instalar a habilidade r10-habilidade-ensaio", fim.inner_text()[:100])
        confere("G: nenhuma decisão de verdade nasceu deste teste", not [t for t in decisoes_reais() if "r10-habilidade-ensaio" in t] and not [t for t in titulos_antes if "r10-habilidade-ensaio" in t])
        foto("g_habilidade_registrada", hab)

        confere("nenhum erro de script nas telas visitadas", not erros, erros[:3])
        pg.close()
finally:
    for sobra in sessoes() - antes_tmux:  # só o que nasceu neste teste: prefixo do ensaio ou a sessão de fora deste teste, pelo nome exato
        if DE_ENSAIO.match(sobra) or sobra == FORA: tmux("kill-session", "-t", f"={sobra}"); print("sessão deste teste encerrada pelo nome exato:", sobra)
    for p in filhos: derruba(p)
    time.sleep(1)
    confere("no fim: nenhuma sessão deste teste e as que já existiam intactas", antes_tmux <= sessoes() and not [x for x in sessoes() - antes_tmux if DE_ENSAIO.match(x) or x == FORA], sorted(sessoes() ^ antes_tmux))
    confere("tmux isolado: o servidor do ensaio foi derrubado (kill-server só do soquete dele)", TX.derruba(), TX.SOQUETE)
    confere("tmux isolado: o servidor PADRÃO não ganhou nenhuma sessão de teste (retrato antes/depois)", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), TX.ganhou(antes_padrao))
    confere("no fim: nenhum programa aberto nos terminais de ensaio continua vivo (por PID)", not [x for x in paineis if os.path.exists(f"/proc/{x}")], paineis)
    confere("no fim: ponte, motor e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
    confere("no fim: ~/.koema com a mesma lista de antes e ~/Koema-area intocada", koema() == antes_koema and area() == antes_area)
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10_6_*  ·  pasta desta rodada: {PR}")
sys.exit(1 if falhas else 0)
