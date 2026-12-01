# Rodada 10 · item 2 · tela do Predador (D499, D502) ponta a ponta sobre servidor/predador, pelas rotas /api/k/p da ponte:
#   (a) sem a raiz de casos a tela explica o motivo e como liberar, sem formulário; (b) ideia em texto → reconhecer → abrir caso;
#   (c) aprovar sem nível é recusado (botão desligado e o servidor recusa); nível + aprovar pelo texto exato; (d) "Baixar" e "Executar o alvo"
#   recusam com o motivo; (e) despachar: frase para copiar, e o terminal só abriria com a confirmação dele (aqui: cancelada); (f) recarregar no
#   meio mantém o passo; (g) linha forjada no eventos.jsonl aparece como "1 linha ignorada"; (h) entrega conferida, arquivos em texto puro,
#   candidato à quarentena por clique; (i) lista com filtros; (j) alvo com "BP" no nome só oferece o lançador local e o apelido não nasce do nome.
# Tudo de MENTIRA: ponte de ensaio (3062, KOEMA_UI_DADOS), motor simulado (3063), raiz do Predador em pasta do scratch, EXECUTOR SIMULADO (este
# teste escreve os arquivos do caso no lugar da sessão) e quarentena em arquivo (KOEMA_PREDADOR_QUARENTENA). Nenhuma sessão de agente, nenhum
# terminal aberto, nada baixado, nenhum alvo executado, nenhum modelo chamado, kernel não chamado. Chrome SEM JANELA, deste teste, na 9343.
# Fotos em prints/rodada10/r10_2_*: 1280 e 390 px, claro e escuro. Uso: python3 teste/rodada10_predador.py   (R10_SEM_BUILD=1 reaproveita o build)
import glob, json, os, signal, socket, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX  # servidor tmux PRÓPRIO do ensaio (a ponte de ensaio nunca fala com o padrão)
antes_padrao = TX.padrao()
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada10"; os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/rodada10")
PR = f"{E}/predador_{time.strftime('%H%M%S')}"; AREA = f"{PR}/area"; QUARENTENA = f"{PR}/quarentena.jsonl"  # pasta nova a cada rodada; nada é apagado
PONTE, MOTOR, CDP = 3062, 3063, 9343
B = f"http://127.0.0.1:{PONTE}"
FRASE = "Leia o arquivo BRIEFING.md desta pasta e siga-o com a skill koema-predador."
IDEIA = "Uma fila de tarefas com teto e recusa explicada, para o app nunca estourar em silêncio."
PORQUE = "Ideia minha, escrita por mim nesta tela; não há alvo de terceiro nem termos aceitos."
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
antes_koema, antes_area = koema(), area(); AREA_REAL = os.path.expanduser("~/Koema-area")

