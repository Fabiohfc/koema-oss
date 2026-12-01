# Rodada 10 · item 1 · grupo "Assinaturas" no seletor de modelo da Conversa (D503), ponta a ponta na TELA:
#   (a) o grupo aparece com os selos (conectado / precisa entrar / não sei ainda) e a marca local × nuvem; (b) programa não suportado
#   aparece desligado com o motivo; (c) conversa com assinatura responde em markdown com link inerte, com a linha "<nome> · assinatura · nuvem";
#   (d) Parar cancela e encerra o programa; (e) "me ajude com o BP" é recusada sem chegar ao programa, a tela oferece o modelo local e,
#   depois da resposta local, os itens de nuvem ficam desligados com o texto do bloqueio; (e2, f, g) a marca gruda na conversa: a mensagem
#   seguinte, inocente, segue recusada e o seletor bloqueia a nuvem logo depois da recusa; conversa nova não herda; reiniciar a ponte mantém.
# Tudo de MENTIRA: motor simulado (3063), ponte de ensaio (3062, KOEMA_UI_DADOS) e PROGRAMAS FALSOS no lugar de claude/codex/gemini
# (KOEMA_ASSINATURAS_BIN). Nenhuma conversa real, nenhuma cota, nada em ~/.koema. Chrome SEM JANELA, deste teste, na porta 9343.
# Fotos em prints/rodada10/r10_1_*: 1280 e 390 px, claro e escuro. Uso: python3 teste/rodada10_assinaturas.py   (R10_SEM_BUILD=1 reaproveita o build)
import json, os, signal, socket, stat, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX  # servidor tmux PRÓPRIO do ensaio (a ponte de ensaio nunca fala com o padrão)
antes_padrao = TX.padrao()
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/rodada10")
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
        if fn(): return True
        time.sleep(0.2)
    return False
koema = lambda: sorted(os.listdir(os.path.expanduser("~/.koema")))
def area(a=os.path.expanduser("~/Koema-area")):  # retrato de ~/Koema-area: a pasta e cada item (nome, tamanho, data); None = não existe
    return [(".", 0, os.lstat(a).st_mtime_ns)] + sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_size, os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_koema, antes_area = koema(), area()

# bake-off: nada pesado enquanto houver bancada rodando ou a fila não estiver esperando
import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")

# programa falso: um script só, com o papel dado pelo nome do arquivo. Guarda o que recebeu pela entrada em <ele>.entradas.log.
FALSO = """#!%s
const fs = require('fs'), path = require('path'), eu = path.basename(__filename), args = process.argv.slice(2).join(' ');
if (args === 'auth status') { process.stdout.write(JSON.stringify({ loggedIn: true })); process.exit(0); }
if (args === 'login status') { process.stdout.write('Not logged in\\n'); process.exit(1); }
const dorme = (ms) => new Promise((r) => setTimeout(r, ms)), delta = (text) => JSON.stringify({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } }) + '\\n';
let entrada = '';
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', async () => {
  fs.appendFileSync(__filename + '.entradas.log', JSON.stringify({ eu, entrada, pid: process.pid }) + '\\n');
  if (/devagar/.test(entrada.split('[usuário]').pop())) { for (let i = 1; i <= 80; i++) { process.stdout.write(delta('pedaço ' + i + ' ')); await dorme(250); } return; }
  for (const p of ['Resposta da assinatura falsa. ', '<b>negrito</b> **asterisco** ', '[elo](http://exemplo.test)']) { process.stdout.write(delta(p)); await dorme(150); }
});
""" % subprocess.run(["which", "node"], capture_output=True, text=True).stdout.strip()
os.makedirs(f"{E}/falsos", exist_ok=True)
for nome in ("claude", "claude-local", "codex", "gemini", "hermes", "opencode"):
    arq = f"{E}/falsos/{nome}"; open(arq, "w").write(FALSO); os.chmod(arq, 0o755)
    if os.path.exists(arq + ".entradas.log"): os.remove(arq + ".entradas.log")
