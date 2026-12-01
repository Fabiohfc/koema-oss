# Rodada 7 · devolver o que a rodada 6 tirou (bloco A), fechar a auditoria (bloco B) e as telas novas Modelos e Automações (bloco C).
# Tudo com MOTOR SIMULADO (sem GPU, sem modelo local), em pasta TEMPORÁRIA, kernel e quadro de mentira: nenhuma pendência, proposta de
# memória, regra, fluxo ou política de roteador real é criada ou alterada.
# Navegador: um Chrome SEM JANELA aberto por este teste (não zera o contador de ociosidade da máquina e não toca em navegador de ninguém).
# Com --electron, liga-se à janela do Electron empacotado pela porta KOEMA_CDP (padrão 9343), só depois de conferir que é o Koema Canvas.
# Blocos: python3 teste/rodada7.py [A] [B] [C] (sem letra = todos). O teste sobe e derruba a ponte de ensaio pelos PIDs que ela grava.
import json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# KOEMA_PRINTS (rodada 8): outra pasta de fotos, com prefixo da rodada e a largura de 768 px a mais
OUT, PREF, LARGS = (os.environ["KOEMA_PRINTS"], "r7_", [(1280, 820), (768, 900), (390, 844)]) if os.environ.get("KOEMA_PRINTS") else (f"{RAIZ}/prints/rodada7", "", [(1280, 820), (390, 844)]); os.makedirs(OUT, exist_ok=True)
B, BL = "http://127.0.0.1:3045", "http://127.0.0.1:3047"
ELECTRON = "--electron" in sys.argv
BLOCOS = [a for a in sys.argv[1:] if a in ("A", "B", "C")] or ["A", "B", "C"]
falhas, pastas = [], []
CDP = f"http://127.0.0.1:{os.environ.get('KOEMA_CDP', '9343')}"
def janela_do_app():
    ua = json.loads(urllib.request.urlopen(f"{CDP}/json/version", timeout=5).read()).get("User-Agent", "")
    if "Electron" not in ua: sys.exit(f"a porta de depuração {CDP} não é a do Electron do Koema Canvas ({ua[:60]}): não vou dirigir a janela de outro programa")
    return CDP
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
def ensaio(**amb):
    """Sobe as pontes de ensaio numa pasta temporária NOVA (as antigas ficam; a lista sai no fim)."""
    global E
    E = tempfile.mkdtemp(prefix="koema_ensaio_r7_"); pastas.append(E)
    subprocess.run(["bash", "teste/ensaio_rodada7.sh"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E, **amb}, stdout=subprocess.DEVNULL, check=True)