import portao_bakeoff; portao_bakeoff.confere()  # régua única: teste/portao_bakeoff.py
for porta in (PONTE, MOTOR, CDP):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
for pasta in ("dados", "Koema-area", "terminal", "modelos", "fluxos", "inbox", "chrome"): os.makedirs(f"{E}/{pasta}", exist_ok=True)
os.makedirs(PR); open(f"{E}/token", "w").write("token-de-ensaio")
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
def sobe_ponte():
    p = sobe(["node", "servidor/koema-ui.mjs"], {
        **TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": f"{E}/dados", "KOEMA_UI_DIST": f"{E}/dist-web",
        "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_HARNESS_RAIZ": f"{E}/Koema-area",
        "KOEMA_INBOX_PORTA": "3064", "KOEMA_INBOX_TOKEN": f"{E}/token", "KOEMA_INBOX_DIR": f"{E}/inbox",
        "KOEMA_MODELOS_DIR": f"{E}/modelos/estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{E}/fluxos",
        "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": f"{E}/terminal:{PR}", "KOEMA_ASSINATURAS_BASE": f"{E}/assin-base",
        # Predador: raiz e quarentena na pasta desta rodada; a chave fica no padrão do ensaio (dentro de KOEMA_UI_DADOS)
        "KOEMA_PREDADOR_RAIZ": f"{AREA}/predador", "KOEMA_PREDADOR_QUARENTENA": QUARENTENA}, "ponte_predador.log")
    if not espera(lambda: not livre(PONTE)): sys.exit("a ponte de teste não subiu: veja ponte_predador.log na pasta do ensaio")
    return p
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR)}, "motor.log")
    ponte = sobe_ponte()  # primeira subida SEM a pasta de cima da raiz: o Predador não sobe
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1", f"--user-data-dir={E}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)): sys.exit("o Chrome de teste não subiu: veja chrome.log na pasta do ensaio")
    dono = subprocess.run(["ss", "-ltnpH", f"sport = :{CDP}"], capture_output=True, text=True).stdout
    meu = chrome.poll() is None and f"--user-data-dir={E}/chrome" in open(f"/proc/{chrome.pid}/cmdline").read().replace("\0", " ") and f"pid={chrome.pid}," in dono
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere("a porta 9343 é do Chrome sem janela deste teste", meu and "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))
    if not meu: sys.exit("a porta 9343 não é do Chrome deste teste")

    with sync_playwright() as p:
        nav = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}"); ctx = nav.contexts[0]; pg = ctx.new_page(); pg.set_viewport_size({"width": 1280, "height": 820})
        try: ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=B)
        except Exception as x: print("     (permissão da área de transferência não concedida:", str(x)[:80], ")")
        erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        def foto(nome, alvo=None):
            pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=8000)  # o aviso de resultado some sozinho em 5 s: a foto espera
            for larg, alt in ((1280, 820), (390, 844)):
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                    if alvo is not None: alvo.scroll_into_view_if_needed()
                    pg.screenshot(path=f"{OUT}/r10_2_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth, document.getElementById('conteudo').scrollWidth, document.getElementById('conteudo').clientWidth]")
                confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1] and sw[2] <= sw[3], sw)
            pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False); pg.wait_for_timeout(200)
        dlg = pg.get_by_role("alertdialog")
        def confirma(trecho, rotulo):  # o diálogo mostra o texto exato do servidor; só então o botão
            dlg.get_by_text(trecho).first.wait_for(timeout=8000); texto = dlg.inner_text(); dlg.get_by_role("button", name=rotulo, exact=True).click(); dlg.wait_for(state="detached", timeout=8000); return texto
        posta = lambda rota, corpo: pg.evaluate("""async ([rota, corpo]) => { const r = await fetch('/api/k/p/' + rota, { method: 'POST', headers: { 'content-type': 'application/json',
            'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: JSON.stringify(corpo) }); return [r.status, await r.json().catch(() => ({}))]; }""", [rota, corpo])
        passo = lambda qual, seg=15: pg.wait_for_selector(f"[data-passo={qual}]", timeout=seg * 1000)
        caixa = pg.get_by_label("Alvo: solte um arquivo ou pasta, cole um link ou escreva a ideia"); rec = pg.get_by_role("region", name="Reconhecimento")
        def portao_de_licenca():
            pg.get_by_role("radio", name="Nível 0").click(); pg.get_by_label("Por quê (obrigatório)").fill(PORQUE)
            pg.get_by_role("button", name="Salvar o portão de licença").click(); pg.get_by_role("button", name="Aprovar o plano").and_(pg.locator(":enabled")).wait_for(timeout=8000)

        # (a) sem a pasta de cima: a tela explica, não há formulário
        pg.goto(f"{B}/#/predador"); pg.get_by_text("O Predador ainda não pode abrir casos").wait_for(timeout=20000)
        corpo = pg.locator("#conteudo").inner_text()
        confere("sem raiz: diz o motivo e como liberar", "não existe" in corpo and "Para liberar: crie você a pasta" in corpo and AREA in corpo, corpo[:260].replace("\n", " | "))
        confere("sem raiz: não há caixa do alvo nem botão de abrir caso", caixa.count() == 0 and pg.get_by_role("button", name="Abrir caso").count() == 0)
        confere("sem raiz: o bloco 'o que faço / o que recuso' vem do servidor", "O que eu faço e o que eu recuso" in corpo and "quebrar proteção, ativação ou licença" in corpo)
        item = pg.get_by_role("navigation", name="Telas").get_by_role("button"); nomes = item.all_inner_texts()
        confere("lateral: Predador é o primeiro item das telas (abaixo de Conversa)", nomes[:1] == ["Predador"] and item.first.get_attribute("aria-current") == "page", nomes[:3])
        s, d = posta("reconhecer", {"itens": [{"texto": "x"}]}); confere("sem raiz: o servidor recusa o resto com 503", s == 503, [s, d.get("erro", "")[:80]])
        confere("sem raiz: nada foi criado na pasta desta rodada", os.listdir(PR) == [], os.listdir(PR))
        foto("a_sem_raiz")

        # a pasta de cima passa a existir (quem cria é o dono; aqui, o teste na pasta do scratch) e a ponte sobe de novo
        derruba(ponte); os.makedirs(AREA); ponte = sobe_ponte()
        pg.goto(f"{B}/#/hoje"); pg.goto(f"{B}/#/predador"); pg.reload(); caixa.wait_for(timeout=20000)

        # (b) ALVO e RECONHECIMENTO
        radios = pg.get_by_role("radiogroup", name="Intenção").get_by_role("radio")
        confere("alvo: quatro pílulas de intenção, 'Decida você' marcada", radios.count() == 4 and pg.get_by_role("radio", name="Decida você").get_attribute("aria-checked") == "true", radios.all_inner_texts())
        pg.get_by_role("radio", name="Melhorar o que já existe").click(); confere("intenção Melhorar: aparece o campo 'o que melhorar'", pg.get_by_label("Melhorar: o que melhorar").count() == 1)
        pg.get_by_role("radio", name="Decida você").click()
        confere("alvo: o bloco 'o que faço / o que recuso' fica visível antes de começar", pg.get_by_role("region", name="O que eu faço e o que eu recuso").is_visible())
        confere("alvo: não existe ação de clonar nem de baixar na caixa", pg.get_by_role("button", name="Clonar").count() == 0 and pg.get_by_role("button", name="Baixar").count() == 0)
        caixa.fill(IDEIA); pg.get_by_role("button", name="Reconhecer").click(); rec.wait_for(timeout=8000); t = rec.inner_text()
        confere("reconhecimento: Ideia em texto, nível provável 0", "Ideia em texto" in t and "Nível provável: 0" in t and "confiança alta" in t, t[:160].replace("\n", " | "))
        confere("reconhecimento: nenhum caso foi criado", glob.glob(f"{AREA}/predador/*_*") == [])
        apelido = pg.get_by_label("Apelido do caso (opcional)"); confere("apelido nasce vazio", apelido.input_value() == "")
        foto("b_reconhecimento", rec)
        pg.get_by_role("button", name="Abrir caso").click(); pg.wait_for_url("**/#/predador/*", timeout=8000); passo("licenca")
        caso = pg.url.rsplit("/", 1)[1]; pasta = glob.glob(f"{AREA}/predador/*_{caso}")[0]
        confere("caso aberto: pasta no scratch, com PLANO.md e registro", os.path.exists(f"{pasta}/PLANO.md") and os.path.exists(f"{pasta}/eventos.jsonl"), os.path.basename(pasta))
        confere("texto do alvo fora do plano: fica em alvo/", IDEIA not in open(f"{pasta}/PLANO.md").read() and "texto digitado" in open(f"{pasta}/alvo/CONTEXTO_NAO_CONFIAVEL.md").read())

        # (c) ABSORÇÃO: plano em texto puro, portão de licença acima do Aprovar
        aprovar = pg.get_by_role("button", name="Aprovar o plano"); plano = pg.locator("pre").first; plano.get_by_text("Plano de estudo").wait_for(timeout=8000)
        confere("plano em texto puro (sem título nem link renderizado)", "# Plano de estudo · caso " + caso in plano.inner_text() and plano.locator("h1, a, strong").count() == 0)
        confere("sem nível: Aprovar desligado, com o porquê ao lado", aprovar.is_disabled() and pg.get_by_text("Preencha e salve o portão de licença acima.").is_visible())
        s, d = posta("plano/aprovar", {"caso": caso}); confere("sem nível: o servidor recusa a aprovação", s == 409 and "portão de licença" in d.get("erro", ""), [s, d.get("erro", "")[:90]])
        confere("o portão de licença fica acima do Aprovar", pg.get_by_role("group", name="Portão de licença").bounding_box()["y"] < aprovar.bounding_box()["y"])
        linhas = pg.get_by_role("region", name="Linha do tempo").locator("li")
        confere("linha do tempo com 9 passos; o 2 espera você", linhas.count() == 9 and "esperando você" in linhas.nth(1).inner_text() and "portão de licença" in linhas.nth(1).inner_text(), linhas.nth(1).inner_text().replace("\n", " "))
        foto("c_plano_sem_nivel", aprovar)
        portao_de_licenca()
        s, d = posta("plano/aprovar", {"caso": caso, "confirmacao": "sim, aprovado"}); confere("texto qualquer no lugar do resumo não aprova", s != 200 and pg.locator("[data-passo=plano]").count() == 1, s)
        aprovar.click(); dlg.get_by_text("Aprovar o plano de estudo do caso " + caso).first.wait_for(timeout=8000); tec = dlg.locator("[data-tecnico]").text_content() or ""
        t = confirma("Aprovar o plano de estudo do caso " + caso, "Aprovar"); passo("pronto_para_despachar")
        confere("aprovar: o diálogo mostra o texto exato do servidor; o código do plano fica atrás de 'Detalhe técnico' (M7)", "sha256" not in t and "Nada é baixado nem executado nesta versão." in t and "PLANO.md sha256" in tec, t[:200].replace("\n", " | "))

        # (d) portões fechados: os botões chamam as rotas que sempre recusam
        tecnico = pg.locator("details", has_text="Pasta, portões fechados e fechar o caso"); tecnico.locator("summary").click()
        tecnico.get_by_role("button", name="Baixar").click(); pg.get_by_text("Recusado: baixar pede decisão própria").wait_for(timeout=8000)
        tecnico.get_by_role("button", name="Executar o alvo").click(); pg.get_by_text("Recusado: executar o alvo pede decisão própria").wait_for(timeout=8000)
        reg = open(f"{pasta}/eventos.jsonl").read(); confere("Baixar e Executar: recusados com o motivo, e o pedido fica no registro", reg.count('"portao_recusado"') == 2 and not os.listdir(f"{pasta}/evidencias"))
        foto("d_portoes_fechados", tecnico)

        # (e) despacho: confirmação pelo texto exato; o terminal só abriria com a confirmação DELE (cancelada aqui: nenhuma sessão nasce)
        pg.locator("input[name=lancador][value=claude]").check(); pg.get_by_role("button", name="Despachar").click()
        t = confirma("Despachar o estudo do caso " + caso, "Despachar")
        confere("despachar: o diálogo diz o motor (nuvem), a pasta e a frase fixa", "motor de nuvem" in t and pasta in t and FRASE in t, t[:160].replace("\n", " | "))
        dlg.get_by_text("Abrir um terminal com Claude Code").wait_for(timeout=8000); t = dlg.inner_text()
        confere("o terminal pede a confirmação dele, na pasta do caso", pasta in t and "Ele roda com os seus poderes" in t, t[:200].replace("\n", " | "))
        dlg.get_by_role("button", name="Cancelar").click(); passo("estudo")
        confere("despachado: a frase fica na tela, com 'Copiar a frase'", pg.locator("[data-frase]").inner_text().strip() == FRASE and pg.get_by_role("button", name="Copiar a frase").count() == 1)
        pg.get_by_role("button", name="Copiar a frase").click(); pg.wait_for_timeout(400)
        try: confere("Copiar a frase: a área de transferência recebe a frase", pg.evaluate("navigator.clipboard.readText()") == FRASE)
        except Exception as x: print("     (área de transferência não lida neste Chrome:", str(x)[:80], ")")
        confere("BRIEFING.md gravado sem o texto do alvo", IDEIA not in open(f"{pasta}/BRIEFING.md").read() and "CONTEXTO_NAO_CONFIAVEL.md" in open(f"{pasta}/BRIEFING.md").read())
        sess = sorted(TX.sessoes() | TX.padrao())  # nem no servidor tmux do ensaio nem no padrão
        confere("nenhum terminal do ensaio foi aberto", not [x for x in sess if x.startswith("kapp-teste-")], sess)
        # M5: o terminal foi cancelado, então não há sessão: a tela não diz "andando"; diz "sem sessão aberta" e oferece abrir ou parar
        confere("M5 linha do tempo: despachado sem terminal = 'sem sessão aberta', com 'Abrir o terminal' e 'Parar' (nunca 'andando')", espera(lambda: "sem sessão aberta" in linhas.nth(2).inner_text(), 10) and "andando" not in linhas.nth(2).inner_text()
            and linhas.nth(2).get_by_role("button", name="Parar").count() == 1 and linhas.nth(2).get_by_role("button", name="Abrir o terminal").count() == 1 and "sem sessão aberta" in pg.locator("[data-passo]").inner_text(), linhas.nth(2).inner_text().replace("\n", " "))
        foto("e_estudo")

        # (f) recarregar no meio mantém o passo
        pg.reload(); passo("estudo")
        confere("recarregar: mesmo passo, mesma frase, mesma linha do tempo", pg.locator("[data-frase]").inner_text().strip() == FRASE and espera(lambda: "sem sessão aberta" in linhas.nth(2).inner_text(), 10) and "feito" in linhas.nth(1).inner_text())

        # (g) a "sessão" escreve portão aprovado no registro: linha sem selo é ignorada e contada
        open(f"{pasta}/eventos.jsonl", "a").write(json.dumps({"seq": 99, "em": "2026-11-12T23:00:00.000Z", "tipo": "entrega", "dados": {"estado": "entregue"}, "mac": "00" * 32}) + "\n")
        pg.get_by_text("1 linha ignorada").wait_for(timeout=12000)
        confere("linha forjada: '1 linha ignorada' e o passo não muda", pg.locator("[data-passo=estudo]").count() == 1, pg.get_by_role("note").first.inner_text())

        # (h) EXECUTOR SIMULADO: o teste escreve o que a sessão escreveria; a tela confere sozinha
        escritos = {"ABSORCAO.md": "# O que vale absorver\n\n| ideia | evidência | já temos? | esforço | veredito |\n|---|---|---|---|---|\n| fila com teto | ideia do caso | não | baixo | ABSORVER |\n| tema escuro | nota antiga | sim | nenhum | JÁ TEMOS |\n",
            "ESPEC.md": "# Espec\nMecanismo: fila com teto e recusa explicada.\n", "PROPOSTA.md": "# Proposta\nOpção 1: módulo de fila. <b>negrito</b> [elo](http://exemplo.test)\n<script>document.title='x'</script>\n",
            "VERIFICACAO.md": "Conferi a tabela contra a ideia.\n", "MEMORIA.md": "# Candidatos\n\n## Fila com teto evita estouro\nPadrão: toda fila nasce com teto e recusa explicada.\nEvidência: caso de ensaio, tabela de absorção.\n\n## Palpite sem prova\nAcho que tema escuro vende mais.\n"}
        for nome, texto in escritos.items(): open(f"{pasta}/{nome}", "w").write(texto)
        passo("entregue", 20); entrega = pg.locator("section.k-card", has_text="Códigos de conferência dos arquivos"); t = entrega.inner_text()
        confere("entrega conferida: resumo com absorção por veredito, verificação e portão de cópia", "2 ideias: 1 absorver, 1 já temos" in t and "presente" in t and "não se aplica" in t, t[:300].replace("\n", " | "))
        confere("entrega: marca 'o caso leu conteúdo externo'", "O caso leu conteúdo externo" in t)
        abas = entrega.get_by_role("tablist", name="Arquivos da entrega").get_by_role("tab"); confere("entrega: ABSORCAO, ESPEC e PROPOSTA em abas", abas.all_inner_texts()[:3] == ["ABSORCAO", "ESPEC", "PROPOSTA"], abas.all_inner_texts())
        abas.nth(2).click(); pre = entrega.locator("pre"); pre.get_by_text("Opção 1").wait_for(timeout=8000)
        confere("arquivo da sessão em texto puro: marcação aparece como texto, nada é renderizado nem roda", "<b>negrito</b> [elo](http://exemplo.test)" in pre.inner_text() and pre.locator("b, a, script").count() == 0 and pg.title() != "x" and "conteúdo não confiável" in entrega.inner_text())
        cands = pg.get_by_role("region", name="Candidatos a memória").locator("> div")
        confere("candidatos: dois cartões; o sem evidência não tem botão", cands.count() == 2 and cands.nth(0).get_by_role("button").count() == 1 and cands.nth(1).get_by_role("button").count() == 0 and "Sem linha de evidência" in cands.nth(1).inner_text())
        foto("f_entrega", entrega.get_by_role("tablist"))
        cands.nth(0).get_by_role("button", name="Mandar para a quarentena").click(); t = confirma("Mandar para a quarentena o candidato 1 do caso " + caso, "Mandar para a quarentena")
        cands.nth(0).get_by_text("na quarentena").wait_for(timeout=8000)
        q = [json.loads(l) for l in open(QUARENTENA).read().splitlines()]
        confere("candidato: confirmado pelo texto exato e entregue à quarentena de ensaio (arquivo), uma vez", "Fila com teto evita estouro" in t and len(q) == 1 and q[0]["titulo"] == "Fila com teto evita estouro" and q[0]["origem"] == "koema-predador", q)
        # o servidor só dá o passo 9 por feito com TODOS os candidatos propostos; o sem evidência nunca pode ir, então o passo segue esperando
        confere("linha do tempo: o passo 9 segue como o servidor diz (resta o candidato sem evidência)", "esperando você" in linhas.nth(8).inner_text(), linhas.nth(8).inner_text().replace("\n", " "))
        foto("g_candidatos", cands.nth(0))

        # (i) lista de casos com filtros
        pg.goto(f"{B}/#/predador"); lista = pg.get_by_role("region", name="Casos"); lista.wait_for(timeout=8000); t = lista.inner_text()
        confere("lista: o caso aparece com tipo, passo e veredito", "Ideia em texto" in t and "Entrega conferida" in t and "proposta entregue" in t, t.replace("\n", " | ")[:200])
        confere("lista: quatro filtros", lista.get_by_role("tab").count() == 4, lista.get_by_role("tab").all_inner_texts())
        lista.get_by_role("tab", name="Concluídos").click(); confere("filtro Concluídos: vazio dito", "Nenhum caso neste filtro" in lista.inner_text())
        lista.get_by_role("tab", name="Abertos").click()

        # (j) alvo com "BP" no nome: confidencial pelo reconhecimento, só lançador local; o apelido não nasce do nome
        pg.locator("input[type=file]").set_input_files({"name": "BP v9 base.xlsx", "mimeType": "application/octet-stream", "buffer": b"PK\x03\x04" + b"\0" * 60})
        rec.wait_for(timeout=8000); t = rec.inner_text(); chave = rec.get_by_role("switch", name="É confidencial")
        confere("BP no nome: reconhecido como confidencial; a chave nasce ligada e travada", "confidencial:" in t and chave.get_attribute("aria-checked") == "true" and chave.is_disabled(), t[:200].replace("\n", " | "))
        confere("BP no nome: o apelido continua vazio (nunca o nome do alvo)", apelido.input_value() == "")
        pg.get_by_role("button", name="Abrir caso").click(); pg.wait_for_url("**/#/predador/*", timeout=8000); passo("licenca")
        caso2 = pg.url.rsplit("/", 1)[1]; pasta2 = glob.glob(f"{AREA}/predador/*_{caso2}")[0]
        confere("BP no nome: a pasta do caso não leva o nome do alvo", "bp" not in os.path.basename(pasta2).lower() and "BP v9" in open(f"{pasta2}/alvo/CONTEXTO_NAO_CONFIAVEL.md").read(), os.path.basename(pasta2))
        portao_de_licenca(); aprovar.click(); confirma("Aprovar o plano de estudo do caso " + caso2, "Aprovar"); passo("pronto_para_despachar")
        lancs = pg.get_by_role("radiogroup", name="Lançador").locator("label"); lancs.first.wait_for(timeout=8000)
        estado = [(l.locator("input").get_attribute("value"), l.locator("input").is_disabled(), " ".join(l.inner_text().split())) for l in lancs.all()]
        nuvem = [x for x in estado if x[0] != "claude-local"]; local = [x for x in estado if x[0] == "claude-local"]
        porque = " ".join(pg.locator("section.k-card", has=pg.get_by_role("radiogroup", name="Lançador")).inner_text().split())
        confere("confidencial: todo lançador que não é claude-local está desligado, com o porquê na tela", len(nuvem) >= 1 and all(d for _, d, _t in nuvem) and "caso confidencial: só lançador local (conteúdo confidencial não vai para motor de nuvem)" in porque, [nuvem, porque[-160:]])
        confere("confidencial: claude-local é o único oferecido (marca local)", len(local) == 1 and "local" in local[0][2] and (not local[0][1] or "não está instalado" in local[0][2]), local)
        s, d = posta("despachar", {"caso": caso2, "lancador": "claude"}); confere("confidencial: o servidor recusa lançador de nuvem", s == 403, [s, d.get("erro", "")[:90]])
        foto("h_seletor_confidencial", pg.get_by_role("radiogroup", name="Lançador"))
        pg.goto(f"{B}/#/predador"); lista.wait_for(timeout=8000); confere("lista: dois casos, o confidencial com cadeado", lista.locator("a").count() == 2 and lista.locator("svg[aria-label=confidencial]").count() == 1)
        foto("i_lista", lista)
        confere("sem erro de script na página", not erros, erros)
        pg.close()

    # o que ficou em disco
    confere("~/.koema: a lista de itens não mudou", koema() == antes_koema, sorted(set(koema()) ^ set(antes_koema)))
    confere("~/Koema-area: conteúdo igual ao de antes do teste", area() == antes_area, area())
    confere("chave do selo dentro da pasta do ensaio, só do usuário", os.path.exists(f"{E}/dados/predador/chave") and oct(os.stat(f"{E}/dados/predador/chave").st_mode & 0o777) == "0o600")
    confere("nada foi baixado: evidencias/ e saida/ vazias nos dois casos", all(os.listdir(f"{x}/{y}") == [] for x in (pasta, pasta2) for y in ("evidencias", "saida")))
finally:
    for p in filhos: derruba(p)
    time.sleep(0.5)
    confere("tmux isolado: servidor do ensaio derrubado e o PADRÃO sem sessão de teste (retrato antes/depois)", TX.derruba() and not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao(), TX.ganhou(antes_padrao))
    confere("no fim: ponte, motor e Chrome deste teste encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR, CDP)), [p.pid for p in filhos])
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\nfotos: {OUT}/r10_2_*  ·  pasta do ensaio: {E}  ·  casos desta rodada: {PR}")
sys.exit(1 if falhas else 0)
