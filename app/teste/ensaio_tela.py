# Onda de tela 1 · preparo comum das baterias de tela novas (o mesmo molde das rodada10*.py, num lugar só).
# Sobe a ponte de ensaio (3062, KOEMA_UI_DADOS novo), o motor de mentira (3063) e um Chrome SEM JANELA deste teste (9343, com conferência
# de identidade); tmux próprio; quadro, decisões, memória e eventos SINTÉTICOS. Nada lê nem grava na casa de quem roda.
# Uso, em cada bateria:
#   import ensaio_tela as T
#   with T.ensaio("nome") as e:      # e.pg (página), e.api, e.foto, e.confere, e.espera, e.PR, e.DADOS, e.WORK, e.AREA
#       ...
#   T.fim()                          # imprime o total e sai com 0 ou 1
# R10_DIR = pasta de rascunho (obrigatória). R10_SEM_BUILD=1 reaproveita o build. KOEMA_PRINTS troca a pasta das fotos.
import contextlib, json, os, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX
import portao_bakeoff
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PONTE, MOTOR, CDP = 3062, 3063, 9343
B = f"http://127.0.0.1:{PONTE}"
falhas = []
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
SERVIDOR = os.environ.get("KOEMA_TESTE_SERVIDOR", "servidor/koema-ui.mjs")  # retomada 18/11: KOEMA_TESTE_SERVIDOR aponta o ensaio para o servidor do PACOTE (dist/linux-unpacked/resources/servidor)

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
def _area(a=casa("~/Koema-area")):
    return sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None

class Ensaio: pass