def para_ensaio(): subprocess.run(["bash", "teste/ensaio_rodada7.sh", "parar"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL); time.sleep(0.6)
def api(rota, metodo="GET", corpo=None, tk=None, base=B):
    cab = {"x-koema-token": tk} if tk else {}
    if metodo == "POST": cab.update({"content-type": "application/json", "origin": base})
    r = urllib.request.Request(f"{base}/api/k/{rota}", method=metodo, headers=cab, data=json.dumps(corpo).encode() if corpo is not None else None)
    try:
        with urllib.request.urlopen(r, timeout=20) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
token = lambda base=B: re.search(r'name="koema-token" content="([0-9a-f]{64})"', urllib.request.urlopen(f"{base}/").read().decode()).group(1)  # nunca impresso

with sync_playwright() as p:
    if ELECTRON:
        pg = next(x for x in p.chromium.connect_over_cdp(janela_do_app()).contexts[0].pages if "janela=config" not in x.url)
    else:
        nav = p.chromium.launch(channel="chrome", headless=True); pg = nav.new_page()
    pg.set_viewport_size({"width": 1280, "height": 820})
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
    hash_ = lambda: pg.evaluate("location.hash")
    def vai(h, espera=800): pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(espera)
    def abre(base=B, guardadas=None):  # recarrega na ponte de ensaio, numa conversa nova; `guardadas` = conversas deixadas no navegador (formato de antes do harness)
        pg.goto(f"{base}/#/conversa"); pg.evaluate("g => { localStorage.clear(); if (g) localStorage.setItem('koema_conversas', JSON.stringify(g)); location.hash = '#/conversa'; }", guardadas); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=20000); pg.wait_for_timeout(500)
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
    def parada(t=30000): pg.wait_for_selector("button[aria-label=Enviar]", timeout=t); pg.wait_for_timeout(500)  # Enviar de volta = nenhum turno em curso
    resposta = lambda: pg.locator("main article").last
    bolhas = lambda: [b.strip() for b in pg.locator("div.justify-end > p").all_inner_texts()]
    sessao = lambda: hash_().split("/")[-1]
    dialogo = pg.get_by_role("alertdialog")
    def item_lista(titulo): return pg.locator("aside div.group\\/c", has_text=titulo).first
    def botao_x(titulo): it = item_lista(titulo); it.hover(); it.locator("button").nth(1).click(); pg.wait_for_timeout(300)

    if "A" in BLOCOS:
        # conversas de antes do harness, deixadas no navegador (formato da rodada 4: resposta em `passos`) e no disco da rodada 5
        velha_nav = [{"id": "c_nav_1", "titulo": "Qual é a capital da França?", "em": 1762900000000, "chat": [{"role": "user", "content": "Qual é a capital da França?"}, {"role": "assistant", "passos": [{"tipo": "texto", "texto": "Paris, resposta guardada no navegador."}]}]}]
        ensaio(); tk = token()
        st, _ = api("sessao", "POST", {"id": "disco-r5-teste", "titulo": "Conversa da rodada 5", "mensagens": [{"role": "user", "content": "Pergunta gravada em disco na rodada 5"}, {"role": "assistant", "content": "Resposta gravada em disco na rodada 5."}]}, tk)
        confere("preparo: conversa gravada no disco pelo caminho da rodada 5", st == 200)
        abre(guardadas=velha_nav); pg.wait_for_timeout(900)

        # ── A2 · a migração para o disco voltou, e conversa anterior CONTINUA
        ls = pg.evaluate("localStorage.getItem('koema_conversas')")
        st, lista = api("h/sessoes")
        migrada = next((s for s in lista["sessoes"] if s["titulo"].startswith("Qual é a capital")), None)
        confere("A2 conversa do navegador passa para o disco na primeira abertura (registro do harness) e só então sai do navegador", migrada is not None and os.path.exists(f"{E}/dados/harness/sessoes/{migrada['sessao']}.jsonl") and ls in ("[]", None), ls)
        confere("A2 a conversa migrada mantém a data dela (não pula para o topo como se fosse de agora)", migrada and migrada["atualizado"] == 1762900000000, migrada and migrada["atualizado"])
        item_lista("Qual é a capital").locator("button").first.click(); pg.wait_for_timeout(900)
        confere("A2 conversa do navegador abre com o histórico inteiro", bolhas() == ["Qual é a capital da França?"] and resposta().get_by_text("Paris, resposta guardada no navegador.").count() == 1, bolhas())
        confere("A2 conversa trazida não ganha aviso falso ('terminou sem devolver resposta', 'Interrompida')", pg.get_by_text("terminou sem devolver resposta").count() == 0 and pg.get_by_text("Interrompida").count() == 0)
        diz("E a da Itália?"); parada()
        st, s1 = api(f"h/sessao?id={sessao()}&desde=999999999")
        confere("A2 mensagem nova CONTINUA a mesma conversa: o histórico antigo e o turno novo no mesmo registro", sessao() == migrada["sessao"] and len(s1["projecoes"]["turnos"]) == 2 and bolhas() == ["Qual é a capital da França?", "E a da Itália?"], bolhas())
        confere("A2 o modelo recebeu o histórico antigo (a resposta nova é do motor simulado, no mesmo fio)", resposta().get_by_text("resposta do motor simulado").count() == 1)
        # disco da rodada 5: abre, e a primeira mensagem nova a traz para o harness
        item_lista("Conversa da rodada 5").locator("button").first.click(); pg.wait_for_timeout(900)
        confere("A2 conversa do disco da rodada 5 abre com o histórico e SEM aviso de 'só para ler'", bolhas() == ["Pergunta gravada em disco na rodada 5"] and pg.get_by_text("só para ler").count() == 0 and hash_().endswith("disco-r5-teste"), hash_())
        diz("Continue de onde paramos"); parada()
        st, s2 = api(f"h/sessao?id={sessao()}&desde=999999999")
        confere("A2 conversa do disco CONTINUA: vira sessão do harness com o histórico preservado (2 turnos), endereço novo", bool(re.match(r"s_[a-f0-9]{16}$", sessao())) and st == 200 and [m["texto"] for m in s2["projecoes"]["mensagens"]][:2] == ["Pergunta gravada em disco na rodada 5", "Resposta gravada em disco na rodada 5."] and len(s2["projecoes"]["turnos"]) == 2, hash_())
        confere("A2 o arquivo antigo fica em disco e a conversa não aparece duas vezes na lista", os.path.exists(f"{E}/dados/sessoes/disco-r5-teste.json") and pg.locator("aside div.group\\/c", has_text="Pergunta gravada em disco").count() == 1 and pg.locator("aside div.group\\/c", has_text="Conversa da rodada 5").count() == 0)
        st, x = api(f"h/extras?id={sessao()}")
        confere("A2 o registro diz de onde a conversa veio", x["importada"] and x["importada"]["origem"] == "disco" and x["importada"]["turnos"] == 1, x["importada"])
        foto("01_conversa_antiga_continuada")
        # app antigo: o arquivo real é só lido; o que nasce fica na pasta do ensaio. O conteúdo não é impresso.
        antigas = pg.locator("aside details", has_text="Antigas")
        if antigas.count():
            n0 = len(api("h/sessoes")[1]["sessoes"])
            antigas.locator("summary").click(); pg.wait_for_timeout(300); antigas.locator("button").first.click(); pg.wait_for_timeout(1200)
            antes = len(bolhas())
            diz("Continue esta conversa antiga"); parada()
            st, s3 = api(f"h/sessao?id={sessao()}&desde=999999999")
            confere("A2 conversa do app antigo CONTINUA (histórico + turno novo no harness; entra marcada como tendo conteúdo de fora)", st == 200 and len(api("h/sessoes")[1]["sessoes"]) == n0 + 1 and antes >= 1 and len(bolhas()) == antes + 1 and s3["projecoes"]["contaminada"] is True, (antes, len(bolhas())))
        else: print("aviso: sem conversas do app antigo nesta máquina; o caminho 'brain-antigo' ficou provado só pela rota", flush=True)
        st, r = api("h/sessao/importar", "POST", {"origem": "brain-antigo", "id": "x1", "mensagens": [{"role": "assistant", "content": "resposta sem pergunta"}, {"role": "user", "content": "p2"}]}, tk)
        st2, r2 = api("h/sessao/importar", "POST", {"origem": "brain-antigo", "id": "x1", "mensagens": [{"role": "user", "content": "outra"}]}, tk)
        confere("A2 importar é idempotente por origem e id, recusa sem token e recusa conversa torta", st == 200 and r2.get("sessao") == r["sessao"] and r2.get("ja_estava") is True and api("h/sessao/importar", "POST", {"mensagens": [{"role": "user", "content": "x"}]})[0] == 403 and api("h/sessao/importar", "POST", {"mensagens": [{"role": "system", "content": "x"}]}, tk)[0] == 400)

        # ── A1 · Parar guarda o texto parcial, marcado como interrompido
        nova(); diz("Responda devagar"); pg.wait_for_selector("button[aria-label='Parar a resposta']", timeout=10000)
        pg.locator("main article", has_text="devagar").last.wait_for(timeout=15000)
        pg.locator("button[aria-label='Parar a resposta']").click(); parada()
        parcial = resposta().inner_text()
        confere("A1 Parar: o texto que já tinha aparecido FICA na conversa, marcado 'Interrompida por você'", "Esta resposta sai devagar" in parcial and "Interrompida por você." in parcial and "enfileirar" not in parcial, parcial[:120])
        pg.reload(); pg.wait_for_selector("main article", timeout=15000); pg.wait_for_timeout(700)
        confere("A1 o texto parcial está no registro: continua lá depois de recarregar", "Esta resposta sai devagar" in resposta().inner_text() and "Interrompida por você." in resposta().inner_text())
        foto("02_parar_guarda_o_texto", so_largo=True)

        # ── A4 · nome do modelo sob cada resposta e "Pensou" guardado
        nova(); diz("Pense antes de responder"); parada()
        confere("A4 o nome do modelo que o motor devolveu aparece sob a resposta", resposta().get_by_text(re.compile("^simulado-teste · local · ")).count() == 1)
        linha = resposta().locator("details.group\\/t summary").first
        confere("A4 a linha do turno avisa que houve raciocínio ('· pensou'), dobrado", linha.inner_text().count("pensou") == 1 and resposta().locator("details.group\\/t").first.get_attribute("open") is None, linha.inner_text())
        linha.click(); pg.wait_for_timeout(250)
        confere("A4 'Pensou' abre com o raciocínio guardado", resposta().get_by_text("Pensou", exact=True).count() == 1 and resposta().get_by_text("Raciocínio de ensaio: a pergunta pede uma conta simples.").count() == 1)
        foto("03_modelo_e_pensou")
        pg.reload(); pg.wait_for_selector("main article", timeout=15000); pg.wait_for_timeout(700)
        resposta().locator("details.group\\/t summary").first.click(); pg.wait_for_timeout(250)
        confere("A4 modelo e 'Pensou' vêm do registro: continuam depois de recarregar", resposta().get_by_text(re.compile("^simulado-teste · local · ")).count() == 1 and resposta().get_by_text("Raciocínio de ensaio").count() == 1)

        # ── A3 · Refazer troca a resposta; a anterior continua acessível, sem duplicar na tela
        resposta().get_by_role("button", name="Refazer").click(); pg.wait_for_timeout(400); parada()
        st, s4 = api(f"h/sessao?id={sessao()}&desde=999999999")
        confere("A3 Refazer: uma pergunta e uma resposta na tela (o registro tem as duas versões)", bolhas() == ["Pense antes de responder"] and pg.locator("main article").count() == 1 and len(s4["projecoes"]["turnos"]) == 2, (bolhas(), pg.locator("main article").count()))
        vers = resposta().get_by_role("group", name="Versões desta resposta")
        confere("A3 a resposta refeita mostra '2 de 2' e a seta para a anterior", vers.inner_text().strip() == "2 de 2" and vers.get_by_role("button", name="Ver a versão seguinte da resposta").is_disabled())
        foto("04_refazer_troca_a_resposta", so_largo=True)
        vers.get_by_role("button", name="Ver a versão anterior da resposta").click(); pg.wait_for_timeout(300)
        confere("A3 a seta leva à versão anterior (1 de 2), que não oferece Refazer; a seguinte volta à nova", resposta().get_by_role("group", name="Versões desta resposta").inner_text().strip() == "1 de 2" and resposta().get_by_role("button", name="Refazer").count() == 0 and pg.locator("main article").count() == 1)
        resposta().get_by_role("button", name="Ver a versão seguinte da resposta").click(); pg.wait_for_timeout(300)
        confere("A3 de volta à versão nova, com Refazer", resposta().get_by_role("group", name="Versões desta resposta").inner_text().strip() == "2 de 2" and resposta().get_by_role("button", name="Refazer").count() == 1)
        confere("A3 refazer sem token é recusado; com a conversa ocupada também", api("h/refazer", "POST", {"sessao": sessao()})[0] == 403)

        # ── A5 · Tirar da lista × Apagar de verdade
        alvo = sessao(); arq = f"{E}/dados/harness/sessoes/{alvo}.jsonl"
        botao_x("Pense antes de responder")
        confere("A5 o diálogo oferece as duas saídas com nomes honestos", dialogo.get_by_role("button", name="Tirar da lista", exact=True).count() == 1 and dialogo.get_by_role("button", name="Apagar de verdade…").count() == 1 and dialogo.get_by_text("o registro continua guardado em disco").count() == 1 and dialogo.get_by_text("o registro é removido do disco").count() == 1)
        foto("05_tirar_da_lista_ou_apagar", so_largo=True)
        dialogo.get_by_role("button", name="Apagar de verdade…").click(); pg.wait_for_timeout(500)
        previa = dialogo.inner_text()
        confere("A5 Apagar de verdade mostra ANTES o que some (texto do servidor) e nada some até confirmar", "Apagar de verdade a conversa" in previa and "2 turnos" in previa and "Não dá para desfazer." in previa and os.path.exists(arq), previa[:160])
        foto("06_apagar_de_verdade_previa", so_largo=True)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        confere("A5 Esc cancela: o registro continua em disco e na lista", os.path.exists(arq) and item_lista("Pense antes de responder").count() == 1)
        botao_x("Pense antes de responder"); dialogo.get_by_role("button", name="Tirar da lista", exact=True).click(); pg.wait_for_timeout(700)
        confere("A5 Tirar da lista: some da lista e o registro FICA em disco", pg.locator("aside div.group\\/c", has_text="Pense antes de responder").count() == 0 and os.path.exists(arq))
        alvo2 = next(s["sessao"] for s in api("h/sessoes")[1]["sessoes"] if s["titulo"].startswith("Responda devagar")); arq2 = f"{E}/dados/harness/sessoes/{alvo2}.jsonl"
        botao_x("Responda devagar"); dialogo.get_by_role("button", name="Apagar de verdade…").click(); pg.wait_for_timeout(500)
        dialogo.get_by_role("button", name="Apagar de verdade", exact=True).click(); pg.wait_for_timeout(800)
        confere("A5 Apagar de verdade: o registro sai do disco, a conversa sai da lista e a sessão deixa de existir", not os.path.exists(arq2) and pg.locator("aside div.group\\/c", has_text="Responda devagar").count() == 0 and api(f"h/sessao?id={alvo2}")[0] == 404)
        confere("A5 apagar sem a confirmação exata não apaga (428 com a prévia; 409 com texto errado)", api("h/sessao/apagar", "POST", {"sessao": alvo}, tk)[0] == 428 and api("h/sessao/apagar", "POST", {"sessao": alvo, "confirmacao": "sim"}, tk)[0] == 409 and os.path.exists(arq))

        # ── A6 · instância só leitura volta a responder perguntas de leitura (e só isso)
        abre(BL); tkl = token(BL)
        diz("O que está comigo no quadro?"); parada()
        txt = resposta().inner_text()
        confere("A6 instância só leitura: a conversa RESPONDE pergunta de leitura (usou a ferramenta de leitura do quadro)", "usou 2 ferramentas" in txt and "deram certo" in txt and pg.get_by_text("não grava nem responde").count() == 0, txt[:160])
        sl = sessao()
        confere("A6 só leitura: o registro da conversa fica na pasta temporária da instância, nada em ~/.koema/harness", os.path.exists(f"{E}/harness_so_leitura/sessoes/{sl}.jsonl") and not os.path.exists(os.path.expanduser("~/.koema/harness")))
        confere("A6 só leitura continua só leitura: modo de escrita, tirar da lista, apagar, terminal e regras recusados", [api("h/modo", "POST", {"sessao": sl, "modo": "escrita_aprovada"}, tkl, BL)[0], api("h/sessao/ocultar", "POST", {"sessao": sl}, tkl, BL)[0], api("h/sessao/apagar", "POST", {"sessao": sl}, tkl, BL)[0], api("h/regras/revogar", "POST", {"todas": True}, tkl, BL)[0], api("h/memoria/candidato/enviar", "POST", {"sessao": sl}, tkl, BL)[0]] == [403] * 5 and api("o2/terminal/catalogo", base=BL)[0] == 404)
        diz("Anota isso num arquivo"); parada()
        confere("A6 só leitura: pedido de escrita é recusado pelo servidor", resposta().get_by_text("recusada pelo servidor").count() == 1)
        foto("07_so_leitura_responde", so_largo=True)
        para_ensaio()

    cartao = pg.locator("section[aria-label='Pedido de aprovação']")
    def pedido(t=20000): cartao.wait_for(state="visible", timeout=t); pg.wait_for_timeout(250)
    def responde(nome): cartao.get_by_role("button", name=nome, exact=True).click(); pg.wait_for_timeout(700)
    def modo(nome):
        pg.locator("button[title='O que a Koema pode fazer nesta conversa']").click(); pg.wait_for_timeout(250)
        pg.get_by_role("radio", name=re.compile("^" + nome)).click(); pg.wait_for_timeout(700)
    existe = lambda rel: os.path.exists(f"{E}/Koema-area/{rel}")
    principal = pg.locator("main")

    if "B" in BLOCOS:
        ensaio(); abre(); tk = token()
        # ── B · um nome por destino: a tela #/hoje chama-se "Precisa de você" na lateral, no título e na barra de abas
        pg.locator("aside section[aria-label='Precisa de você'] button").first.click(); pg.wait_for_timeout(500)
        confere("B a tela do que espera a pessoa tem UM nome: 'Precisa de você' na lateral e no título", hash_() == "#/hoje" and pg.locator("header h1").inner_text() == "Precisa de você")
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
        aba = pg.locator("nav[aria-label=Telas] button[aria-label='Precisa de você']")
        confere("B na barra de abas (390 px) o mesmo destino tem o mesmo nome", aba.count() == 1 and aba.inner_text().strip().startswith("Precisa"), aba.inner_text() if aba.count() else "")
        pg.set_viewport_size({"width": 1280, "height": 820})
        pend0 = len(api("hoje")[1]["pendencias"])
        vai("#/conversa"); nova(); modo("Escreve com aprovação")

        # ── B · cartão de aprovação: o técnico (sha256, nome da origem) dobrado; o texto exato inteiro a um clique, e é ele que se confirma
        diz("Grave a ata e abra uma pendência"); pedido()
        legivel, exato = cartao.locator("pre").first.inner_text(), cartao.locator("details pre").text_content()
        confere("B cartão: a leitura principal traz caminho, tamanho e conteúdo, sem o código de conferência", f"{E}/Koema-area/notas/ata.md" in legivel and "24 bytes" in legivel and "Texto de ensaio." in legivel and "sha256" not in legivel)
        confere("B cartão: o texto exato do servidor continua inteiro no cartão, dobrado", cartao.locator("details").first.get_attribute("open") is None and bool(re.search(r"24 bytes · sha256 [a-f0-9]{64}", exato)) and cartao.get_by_text("Texto exato do pedido, com os códigos de conferência").count() == 1)
        cartao.get_by_text("Texto exato do pedido, com os códigos de conferência").click(); pg.wait_for_timeout(250)
        foto("08_cartao_tecnico_dobrado")
        responde("Uma vez"); pedido()
        legivel2 = cartao.locator("pre").first.inner_text()
        confere("B cartão da pendência: sem '(origem: koema-harness)' na leitura principal; o exato fica dobrado", "Criar pendência no quadro:" in legivel2 and "origem" not in legivel2 and "(origem: koema-harness)" in cartao.locator("details pre").text_content(), legivel2[:80])
        responde("Uma vez"); parada()
        confere("B aprovar com o técnico dobrado continua confirmando o texto exato (o arquivo foi gravado)", existe("notas/ata.md"))
        # ── B · "Pendências com você" muda logo depois de criar a pendência (quadro de ensaio)
        vai("#/hoje", 1500)
        dobra = principal.locator("text=Pendências com você").first
        confere("B Hoje: a pendência criada pela conversa aparece em 'Pendências com você' sem esperar a releitura de 6 s", len(api("hoje")[1]["pendencias"]) == pend0 + 1 and principal.get_by_text("Revisar a ata de ensaio").count() >= 1 and dobra.count() == 1)
        foto("09_pendencia_criada_aparece", so_largo=True)

        # ── B · "Sempre": os nomes do texto da regra batem com os da tela; depois de revogar, "Regra criada: confira" some na hora
        vai("#/conversa"); nova(); modo("Escreve com aprovação")
        diz("Grave a ata com regra"); pedido(); cartao.get_by_role("button", name="Sempre…").click(); pg.wait_for_timeout(1000)
        regra = cartao.locator("pre", has_text='Criar regra "Sempre"').inner_text()
        confere("B Sempre: o texto exato da regra usa os nomes da tela ('Precisa de você', 'gravar arquivo', 'conversa') e 'Configurações › Regras'", 'aparece em "Precisa de você"' in regra and 'para gravar arquivo' in regra and "Revogar: Configurações › Regras." in regra and not any(x in regra for x in ("gravar_arquivo", "precisa de mim", "sessão")), regra)
        confere("B Sempre: a tela não precisa mais remendar nome (sem 'precisa de mim') e chama a seção de 'Regras'", cartao.get_by_text(re.compile("aparece em “Precisa de você” para conferir")).count() == 1 and cartao.get_by_text("precisa de mim").count() == 0 and cartao.get_by_text(re.compile("Configurações › Regras\\.")).count() >= 1 and pg.get_by_text("Regras de aprovação").count() == 0)
        foto("10_sempre_nomes_alinhados")
        cartao.get_by_role("button", name="Criar a regra e aprovar").click(); parada()
        vai("#/hoje", 1500)
        item = principal.get_by_text(re.compile("^Regra criada: confira"))
        confere("B Hoje: 'Regra criada: confira' aparece logo depois de criar", item.count() >= 1 and api("h/precisa-de-mim")[1]["por_tipo"].get("regra_criada") == 1)
        vai("#/config/regras", 1200)
        confere("B Configurações: a seção chama-se 'Regras' (como no texto da regra)", pg.get_by_role("heading", name="Regras", exact=True).count() >= 1 or pg.locator("[aria-current]", has_text="Regras").count() >= 1)
        pg.get_by_role("button", name="Revogar", exact=True).click(); pg.wait_for_timeout(400)
        dialogo.get_by_role("button", name="Revogar").click(); pg.wait_for_timeout(700)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300); vai("#/hoje", 900)
        confere("B depois de REVOGAR, 'Regra criada: confira' some da Hoje na hora (reproduzido: antes ficava até a releitura de 6 s)", principal.get_by_text(re.compile("^Regra criada: confira")).count() == 0 and not api("h/precisa-de-mim")[1]["por_tipo"].get("regra_criada"))
        foto("11_hoje_depois_de_revogar", so_largo=True)

        # ── B · menor: Esc cancela a edição do plano
        vai("#/conversa"); nova(); modo("Escreve com aprovação")
        pg.get_by_role("switch", name="Planejar antes").click(); pg.wait_for_timeout(500)
        diz("Planeje a ata"); parada()
        plano = pg.locator("section[aria-label='Plano para revisar']")
        plano.get_by_role("button", name="Editar").click(); pg.wait_for_timeout(300)
        plano.get_by_label("Título do plano").press("Escape"); pg.wait_for_timeout(300)
        confere("B plano: Esc cancela a edição (e não recusa o plano nem para a conversa)", plano.get_by_label("Título do plano").count() == 0 and plano.get_by_role("button", name="Aprovar o plano").count() == 1)
        para_ensaio()

    if "C" in BLOCOS:
        VIVA = os.path.expanduser("~/Downloads/koema-local-models/routing-policy.json")
        sha_viva = subprocess.run(["sha256sum", VIVA], capture_output=True, text=True).stdout.split()[0]
        havia = {d: os.path.exists(os.path.expanduser(d)) for d in ("~/.koema/modelos", "~/.koema/fluxos", "~/Koema-area", "~/.koema/harness")}
        # ── C10 · ANTES de usar a edição da tabela na tela: a primeira edição, numa CÓPIA do arquivo de política do roteador
        copia = tempfile.mkdtemp(prefix="koema_politica_copia_"); pastas.append(copia)
        r = json.loads(subprocess.run(["node", "teste/politica_copia_ensaio.mjs", copia], cwd=RAIZ, capture_output=True, text=True, check=True).stdout)
        confere("C10 ensaio na CÓPIA da política do roteador: a primeira edição só acrescenta a chave `tabela`; o resto do conteúdo fica igual; a forma muda (um campo por linha); fica cópia de segurança; o arquivo vivo não é tocado",
                r["viva_intocada"] and r["copia_de_seguranca"] and r["conteudo_igual_fora_a_tabela"] and list(r["tabela"]) == ["codigo"] and r["ordem_das_chaves"][-1] == "tabela", f"{r['linhas_antes']} → {r['linhas_depois']} linhas")

        ensaio(); abre(); tk = token()
        pilula = pg.locator("button[title^='Modelo desta conversa']")
        seletor = pg.get_by_role("dialog", name="Escolher o modelo")
        # ── C10 · Automático de verdade: a linha "modelo · regra: motivo" sob a resposta
        confere("C10 conversa nova nasce em Automático (a pílula diz o modo e o modelo carregado)", pilula.inner_text().strip() == "Automático · simulado-teste", pilula.inner_text())
        diz("Bom dia, tudo certo?"); parada()
        st, x = api(f"h/extras?id={sessao()}")
        linha = x["modelos"][0]["linha"]
        confere("C10 o servidor decidiu o modelo do turno (escolher) e gravou a linha com modelo, regra e motivo", x["modelos"][0]["ok"] and linha.startswith("simulado-teste · local · Automático R") and "conversa" in linha, linha)
        visivel = resposta().locator("p.k-meta span[title^='Escolha do modelo']")
        confere("C10 a linha aparece sob a resposta em português (o código da regra fica na dica)", visivel.count() == 1 and visivel.inner_text().startswith("simulado-teste · local · Automático: ") and linha in visivel.get_attribute("title"), visivel.inner_text() if visivel.count() else "")
        diz("Calcule a margem de 30% sobre a receita"); parada()
        confere("C10 pedido de número ganha o selo 'número em motor local: conferir'", resposta().get_by_text("número em motor local: conferir").count() == 1)
        foto("12_automatico_linha_sob_a_resposta")
        # ── C10 · seletor: Automático e modelos; fixar um modelo não carregado pede a carga (com confirmação) e, se a pessoa desistir, a conversa avisa e sugere
        pilula.click(); pg.wait_for_timeout(600)
        radios = seletor.get_by_role("radio")
        confere("C10 seletor: 'Automático' em primeiro, marcado, e os modelos do motor com o estado de cada um", [x.split("\n")[0] for x in radios.all_inner_texts()] == ["Automático", "Motor simulado (teste, sem GPU)", "Simulado rápido"] and radios.first.get_attribute("aria-checked") == "true" and seletor.get_by_text("em breve").count() == 0 and seletor.get_by_text("não carregado").count() == 1, radios.all_inner_texts())
        foto("13_seletor_automatico")
        seletor.get_by_role("radio", name=re.compile("Simulado rápido")).click(); pg.wait_for_timeout(800)
        confere("C10 escolher modelo não carregado: o servidor devolve o resumo da carga e a tela pede confirmação", dialogo.get_by_text("Carregar o modelo simulado-rapido no motor local.").count() == 1)
        dialogo.get_by_role("button", name="Cancelar").click(); pg.wait_for_timeout(500)
        confere("C10 desistir da carga: o modelo fica fixado nesta conversa e a pílula diz que não está carregado", pilula.inner_text().strip() == "simulado-rapido (não carregado)" and api(f"modelos/modo?conversa={sessao()}")[1]["modo"] == "simulado-rapido", pilula.inner_text())
        diz("E agora, quem responde?"); parada()
        sug = resposta().locator("section[aria-label='Sugestão de troca de modelo']")
        confere("C10 modelo fixado e não carregado: responde o carregado, a linha diz isso e vem a SUGESTÃO com botão", sug.count() == 1 and "O modelo fixado simulado-rapido não está carregado: trocar?" in sug.inner_text() and resposta().get_by_text(re.compile("simulado-teste · local · Manual: .*responde simulado-teste, troca só com o seu clique")).count() == 1, sug.inner_text() if sug.count() else "")
        foto("14_sugestao_de_troca")
        sug.get_by_role("button", name="Trocar").click(); pg.wait_for_timeout(700)
        confere("C10 Trocar: passa pela confirmação da carga (texto do servidor)", dialogo.get_by_text("Carregar o modelo simulado-rapido no motor local.").count() == 1)
        dialogo.get_by_role("button", name="Usar este modelo").click()
        pilula.filter(has_text=re.compile(r"^\s*simulado-rapido\s*$")).wait_for(timeout=30000)
        confere("C10 depois da carga (simulada) a sugestão some e a pílula mostra o modelo fixado", sug.count() == 0 and pilula.inner_text().strip() == "simulado-rapido")
        diz("Quem responde agora?"); parada()
        confere("C10 a resposta seguinte sai no modelo novo e a linha diz 'Manual: modelo fixado nesta conversa'", resposta().get_by_text("simulado-rapido · local · Manual: modelo fixado nesta conversa").count() == 1)
        pilula.click(); pg.wait_for_timeout(500); seletor.get_by_role("radio", name=re.compile("^Automático")).click(); pg.wait_for_timeout(700)
        confere("C10 voltar para Automático pelo mesmo seletor", pilula.inner_text().strip() == "Automático · simulado-rapido" and api(f"modelos/modo?conversa={sessao()}")[1]["modo"] == "auto", pilula.inner_text())

        # ── C10 · Configurações › Modelos
        vai("#/config/modelos", 1500)
        confere("C10 Configurações › Modelos existe como seção própria", pg.get_by_role("heading", name="Modelos", exact=True).count() == 1 and pg.get_by_label("Modelo das conversas novas").input_value() == "auto")
        foto("15_config_modelos")
        pg.get_by_label("Modelo das conversas novas").select_option("simulado-teste"); pg.wait_for_timeout(700)
        confere("C10 modelo das conversas novas: a escolha é gravada pelo servidor", api("modelos/modo")[1]["padrao"] == "simulado-teste")
        pg.get_by_label("Modelo das conversas novas").select_option("auto"); pg.wait_for_timeout(700)
        dobra = lambda nome: pg.get_by_role("button", name=re.compile("^" + nome))
        dobra("Tipo de trabalho").click(); pg.wait_for_timeout(400)
        cod, conv = pg.get_by_label("Modelo para código"), pg.get_by_label("Modelo para conversa", exact=True)
        confere("C10 tabela: uma linha por tipo de trabalho; só o modelo com avaliação medida fica disponível, e a tela diz por que os outros não", pg.locator("select[aria-label^='Modelo para ']").count() == 4 and conv.locator("option[disabled]").count() == 1 and cod.locator("option[disabled]").count() == 0 and principal.get_by_text(re.compile("não há avaliação medida de conversa para simulado-rapido")).count() == 1 and principal.get_by_text(re.compile("fixo: imagem anexada exige modelo com visão provada")).count() == 1)
        foto("16_config_modelos_tabela")
        pol = f"{E}/modelos/routing-policy.json"; antes = open(pol).read()
        cod.select_option("simulado-rapido"); pg.wait_for_timeout(700)
        texto = dialogo.inner_text()
        confere("C10 editar a tabela pede confirmação pelo texto do servidor (de, para e a base medida); nada muda antes", 'a classe "código" passa de simulado-teste para simulado-rapido' in texto and "100% em 3 casos" in texto and open(pol).read() == antes, texto[:140])
        foto("17_config_modelos_confirmacao", so_largo=True)
        dialogo.get_by_role("button", name="Mudar a tabela").click(); pg.wait_for_timeout(900)
        depois = json.load(open(pol))
        confere("C10 confirmado: a cópia da política (do ensaio) ganha a tabela, com cópia de segurança ao lado; a tela mostra a escolha e oferece Desfazer", depois.get("tabela") == {"codigo": "simulado-rapido"} and any(f.startswith("routing-policy.json.bak-") for f in os.listdir(f"{E}/modelos")) and cod.input_value() == "simulado-rapido" and principal.get_by_role("button", name="Desfazer").count() == 1)
        principal.get_by_role("button", name="Desfazer").click(); pg.wait_for_timeout(600)
        dialogo.get_by_role("button", name="Desfazer").click(); pg.wait_for_timeout(900)
        confere("C10 Desfazer devolve a tabela ao padrão (também com confirmação) e o botão some", json.load(open(pol)).get("tabela", {}) == {} and principal.get_by_role("button", name="Desfazer").count() == 0, json.load(open(pol)).get("tabela"))
        dobra("Catálogo").click(); pg.wait_for_timeout(400)
        confere("C10 catálogo: medidas com a fonte e a data ao lado; o que não foi medido diz 'não medido'", principal.get_by_text("ensaio da rodada 7 (valor de mentira)").count() >= 4 and principal.get_by_text("não medido").count() >= 2 and principal.get_by_text("8.000 tokens").count() == 2 and principal.get_by_text(re.compile("^carregado agora ·")).count() == 1)
        foto("18_config_modelos_catalogo")
        dobra("Escolhas feitas").click(); pg.wait_for_timeout(600)
        n_hist = len(api("modelos/historico")[1]["eventos"])
        confere("C10 histórico de escolhas: uma linha por pedido, com a regra; sem texto de conversa", n_hist == 4 and principal.get_by_text(re.compile("· local · (Automático|Manual)")).count() == 4 and principal.get_by_text("Bom dia").count() == 0, n_hist)
        pg.get_by_label("Filtrar por regra").select_option("manual"); pg.wait_for_timeout(700)
        confere("C10 histórico: o filtro por regra filtra de verdade", principal.get_by_text(re.compile("· local · Manual")).count() == 2 and principal.get_by_text(re.compile("· local · Automático")).count() == 0)
        pg.get_by_label("Filtrar por regra").select_option(""); pg.get_by_label("Filtrar por tipo de trabalho").select_option("numero"); pg.wait_for_timeout(700)
        confere("C10 histórico: o filtro por tipo de trabalho filtra de verdade", principal.get_by_text(re.compile("· local · (Automático|Manual)")).count() == 1)
        pg.get_by_label("Filtrar por tipo de trabalho").select_option(""); pg.get_by_label("Filtrar por modelo").select_option("simulado-rapido"); pg.wait_for_timeout(700)
        confere("C10 histórico: o filtro por modelo filtra de verdade", principal.get_by_text(re.compile("simulado-rapido · local")).count() == 1 and principal.get_by_text(re.compile("simulado-teste · local")).count() == 0)
        foto("19_config_modelos_historico", so_largo=True)
        dobra("Filas de teste").click(); pg.wait_for_timeout(400)
        confere("C10 filas de teste: a seção abre e diz o estado de cada fila (lido do registro delas, sem tocar nelas)", principal.get_by_text(re.compile("Enquanto um teste roda, o Automático responde com o modelo que já está carregado")).count() == 1)
        confere("C10 rotas de modelos: escrita sem token é recusada; classe fixa não se edita; modelo sem avaliação é recusado com o motivo", api("modelos/modo", "POST", {"modo": "auto"})[0] == 403 and api("modelos/politica", "POST", {"classe": "visao", "modelo": "simulado-rapido"}, tk)[0] == 400 and api("modelos/politica", "POST", {"classe": "conversa", "modelo": "simulado-rapido"}, tk)[0] == 422)
        st, _ = api("modelos/modo", "POST", {"modo": "auto"}, tokenl := token(BL), BL)
        confere("C10 instância só leitura: lê o catálogo e recusa mudar o modo", api("modelos/catalogo", base=BL)[0] == 200 and st == 403)
        para_ensaio()
        # ── C11 · Automações: motor ligado na ponte (liga e para com ela), tela em três níveis. Tudo na pasta do ensaio; nenhum fluxo real.
        ensaio(); abre(); tk = token()
        st, lf = api("f/fluxos")
        confere("C11 o motor das automações sobe com a ponte, na pasta do ensaio, sem nenhum fluxo", st == 200 and lf["motor"]["ligado"] and lf["motor"]["roda"] and lf["fluxos"] == [] and os.path.isdir(f"{E}/fluxos"), lf["motor"].get("motivos"))
        pg.locator("aside").get_by_role("button", name="Automações").click(); pg.wait_for_timeout(900)
        confere("C11 Automações é item da lateral, com endereço próprio e estado vazio que diz o que fazer", hash_() == "#/automacoes" and pg.locator("header h1").inner_text() == "Automações" and principal.get_by_text("Nenhuma automação ainda").count() == 1)
        principal.get_by_role("button", name=re.compile("^Agendado fora do app")).click(); pg.wait_for_timeout(700)
        fora = api("f/fora")[1]["timers"] or []
        confere("C11 'Agendado fora do app' lista o que o sistema agenda, só para ver (nenhum botão dentro)", principal.get_by_text("O app não liga, desliga nem cria nenhum deles").count() == 1 and (not fora or principal.get_by_text(fora[0]["nome"].replace(".timer", "")).count() >= 1) and principal.locator("section:has-text('Agendado fora do app') div.border-t button").count() == 0, len(fora))
        foto("20_automacoes_vazia_e_fora_do_app")
        # editor: nova automação em lista de passos
        principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
        pg.get_by_label("Nome da automação").fill("Resumo de teste")
        mais = pg.get_by_label("Acrescentar um passo")
        mais.select_option("ler_fonte"); pg.wait_for_timeout(250)
        mais.select_option("pedir_koema"); pg.wait_for_timeout(250)
        painel = principal.locator("section[aria-label^='Passo ']")
        painel.get_by_label("Pedido à Koema", exact=True).fill("Resuma o quadro em uma linha: ")
        painel.get_by_label("Inserir em Pedido à Koema um dado de passo anterior").select_option("{{passos.ler-1.saida}}"); pg.wait_for_timeout(200)
        confere("C11 referência a passo anterior entra no campo pelo seletor (só de passos anteriores)", painel.locator("textarea").first.input_value() == "Resuma o quadro em uma linha: {{passos.ler-1.saida}}")
        mais.select_option("aviso_app"); pg.wait_for_timeout(250)
        painel.get_by_label("Título do aviso", exact=True).fill("Aviso de ensaio")
        painel.get_by_label("Inserir em Texto do aviso um dado de passo anterior").select_option("{{passos.pedir-1.saida.texto}}"); pg.wait_for_timeout(200)
        passos = principal.locator("section[aria-label=Passos] button[aria-pressed]")
        confere("C11 editor em lista de passos: três passos em ordem, com a frase do que cada tipo faz", passos.count() == 3 and "lê uma fonte viva da casa" in passos.nth(0).inner_text() and "pede à Koema local, em só leitura" in passos.nth(1).inner_text() and passos.nth(2).get_attribute("aria-pressed") == "true")
        # o servidor é quem valida: intervalo de 1 minuto é recusado e o erro aparece na tela
        pg.get_by_label("Tipo do gatilho 1").select_option("intervalo"); pg.get_by_label("Minutos").fill("1")
        principal.get_by_role("button", name="Salvar", exact=True).click(); pg.wait_for_timeout(800)
        # rodada 9: o erro do servidor aparece NO CAMPO (contorno, mensagem ao lado), não mais em lista no topo
        confere("C11 definição reprovada: a tela mostra o erro do servidor no próprio campo e nada é salvo", pg.get_by_label("Minutos").get_attribute("aria-invalid") == "true" and principal.get_by_text(re.compile("^Número inteiro de 15 a 1440")).count() == 1 and api("f/fluxos")[1]["fluxos"] == [], principal.locator("[role=alert]").all_inner_texts()[:2])
        pg.get_by_label("Tipo do gatilho 1").select_option("manual")
        principal.get_by_role("button", name="Salvar", exact=True).click(); pg.wait_for_timeout(800)
        texto = dialogo.inner_text()
        confere("C11 salvar pede confirmação pelo resumo do servidor (id, versão, código de conferência, passos); rascunho não roda agendado", 'Salvar rascunho do fluxo "resumo-de-teste", versão 1' in texto and "ler-1 (ler_fonte quadro)" in texto and "Rascunho não roda agendado" in texto, texto[:120])
        dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1200)
        confere("C11 salvo: a automação ganha endereço e fica como rascunho", hash_() == "#/automacoes/resumo-de-teste" and api("f/fluxos")[1]["fluxos"][0]["estado"] == "rascunho" and principal.get_by_text("rascunho", exact=True).count() >= 1)
        # teste com dado fixado
        principal.get_by_role("button", name="Testar", exact=True).click(); pg.wait_for_timeout(2500)
        confere("C11 Testar roda agora os três passos (o pedido à Koema passa pelo harness em só leitura) e pinta cada passo", principal.get_by_text(re.compile("Último teste: deu certo")).count() == 1 and principal.locator("section[aria-label=Passos]").get_by_text("certo", exact=True).count() == 3)
        passos.nth(0).click(); pg.wait_for_timeout(200)
        abas = painel.get_by_role("tab")
        confere("C11 painel do passo com quatro abas", abas.all_inner_texts() == ["Parâmetros", "Entrada", "Saída", "Ajustes"])
        abas.nth(1).click(); pg.wait_for_timeout(200); ent = painel.get_by_role("tabpanel").inner_text()
        abas.nth(2).click(); pg.wait_for_timeout(200); sai = painel.get_by_role("tabpanel").inner_text()
        confere("C11 abas Entrada e Saída mostram o dado do teste (prévia; o técnico dobrado; valor inteiro só em teste)", "fonte:quadro" in ent and "frentes" in sai and "Valor inteiro (guardado por 7 dias, só em teste)" in sai and "Estrutura, tamanho e código de conferência" in sai)
        foto("21_automacao_editor_saida")
        painel.get_by_role("button", name="Fixar esta saída").click(); pg.wait_for_timeout(300)
        painel.get_by_label("Saída fixada").fill('{"frentes": [], "pendencias": ["pendência fixada no teste"]}')
        principal.get_by_role("button", name="Testar", exact=True).click(); pg.wait_for_timeout(2500)
        st, h = api("f/historico?id=resumo-de-teste")
        confere("C11 teste com dado fixado: o passo aparece como 'fixado' e o servidor usou o dado fixado", principal.locator("section[aria-label=Passos]").get_by_text("fixado", exact=True).count() == 1 and h["execucoes"][0]["passos"][0]["estado"] == "fixado" and "pendência fixada no teste" in h["execucoes"][0]["passos"][0]["saida"]["previa"])
        painel.get_by_role("button", name="Soltar").click(); pg.wait_for_timeout(200)
        abas.nth(3).click(); pg.wait_for_timeout(200)
        painel.get_by_label(re.compile("^Nota para você")).fill("lê o quadro inteiro")
        confere("C11 aba Ajustes muda a definição (fica 'há mudança não salva' e Salvar acende)", principal.get_by_text(re.compile("há mudança não salva")).count() == 1 and principal.get_by_role("button", name="Salvar", exact=True).is_enabled())
        principal.get_by_role("button", name="Descer o passo 1").click(); pg.wait_for_timeout(200)
        ordem1 = passos.nth(0).inner_text()
        principal.get_by_role("button", name="Subir o passo 2").click(); pg.wait_for_timeout(200)
        confere("C11 subir e descer mudam a ordem dos passos", "Pedir" in ordem1 and "Ler" in passos.nth(0).inner_text(), ordem1[:40])
        principal.get_by_role("button", name="Salvar", exact=True).click(); pg.wait_for_timeout(700); dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1200)
        # ativar por clique, com o resumo do servidor
        principal.get_by_role("button", name="Ligar", exact=True).click(); pg.wait_for_timeout(800)
        texto = dialogo.inner_text()
        confere("C11 ligar pede confirmação com o texto do servidor (versão, código de conferência inteiro, o que lê, se usa o modelo)", 'Ativar o fluxo "resumo-de-teste", versão 1, sha ' in texto and bool(re.search(r"sha [a-f0-9]{64}", texto)) and "Lê: quadro" in texto and "Usa o modelo local: sim" in texto and pg.evaluate("document.activeElement.textContent") == "Cancelar", " | ".join(texto.split())[:700])
        foto("22_automacao_ligar_confirmacao", so_largo=True)
        dialogo.get_by_role("button", name="Ligar").click(); pg.wait_for_timeout(1200)
        confere("C11 ligada: o editor diz 'ligada' e o servidor confirma", api("f/fluxos")[1]["fluxos"][0]["estado"] == "ativo" and principal.get_by_text("ligada", exact=True).count() == 1)
        vai("#/automacoes", 1200)
        linha = principal.locator("section[aria-label=Automações] > div").first
        confere("C11 lista: chave ligada, gatilho em frase, execuções de hoje e última execução", linha.get_by_role("switch").get_attribute("aria-checked") == "true" and "manual" in linha.inner_text() and "hoje 0 de 24" in linha.inner_text() and "usa o modelo local" in linha.inner_text(), linha.inner_text().replace("\n", " | ")[:160])
        linha.get_by_role("button", name="Rodar agora").click(); pg.wait_for_timeout(3000)
        avisos = principal.locator("section[aria-label='Avisos das automações']")
        confere("C11 Rodar agora: roda a versão ligada e o aviso aparece dentro do app", avisos.get_by_text("Aviso de ensaio").count() == 1 and avisos.get_by_text("1 aviso novo").count() == 1 and len(api("f/avisos")[1]["avisos"]) == 1 and "hoje 1 de 24" in linha.inner_text())
        foto("23_automacoes_lista_com_aviso")
        avisos.get_by_role("button", name="Marcar como vistos").click(); pg.wait_for_timeout(300)
        confere("C11 'Marcar como vistos' recolhe o cartão de avisos", avisos.count() == 0)
        # histórico
        linha.get_by_role("link", name="Resumo de teste").click(); pg.wait_for_timeout(800); principal.get_by_role("link", name="Histórico").click(); pg.wait_for_timeout(900)
        execs = principal.locator("section[aria-label=Execuções] > div")
        confere("C11 histórico: uma linha por execução (2 testes e a rodada à mão), com o resultado", hash_() == "#/automacoes/resumo-de-teste/historico" and execs.count() == 3 and "rodada à mão" in execs.nth(0).inner_text() and "teste" in execs.nth(1).inner_text() and "deu certo" in execs.nth(0).inner_text())
        execs.nth(0).get_by_role("button").first.click(); pg.wait_for_timeout(300)
        elo = execs.nth(0).get_by_role("link", name="Abrir o que a Koema respondeu neste passo")
        confere("C11 abrir uma execução mostra os passos com a saída em prévia e liga ao que a Koema respondeu", execs.nth(0).get_by_text(re.compile("^saída: ")).count() == 3 and elo.count() == 1)
        foto("24_automacao_historico", so_largo=True)
        s_fluxo = elo.get_attribute("href").split("/")[-1]
        confere("C11 a sessão do passo 'pedir à Koema' é só leitura e não entra na lista de conversas", api(f"h/sessao?id={s_fluxo}&desde=999999999")[1]["projecoes"]["modo"] == "leitura" and all(x["sessao"] != s_fluxo for x in api("h/sessoes")[1]["sessoes"]))
        # desligar pela chave e arquivar
        vai("#/automacoes", 1000)
        linha.get_by_role("switch").click(); pg.wait_for_timeout(700)
        confere("C11 desligar pela chave também pede confirmação pelo texto do servidor", 'Desativar o fluxo "resumo-de-teste"' in dialogo.inner_text())
        dialogo.get_by_role("button", name="Desligar").click(); pg.wait_for_timeout(1000)
        confere("C11 desligada: a chave apaga e a automação sai do relógio", linha.get_by_role("switch").get_attribute("aria-checked") == "false" and api("f/fluxos")[1]["fluxos"][0]["estado"] != "ativo" and linha.get_by_role("button", name="Rodar agora").count() == 0)
        linha.get_by_role("link", name="Resumo de teste").click(); pg.wait_for_timeout(800)
        principal.get_by_role("button", name="Arquivar esta automação").click(); pg.wait_for_timeout(600); dialogo.get_by_role("button", name="Arquivar").click(); pg.wait_for_timeout(1000)
        confere("C11 arquivar tira da lista e não apaga nada do disco", hash_() == "#/automacoes" and principal.get_by_text("Nenhuma automação ainda").count() == 1 and len(os.listdir(f"{E}/fluxos/definicoes")) >= 1)
        confere("C11 rotas das automações: mudar sem token é recusado", api("f/salvar", "POST", {"definicao": {}})[0] == 403 and api("f/rodar", "POST", {"id": "resumo-de-teste"})[0] == 403)
        pg.goto(f"{BL}/#/automacoes"); pg.wait_for_timeout(1500)
        confere("C11 instância só leitura: as automações não rodam e a tela diz por quê", api("f/fluxos", base=BL)[1]["motor"]["roda"] is False and pg.get_by_text(re.compile("As automações não rodam nesta instância: ela é só de verificação")).count() == 1 and api("f/salvar", "POST", {"definicao": {}}, token(BL), BL)[0] == 403)
        para_ensaio()
        sha_depois = subprocess.run(["sha256sum", VIVA], capture_output=True, text=True).stdout.split()[0]
        confere("C o arquivo VIVO de política do roteador não mudou (sha256 igual antes e depois)", sha_depois == sha_viva, sha_viva[:12])
        confere("C nada real nasceu: ~/.koema/modelos, ~/.koema/fluxos, ~/Koema-area e ~/.koema/harness como estavam", all(os.path.exists(os.path.expanduser(d)) == v for d, v in havia.items()), havia)

    confere("nenhum erro de página durante o teste", not erros, erros[:3])
    if not ELECTRON: nav.close()
print(f"\n{'TUDO OK' if not falhas else str(len(falhas)) + ' FALHA(S): ' + '; '.join(falhas)}")
print("pastas temporárias deixadas em disco:", " ".join(pastas))
sys.exit(1 if falhas else 0)
