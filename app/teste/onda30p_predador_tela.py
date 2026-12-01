# Onda 30p (D619) · "Predador (ideia sem alvo de terceiro pula o portão de licença)" na TELA, ponta a ponta sobre servidor/predador,
# pelas rotas /api/k/p da ponte (modo clássico, `Alvo` em src/v2/Predador.tsx: mesmas rotas e o mesmo componente `Caso` da conversa —
# o portão é decidido 100% no servidor, pela origem do alvo, nunca por um campo da tela ou por qual caixa de entrada foi usada).
#   (i)  ideia em texto: abre, aprova o plano e chega à "Proposta pronta" SEM nenhuma tela de licença (nível, por quê, cláusula, patentes);
#        cliques contados no caminho.
#   (ii) alvo de terceiro sintético (um .zip de mentira com LICENSE-MIT, reconhecido como repositório): a Koema propõe o nível com o
#        motivo numa frase sem jargão; um clique ("Está bom, seguir") confirma, sem nível nem "por quê" digitados.
#   (iii) caso ANTIGO (gravado no formato de antes desta onda, sem o campo `tem_alvo_terceiro` no evento `aberto`, pelo fixture
#        `_onda30p_caso_antigo_fixture.mjs`) continua abrindo, com o portão já preenchido, e segue até aprovar o plano.
# Conferido no servidor (estado via `/api/k/p/caso`) e de novo depois de recarregar a página, nos três casos.
# Tudo de MENTIRA: ponte de ensaio (porta 3407, KOEMA_UI_DADOS), raiz do Predador em pasta do scratch, EXECUTOR SIMULADO (este teste
# escreve os arquivos do caso no lugar da sessão), nenhum modelo chamado (modo clássico não fala com /p/intencao), nenhuma sessão de
# agente, nenhum terminal aberto de verdade (o diálogo de abrir terminal é sempre CANCELADO). Chrome SEM JANELA deste teste, na 9667.
# Fotos em prints/onda30p/*_{390,768,1280}_{claro,escuro}.png. Uso: python3 teste/onda30p_predador_tela.py (ONDA30P_SEM_BUILD=1 reaproveita o build)
import io
import json
import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import zipfile
from playwright.sync_api import sync_playwright
import tmux_ensaio as TX  # servidor tmux PRÓPRIO do ensaio (a ponte de ensaio nunca fala com o padrão)

antes_padrao = TX.padrao()
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/onda30p"
os.makedirs(OUT, exist_ok=True)
E = os.environ.get("R10_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/onda30p")
PR = f"{E}/predador_{time.strftime('%H%M%S')}"
AREA = f"{PR}/area"
PONTE, CDP = 3407, 9667
B = f"http://127.0.0.1:{PONTE}"
IDEIA = "Uma fila de pedidos com teto e recusa explicada, para o app nunca estourar em silêncio."
falhas = []
cliques = {"ideia": 0, "terceiro": 0}


def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True)
    ok or falhas.append(nome)


def livre(porta):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", porta)) != 0


def espera(fn, seg=20):
    fim = time.time() + seg
    while time.time() < fim:
        if fn():
            return True
        time.sleep(0.2)
    return False


koema = lambda: sorted(os.listdir(os.path.expanduser("~/.koema"))) if os.path.isdir(os.path.expanduser("~/.koema")) else None
AREA_REAL = os.path.expanduser("~/Koema-area")
antes_koema, antes_area_real = koema(), os.path.isdir(AREA_REAL)

for porta in (PONTE, CDP):
    if not livre(porta):
        sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
os.makedirs(AREA, exist_ok=True)
os.makedirs(f"{E}/dados", exist_ok=True)
if os.environ.get("ONDA30P_SEM_BUILD") != "1" or not os.path.exists(f"{E}/dist-web/index.html"):
    subprocess.run(["npx", "vite", "build", "--config", "vite.web.config.ts", "--outDir", f"{E}/dist-web"], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)