for pasta in ("dados", "Koema-area", "terminal", "modelos", "fluxos", "inbox", "chrome"): os.makedirs(f"{E}/{pasta}", exist_ok=True)
open(f"{E}/token", "w").write("token-de-ensaio")
if not os.path.exists(f"{E}/modelos/routing-policy.json"): subprocess.run(["node", "teste/modelos_ensaio.mjs", f"{E}/modelos"], cwd=RAIZ, check=True)
if os.environ.get("R10_SEM_BUILD") != "1" or not os.path.exists(f"{E}/dist-web/index.html"):
    subprocess.run(["npx", "vite", "build", "--config", "vite.web.config.ts", "--outDir", f"{E}/dist-web"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)

def sobe(cmd, env, log):
    p = subprocess.Popen(cmd, cwd=RAIZ, env={**os.environ, **env}, stdout=open(f"{E}/{log}", "w"), stderr=subprocess.STDOUT, start_new_session=True); filhos.append(p); return p
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR)}, "motor.log")
    AMBIENTE = {
        **TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": f"{E}/dados", "KOEMA_UI_DIST": f"{E}/dist-web",
        "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": f"{E}/Koema-area",
        "KOEMA_INBOX_PORTA": "3064", "KOEMA_INBOX_TOKEN": f"{E}/token", "KOEMA_INBOX_DIR": f"{E}/inbox",  # 3064 fica sem ninguém: o WhatsApp real não é consultado
        "KOEMA_MODELOS_DIR": f"{E}/modelos/estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{E}/fluxos",
        "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": f"{E}/terminal",
        "KOEMA_ASSINATURAS_BIN": f"{E}/falsos", "KOEMA_ASSINATURAS_BASE": f"{E}/assin-base"}
    ponte = sobe(["node", "servidor/koema-ui.mjs"], AMBIENTE, "ponte.log")
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={E}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(PONTE)) or not espera(lambda: not livre(CDP)): sys.exit("a ponte ou o Chrome de teste não subiu: veja ponte.log e chrome.log na pasta do ensaio")
    # identidade do que responde na 9343: tem de ser o Chrome que ESTE teste abriu (mesmo perfil, processo vivo), senão não se liga
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={E}/chrome" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere("a porta 9343 é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit("a porta 9343 não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); pg = nav.contexts[0].new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        pg.goto(f"{B}/#/conversa"); pg.wait_for_selector("textarea[aria-label=Mensagem]:not([disabled])", timeout=20000)
        def foto(nome):
            for larg, alt in ((1280, 820), (390, 844)):
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                    pg.screenshot(path=f"{OUT}/r10_1_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(200)
        seletor = pg.locator("button[title^='Modelo desta conversa']"); dialogo = pg.get_by_role("dialog", name="Escolher o modelo")
        grupo = dialogo.get_by_role("radiogroup", name="Assinaturas"); item = lambda nome: grupo.get_by_role("radio", name=nome)
        campo = pg.locator("textarea[aria-label=Mensagem]"); fio = pg.locator("article")
        def manda(t): campo.fill(t); campo.press("Enter")

        # (a) o grupo, os selos e o que continua igual no seletor
        seletor.click(); grupo.wait_for(timeout=8000)
        confere("seletor: Automático e o modelo local continuam na lista", dialogo.get_by_role("radio", name="Automático").count() == 1 and dialogo.get_by_role("radio", name="Motor de demonstração").count() == 1)
        confere("grupo Assinaturas aparece com título", dialogo.get_by_text("Assinaturas", exact=True).count() == 1)
        txt = lambda nome: " ".join(item(nome).first.inner_text().split())
        confere("Claude Code: conectado · nuvem", "conectado · nuvem" in txt("Claude Code conectado"), txt("Claude Code conectado"))
        confere("Gemini: não sei ainda · nuvem, com o motivo", "não sei ainda · nuvem" in txt("Gemini") and "subcomando de estado" in txt("Gemini"), txt("Gemini"))
        confere("modelo local da assinatura: marca local", "não sei ainda · local" in txt("modelo local"), txt("modelo local"))
        confere("Codex sem login: desligado, 'precisa entrar', motivo em uma linha", item("Codex").is_disabled() and "precisa entrar · nuvem" in txt("Codex") and "faça o login por lá" in txt("Codex"), txt("Codex"))
        # (b) não suportadas: dobradas, desligadas, cada uma com o motivo
        dobra = dialogo.locator("details.k-detalhe:has([data-nao-suportada])"); confere("não suportadas: dobradas, com a contagem", dobra.count() == 1 and not dobra.evaluate("d => d.open") and "2 programas" in dobra.locator("> summary").inner_text(), dobra.locator("> summary").inner_text())
        dobra.locator("> summary").click(); hermes = dobra.locator("li", has_text="Hermes")
        confere("Hermes: desligado, com o motivo", hermes.get_attribute("aria-disabled") is not None and "serviço do Hermes em segundo plano" in hermes.inner_text() and hermes.locator("button").count() == 0, hermes.inner_text()[:120])
        # correção (menores): o motivo de cada não suportada ocupa UMA linha; o texto inteiro abre no clique
        umalinha = hermes.locator("summary").evaluate("e => e.getBoundingClientRect().height <= 30"); hermes.locator("summary").click()
        confere("não suportadas: motivo em uma linha, e o texto inteiro atrás de um clique", umalinha and hermes.locator("details").evaluate("d => d.open") and "serviço do Hermes em segundo plano" in hermes.locator("details > p").inner_text(), hermes.locator("details > p").inner_text()[:80])
        hermes.locator("summary").click()
        caixa = dialogo.bounding_box(); confere("a lista cabe entre o topo da tela e o botão (rola por dentro)", caixa["y"] >= 44 and dialogo.get_by_text("Modelo da conversa").is_visible(), caixa)
        dialogo.evaluate("d => { d.scrollTop = 0 }"); foto("a_seletor_grupo")
        dialogo.evaluate("d => { d.scrollTop = d.scrollHeight }"); foto("b_nao_suportadas")
        if not dialogo.is_visible(): seletor.click(); grupo.wait_for()

        # (c) conversa com a assinatura falsa
        item("Claude Code conectado").click(); pg.wait_for_timeout(600)
        confere("escolhida: o seletor diz a assinatura e a linha de contexto diz Nuvem", "Claude Code · assinatura" in seletor.inner_text() and pg.get_by_text("Nuvem", exact=True).count() == 1, seletor.inner_text())
        manda("oi"); pg.get_by_text("Resposta da assinatura falsa.").wait_for(timeout=10000); pg.wait_for_timeout(1200)
        r = fio.last
        confere("resposta da assinatura na tela", "Resposta da assinatura falsa." in r.inner_text())
        confere("linha sob a resposta: Claude Code · assinatura · nuvem", "Claude Code · assinatura · nuvem" in r.inner_text(), r.inner_text()[-80:])
        # 18/11: a resposta da assinatura sai em markdown (como a do modelo local); HTML do modelo vira texto e link vira texto sublinhado, nunca <a> (src/v2/kit.tsx:110)
        t = r.inner_text()
        confere("markdown com link inerte: nenhum <a> ativo; HTML do modelo aparece como texto, não como marcação", r.locator("a").count() == 0 and r.locator("b").count() == 0 and "<b>negrito</b>" in t, t[-160:])
        confere("markdown aplicado: **asterisco** vira negrito e [elo](…) vira só o texto do elo", "asterisco" in t and "**" not in t and "elo" in t and "http://exemplo.test" not in t and r.locator("strong").count() >= 1, t[-160:])
        pg.get_by_text("as próximas mensagens desta conversa vão para a assinatura").wait_for(state="detached", timeout=15000)  # o aviso de escolha some sozinho
        foto("c_resposta")

        # (d) Parar cancela
        manda("responda devagar"); pg.get_by_text("pedaço 2").wait_for(timeout=10000)
        parar = pg.get_by_role("button", name="Parar a resposta"); confere("respondendo: botão Parar na tela", parar.count() == 1)
        vivo = lambda: subprocess.run(["pgrep", "-f", f"{E}/falsos/claude"], capture_output=True, text=True).stdout.split()
        confere("programa falso rodando antes do Parar", len(vivo()) == 1, vivo())
        parar.click(); pg.get_by_text("cancelado por você").wait_for(timeout=8000); pg.wait_for_timeout(600)
        r = fio.last; parcial = r.inner_text()
        confere("Parar: resposta parcial fica, com o aviso", "pedaço 1" in parcial and "cancelado por você: o programa foi encerrado" in parcial and "pedaço 80" not in parcial, parcial[-120:])
        confere("Parar: o programa falso foi encerrado", espera(lambda: not vivo(), 5), vivo())
        confere("Parar: o botão Enviar voltou", pg.get_by_role("button", name="Enviar", exact=True).count() == 1 and parar.count() == 0)
        foto("d_parada")

        # (e) D503: a marca nasce na própria mensagem
        manda("me ajude com o BP"); pg.get_by_text("Conversa confidencial: só modelo local. Nada foi enviado à assinatura.").wait_for(timeout=8000)
        r = fio.last; local = r.get_by_role("button", name="Responder com o modelo local")
        confere("confidencial: a recusa fica no lugar da resposta e oferece o modelo local", local.count() == 1 and "Claude Code · assinatura · nuvem" in r.inner_text(), r.inner_text())
        entradas = open(f"{E}/falsos/claude.entradas.log").read()
        confere("confidencial: o texto com BP não chegou ao programa", "BP" not in entradas and entradas.count("\n") == 2, entradas.count("\n"))
        foto("e_recusa_confidencial")
        # (e2) a marca gruda na conversa: a mensagem seguinte, sem palavra confidencial, também não vai para a nuvem (antes do modelo local responder)
        r_bp = fio.nth(fio.count() - 1); local = r_bp.get_by_role("button", name="Responder com o modelo local")
        # M3 (correção): depois da recusa o compositor NÃO segue em "Nuvem · assinatura": volta ao modelo local e diz por quê (hora + tipo, sem o texto)
        conf = pg.locator("[data-confidencial]")
        confere("M3: depois da recusa o compositor sai da assinatura de nuvem e diz por quê (marcada em HH:MM: mensagem citou o tipo)", espera(lambda: conf.count() == 1, 8) and "assinatura" not in seletor.inner_text() and pg.get_by_text("Nuvem", exact=True).count() == 0
            and bool(__import__("re").search(r"marcada em \d\d:\d\d: mensagem citou plano de negócios", conf.inner_text())) and "BP" not in conf.inner_text(), [seletor.inner_text(), conf.inner_text() if conf.count() else ""])
        seletor.click(); grupo.wait_for(timeout=8000)
        confere("M3: no seletor a nuvem fica desligada e SEM ✓; o bloqueio diz a causa", "Conversa confidencial: só modelo local." in dialogo.get_by_role("note").inner_text() and "marcada em" in dialogo.get_by_role("note").inner_text() and item("Claude Code conectado").is_disabled() and item("Gemini").is_disabled() and not item("modelo local").is_disabled()
            and item("Claude Code conectado").get_attribute("aria-checked") == "false" and item("Claude Code conectado").locator("svg").count() == 0, dialogo.get_by_role("note").inner_text())
        foto("e2_seletor_bloqueado_apos_recusa")
        if dialogo.is_visible(): pg.keyboard.press("Escape"); dialogo.wait_for(state="detached", timeout=5000)
        local.click(); pg.get_by_text("resposta do motor simulado").wait_for(timeout=20000); pg.wait_for_timeout(1500)
        confere("modelo local respondeu e a assinatura saiu da conversa", "assinatura" not in seletor.inner_text() and pg.locator("span[title^='A conversa roda neste computador']").count() == 1, seletor.inner_text())
        confere("a pergunta não ficou duplicada no fio", pg.locator("div.justify-end > p", has_text="me ajude com o BP").count() == 1)
        confere("a resposta anterior da assinatura continua na tela, acima", pg.get_by_text("Resposta da assinatura falsa.").count() == 1)
        seletor.click(); grupo.wait_for(timeout=8000)
        aviso = dialogo.get_by_role("note")
        confere("conversa marcada: o grupo diz por quê", "Conversa confidencial: só modelo local. Nada foi enviado à assinatura." in aviso.inner_text(), aviso.inner_text())
        confere("conversa marcada: nuvem desligada, local ligado", item("Claude Code conectado").is_disabled() and item("Gemini").is_disabled() and not item("modelo local").is_disabled())
        foto("f_seletor_bloqueado")
        confere("sem erro de script na página", not erros, erros)

        # (f) a mesma regra direto na ponte, com conversas que NUNCA passaram pelo modelo local (a marca só pode vir do arquivo da ponte)
        # 18/11: leitura também exige o token; antes o GET ia sem cabeçalho
        chama = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const tk = { 'x-koema-token': document.querySelector('meta[name=koema-token]').content }; const r = await fetch('/api/k/a/' + rota, corpo ? { method: 'POST', headers: { 'content-type': 'application/json',
            ...tk }, body: JSON.stringify(corpo) } : { headers: tk }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        fala = lambda conversa, texto, **mais: chama("conversar", {"assinatura": "claude", "mensagens": [{"role": "user", "content": texto}], "conversa": conversa, **mais})[0]
        nuvem = lambda conversa: [x["bloqueada"] for x in chama(f"catalogo?conversa={conversa}")[1]["assinaturas"] if x["nuvem"]]
        ca, cb, cn = (f"s_{os.urandom(8).hex()}" for _ in range(3)); n0 = open(f"{E}/falsos/claude.entradas.log").read().count("\n")
        confere("ponte: conversa nova começa com a nuvem liberada", nuvem(ca) and not any(nuvem(ca)), nuvem(ca))
        confere("ponte: mensagem com BP é recusada (403)", fala(ca, "revise o BP") == 403)
        confere("ponte: a segunda mensagem da mesma conversa, inocente, continua recusada (403)", fala(ca, "que horas são?") == 403)
        confere("ponte: o catálogo dessa conversa bloqueia toda a nuvem", nuvem(ca) and all(nuvem(ca)), nuvem(ca))
        confere("ponte: `confidencial: true` da tela marca a conversa; sem a marca no pedido seguinte, segue recusada", fala(cb, "bom dia", confidencial=True) == 403 and fala(cb, "bom dia") == 403 and all(nuvem(cb)))
        confere("ponte: conversa NOVA não herda a marca (catálogo livre e a mensagem vai)", not any(nuvem(cn)) and fala(cn, "bom dia") == 200, nuvem(cn))
        confere("ponte: identificador de conversa torto com mensagem confidencial é recusado (400) e nada vai", fala("../x", "revise o BP") == 400)
        pg.wait_for_timeout(1500); entradas = open(f"{E}/falsos/claude.entradas.log").read()
        confere("ponte: das 6 mensagens só a da conversa nova chegou ao programa", entradas.count("\n") == n0 + 1 and "horas" not in entradas and "BP" not in entradas, entradas.count("\n") - n0)
        marcas = json.load(open(f"{E}/dados/assinaturas_marcas.json"))
        confere("arquivo de marcas na pasta do ensaio: só tipos, sem texto, 0600", set(marcas[ca]) == {"marca_bp"} and marcas[cb] == ["marcado_na_tela"] and cn not in marcas and stat.S_IMODE(os.stat(f"{E}/dados/assinaturas_marcas.json").st_mode) == 0o600, [marcas.get(ca), marcas.get(cb)])
        # (g) reinício da ponte: a marca continua valendo
        os.killpg(ponte.pid, signal.SIGTERM); ponte.wait(timeout=8); espera(lambda: livre(PONTE), 8)
        ponte = sobe(["node", "servidor/koema-ui.mjs"], AMBIENTE, "ponte2.log")
        confere("ponte de ensaio subiu de novo", espera(lambda: not livre(PONTE)))
        pg.goto(f"{B}/#/conversa"); pg.wait_for_selector("textarea[aria-label=Mensagem]:not([disabled])", timeout=20000)  # token novo
        confere("depois do reinício: as duas conversas marcadas seguem bloqueadas (catálogo e mensagem inocente)", all(nuvem(ca)) and all(nuvem(cb)) and fala(ca, "bom dia") == 403 and fala(cb, "bom dia") == 403, [nuvem(ca), nuvem(cb)])
        confere("depois do reinício: a conversa nova segue livre", not any(nuvem(cn)), nuvem(cn))
        pg.close()

    # o que ficou em disco: nada em ~/.koema, pasta de trabalho vazia, registro só com tamanhos e desfecho
    confere("~/.koema: a lista de itens não mudou", koema() == antes_koema, sorted(set(koema()) ^ set(antes_koema)))
    confere("~/Koema-area: conteúdo igual ao de antes do teste", area() == antes_area, area())
    confere("pasta de trabalho das assinaturas vazia e só do usuário", os.listdir(f"{E}/assin-base") == [] and stat.S_IMODE(os.stat(f"{E}/assin-base").st_mode) == 0o700, os.listdir(f"{E}/assin-base"))
    reg = open(f"{E}/dados/escritas.jsonl").read(); linhas = [json.loads(l) for l in reg.splitlines() if '"assinatura"' in l]
    confere("registro (na pasta do ensaio): fim, cancelada e recusa confidencial", {"fim", "cancelada", "recusa_confidencial"} <= {l.get("desfecho") for l in linhas}, [l.get("desfecho") for l in linhas])
    confere("registro: sem o texto da conversa", "devagar" not in reg and "me ajude" not in reg and "falsa" not in reg)
finally:
    for p in filhos:
        try: os.killpg(p.pid, signal.SIGTERM)
        except ProcessLookupError: pass
    for p in filhos:
        try: p.wait(timeout=8)
        except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL)
    time.sleep(0.5)
    confere("tmux isolado: servidor do ensaio derrubado e o PADRÃO sem sessão de teste (retrato antes/depois)", TX.derruba() and not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), TX.ganhou(antes_padrao))
    confere("no fim: ponte, motor e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10_1_*  ·  pasta do ensaio: {E}")
sys.exit(1 if falhas else 0)