@contextlib.contextmanager
def ensaio(nome, amb=None, antes=None, motor_amb=None, portatil=False, inspeciona_casa=True, midia_falsa=False,
           dados_padrao=False, dono_modo=False):
    """`amb`: variáveis extras; `antes(e)`: semeia dados antes da ponte.
    `portatil`: XDG próprio, sem KOEMA_UI_DADOS nem nota inicial; exercita PARTIDA.portatil.
    `inspeciona_casa=False`: não lista ~/.koema nem percorre ~/Koema-area reais.
    Tanto `amb` como `motor_amb` expandem {PR} para a pasta exclusiva da rodada.
    `midia_falsa=True` (onda 32r, padrão DESLIGADO — não muda nenhum teste que não pedir): sobe o Chrome com
    `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`, um microfone de mentira (tom sintético) que
    não exige hardware nem o microfone real do dono, e dispensa o diálogo de permissão do getUserMedia. Nunca o
    microfone de verdade; nunca a janela do dono (segue headless).
    """
    OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints_onda_tela1"; os.makedirs(OUT, exist_ok=True)
    E = os.environ.get("R10_DIR") or sys.exit("defina R10_DIR (pasta de rascunho desta rodada): este teste não escolhe pasta sozinho")
    e = Ensaio(); e.confere, e.espera, e.le, e.B = confere, espera, le, B
    e.PR = PR = os.path.realpath(f"{E}/{nome}_{time.strftime('%H%M%S')}"); e.DADOS = DADOS = f"{PR}/dados"; e.AREA = AREA = f"{DADOS}/Koema-area"; e.WORK = WORK = f"{DADOS}/work"; HUB = f"{PR}/hub"
    if dados_padrao and not portatil:
        e.DADOS = DADOS = f"{PR}/casa/.local/share/koema-canvas"; e.AREA = AREA = f"{DADOS}/Koema-area"; e.WORK = WORK = f"{DADOS}/work"
    if portatil:
        e.DADOS = DADOS = f"{PR}/xdg/koema-canvas"; HUB = f"{DADOS}/memoria"
        e.AREA = AREA = f"{PR}/casa/Koema-area"; e.WORK = WORK = f"{PR}/work"
    if dono_modo:
        e.DADOS = DADOS = f"{PR}/casa/.koema/canvas-v2"; e.AREA = AREA = f"{DADOS}/Koema-area"
    e.HUB = HUB
    antes_koema, antes_area = (sorted(os.listdir(casa("~/.koema"))), _area()) if inspeciona_casa else (None, None)
    antes_padrao = TX.padrao()
    if os.path.exists(casa("~/work/PAUSA_CARGA_PESADA")): sys.exit("PAUSA_CARGA_PESADA existe: nada pesado roda agora")
    portao_bakeoff.confere()
    for porta in (PONTE, MOTOR, CDP):
        if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
    # Portátil: a HOME fica vazia até a partida; o próprio app cria Koema-area.
    for pasta in ([] if portatil else [AREA]) + [f"{WORK}/sub", f"{HUB}/_estado", f"{E}/modelos", f"{PR}/chrome", f"{PR}/casa"]: os.makedirs(pasta, exist_ok=True)
    if dono_modo:
        os.makedirs(f"{PR}/casa/.koema", mode=0o700, exist_ok=True)
        open(f"{PR}/casa/.koema/koema.py", "w").write("# kernel sintético do ensaio\n")
    json.dump({"pendencias": [{"id": "p1", "texto": "Exemplo: revisar a proposta de orçamento", "estado": "aberta"}], "frentes": []}, open(f"{HUB}/_estado/quadro.json", "w"))
    if not portatil: open(f"{HUB}/nota_sintetica.md", "w").write("---\ntags: [reference]\ndate: 2026-11-13\n---\n# NOTA-SINTETICA-TELA1\n")
    open(f"{PR}/eventos.jsonl", "w").write(""); json.dump({}, open(f"{DADOS}/raizes.json", "w"))
    if not os.path.exists(f"{E}/modelos/routing-policy.json"): subprocess.run(["node", "teste/modelos_ensaio.mjs", f"{E}/modelos"], cwd=RAIZ, check=True)
    if os.environ.get("R10_SEM_BUILD") != "1" or not os.path.exists(f"{E}/dist-web/index.html"):
        subprocess.run(["npx", "vite", "build", "--config", "vite.web.config.ts", "--outDir", f"{E}/dist-web"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)
    # onda 18g (P3-13): o painel de decisões do ensaio existe e está vazio (antes o arquivo não existia, e a lateral dizia "faltou ler as
    # decisões" em todo print). Quem quer provar a leitura que falhou passa amb={"KOEMA_UI_DECISOES": "{PR}/decisoes_nao_existe.json"}.
    json.dump({"decisoes": []}, open(f"{PR}/decisoes.json", "w"))
    if antes: antes(e)
    filhos = []
    def sobe(cmd, env, log, fds=()):
        processo_amb = {**os.environ, **env}
        if dono_modo: processo_amb.pop("KOEMA_UI_DADOS", None)
        saida = open(f"{PR}/{log}", "a")
        p = subprocess.Popen(cmd, cwd=RAIZ, env=processo_amb, stdout=saida, stderr=subprocess.STDOUT,
                             start_new_session=True, pass_fds=fds); filhos.append(p)
        for fd in fds: os.close(fd)
        return p
    def derruba(p):
        try: os.killpg(p.pid, signal.SIGTERM)
        except ProcessLookupError: pass
        try: p.wait(timeout=8)
        except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.wait(timeout=5)
    e.sobe, e.derruba, e.filhos = sobe, derruba, filhos  # onda uso diário: reiniciar a ponte de ENSAIO no meio da bateria (e.reinicia_ponte)
    AMB = {**TX.AMB, "KOEMA_UI_AMBIENTE": "ensaio", "KOEMA_UI_PROCEDENCIA": "demonstracao", "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": DADOS, "KOEMA_UI_DIST": f"{E}/dist-web",
        "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_INBOX_PORTA": "9", "KOEMA_INBOX_DIR": f"{PR}/inbox",
        "KOEMA_MODELOS_DIR": f"{PR}/modelos_estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{PR}/fluxos",
        "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": WORK, "KOEMA_PREDADOR_RAIZ": f"{PR}/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl",
        "KOEMA_UI_HUB": HUB, "KOEMA_UI_DECISOES": f"{PR}/decisoes.json", "KOEMA_UI_EVENTOS": f"{PR}/eventos.jsonl",
        # A ponte ainda lê da casa de quem roda o que não tem variável própria (conversas antigas, rastros, conexões, repositórios, índice):
        # com a casa trocada SÓ no processo da ponte de ensaio, essas leituras caem numa pasta vazia do ensaio.
        "HOME": f"{PR}/casa", **{k: v.replace("{PR}", PR) for k, v in (amb or {}).items()}}  # em `amb`, "{PR}" vira a pasta desta rodada
    if dono_modo:
        AMB.pop("KOEMA_UI_DADOS", None)
        AMB.update({"KOEMA_UI_CASA_REAL": "1", "TMUX_TMPDIR": TX.DIR, "TMUX": ""})
    if portatil:
        raiz_xdg = f"{PR}/casa/.local/share" if dados_padrao else f"{PR}/xdg"
        AMB.update({"KOEMA_UI_DADOS": "", "KOEMA_UI_CASA_REAL": "0", "KOEMA_UI_PORTATIL": "1",
            "TMUX_TMPDIR": TX.DIR, "TMUX": "", "XDG_DATA_HOME": raiz_xdg,
            "XDG_CONFIG_HOME": f"{PR}/config", "XDG_CACHE_HOME": f"{PR}/cache", "XDG_STATE_HOME": f"{PR}/estado",
            "KOEMA_UI_INDICE": f"{DADOS}/indice_habilidades.tsv", "KOEMA_PREDADOR_CHAVE": f"{PR}/predador_chave",
            "KOEMA_GATEWAY_PORT": "9"})
    e.AMB = AMB
    # Onda 22: no modo portátil o teste faz o papel do processo principal do app: sorteia a chave, entrega à ponte por um pipe (como o app faz) e
    # libera a confirmação com ela. Sem isso a ponte recusa aprovar no navegador, de propósito, e a primeira memória nunca é escrita.
    e.CHAVE = os.urandom(32).hex() if portatil or dono_modo else None
    def sobe_ponte():
        if not (portatil or dono_modo): return sobe(["node", SERVIDOR], AMB, "ponte.log")
        r, w = os.pipe(); os.write(w, e.CHAVE.encode()); os.close(w)
        return sobe(["node", SERVIDOR], {**AMB, "KOEMA_UI_CHAVE_FD": str(r)}, "ponte.log", fds=(r,))
    def reinicia_ponte():  # derruba SÓ a ponte desta bateria (o processo que este teste subiu) e sobe outra com o mesmo ambiente e os mesmos dados
        velha = next(p for p in filhos if p.args[:2] == ["node", SERVIDOR] and p.poll() is None); derruba(velha)
        if not espera(lambda: livre(PONTE), 10): sys.exit("a ponte de ensaio não largou a porta")
        sobe_ponte()
        return espera(lambda: not livre(PONTE), 20)
    e.reinicia_ponte = reinicia_ponte
    try:
        sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR), "SIM_WORK": WORK, **{k: v.replace("{PR}", PR) for k, v in (motor_amb or {}).items()}}, "motor.log")
        sobe_ponte()
        if not espera(lambda: not livre(PONTE) and not livre(MOTOR)): sys.exit("ponte ou motor simulado não subiram: veja os .log na pasta desta rodada")
        chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={PR}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu",
            *(["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] if midia_falsa else []), "about:blank"], {}, "chrome.log")
        if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log")
        dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
        meu = chrome.poll() is None and f"--user-data-dir={PR}/chrome" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
        versao = {}
        def cdp_pronto():
            try:
                versao.update(json.loads(urllib.request.urlopen(
                    f"http://127.0.0.1:{CDP}/json/version", timeout=2).read()))
                return True
            except Exception:
                return False
        if not espera(cdp_pronto, 20): sys.exit("Chrome abriu a porta CDP, mas /json/version não ficou pronto")
        confere(f"a porta {CDP} é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
        if not meu: sys.exit(f"a porta {CDP} não é do Chrome deste teste")
        with sync_playwright() as p:
            nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]
            if portatil or dono_modo:
                def libera(_fonte, pedido, token):
                    q = urllib.request.Request(f"http://127.0.0.1:{PONTE}/api/k/o2/confirmar/liberar", data=json.dumps({"pedido": pedido}).encode(), method="POST",
                        headers={"content-type": "application/json", "origin": f"http://127.0.0.1:{PONTE}", "x-koema-token": token, "x-koema-app": e.CHAVE})
                    try: return json.loads(urllib.request.urlopen(q, timeout=8).read())
                    except urllib.error.HTTPError as x: return {"erro": (json.loads(x.read() or b"{}").get("erro") or f"recusada ({x.code})")}
                ctx.expose_binding("__koemaLibera", libera)
                ctx.add_init_script("window.koemaApp = { confirmar: (pedido, token) => window.__koemaLibera(pedido, token) };")
            e.ctx = ctx; e.pg = pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
            e.erros = erros = []; pg.on("pageerror", lambda x: erros.append(str(x)[:200]))
            def foto(rotulo, larguras=((1280, 820), (390, 844)), mascara=None, alvo=None):  # `mascara`: seletor coberto na foto (ex.: a tela do shell, que mostra o prompt de quem roda); `alvo` (onda 18g): seletor rolado para a vista em cada largura
                espera(lambda: pg.locator(".fixed.bottom-14 [role=status]").count() == 0, 7)  # aviso passageiro não entra na foto
                for larg, alt in larguras:
                    pg.set_viewport_size({"width": larg, "height": alt})
                    if alvo: pg.wait_for_timeout(200); pg.locator(alvo).first.scroll_into_view_if_needed(); pg.locator(alvo).first.evaluate("e => e.scrollIntoView({block: 'center'})")
                    for esc in (False, True):
                        pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                        pg.screenshot(path=f"{OUT}/{nome}_{rotulo}_{larg}_{'escuro' if esc else 'claro'}.png", mask=[pg.locator(mascara)] if mascara else [])
                    sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {rotulo}", sw[0] <= sw[1], sw)
                pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(200)
            e.foto = foto
            e.api = lambda rota, corpo=None: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch('/api/k/' + rota, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json',
                'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
            e.proj = lambda s: e.api(f"h/sessao?id={s}&desde=999999999")[1]["projecoes"]
            e.campo = lambda: pg.locator("textarea[aria-label='Mensagem']")
            e.dlg = lambda: pg.get_by_role("alertdialog")
            def conversa_nova():
                s = e.api("h/sessao/nova", {})[1]["sessao"]
                pg.goto(f"{B}/#/conversa/{s}"); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000); return s
            e.conversa_nova = conversa_nova
            pg.goto(f"{B}/#/hoje"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1000)
            hoje = e.api("hoje")[1]
            confere("ISO: 'hoje' lê o quadro SINTÉTICO e a fonte declarada fica na pasta do ensaio", str((hoje.get("fontes") or {}).get("quadro", "")).startswith(PR) and "Exemplo: revisar a proposta de orçamento" in json.dumps(hoje, ensure_ascii=False))
            yield e
            confere("nenhum erro de script nas telas visitadas", not erros, erros[:3])
            pg.close()
    finally:
        for p in filhos: derruba(p)
        time.sleep(1)
        TX.derruba()
        confere("TMUX: o servidor PADRÃO não ganhou nenhuma sessão de teste e não perdeu nenhuma das que tinha", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao())
        confere("no fim: ponte, motor simulado e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
        if inspeciona_casa:
            confere("no fim: ~/.koema com a mesma lista de antes e ~/Koema-area intocada", sorted(os.listdir(casa("~/.koema"))) == antes_koema and _area() == antes_area)
        else:
            confere("no fim: a ponte usou HOME sintética e kernel sintético", AMB["HOME"] == f"{PR}/casa"
                    and os.path.exists(f"{PR}/casa/.koema/koema.py") == dono_modo)
        print(f"fotos: {OUT}/{nome}_*  ·  pasta desta rodada: {PR}")

def fim():
    print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "")); sys.exit(1 if falhas else 0)
