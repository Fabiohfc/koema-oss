# Rodada 6 · harness na tela e terminal embutido. Percorre, com MOTOR SIMULADO (teste/motor_simulado_r6.mjs, sem GPU), o roteiro de prova
# de cada onda do harness até onde o simulado permite, em pasta-raiz TEMPORÁRIA, e o terminal embutido só com shell (sessão kapp-teste-*).
# Janela: a do Electron empacotado pela porta de depuração KOEMA_CDP (padrão 9343) ou, com --chrome, um Chrome sem janela (para desenvolver).
# O próprio teste sobe e derruba a ponte de ensaio (pelos PIDs que ela grava). Nunca captura monitor: as fotos vêm da página.
# Kernel e quadro são de mentira (KOEMA_HARNESS_ENSAIO): nenhuma pendência, proposta de memória ou regra real é criada.
import json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# KOEMA_PRINTS (rodada 8): outra pasta de fotos, com prefixo da rodada e a largura de 768 px a mais
OUT, PREF, LARGS = (os.environ["KOEMA_PRINTS"], "r6_", [(1280, 820), (768, 900), (390, 844)]) if os.environ.get("KOEMA_PRINTS") else (f"{RAIZ}/prints/rodada6", "", [(1280, 820), (390, 844)]); os.makedirs(OUT, exist_ok=True)
B, P = "http://127.0.0.1:3045", 3045
CHROME = "--chrome" in sys.argv
falhas, pastas = [], []
# rodada 10: ~/Koema-area passou a existir na máquina (criada fora dos testes). A conferência deixa de ser "não existe" e vira "igual ao retrato de antes".
def area(a=os.path.expanduser("~/Koema-area")):
    return [(".", 0, os.lstat(a).st_mtime_ns)] + sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_size, os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_area = area()
# Porta de depuração da janela do app. NUNCA 9333 às cegas: em 12/11/2026 essa porta era de um Chrome de bake-off, e o teste dirigiu a página errada.
# Por isso a porta é própria (KOEMA_CDP, padrão 9343) e o teste só segue se quem responde nela for o Electron do Koema Canvas.
CDP = f"http://127.0.0.1:{os.environ.get('KOEMA_CDP', '9343')}"
def janela_do_app():
    ua = json.loads(urllib.request.urlopen(f"{CDP}/json/version", timeout=5).read()).get("User-Agent", "")
    if "Electron" not in ua: sys.exit(f"a porta de depuração {CDP} não é a do Electron do Koema Canvas ({ua[:60]}): não vou dirigir a janela de outro programa")
    return CDP
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
def ensaio(sem_raiz=False):
    """Sobe a ponte de ensaio numa pasta temporária NOVA (as antigas ficam; a lista sai no fim)."""
    global E
    E = tempfile.mkdtemp(prefix="koema_ensaio_r6_"); pastas.append(E)
    subprocess.run(["bash", "teste/ensaio_rodada6.sh"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E, "ENSAIO_SEM_RAIZ": "1" if sem_raiz else "0"}, stdout=subprocess.DEVNULL, check=True)