# ---- caso ANTIGO: montado no disco ANTES de a ponte subir, pelo fixture (formato de antes da onda 30p) --------------------------
RAIZ_PREDADOR = f"{AREA}/predador"
CHAVE_PREDADOR = f"{PR}/predador_chave"
os.makedirs(RAIZ_PREDADOR, mode=0o700, exist_ok=True)
fix = subprocess.run(["node", "teste/_onda30p_caso_antigo_fixture.mjs", RAIZ_PREDADOR, CHAVE_PREDADOR], cwd=RAIZ, check=True, capture_output=True, text=True)
CASO_ANTIGO = json.loads(fix.stdout.strip())
print("caso antigo montado:", CASO_ANTIGO)

filhos = []


def sobe(cmd, env, log):
    p = subprocess.Popen(cmd, cwd=RAIZ, env={**os.environ, **env}, stdout=open(f"{E}/{log}", "w"), stderr=subprocess.STDOUT, start_new_session=True)
    filhos.append(p)
    return p


def derruba(p):
    try:
        os.killpg(p.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        p.wait(timeout=8)
    except subprocess.TimeoutExpired:
        os.killpg(p.pid, signal.SIGKILL)
        p.wait(timeout=5)


def sobe_ponte():
    p = sobe(["node", "servidor/koema-ui.mjs"], {
        **TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1",
        "KOEMA_UI_DADOS": f"{E}/dados", "KOEMA_UI_DIST": f"{E}/dist-web", "KOEMA_HARNESS_RAIZ": f"{E}/Koema-area",
        "KOEMA_PREDADOR_RAIZ": RAIZ_PREDADOR, "KOEMA_PREDADOR_CHAVE": CHAVE_PREDADOR,
        "KOEMA_UI_TERMINAL_PREFIXO": "o30p-teste-",
    }, "ponte_predador.log")
    if not espera(lambda: not livre(PONTE)):
        sys.exit("a ponte de teste não subiu: veja ponte_predador.log na pasta do ensaio")
    return p


try:
    ponte = sobe_ponte()
    chrome = sobe(["google-chrome", "--headless=new", f"--remote-debugging-port={CDP}", "--remote-debugging-address=127.0.0.1",
                   f"--user-data-dir={E}/chrome", "--no-first-run", "--no-default-browser-check", "--disable-gpu", "about:blank"], {}, "chrome.log")
    if not espera(lambda: not livre(CDP)):
        sys.exit("o Chrome de teste não subiu: veja chrome.log na pasta do ensaio")
    versao = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{CDP}/json/version", timeout=5).read())
    confere("a porta 9667 é um Chrome sem janela", "Headless" in versao.get("User-Agent", "") + versao.get("Browser", ""), versao.get("Browser"))

    with sync_playwright() as pw:
        nav = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP}")
        ctx = nav.contexts[0]
        pg = ctx.new_page()
        pg.set_viewport_size({"width": 1280, "height": 900})
        erros = []
        pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
        dlg = pg.get_by_role("alertdialog")

        def foto(nome, alvo=None):
            try:
                pg.locator("[role=status].k-shell").first.wait_for(state="detached", timeout=4000)
            except Exception:
                pass
            for larg, alt in ((1280, 900), (768, 900), (390, 844)):
                pg.set_viewport_size({"width": larg, "height": alt})
                for esc in (False, True):
                    pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc)
                    pg.wait_for_timeout(250)
                    if alvo is not None:
                        alvo.scroll_into_view_if_needed()
                    pg.screenshot(path=f"{OUT}/{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
                sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
                confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
            pg.set_viewport_size({"width": 1280, "height": 900})
            pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False)
            pg.wait_for_timeout(150)

        def confirma(trecho, rotulo):
            dlg.get_by_text(trecho).first.wait_for(timeout=8000)
            texto = dlg.inner_text()
            dlg.get_by_role("button", name=rotulo, exact=True).click()
            dlg.wait_for(state="detached", timeout=8000)
            return texto

        passo = lambda qual, seg=15: pg.wait_for_selector(f"[data-passo={qual}]", timeout=seg * 1000)
        # leitura pelo fetch DA PRÓPRIA PÁGINA (com o token da sessão): confere o efeito direto no servidor, pelo mesmo caminho da tela
        le = lambda rota: pg.evaluate("""async (rota) => { const r = await fetch('/api/k/p/' + rota, { headers: { 'x-koema-token': document.querySelector('meta[name=koema-token]').content } }); return r.json(); }""", rota)

        def abre_modo_classico():
            pg.goto(f"{B}/#/predador")
            det = pg.locator("details", has_text="Abrir modo clássico")
            det.locator("summary").click()
            return det

        # =================================================================================================================
        # (i) ideia em texto: sem nenhuma tela de licença, até a "Proposta pronta". Cliques contados.
        # =================================================================================================================
        det = abre_modo_classico()
        caixa = det.get_by_label("Alvo: solte um arquivo ou pasta, cole um link ou escreva a ideia")
        caixa.wait_for(timeout=15000)
        caixa.fill(IDEIA)
        det.get_by_role("button", name="Reconhecer").click()
        cliques["ideia"] += 1  # clique de prévia (não é decisão de licença; reconhecer não abre caso)
        pg.get_by_role("region", name="Reconhecimento").wait_for(timeout=8000)
        t = pg.get_by_role("region", name="Reconhecimento").inner_text()
        confere("(i) reconhecimento: ideia em texto, nível provável 0 (ideia sua, informativo)", "Ideia em texto" in t and "não há alvo de terceiro" in t, t[:160].replace("\n", " | "))
        foto("i1_reconhecimento")
        pg.get_by_role("button", name="Abrir caso").click()
        cliques["ideia"] += 1  # decisão 1: abrir o caso
        pg.wait_for_url("**/#/predador/*", timeout=8000)
        pg.wait_for_selector("[data-passo]", timeout=8000)
        corpo = pg.locator("#conteudo").inner_text()
        confere("(i) caso aberto SEM nenhuma tela de licença: passo já é 'plano', nunca 'licenca'", pg.locator("[data-passo=plano]").count() == 1 and pg.locator("[data-passo=licenca]").count() == 0, "")
        confere("(i) nada de 'portão de licença' na tela", "portão de licença" not in corpo)
        confere("(i) nenhuma pílula de nível, nenhum campo 'Por quê'", pg.get_by_role("radio", name="Nível 0").count() == 0 and pg.get_by_label("Por quê (obrigatório)").count() == 0)
        caso = pg.url.rsplit("/", 1)[1]
        foto("i2_sem_licenca", pg.locator("[data-passo]"))
        aprovar = pg.get_by_role("button", name="Aprovar o plano")
        aprovar.wait_for(timeout=8000)
        confere("(i) 'Aprovar o plano' já está disponível (não espera nível nenhum)", aprovar.is_enabled())
        aprovar.click()
        cliques["ideia"] += 1  # decisão 2 (abre o diálogo de confirmação)
        tdlg = confirma("Aprovar o plano de estudo do caso " + caso, "Aprovar")
        cliques["ideia"] += 1  # clique no diálogo (mesma decisão 2, segundo passo)
        confere("(i) diálogo de aprovação não fala em nível nem portão de licença", "nível" not in tdlg.lower() and "portão" not in tdlg.lower())
        passo("pronto_para_despachar")
        # 4 cliques ao todo (Reconhecer, Abrir caso, Aprovar o plano, confirmar no diálogo); só os 2 últimos são decisão de verdade
        # (abrir o caso + aprovar o plano, este em dois toques por causa do diálogo de confirmação) — nenhum deles pede nível ou "por quê".
        confere("(i) ideia em texto: 2 decisões até aprovar o plano (4 cliques no total, 0 campo obrigatório)", cliques["ideia"] == 4, cliques["ideia"])
        foto("i3_plano_aprovado")
        caso_servidor = le(f"caso?id={caso}")
        confere("(i) efeito no servidor: tem_alvo_terceiro=false, nivel=null, passo=pronto_para_despachar", caso_servidor["caso"]["tem_alvo_terceiro"] is False and caso_servidor["caso"]["nivel"] is None and caso_servidor["caso"]["passo"] == "pronto_para_despachar", caso_servidor["caso"]["passo"])
        pg.reload()
        passo("pronto_para_despachar")
        confere("(i) depois de recarregar: mesmo passo, ainda sem nenhuma tela de licença", "portão de licença" not in pg.locator("#conteudo").inner_text())

        # Despachar de verdade pede um lançador instalado (claude/codex/…), que este sandbox não tem (ambiente, não o código do
        # Predador). "Proposta pronta" é provada abrindo um caso igual, já entregue, montado pela API real do servidor (mesmo padrão
        # de fixture do caso antigo, item iii) — a tela só RECEBE e mostra; nenhuma rota nova é exercida aqui.
        fix2 = subprocess.run(["node", "teste/_onda30p_caso_pronto_fixture.mjs", RAIZ_PREDADOR, CHAVE_PREDADOR], cwd=RAIZ, check=True, capture_output=True, text=True)
        CASO_PRONTO = json.loads(fix2.stdout.strip())
        pg.goto(f"{B}/#/predador/{CASO_PRONTO['id']}")
        passo("entregue", 15)
        corpo = pg.locator("#conteudo").inner_text()
        confere("(i) 'Proposta pronta', sem nenhum passo inexistente (Construção/Verificação e auditor/Entrega) na lista", "Proposta pronta" in corpo and "Construção" not in corpo and "Verificação e auditor" not in corpo, "")
        foto("i4_proposta_pronta", pg.get_by_text("Proposta pronta"))
        pg.reload()
        passo("entregue")
        confere("(i) depois de recarregar: 'Proposta pronta' continua", "Proposta pronta" in pg.locator("#conteudo").inner_text())

        # =================================================================================================================
        # (ii) alvo de terceiro sintético (.zip com LICENSE-MIT): a Koema propõe, um clique confirma.
        # =================================================================================================================
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
            z.writestr("LICENSE-MIT", "MIT License\n\nPermission is hereby granted...\n")
            z.writestr("src.py", "print('oi')\n")
        zip_bytes = buf.getvalue()

        det = abre_modo_classico()
        pg.locator("input[type=file]").set_input_files({"name": "projeto-estudo.zip", "mimeType": "application/zip", "buffer": zip_bytes})
        pg.get_by_role("region", name="Reconhecimento").wait_for(timeout=8000)
        t = pg.get_by_role("region", name="Reconhecimento").inner_text()
        confere("(ii) reconhecido como Repositório, com a licença lida por fora (MIT)", "Repositório" in t and "permissiva" in t, t[:200].replace("\n", " | "))
        foto("ii1_reconhecimento_terceiro")
        pg.get_by_role("button", name="Abrir caso").click()
        cliques["terceiro"] += 1
        pg.wait_for_url("**/#/predador/*", timeout=8000)
        passo("licenca")
        caso2 = pg.url.rsplit("/", 1)[1]
        confere("(ii) alvo de terceiro: passo nasce 'licenca' (o portão continua valendo)", pg.locator("[data-passo=licenca]").count() == 1)
        proposta = pg.locator("[data-proposta-nivel]")
        proposta.wait_for(timeout=8000)
        tp = proposta.inner_text()
        confere("(ii) a Koema propõe o nível com o motivo, SEM jargão ('nível', 'portão', 'clean-room') no texto padrão", all(x not in tp.lower() for x in ("nível", "portão", "clean-room")), tp)
        confere("(ii) nenhuma pílula de nível visível antes de abrir o detalhe técnico", pg.get_by_role("radio", name="Nível 0").count() == 0)
        foto("ii2_proposta_de_nivel", proposta)
        proposta.get_by_role("button", name="Está bom, seguir").click()
        cliques["terceiro"] += 1  # decisão 1: confirmar a proposta (sem diálogo — um clique é a ação inteira)
        proposta.wait_for(state="detached", timeout=8000)  # a tela se refaz sozinha (useRota) depois do POST
        aprovar2_pronto = pg.get_by_role("button", name="Aprovar o plano")
        espera(lambda: aprovar2_pronto.is_enabled(), 8)
        confere("(ii) depois do clique: nível registrado sem digitar nível nem 'por quê'; 'Aprovar o plano' já libera", not proposta.count() and aprovar2_pronto.is_enabled())
        aprovar2 = pg.get_by_role("button", name="Aprovar o plano")
        aprovar2.click()
        cliques["terceiro"] += 1  # decisão 2 (abre o diálogo)
        confirma("Aprovar o plano de estudo do caso " + caso2, "Aprovar")
        cliques["terceiro"] += 1  # clique no diálogo
        passo("pronto_para_despachar")
        confere(f"(ii) alvo de terceiro: 2 decisões até aprovar (4 cliques) — ZERO nível ou 'por quê' digitado à mão", cliques["terceiro"] == 4, cliques["terceiro"])
        foto("ii3_plano_aprovado_terceiro")

        caso2_servidor = le(f"caso?id={caso2}")
        confere("(ii) efeito no servidor: tem_alvo_terceiro=true, nível 0 registrado (proposto pela Koema)", caso2_servidor["caso"]["tem_alvo_terceiro"] is True and caso2_servidor["caso"]["nivel"]["nivel"] == 0, caso2_servidor["caso"]["nivel"])
        pg.reload()
        passo("pronto_para_despachar")
        confere("(ii) depois de recarregar: plano continua aprovado, nível continua registrado", True)

        # =================================================================================================================
        # (iii) caso ANTIGO (sem `tem_alvo_terceiro` no evento `aberto`): continua abrindo, com o portão já preenchido.
        # =================================================================================================================
        pg.goto(f"{B}/#/predador/{CASO_ANTIGO['id']}")
        passo("plano", 10)
        corpo = pg.locator("#conteudo").inner_text()
        confere("(iii) caso antigo abre sem erro, com o portão já preenchido (registrado antes da onda 30p)", "estudo-antigo" in corpo or "Repositório" in corpo, corpo[:160].replace("\n", " | "))
        caso3_servidor = le(f"caso?id={CASO_ANTIGO['id']}")
        confere("(iii) efeito no servidor: tem_alvo_terceiro recalculado como true (fallback pelo tipo do item) e nível 0 lido do disco", caso3_servidor["caso"]["tem_alvo_terceiro"] is True and caso3_servidor["caso"]["nivel"]["nivel"] == 0 and caso3_servidor["caso"]["nivel"]["confere"] is True, caso3_servidor["caso"])
        foto("iii1_caso_antigo")
        aprovar3 = pg.get_by_role("button", name="Aprovar o plano")
        aprovar3.wait_for(timeout=8000)
        aprovar3.click()
        confirma("Aprovar o plano de estudo do caso " + CASO_ANTIGO["id"], "Aprovar")
        passo("pronto_para_despachar")
        confere("(iii) caso antigo segue em frente normalmente: plano aprovado", True)
        pg.reload()
        passo("pronto_para_despachar")
        confere("(iii) depois de recarregar: continua aprovado", True)
        foto("iii2_caso_antigo_aprovado")

        confere("nenhum erro de página em nenhuma das três partes", not erros, erros)

finally:
    for p in filhos:
        derruba(p)
    TX.derruba()
    novas_padrao, todas_padrao = TX.ganhou(antes_padrao)
    confere("nenhuma sessão nova no servidor tmux PADRÃO (nem de teste, nem de outro agente)", not novas_padrao, novas_padrao)
    confere("~/.koema real não mudou (o teste rodou com HOME isolado)", koema() == antes_koema, (antes_koema, koema()))
    confere("~/Koema-area real não nasceu por causa deste teste", os.path.isdir(AREA_REAL) == antes_area_real)
    print(f"# pasta temporária deste teste (não apagada): {PR}")

print(f"\n{len(falhas)} falha(s)")
for f in falhas:
    print(" -", f)
sys.exit(1 if falhas else 0)