def para_ensaio(): tmux("kill-server"); subprocess.run(["bash", "teste/ensaio_rodada6.sh", "parar"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL); time.sleep(0.6)  # kill-server só do tmux DESTE ensaio
def api(rota, metodo="GET", corpo=None, tk=None):
    cab = {"x-koema-token": tk} if tk else {}
    if metodo == "POST": cab.update({"content-type": "application/json", "origin": B})
    r = urllib.request.Request(f"{B}/api/k/{rota}", method=metodo, headers=cab, data=json.dumps(corpo).encode() if corpo is not None else None)
    try:
        with urllib.request.urlopen(r, timeout=20) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
# rodada 10 (correção): a ponte de ensaio usa um servidor tmux próprio (<dados>/tmux); o teste fala com ele, nunca com o padrão
# onda de tela 1: soquete explícito (-S) e recusa se a pasta não existe (por TMUX_TMPDIR, pasta inexistente = servidor PADRÃO de quem roda)
def tmux(*a):
    soq = f"{E}/dados/tmux/tmux-{os.getuid()}/default"
    if not os.path.isdir(os.path.dirname(soq)): return subprocess.CompletedProcess(["tmux", *a], 97, "", "recusado: a pasta do soquete do ensaio não existe")
    return subprocess.run(["tmux", "-S", soq, *a], capture_output=True, text=True, env={k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_TMPDIR")})
existe = lambda rel: os.path.exists(f"{E}/Koema-area/{rel}")

with sync_playwright() as p:
    if CHROME:
        nav = p.chromium.launch(channel="chrome", headless=True); pg = nav.new_page(viewport={"width": 1280, "height": 820})
    else:
        pg = next(x for x in p.chromium.connect_over_cdp(janela_do_app()).contexts[0].pages if "janela=config" not in x.url)
        pg.set_viewport_size({"width": 1280, "height": 820})
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
    hash_ = lambda: pg.evaluate("location.hash")
    def vai(h, espera=800): pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(espera)
    def abre():  # recarrega a janela na ponte de ensaio que estiver no ar, numa conversa nova
        pg.goto(f"{B}/#/conversa"); pg.evaluate("() => { localStorage.clear(); location.hash = '#/conversa'; }"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=20000)
    def foto(nome, so_largo=False):
        for larg, alt in ([(1280, 820)] if so_largo and not PREF else LARGS):
            pg.set_viewport_size({"width": larg, "height": alt})
            for esc in (True, False):
                pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                pg.screenshot(path=f"{OUT}/{PREF}{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                if larg == 390 and esc:
                    sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"390 px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
        pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", True)
    def nova(): pg.get_by_role("button", name="Nova conversa").first.click(); pg.wait_for_timeout(350)
    def diz(t): pg.fill("textarea", t); pg.keyboard.press("Enter")
    def parada(t=30000): pg.wait_for_selector("button[aria-label=Enviar]", timeout=t); pg.wait_for_timeout(450)  # Enviar de volta = nenhum turno em curso
    cartao = pg.locator("section[aria-label='Pedido de aprovação']")
    def pedido(t=20000): cartao.wait_for(state="visible", timeout=t); pg.wait_for_timeout(250)
    def responde(nome): cartao.get_by_role("button", name=nome, exact=True).click(); pg.wait_for_timeout(700)
    def modo(nome):
        pg.locator("button[title='O que a Koema pode fazer nesta conversa']").click(); pg.wait_for_timeout(250)
        pg.get_by_role("radio", name=re.compile("^" + nome)).click(); pg.wait_for_timeout(700)
    arvore = lambda: pg.locator("main article").last
    bolhas = lambda: pg.locator("div.justify-end > p").all_inner_texts()

    # ── 0. Sem a pasta-raiz: o harness liga em só leitura e a tela diz como liberar a escrita (nada cria a pasta)
    ensaio(sem_raiz=True); abre()
    st, e = api("h/estado")
    confere("sem a pasta-raiz: o servidor liga o harness em só leitura e diz o motivo", st == 200 and e["escrita"] is False and any("não existe" in m for m in e["motivos"]) and not os.path.exists(f"{E}/Koema-area"), e["motivos"])
    pg.locator("button[title='O que a Koema pode fazer nesta conversa']").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Permissão desta conversa")
    confere("sem a pasta-raiz: 'Escreve com aprovação' fica travada e a tela explica 'crie a pasta ~/Koema-area'", dlg.get_by_role("radio", name=re.compile("^Escreve com aprovação")).is_disabled() and dlg.get_by_text("crie a pasta ~/Koema-area").count() == 1)
    foto("01_modo_sem_pasta_raiz"); pg.keyboard.press("Escape")
    vai("#/config/regras", 1200)
    confere("sem a pasta-raiz: Configurações › Regras diz que estão desligadas e por quê", pg.get_by_text("Regras desligadas").count() == 1 and pg.get_by_text("crie a pasta ~/Koema-area").count() == 1)
    confere("a pasta-raiz continua sem existir depois de usar a tela", not os.path.exists(f"{E}/Koema-area") and area() == antes_area)
    para_ensaio()

    # ── a partir daqui: ponte de ensaio com pasta-raiz temporária
    ensaio(); abre()
    tk = re.search(r'name="koema-token" content="([0-9a-f]{64})"', urllib.request.urlopen(f"{B}/").read().decode()).group(1)  # nunca impresso
    confere("rotas do harness e do terminal respondem; ação sem token é recusada", api("h/estado")[0] == 200 and api("o2/terminal/catalogo")[0] == 200 and api("h/sessao/nova", "POST", {})[0] == 403 and api("o2/terminal/abrir", "POST", {"lancador": "shell", "pasta": E})[0] == 403)
    confere("estado do harness dentro da pasta do ensaio (nada em ~/.koema/harness)", api("h/estado")[1]["raiz"] == f"{E}/Koema-area" and not os.path.exists(os.path.expanduser("~/.koema/harness")))
    foto("02_conversa_vazia")

    # ── 1. Onda 1 · só leitura recusa a escrita; aprovação (negar, uma vez, prazo); arquivos alterados; desfazer
    diz("Anota isso num arquivo"); parada()
    confere("só leitura: a escrita vem RECUSADA pelo servidor, em vermelho, e nada é gravado", arvore().get_by_text("recusada pelo servidor").count() == 1 and arvore().get_by_text("1 falha").count() == 1 and not existe("notas/ata.md") and cartao.count() == 0)
    confere("a conversa tem endereço próprio (sessão do harness)", bool(re.match(r"#/conversa/s_[a-f0-9]{16}$", hash_())), hash_())
    foto("03_escrita_recusada_em_so_leitura")
    modo("Escreve com aprovação")
    confere("chave de modo: a linha de contexto passa a dizer 'Escreve com aprovação'", pg.locator("button[title='O que a Koema pode fazer nesta conversa']").inner_text().strip() == "Escreve com aprovação")
    diz("Anota isso num arquivo"); pedido()
    texto = cartao.locator("pre").first.inner_text()
    confere("cartão de aprovação: texto exato do servidor (caminho real, bytes, conteúdo), foco em Negar, prazo visível", f"{E}/Koema-area/notas/ata.md" in texto and "--- conteúdo ---" in texto and "Texto de ensaio." in texto and pg.evaluate("document.activeElement.textContent") == "Negar" and cartao.get_by_role("timer").inner_text().startswith("fecha negado em 0:"), texto.split("\n")[0][:70])
    confere("cartão: Negar · Uma vez · Nesta sessão · Sempre, com a explicação de cada um", [b.strip() for b in cartao.get_by_role("button").all_inner_texts()] == ["Negar", "Uma vez", "Nesta sessão", "Sempre…"] and cartao.get_by_text("cria uma regra que dispensa o cartão também em outras conversas").count() == 1)
    confere("com pedido aberto, Enviar vira Parar", pg.locator("button[aria-label='Parar a resposta']").count() == 1 and pg.locator("button[aria-label=Enviar]").count() == 0)
    foto("04_cartao_de_aprovacao")
    responde("Negar"); parada()
    confere("negar: a linha fica 'negada por você' (neutra, sem vermelho) e nada é gravado", arvore().get_by_text("negada por você").count() == 1 and arvore().get_by_text("falha").count() == 0 and not existe("notas/ata.md"))
    diz("Anota isso num arquivo"); pedido(); responde("Uma vez"); parada()
    confere("uma vez: o arquivo é gravado na pasta-raiz temporária", existe("notas/ata.md") and open(f"{E}/Koema-area/notas/ata.md").read() == "# Ata\n\nTexto de ensaio.\n")
    alt = arvore().locator("section[aria-label='Arquivos alterados neste turno']")
    confere("cartão de arquivos alterados no fim do turno, com 'Desfazer turno'", alt.get_by_text("1 arquivo alterado").count() == 1 and alt.get_by_text("notas/ata.md").count() == 1 and alt.get_by_text(re.compile("criado · 24 B")).count() == 1 and alt.get_by_role("button", name="Desfazer turno").count() == 1)
    confere("linha do tempo dobrada por padrão: 'Concluído em N s · usou 1 ferramenta'", arvore().locator("details.group\\/t").get_attribute("open") is None and bool(re.search(r"Concluído em [\d,]+ s\s*· usou 1 ferramenta", arvore().locator("details.group\\/t > summary").inner_text())))
    foto("05_arquivos_alterados")
    alt.get_by_role("button", name="Desfazer turno").click(); pg.wait_for_timeout(700)
    dlg = pg.get_by_role("alertdialog")
    confere("desfazer: a prévia do servidor diz o que volta (o arquivo é removido); nada mudou ainda", dlg.get_by_text(re.compile("notas/ata.md: é removido")).count() == 1 and existe("notas/ata.md") and pg.evaluate("document.activeElement.textContent") == "Cancelar")
    foto("06_desfazer_previa", so_largo=True)
    dlg.get_by_role("button", name="Desfazer turno").click(); pg.wait_for_timeout(1200)
    confere("desfazer: o arquivo some do disco e o cartão diz 'turno desfeito' (sem o botão)", not existe("notas/ata.md") and alt.get_by_text("turno desfeito").count() == 1 and alt.get_by_role("button", name="Desfazer turno").count() == 0)
    diz("Anota isso num arquivo e cria a pendência"); pedido(); responde("Uma vez"); pedido(); 
    confere("segundo cartão do mesmo turno: a pendência, com o texto dela", "Revisar a ata de ensaio" in cartao.locator("pre").first.inner_text())
    responde("Uma vez"); parada()
    alt = arvore().locator("section[aria-label='Arquivos alterados neste turno']")
    confere("pendência criada (quadro de mentira) aparece como 'não volta pelo Desfazer'", alt.get_by_text(re.compile("Pendência criada no quadro: Revisar a ata de ensaio")).count() == 1 and alt.get_by_text("não volta pelo Desfazer").count() == 1)
    alt.get_by_role("button", name="Desfazer turno").click(); pg.wait_for_timeout(700)
    confere("desfazer: a prévia diz o que NÃO volta (a pendência)", pg.get_by_role("alertdialog").get_by_text(re.compile("NÃO é desfeito")).count() == 1)
    pg.get_by_role("alertdialog").get_by_role("button", name="Cancelar").click()
    # retomada no meio de um turno: pedido aberto, recarrega a janela, o mesmo transcrito e o mesmo cartão voltam
    diz("Anota isso num arquivo"); pedido(); antes = (bolhas(), cartao.locator("pre").first.inner_text(), pg.locator("main article").count())
    pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=20000); pedido()
    confere("retomada: recarregar a janela no meio do turno traz o mesmo transcrito e o mesmo cartão", (bolhas(), cartao.locator("pre").first.inner_text(), pg.locator("main article").count()) == antes, f"{len(antes[0])} pedidos, {antes[2]} respostas")
    # caixa "Precisa de você": o pedido aberto entra na contagem única; adiar tira e a contagem cai
    h, ag, cx = (api(r)[1] for r in ("hoje", "agentes", "h/precisa-de-mim"))
    soma = len(h["decisoes"] or []) + len(h["pendencias"] or []) + sum(1 for t in ag["tmux"] or [] if t["precisa"])
    vai("#/hoje", 6500)
    selo = lambda: int(pg.locator("section[aria-label='Precisa de você'] [data-total]").inner_text())
    confere("Precisa de você: contagem única = decisões + sessões paradas + pendências + caixa do harness", cx["total"] >= 1 and selo() == soma + cx["total"], f"{selo()} = {soma} + {cx['total']}")
    linha = pg.locator("main").get_by_text("A Koema pede aprovação para gravar arquivo")
    confere("Hoje lista o que as conversas esperam, em português, com Abrir e Adiar", linha.count() == 1 and pg.locator("main").get_by_role("button", name="Adiar 1 h").count() >= 1)
    foto("07_precisa_de_voce_com_itens_da_conversa")
    n0 = selo(); pg.locator("main").get_by_role("button", name="Adiar 1 h").first.click(); pg.wait_for_timeout(1500)
    confere("adiar: o item sai da contagem (volta sozinho na hora marcada) e a tela diz quantos estão adiados", selo() == n0 - 1 and pg.locator("main").get_by_text(re.compile("1 item adiado")).count() >= 1, f"{n0} -> {selo()}")
    pg.go_back(); pg.wait_for_timeout(900); pedido()
    confere("prazo: o cartão fecha negado sozinho ('negada por prazo')", True)  # espera o prazo de 25 s do ensaio
    cartao.wait_for(state="detached", timeout=40000); parada()
    confere("prazo vencido: linha 'negada por prazo', nada gravado", arvore().get_by_text("negada por prazo").count() == 1 and arvore().locator("details.group\\/t > summary").get_by_text("1 venceu sem resposta").count() == 1)

    # ── 2. Ondas 2 e 4 · "Sempre" com o texto da regra e a janela; tela de regras; árvore com falha; exportar trajetória
    nova(); modo("Escreve com aprovação")
    diz("Grave a ata com regra"); pedido(); cartao.get_by_role("button", name="Sempre…").click(); pg.wait_for_timeout(1000)
    regra = cartao.locator("pre", has_text='Criar regra "Sempre"')  # rodada 7: o cartão ganhou o texto exato dobrado (outro <pre>); acha a regra pelo texto
    confere("Sempre: antes de criar, o cartão mostra o TEXTO da regra que o servidor devolveu", 'Criar regra "Sempre" para gravar arquivo' in regra.inner_text() and "só o arquivo" in regra.inner_text() and "Validade: 8 h" in regra.inner_text() and not existe("atas/ata.md"))
    confere("Sempre: a janela é dita em português (no ensaio, 8 segundos; em produção, 2 minutos)", cartao.get_by_text(re.compile("A regra só começa a valer 8 segundos depois de criada")).count() == 1 and cartao.get_by_text(re.compile("Precisa de você")).count() == 2)  # rodada 8: o nome da tela está também no texto da regra que o servidor devolve
    foto("08_cartao_sempre_texto_da_regra")
    cartao.get_by_label("Alcance da regra").select_option("p:atas"); pg.wait_for_timeout(900)
    confere("Sempre: mudar o alcance pede o texto de novo (agora 'dentro da pasta')", "dentro da pasta" in regra.inner_text())
    cartao.get_by_label("Alcance da regra").select_option("arquivo"); pg.wait_for_timeout(900)
    cartao.get_by_role("button", name="Criar a regra e aprovar").click(); parada()
    confere("Sempre: a regra nasce e esta escrita é feita", existe("atas/ata.md") and len(api("h/regras")[1]["vigentes"]) == 1)
    diz("Grave a ata com regra"); pedido()
    confere("dentro da janela de arrependimento a regra NÃO vale: o cartão volta", True)
    responde("Negar"); parada()
    cx = api("h/precisa-de-mim")[1]
    confere("regra criada aparece em Precisa de você para conferir", cx["por_tipo"]["regra_criada"] == 1)
    time.sleep(8.5)
    diz("Grave a ata com regra"); parada()
    r = api("h/regras")[1]["vigentes"][0]
    confere("passada a janela, a mesma escrita é feita SEM cartão, a regra registra o uso e a conversa diz que passou pela regra", arvore().get_by_text("passou por uma regra “Sempre”").count() == 1 and pg.get_by_text(re.compile("Regra “Sempre” criada neste turno")).count() == 1 and cartao.count() == 0 and r["usos"] == 1 and arvore().get_by_text("1 arquivo alterado").count() == 1, f"usos={r['usos']}")
    vai("#/hoje", 6500)
    confere("Hoje: 'Regra criada: confira', com Ver a regra e Conferi", pg.locator("main").get_by_text(re.compile("^Regra criada: confira \\(gravar arquivo")).count() >= 1 and pg.locator("main").get_by_role("button", name="Conferi", exact=True).count() == 1)
    pg.locator("main").get_by_role("link", name="Ver a regra").click(); pg.wait_for_timeout(1500)
    confere("Configurações › Regras de aprovação: a regra, o alvo, a validade, os usos e o último uso", hash_() == "#/config/regras" and pg.get_by_text("1 regra em vigor").count() == 1 and pg.get_by_text(re.compile("Pode gravar arquivo sem pedir: o arquivo .*atas/ata.md")).count() == 1 and pg.get_by_text(re.compile("vale até .* · 1 uso no total \\(1 de 10 nas últimas 24 h\\) · último")).count() == 1 and pg.get_by_role("button", name="Revogar todas").count() == 1)
    foto("09_config_regras")
    pg.get_by_role("button", name="Revogar", exact=True).click(); pg.wait_for_timeout(400)
    confere("revogar pede confirmação, com foco em Cancelar", pg.get_by_role("alertdialog").count() == 1 and pg.evaluate("document.activeElement.textContent") == "Cancelar")
    pg.get_by_role("alertdialog").get_by_role("button", name="Revogar").click(); pg.wait_for_timeout(1200)
    confere("revogada: nenhuma regra em vigor; ela vai para 'Regras que já não valem'", pg.get_by_text("Nenhuma regra em vigor").count() == 1 and pg.get_by_text(re.compile("Regras que já não valem \\(1\\)")).count() == 1 and api("h/regras")[1]["vigentes"] == [])
    pg.keyboard.press("Escape"); pg.wait_for_timeout(500); vai("#/conversa", 900)
    diz("Grave a ata com regra"); pedido()
    confere("depois de revogar, a escrita volta a pedir o cartão", True); responde("Negar"); parada()
    # árvore com falha vinda do evento
    nova(); diz("O que está comigo no quadro?"); parada()
    t = arvore().locator("details.group\\/t")
    confere("árvore: turno com falha abre sozinho, destaca o nó que falhou e conta '1 falha' (o texto do modelo não decide)", t.get_attribute("open") is not None and t.locator("summary").first.get_by_text("1 falha").count() == 1 and t.locator("details.border-koema-danger").count() == 1 and t.locator("details.border-koema-danger").get_by_text("recusada pelo servidor").count() == 1 and t.locator("details.group\\/p").count() == 2)
    t.locator("details.group\\/p > summary").first.click(); pg.wait_for_timeout(250)
    confere("árvore: o nó aberto mostra o que pediu e o que voltou em frases; o JSON fica dobrado", t.get_by_text("Devolveu", exact=True).count() == 1 and t.locator("details.group\\/j pre").first.is_hidden() and t.get_by_text(re.compile("^Frente: |^Pendência: |\\d+ frentes, \\d+ pendências")).count() >= 1)
    foto("10_arvore_com_falha")
    confere("copiar e refazer sob a última resposta", arvore().get_by_role("button", name="Copiar").count() == 1 and arvore().get_by_role("button", name="Refazer").count() == 1)
    arvore().get_by_role("button", name="Refazer").click(); parada()
    confere("refazer: a resposta nova fica no lugar da anterior, com '2 de 2' (rodada 7; a anterior continua no registro)", bolhas() == ["O que está comigo no quadro?"] and pg.get_by_text("2 de 2").count() == 1)
    vai("#/config/sessoes", 1300)
    pg.get_by_role("button", name="Exportar trajetória").first.click(); pg.wait_for_timeout(1200)
    arqs = [f for _, _, fs in os.walk(f"{E}/dados/harness/trajetorias") for f in fs]
    confere("Configurações › Sessões: exportar trajetória grava os dois arquivos (sem o texto da conversa) e mostra onde", sorted(x.split(".")[-1] for x in arqs) == ["json", "md"] and pg.locator("p.font-mono").count() == 2 and not any("conteudo" in a for a in arqs), arqs)
    foto("11_config_sessoes")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(500)

    # ── 3. Onda 3 · planejar antes (cartão do plano: comentar, recusar, editar, aprovar), tarefas, fora do plano, plano obrigatório, fila e enviar já
    vai("#/conversa", 600); nova(); modo("Escreve com aprovação")
    pg.get_by_role("switch", name="Planejar antes").click(); pg.wait_for_timeout(700)
    diz("Anote a ata e abra a pendência de revisão"); plano = pg.locator("section[aria-label='Plano para revisar']"); plano.wait_for(state="visible", timeout=20000); parada()
    confere("planejar antes: vem o cartão do plano (2 passos, o que cada um grava) e NADA é gravado", plano.locator("ol > li").count() == 2 and plano.get_by_text("grava: atas/ata.md").count() == 1 and plano.get_by_text("grava: pendência").count() == 1 and pg.evaluate("document.activeElement.textContent") == "Recusar" and plano.get_by_text("Aprovar o plano não aprova as escritas").count() == 1)
    plano.get_by_role("button", name="Comentar este passo").nth(1).click(); pg.keyboard.type("grave em atas/2026-11.md"); pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    confere("comentário por passo fica no passo", plano.locator("ol > li").nth(1).get_by_text("Você: grave em atas/2026-11.md").count() == 1)
    foto("12_cartao_do_plano")
    diz("ajuste o plano"); pg.wait_for_timeout(1500); parada()
    confere("plano novo depois do comentário (caminho trocado)", plano.get_by_text("grava: atas/2026-11.md").count() == 1)
    plano.get_by_role("button", name="Recusar").click(); pg.wait_for_timeout(800)
    confere("recusar: o cartão sai e nada foi gravado", plano.count() == 0 and not existe("atas/2026-11.md"))
    diz("faça o plano de novo"); plano.wait_for(state="visible", timeout=20000); parada()
    plano.get_by_role("button", name="Editar").click(); pg.wait_for_timeout(300)
    plano.get_by_label("Título do plano").fill("Ata de novembro e pendência"); plano.get_by_role("button", name="Guardar como plano novo").click(); pg.wait_for_timeout(1000)
    confere("editar: volta como plano novo, 'editado por você', ainda por aprovar", plano.get_by_text("Plano editado por você").count() == 1 and plano.get_by_role("heading", name="Ata de novembro e pendência").count() == 1)
    plano.get_by_role("button", name="Aprovar o plano").click(); pg.wait_for_timeout(1000)
    tarefas = pg.locator("details.group\\/tf")
    confere("aprovar: o cartão sai, aparece a lista de tarefas compacta ('0 de 2') e 'Plano em vigor' com Encerrar", plano.count() == 0 and tarefas.get_by_text("Tarefas · 0 de 2").count() == 1 and tarefas.get_attribute("open") is None and pg.get_by_text("Plano em vigor").count() == 1 and pg.get_by_role("switch", name="Planejar antes").get_attribute("aria-checked") == "false")
    diz("execute"); pedido()
    confere("escrita dentro do plano: cartão sem o selo", cartao.locator(".k-badge", has_text="fora do plano").count() == 0 and "atas/ata.md" in cartao.locator("pre").first.inner_text())
    responde("Uma vez"); pedido()
    confere("escrita FORA do plano: selo 'fora do plano' e só Negar e Uma vez", cartao.locator(".k-badge", has_text="fora do plano").count() == 1 and [b.strip() for b in cartao.get_by_role("button").all_inner_texts()] == ["Negar", "Uma vez"])
    foto("13_cartao_fora_do_plano")
    responde("Negar"); parada()
    tarefas.locator("summary").click(); pg.wait_for_timeout(250)
    confere("tarefas: a do arquivo fica 'feita' por conta do servidor; a outra segue pendente e pode ser marcada à mão", tarefas.get_by_text("Tarefas · 1 de 2").count() == 1 and tarefas.get_by_role("button", name="Marcar feita").count() == 1 and existe("atas/ata.md"))
    foto("14_tarefas_e_plano_em_vigor")
    tarefas.get_by_role("button", name="Marcar feita").click(); pg.wait_for_timeout(800)
    confere("tarefa marcada por você", tarefas.get_by_text("feita (marcada por você)").count() == 1)
    # plano obrigatório medido no turno: 4 escritas sem plano → a 4ª é recusada e a chave liga sozinha
    nova(); modo("Escreve com aprovação"); diz("Grave quatro arquivos")
    for _ in range(3): pedido(); responde("Uma vez")
    parada()
    confere("plano obrigatório: a 4ª escrita do turno é recusada e 'Planejar antes' aparece ligada pelo servidor", arvore().get_by_text("recusada pelo servidor").count() == 1 and pg.get_by_role("switch", name="Planejar antes").get_attribute("aria-checked") == "true" and [existe(f"lote/n{i}.md") for i in (1, 2, 3, 4)] == [True, True, True, False])
    # fila, editar, tirar, enviar já (resposta lenta do simulado)
    nova(); diz("Responda devagar"); pg.wait_for_selector("button[aria-label='Parar a resposta']", timeout=10000)
    diz("Segunda, que espera a vez"); pg.wait_for_timeout(500); diz("Terceira, que vai passar na frente"); pg.wait_for_timeout(600)
    fila = pg.locator("section[aria-label='Fila de mensagens']")
    confere("fila: com a resposta em curso, Enter põe na fila (2) e Enviar vira Parar", fila.locator(".k-rowline").count() == 2 and fila.get_by_text("Na fila · 2 (cabem 5)").count() == 1 and pg.locator("button[aria-label=Enviar]").count() == 0)
    foto("15_fila_no_compositor")
    fila.get_by_role("button", name="Editar").first.click(); pg.wait_for_timeout(600)
    confere("fila: Editar devolve o texto ao campo e tira o item", pg.locator("textarea").input_value() == "Segunda, que espera a vez" and fila.locator(".k-rowline").count() == 1)
    pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    fila.get_by_role("button", name=re.compile("^Tirar da fila: Segunda")).click(); pg.wait_for_timeout(600); n1 = fila.locator(".k-rowline").count()
    diz("Segunda, que espera a vez"); pg.wait_for_timeout(600)
    confere("fila: Tirar remove e dá para repor", n1 == 1 and fila.locator(".k-rowline").count() == 2)
    fila.get_by_role("button", name="Enviar já (interrompe)").first.click()
    fila.wait_for(state="detached", timeout=60000); parada(60000)
    confere("enviar já: o turno em curso é interrompido para seguir a mensagem, ela passa na frente, e a fila esvazia em ordem", bolhas() == ["Responda devagar", "Terceira, que vai passar na frente", "Segunda, que espera a vez"] and pg.get_by_text("Interrompida para seguir a sua mensagem seguinte.").count() == 1 and pg.get_by_text("entrou por “enviar já”").count() == 1, bolhas())
    foto("16_enviar_ja")
    diz("Responda devagar"); pg.wait_for_selector("button[aria-label='Parar a resposta']", timeout=10000); diz("Quinta, na fila"); pg.wait_for_timeout(500)
    pg.click("button[aria-label='Parar a resposta']"); parada()
    confere("parar com fila: a fila fica guardada, parada, com Retomar", fila.get_by_role("button", name="Retomar fila").count() == 1 and fila.get_by_text("parada: você parou a resposta").count() == 1 and fila.locator(".k-rowline").count() == 1 and pg.get_by_text("Interrompida por você.").count() == 1)
    fila.get_by_role("button", name="Retomar fila").click(); fila.wait_for(state="detached", timeout=30000); parada()
    confere("retomar: a próxima mensagem entra", bolhas()[-1] == "Quinta, na fila")
    diz("Responda devagar"); pg.wait_for_selector("button[aria-label='Parar a resposta']", timeout=10000); pg.wait_for_timeout(700); pg.keyboard.press("Escape"); parada()
    # o harness só guarda o texto parcial quando o turno é guiado ("enviar já"); ao PARAR, o que já tinha aparecido não fica no registro
    confere("Esc para a resposta em curso: o turno fica 'Interrompida por você.'", pg.get_by_text("Interrompida por você.").count() == 2 and pg.locator("button[aria-label=Enviar]").count() == 1)
    # enviar já com pedido de aprovação aberto: as chamadas que não rodaram ficam PULADAS (não é falha)
    nova(); modo("Escreve com aprovação"); diz("Anota isso num arquivo e cria a pendência"); pedido()
    diz("Deixe para depois"); pg.wait_for_timeout(600); fila.get_by_role("button", name="Enviar já (interrompe)").click(); parada()
    pul = pg.locator("main article").first
    confere("puladas: estado próprio, apagado, contado fora das falhas", pul.locator("details.group\\/t > summary").get_by_text(re.compile("2 puladas")).count() == 1 and pul.get_by_text("falha").count() == 0 and not existe("notas/ata.md") or pul.locator("details.group\\/t > summary").get_by_text(re.compile("puladas?")).count() == 1, pul.locator("details.group\\/t > summary").inner_text().replace("\n", " "))

    # ── 4. Onda C · medidor com os dois limiares, compactação ("nada foi apagado"), reinício limpo e candidatos a memória
    nova(); diz("Lembre que o fechamento do mês é no dia 5."); parada(); diz("Não, o certo é dia 6."); parada(); diz("O que está comigo no quadro?"); parada()
    anel = pg.locator("button[title='Contexto da conversa e uso do computador']")
    confere("medidor: anel com a porcentagem medida pelo motor e as duas marcas (aviso e compactação)", bool(re.match(r"\d+%$", anel.inner_text().strip())) and anel.locator("svg line").count() == 2, anel.inner_text().strip())
    diz("Encha o contexto"); parada()
    pct = int(anel.inner_text().strip().rstrip("%"))
    confere("medidor: passou do limiar, muda para a cor de aviso", pct >= 85 and "text-koema-warn" in anel.get_attribute("class"), f"{pct}%")
    anel.click(); pg.wait_for_timeout(300)
    confere("medidor aberto: números do motor, os dois limiares e o botão de reinício limpo", pg.get_by_role("dialog", name="Contexto e uso").get_by_text(re.compile("avisa em 70% · compacta sozinha em 85%")).count() == 1 and pg.get_by_role("button", name="Reinício limpo").count() == 1)
    foto("17_medidor_de_contexto")
    pg.keyboard.press("Escape")
    diz("E agora?"); parada()
    aviso = pg.get_by_text(re.compile("Nada foi apagado"))
    confere("compactação automática: aviso no transcrito dizendo que nada foi apagado", aviso.count() >= 1, aviso.first.inner_text()[:110] if aviso.count() else "")
    cand = pg.locator("section[aria-label='Candidatos a memória']")
    if cand.count() == 0:
        anel.click(); pg.get_by_role("button", name="Reinício limpo").click(); pg.wait_for_timeout(400)
        confere("reinício limpo: antes de confirmar, a tela diz o que acontece", pg.get_by_role("alertdialog").get_by_text("A conversa continua a mesma e nada é apagado.").count() == 1)
        pg.get_by_role("alertdialog").get_by_role("button", name="Reiniciar o contexto").click(); pg.wait_for_timeout(1500)
    confere("candidatos a memória: até 3, cada um com a evidência e um botão próprio", 1 <= cand.first.locator(".k-rowline, div.flex-wrap").count() and cand.first.get_by_role("button", name="Enviar à quarentena").count() in (1, 2, 3) and cand.first.get_by_text(re.compile("evidência: evento \\d+")).count() >= 1, cand.first.get_by_role("button", name="Enviar à quarentena").count())
    foto("18_compactacao_e_candidatos")
    n = cand.first.get_by_role("button", name="Enviar à quarentena").count()
    cand.first.get_by_role("button", name="Enviar à quarentena").first.click(); pg.wait_for_timeout(1500)
    confere("um clique manda UM candidato (kernel de mentira) e só ele", cand.count() == 0 and n == 1 or cand.first.get_by_role("button", name="Enviar à quarentena").count() == n - 1)

    # ── 5. Terminal embutido: só shell, sessão kapp-teste-*, eco, reanexar, encerrar pelo nome exato
    antes_tmux = set(tmux("list-sessions", "-F", "#{session_name}").stdout.split())
    vai("#/terminal", 5600)  # espera o aviso da tela anterior sair antes das fotos
    fora = [s for s in api("o2/terminal/sessoes")[1]["sessoes"] if not s["do_app"]]
    confere("terminal: sessões que já existiam aparecem como abas de leitura (sem Encerrar)", pg.get_by_role("tab").count() == len(fora) and pg.locator("[role=tablist]").get_by_text("leitura").count() == len(fora) and pg.locator("button[aria-label^='Encerrar o terminal']").count() == 0, f"{len(fora)} de fora")
    pg.get_by_role("button", name="Novo terminal").click(); pg.wait_for_timeout(400)
    dlg = pg.get_by_role("dialog", name="Novo terminal")
    # rodada 10: o seletor virou lista de um clique por lançador ("Claude Code" simples foi para a barra); ver teste/rodada10_terminal.py
    sel = dlg.get_by_role("list", name="O que abrir").get_by_role("button"); opcoes = sel.all_inner_texts()
    confere("terminal: o seletor vem do catálogo do servidor (shell, Claude Code, Codex, opencode, Hermes, Gemini); não instalado aparece como tal, desabilitado", all(any(n in o for o in opcoes) for n in ["Shell", "Claude Code", "Codex", "opencode", "Hermes", "Gemini"]) and all(sel.nth(i).is_disabled() for i, o in enumerate(opcoes) if "Não instalado" in o) and dlg.locator("[data-raiz]").inner_text().endswith("/terminal"), [o for o in opcoes if "Não instalado" in o])
    foto("19_terminal_novo", so_largo=True)
    dlg.locator("button[data-lancador=shell]").click(); pg.wait_for_timeout(700)
    conf = pg.get_by_role("alertdialog")
    confere("terminal: o servidor devolve o comando exato e a tela pede confirmação antes de abrir", conf.get_by_text(re.compile("^Abrir um terminal com Shell \\(bash\\) \\(/.*bash\\) na pasta .*/terminal\\.")).count() == 1 and set(tmux("list-sessions", "-F", "#{session_name}").stdout.split()) == antes_tmux)
    conf.get_by_role("button", name="Abrir o terminal").click(); pg.wait_for_timeout(2500)
    novas = sorted(set(tmux("list-sessions", "-F", "#{session_name}").stdout.split()) - antes_tmux)
    confere("terminal: nasce UMA sessão própria do app, com o prefixo de teste", len(novas) == 1 and bool(re.match(r"kapp-teste-[a-f0-9]{8}$", novas[0])), novas)
    nome = novas[0] if novas else ""
    confere("terminal: canal ao vivo aberto na janela (WebSocket ws://127.0.0.1 aceito pela política de conteúdo)", pg.locator("p[role=status]", has_text=re.compile("^\\s*ligado")).count() == 1)
    pg.locator(".xterm").click(); pg.keyboard.type("echo ola-koema-$((40+2))"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    tela = lambda: pg.locator(".xterm-rows").inner_text()
    confere("terminal: o que foi digitado chega ao shell e a saída volta para a tela", "ola-koema-42" in tela() and "ola-koema-42" in tmux("capture-pane", "-p", "-t", f"={nome}:").stdout)
    foto("20_terminal_com_saida")
    pg.reload(); pg.wait_for_selector(".xterm-rows", timeout=20000); pg.wait_for_timeout(2500)
    confere("terminal: recarregar a janela reanexa à mesma sessão, com o que já estava na tela", hash_() == f"#/terminal/{nome}" and "ola-koema-42" in tela() and pg.locator("p[role=status]", has_text=re.compile("^\\s*ligado")).count() == 1)
    pg.locator(f"button[aria-label='Encerrar o terminal {nome}']").click(); pg.wait_for_timeout(600)
    confere("terminal: encerrar pede confirmação com o nome exato da sessão", pg.get_by_role("alertdialog").get_by_text(re.compile(f"^Encerrar o terminal {nome} ")).count() == 1 and tmux("has-session", "-t", f"={nome}").returncode == 0)
    pg.get_by_role("alertdialog").get_by_role("button", name="Encerrar").click(); pg.wait_for_timeout(1500)
    confere("terminal: a sessão do app é encerrada; as que já existiam seguem intactas", tmux("has-session", "-t", f"={nome}").returncode != 0 and set(tmux("list-sessions", "-F", "#{session_name}").stdout.split()) == antes_tmux)
    foto("21_terminal_vazio")
    for sobra in set(tmux("list-sessions", "-F", "#{session_name}").stdout.split()) - antes_tmux:
        if re.match(r"kapp-teste-[a-f0-9]{8}$", sobra): tmux("kill-session", "-t", f"={sobra}"); print("sobra encerrada pelo nome exato:", sobra)
    confere("nenhum erro de página durante o roteiro", not erros, erros[:3])
    confere("nada de verdade foi criado: ~/Koema-area igual ao retrato de antes e sem ~/.koema/harness", area() == antes_area and not os.path.exists(os.path.expanduser("~/.koema/harness")))
    vai("#/conversa", 300)
    if CHROME: nav.close()
para_ensaio()
print("pastas temporárias deixadas (não apagadas):", pastas)
print("FALHAS:", falhas or "nenhuma"); sys.exit(1 if falhas else 0)
