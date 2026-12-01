# Rodada 5 · confere, na janela do Electron empacotado (porta de depuração KOEMA_CDP, padrão 9343) apontada para a ponte de ensaio 3035
# (teste/ensaio_rodada5.sh: motor e WhatsApp de mentira, pasta temporária), que cada função nova funciona de ponta a ponta,
# que a lateral não tem enfeite nem destino repetido, e fotografa as telas (1280 e 390, escuro e claro) em prints/rodada5/.
# Nunca captura monitor: as fotos vêm da própria página. O envio de WhatsApp é para o daemon simulado (3034).
import json, os, re, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = os.environ.get("ENSAIO_DIR", "/tmp/koema_ensaio_r5")
# KOEMA_PRINTS (rodada 8): outra pasta de fotos, com prefixo da rodada e a largura de 768 px a mais
OUT, PREF, LARGS = (os.environ["KOEMA_PRINTS"], "r5_", [(1280, 820), (768, 900), (390, 844)]) if os.environ.get("KOEMA_PRINTS") else (f"{RAIZ}/prints/rodada5", "", [(1280, 820), (390, 844)]); os.makedirs(OUT, exist_ok=True)
B = "http://127.0.0.1:3035"
SO_FOTOS = "--so-fotos" in sys.argv
CHROME = "--chrome" in sys.argv  # rodada 8: Chrome SEM JANELA aberto pelo teste (pula só o bloco da janela separada, que só existe no Electron)
falhas = []
# Porta de depuração da janela do app. NUNCA 9333 às cegas: em 12/11/2026 essa porta era de um Chrome de bake-off, e o teste dirigiu a página errada.
# Por isso a porta é própria (KOEMA_CDP, padrão 9343) e o teste só segue se quem responde nela for o Electron do Koema Canvas.
CDP = f"http://127.0.0.1:{os.environ.get('KOEMA_CDP', '9343')}"
def janela_do_app():
    ua = json.loads(urllib.request.urlopen(f"{CDP}/json/version", timeout=5).read()).get("User-Agent", "")
    if "Electron" not in ua: sys.exit(f"a porta de depuração {CDP} não é a do Electron do Koema Canvas ({ua[:60]}): não vou dirigir a janela de outro programa")
    return CDP
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else ""); ok or falhas.append(nome)
def daemon(rota):
    r = urllib.request.Request(f"http://127.0.0.1:3034/{rota}", method="POST", data=b"{}", headers={"content-type": "application/json"})
    return json.loads(urllib.request.urlopen(r, timeout=5).read())

with sync_playwright() as p:
    if CHROME: nav = p.chromium.launch(channel="chrome", headless=True); pg = nav.new_page(); pg.goto(B); pg.wait_for_selector("textarea", timeout=20000)
    else: pg = next(x for x in p.chromium.connect_over_cdp(janela_do_app()).contexts[0].pages if "janela=config" not in x.url)
    pg.set_viewport_size({"width": 1280, "height": 820})
    hash_ = lambda: pg.evaluate("location.hash")
    # janela nova do Electron não aparece na ligação já aberta: cada consulta abre outra ligação com a porta de depuração
    def janela_config():
        if CHROME: return []
        l = [x for x in p.chromium.connect_over_cdp(janela_do_app()).contexts[0].pages if "janela=config" in x.url]
        return l
    for sobra in janela_config(): sobra.get_by_role("button", name="Fechar as configurações").click(); time.sleep(1)
    def vai(h, espera=900): pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(espera)
    def tema(escuro): pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", escuro)
    def foto(nome, so_largo=False, pagina=None):
        alvo = pagina or pg
        for larg, alt in ([(1280, 820)] if so_largo and not PREF else LARGS):
            if not pagina: alvo.set_viewport_size({"width": larg, "height": alt})
            for esc in (True, False):
                alvo.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); alvo.wait_for_timeout(350)
                alvo.screenshot(path=f"{OUT}/{PREF}{nome}_{larg if not pagina else 'janela'}_{'escuro' if esc else 'claro'}.png")
                if larg == 390:
                    sw = alvo.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
                    confere(f"390 px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw) if esc else None
        if not pagina: pg.set_viewport_size({"width": 1280, "height": 820})
        alvo.evaluate("e => document.documentElement.classList.toggle('dark', e)", True)

    # estado limpo: preferências padrão, nenhuma conversa no navegador
    pg.evaluate("() => { localStorage.clear(); location.hash = '#/conversa'; }"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=15000)

    # ── 1. Lateral: cada item clicável leva a um lugar próprio (sem enfeite) e nenhum destino aparece duas vezes
    itens = pg.locator("aside button:visible, aside a:visible, aside summary:visible")
    destinos, mortos = {}, []
    for i in range(itens.count()):
        it = pg.locator("aside button:visible, aside a:visible, aside summary:visible").nth(i)
        rot = (it.get_attribute("aria-label") or it.inner_text().strip().split("\n")[0])[:40]
        base = "#/agentes" if rot == "Atividade" else "#/atividade"
        vai(base, 250)
        antes = pg.locator("main").inner_text()[:400]
        it.click(); pg.wait_for_timeout(450)
        h = hash_()
        mudou = h != base or pg.locator("[role=dialog], [role=alertdialog], .k-palette-backdrop").count() > 0 or pg.locator("aside").count() == 0 or pg.locator("main").inner_text()[:400] != antes 
        if pg.locator(".k-palette-backdrop").count(): pg.keyboard.press("Escape"); h = "(comando rápido)"
        elif h.startswith("#/config"): pass
        elif pg.locator("aside").count() == 0: h = "(recolhe a lateral)"; pg.keyboard.press("Control+b"); pg.wait_for_timeout(200)
        elif it.evaluate("e => e.tagName") == "SUMMARY": h = "(abre a lista de antigas)"; mudou = it.evaluate("e => e.parentElement.open"); it.click()
        if not mudou: mortos.append(rot)
        destinos.setdefault(h, []).append(rot)
        if h.startswith("#/config"): vai("#/atividade", 300)
        if h == base: h = f"(sem mudança: {rot})"
    confere("lateral: todo item clicável faz algo (rota, conteúdo ou painel muda)", not mortos, mortos or f"{itens.count()} itens")
    rep = {h: r for h, r in destinos.items() if len(r) > 1 and h != "#/conversa"}  # #/conversa: "Nova conversa" e cada conversa recente são ações diferentes na mesma tela
    confere("lateral: nenhum destino repetido", not rep, rep or f"{len(destinos)} destinos distintos")
    confere("lateral: a engrenagem é a única entrada visível das Configurações", sum(1 for h in destinos if h.startswith("#/config")) == 1)
    vai("#/hoje"); topo = pg.locator("header button:visible").count()
    confere("faixa do topo, com a lateral à vista: só voltar, avançar e os 3 botões de janela (no Chrome sem janela não há botões de janela: 2)", topo == (2 if CHROME else 5), topo)
    confere("barra de baixo não repete o modelo nem a contagem da lateral", pg.locator("footer").get_by_text("esperando você").is_hidden() and pg.locator("footer b[title]").is_hidden())

    # ── 2. Frentes: cada uma abre a própria visão, fica marcada, voltar funciona; "Conversar sobre esta frente" leva o contexto
    fr = pg.locator("aside button:has(svg.lucide-folder)"); n = fr.count(); abertas = []
    for i in range(n):
        fr.nth(i).click(); pg.wait_for_timeout(400)
        abertas.append((hash_().startswith("#/frente/"), fr.nth(i).get_attribute("aria-current") == "page", pg.locator("main h2").inner_text()[:30] == fr.nth(i).inner_text()[:30]))
    confere("frentes: cada item abre a visão da frente, com o item marcado e o assunto no título", n > 0 and all(all(x) for x in abertas), f"{n} frentes")
    h_ult = hash_(); pg.go_back(); pg.wait_for_timeout(400)
    confere("frentes: voltar leva à frente anterior", hash_().startswith("#/frente/") and hash_() != h_ult or n < 2)
    foto("04_frente")
    pg.locator("aside button", has_text=re.compile("Ver as \\d+ frentes")).click(); pg.wait_for_timeout(900)
    confere("'Ver as N frentes' abre a lista de frentes na Hoje e rola até ela", hash_() == "#/hoje/frentes" and pg.locator("#frentes").get_attribute("aria-expanded") == "true" and pg.locator("main").evaluate("e => e.scrollTop") > 0)
    foto("05_hoje_frentes")
    pg.locator("main a[href^='#/frente/']").first.click(); pg.wait_for_timeout(400)
    pg.get_by_role("button", name="Conversar sobre esta frente").click(); pg.wait_for_timeout(600)
    confere("'Conversar sobre esta frente' abre conversa nova com o contexto no campo", hash_() == "#/conversa" and pg.locator("textarea").input_value().startswith("Sobre a frente"))
    pg.fill("textarea", "")

    # ── 3. Configurações: área própria (sem a lateral da conversa), Voltar e Esc, janela separada, preferências entre janelas
    vai("#/agentes"); pg.get_by_role("button", name="Configurações").click(); pg.wait_for_timeout(700)
    confere("configurações: a lateral da conversa some; ficam só seções e conteúdo", pg.locator("aside").count() == 0 and pg.get_by_text("Recentes").count() == 0 and pg.get_by_text("Frentes").count() == 0 and pg.locator("nav[aria-label='Seções das configurações']").count() == 1 and pg.locator("footer").count() == 0)
    foto("12_config_aparencia")
    pg.get_by_role("button", name="Voltar ao app").click(); pg.wait_for_timeout(400)
    confere("configurações: 'Voltar ao app' devolve para onde a pessoa estava", hash_() == "#/agentes", hash_())
    vai("#/config/atalhos"); pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    confere("configurações: Esc volta ao app", hash_() == "#/agentes", hash_())
    for sec, nome in [("sistema", "13_config_sistema"), ("whatsapp", "14_config_whatsapp"), ("skills", "15_config_habilidades"), ("mcp", "16_config_conexoes"), ("repos", "17_config_repositorios"), ("sobre", "18_config_sobre")]:
        vai(f"#/config/{sec}", 1800)
        if sec == "sistema":
            confere("sistema: serviços em uma frase", pg.get_by_text(re.compile("\\d+ de \\d+ no ar|com falha")).count() == 1)
            pg.get_by_text("Abrir os registros").click(); pg.get_by_role("button", name="Ver registro").click(); pg.wait_for_timeout(1500)
            confere("sistema: registro de um serviço lido (com token), sem erro", pg.get_by_text("Não deu para ler o registro").count() == 0 and (pg.locator("pre.k-term").count() == 1 or pg.get_by_text(re.compile("Nenhuma linha|não escreveu nada")).count() == 1))
            opcoes = pg.locator("select[aria-label=Serviço] option").all_inner_texts()
            confere("sistema: WhatsApp, Telegram e gateway fora da lista de registros", not any(re.search("whatsapp|telegram|gateway", o) for o in opcoes), f"{len(opcoes)} serviços na lista")
        if sec == "whatsapp":
            ch = pg.get_by_role("switch", name="Avisar no meu WhatsApp quando alguém pedir resposta")
            confere("aviso no WhatsApp: nasce desligado", ch.get_attribute("aria-checked") == "false")
        if sec == "skills":
            pg.get_by_label("Buscar no catálogo de habilidades").fill("xlsx"); pg.wait_for_timeout(1200)
            confere("habilidades: busca no catálogo devolve itens", pg.locator("main li button").count() > 0, pg.locator("main p[role=status]").inner_text()[:60])
        foto(nome)
    # janela separada
    vai("#/agentes"); vai("#/config/aparencia")
    if CHROME: print("pulado (só existe no Electron): janela separada das Configurações, 6 checagens"); jan = []
    else: pg.get_by_role("button", name="Abrir as configurações em janela separada").click(); time.sleep(2.5); jan = janela_config()
    if not CHROME: confere("janela separada: abre uma segunda janela só com as Configurações; a principal volta para onde estava", len(jan) == 1 and hash_() == "#/agentes" and jan[0].locator("aside").count() == 0 and jan[0].get_by_role("button", name="Voltar ao app").count() == 0, [len(jan), hash_()])
    if jan:
        cj = jan[0]; tam = cj.evaluate("[innerWidth, innerHeight]")
        vai("#/agentes"); vai("#/config/sobre"); time.sleep(1.5)  # pedir Configurações de novo na principal (endereço, engrenagem ou Ctrl ,)
        confere("janela separada: pedir de novo não abre outra, traz a existente na seção pedida", len(janela_config()) == 1 and cj.evaluate("location.hash") == "#/config/sobre" and hash_() == "#/agentes", f"tamanho {tam}")
        vai("#/agentes"); pg.get_by_role("button", name="Configurações").click(); time.sleep(1.5)
        confere("com a janela das configurações aberta, a engrenagem traz essa janela em vez de abrir outra dentro da principal", hash_() == "#/agentes" and len(janela_config()) == 1, hash_())
        cj.evaluate("() => { location.hash = '#/config/aparencia' }"); cj.wait_for_timeout(400)
        cj.get_by_role("radio", name="Claro").click(); pg.wait_for_timeout(700)
        confere("preferência mudada na janela das configurações vale na principal na hora", pg.evaluate("document.documentElement.classList.contains('dark')") is False)
        foto("19_config_janela_separada_claro_aplicado", pagina=cj)
        cj.get_by_role("radio", name="Escuro").click(); pg.wait_for_timeout(700)
        confere("e de volta ao escuro", pg.evaluate("document.documentElement.classList.contains('dark')") is True)
        cj.get_by_role("button", name="Fechar as configurações").click(); time.sleep(1.2)
        confere("janela separada: fechar fecha de verdade e a principal segue aberta", len(janela_config()) == 0 and pg.evaluate("1") == 1)

    if not SO_FOTOS:
        # ── 4. Conversa: sessões em disco (com migração do que havia no navegador), anexo, refazer, Esc, escolha de modelo
        # (rodada 6) a conversa passou a rodar no harness: a sessão nova é um registro em dados/harness/sessoes; o que estava no navegador
        # ou no disco da rodada 5 continua na lista e abre só para ler.
        sess = f"{E}/dados/harness/sessoes"; n0 = len(os.listdir(sess)) if os.path.isdir(sess) else 0
        pg.evaluate("() => localStorage.setItem('koema_conversas', JSON.stringify([{ id: 'cmigrada1', titulo: 'Conversa que estava no navegador', em: Date.now() - 86400000, chat: [{ role: 'user', content: 'Conversa que estava no navegador' }, { role: 'assistant', passos: [{ tipo: 'texto', texto: 'Resposta antiga.' }], vivo: false }] }]))")
        vai("#/conversa"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=15000); pg.wait_for_timeout(1200)
        confere("a conversa que estava no navegador passa para o disco na primeira abertura e sai do navegador (rodada 7: a migração voltou)", "cmigrada1" not in (pg.evaluate("localStorage.getItem('koema_conversas')") or "") and len(os.listdir(sess)) == n0 + 1)
        confere("lateral lista a conversa guardada antes do harness", pg.locator("aside").get_by_text("Conversa que estava no navegador").count() == 1)
        antigas = pg.locator("aside details summary")
        confere("histórico antigo: grupo 'Antigas' na lateral, recolhido", antigas.count() == 1 and pg.locator("aside details[open]").count() == 0, antigas.inner_text().replace("\n", " ") if antigas.count() else "")
        foto("01_conversa_vazia")
        if antigas.count():
            antigas.click(); pg.locator("aside details button").first.click(); pg.wait_for_timeout(900)
            confere("histórico antigo: abre uma conversa do app antigo (só leitura)", pg.locator("main article, main div.justify-end").count() >= 1)
            antigas.click()
        pg.locator("aside").get_by_text("Conversa que estava no navegador").click(); pg.wait_for_timeout(800)
        confere("abrir conversa guardada antes do harness mostra as mensagens e deixa continuar (rodada 7: não é mais só para ler)", pg.get_by_text("Resposta antiga.").count() == 1 and pg.get_by_text("fica só para ler").count() == 0 and pg.locator("textarea:not([disabled])").count() == 1)
        pg.get_by_role("button", name="Nova conversa").first.click(); pg.wait_for_timeout(300)
        # anexo
        tmp = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, prefix="anexo_de_ensaio_"); tmp.write("Linha um do anexo de ensaio.\nLinha dois."); tmp.close()
        pg.locator("input[type=file]").set_input_files(tmp.name); pg.wait_for_timeout(1200)
        confere("anexo: o arquivo sobe pela ponte e o chip diz 'lido'", pg.locator("ul[aria-label='Anexos desta mensagem'] li").count() == 1 and pg.locator("ul[aria-label='Anexos desta mensagem']").get_by_text("lido").count() == 1 and len(os.listdir(f"{E}/dados/anexos")) >= 1)
        pg.fill("textarea", "Algum agente está travado?"); foto("02a_conversa_com_anexo", so_largo=True)
        pg.locator("textarea").press("Enter"); pg.wait_for_selector("article p.k-meta", timeout=30000); pg.wait_for_timeout(600)
        bolha = pg.locator("div.justify-end > p").first.inner_text()
        gravada = open(max((f"{sess}/{f}" for f in os.listdir(sess)), key=os.path.getmtime)).read()
        confere("anexo: o texto lido vai na mensagem (gravada em disco) e a bolha mostra só a pergunta e o nome do arquivo", "Linha um do anexo" in gravada and "Linha um do anexo" not in bolha and "anexo_de_ensaio_" in bolha and "Linha um" not in pg.locator("header h1").inner_text())
        endereco = hash_(); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=15000); pg.wait_for_timeout(1200)
        confere("a conversa tem endereço: recarregar a janela volta nela", endereco.startswith("#/conversa/s_") and hash_() == endereco and pg.locator("main article").count() == 1, endereco[:14])
        confere("sessão nova registrada em disco pelo harness (mais a que veio do navegador)", len(os.listdir(sess)) == n0 + 2, f"{len(os.listdir(sess))} arquivos")
        confere("copiar e refazer sob a última resposta", pg.get_by_role("button", name="Copiar").count() == 1 and pg.get_by_role("button", name="Refazer").count() == 1, [pg.get_by_role("button", name="Copiar").count(), pg.get_by_role("button", name="Refazer").count()])
        foto("02_conversa_resposta")
        pg.get_by_role("button", name="Refazer").click(); pg.wait_for_selector("button[aria-label=Enviar]", timeout=30000); pg.wait_for_timeout(500)
        confere("refazer: a resposta nova fica NO LUGAR da anterior, com '2 de 2' (rodada 7; o registro guarda as duas)", pg.locator("div.justify-end > p").count() == 1 and pg.locator("main article").count() == 1 and pg.get_by_text("2 de 2").count() == 1)
        # modelo
        pg.get_by_role("button", name=re.compile("simulado-teste")).click(); pg.wait_for_timeout(900)
        dlg = pg.get_by_role("dialog", name="Escolher o modelo")
        confere("modelo: a lista abre no compositor com 'Automático' de verdade (rodada 7; sem 'em breve') e os instalados", dlg.get_by_role("radio").count() == 4 and dlg.get_by_role("radio", name=re.compile("^Automático")).is_enabled() and dlg.get_by_text("em breve").count() == 0, dlg.get_by_role("radio").count())
        foto("03_modelo_no_compositor", so_largo=True)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300); fechou = dlg.count() == 0
        pg.get_by_role("button", name=re.compile("simulado-teste")).click(); pg.wait_for_timeout(700)
        confere("Esc fecha a lista de modelos aberta com o mouse", fechou and dlg.count() == 1)
        dlg.get_by_role("radio", name=re.compile("Simulado rápido")).click(); pg.wait_for_timeout(700)  # rodada 7: escolher o modelo na lista já pede a carga
        conf = pg.get_by_role("alertdialog")
        confere("modelo: o servidor devolve o resumo exato e a tela pede confirmação", conf.get_by_text("Carregar o modelo simulado-rapido no motor local.").count() == 1, conf.inner_text()[:90].replace("\n", " ") if conf.count() else "sem diálogo")
        foto("03b_modelo_confirmacao", so_largo=True)
        conf.get_by_role("button", name="Usar este modelo").click(); pg.wait_for_timeout(1500)
        confere("modelo: estado 'carregando' com o tempo", pg.get_by_text(re.compile("carregando simulado-rapido… \\d+ s")).count() >= 1)
        foto("03c_modelo_carregando", so_largo=True)
        pg.wait_for_selector("button:has-text('simulado-rapido'):not(:has-text('carregando'))", timeout=30000)
        pg.fill("textarea", "E agora?"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
        pg.wait_for_selector("button[aria-label=Enviar]", timeout=30000); pg.wait_for_timeout(500)
        confere("modelo: a conversa segue no modelo novo (rodada 6: o nome fica no compositor; o registro do harness não guarda o modelo por resposta)", pg.locator("main article").count() == 2 and pg.get_by_role("button", name=re.compile("simulado-rapido")).count() == 1, pg.locator("main article").count())  # 2: a refeita ocupa um lugar só
        # Esc para parar (motor simulado responde rápido: mede só que o Esc, com resposta em curso, interrompe)
        # (rodada 6) "Esc para a resposta em curso" passou para teste/rodada6.py, com o motor simulado lento: no harness o turno roda no
        # servidor e, com o simulado instantâneo daqui, ele termina antes de o pedido de parar chegar (não há mais conexão para cortar na tela).

        # ── 5. Caixa de entrada do WhatsApp (contatos de mentira; envio para o daemon simulado)
        env0 = daemon("status")["enviados"]
        vai("#/canais", 300); pg.wait_for_selector("section[aria-label='Caixa de entrada do WhatsApp'] article", timeout=40000)
        cx = pg.locator("section[aria-label='Caixa de entrada do WhatsApp']")
        confere("caixa de entrada: lista quem espera resposta (4 de 5: a última da 5ª conversa é do dono)", cx.locator("article").count() == 4)
        foto("09_whatsapp_caixa_de_entrada")
        cx.locator("article", has_text="Diego Modelo").get_by_role("button", name="Depois").click(); pg.wait_for_timeout(1500)
        confere("'Depois' tira da lista principal", cx.locator("article").count() == 3)
        cx.get_by_role("button", name=re.compile("^Depois")).first.click(); pg.wait_for_timeout(300)
        confere("…e guarda na aba Depois, com 'Voltar para a lista'", cx.locator("article").count() == 1 and cx.get_by_role("button", name="Voltar para a lista").count() == 1)
        cx.get_by_role("button", name=re.compile("^Sem resposta")).click()
        ana = cx.locator("article", has_text="Ana Exemplo"); ana.get_by_role("button", name="Responder").click(); pg.wait_for_timeout(800)
        ana.locator("textarea").fill("Mando ainda hoje."); ana.locator("textarea").press("Enter"); pg.wait_for_timeout(300)
        confere("responder: Enter não envia nada", daemon("status")["enviados"] == env0 and ana.get_by_role("button", name=re.compile("Enviar para")).count() == 0)
        ana.get_by_role("button", name="Ver como vai sair").click(); pg.wait_for_timeout(800)
        confere("responder: a prévia é o texto final devolvido pelo servidor, com 'Koema aqui:'", ana.get_by_text(re.compile("^Koema aqui: Mando ainda hoje\\.")).count() == 1 and ana.get_by_role("button", name="Enviar para Ana Exemplo").count() == 1)
        foto("10_whatsapp_responder_previa")
        ana.get_by_role("button", name="Enviar para Ana Exemplo").click(); pg.wait_for_timeout(500)
        conf = pg.get_by_role("alertdialog")
        confere("enviar: pede confirmação com o texto e o destinatário; nada saiu ainda", conf.count() == 1 and daemon("status")["enviados"] == env0 and pg.evaluate("document.activeElement.textContent") == "Cancelar")
        foto("11_whatsapp_confirmacao_de_envio", so_largo=True)
        conf.get_by_role("button", name="Enviar para Ana Exemplo").click(); pg.wait_for_timeout(2000)
        confere("enviar: sai uma vez, para o daemon simulado, e a tela diz a hora", daemon("status")["enviados"] == env0 + 1 and pg.get_by_text(re.compile("Enviada para Ana Exemplo às")).count() == 1)
        linhas = [json.loads(l) for l in open(f"{E}/inbox/envios.jsonl")]
        cx.get_by_role("button", name="Atualizar").click(); pg.wait_for_timeout(2000)
        confere("depois de respondida, a conversa sai da lista (não volta com 'Responder')", cx.locator("article", has_text="Ana Exemplo").count() == 0 and cx.locator("article").count() == 2)
        confere("enviar: registro da tentativa gravado (pasta do ensaio)", len(linhas) >= 1 and linhas[-1]["ok"] is True and linhas[-1]["tipo"] == "resposta")
        # aviso: liga e desliga no estado de mentira (pasta do ensaio); o estado real nunca é tocado
        vai("#/config/whatsapp", 1500); ch = pg.get_by_role("switch", name="Avisar no meu WhatsApp quando alguém pedir resposta")
        ch.click(); pg.get_by_role("alertdialog").get_by_role("button", name="Ligar o aviso").click(); pg.wait_for_timeout(1200)
        ligou = ch.get_attribute("aria-checked") == "true" and json.load(open(f"{E}/inbox/estado.json"))["avisos"]["ligado"] is True
        ch.click(); pg.wait_for_timeout(1200)
        confere("aviso: o interruptor liga (com confirmação) e desliga, gravando no estado do inbox do ensaio", ligou and ch.get_attribute("aria-checked") == "false" and json.load(open(f"{E}/inbox/estado.json"))["avisos"]["ligado"] is False)
        vai("#/agentes")

    # ── 6. Arquivos, Memória, Motor (dado real, só leitura)
    vai("#/arquivos", 1500)
    pg.locator("main button", has_text="koema_canvas_v2").first.click(); pg.wait_for_timeout(900)
    pg.locator("main button", has_text="package.json").first.click(); pg.wait_for_timeout(900)
    confere("arquivos: navega e abre um arquivo de texto", pg.locator("article pre").inner_text().count('"name"') >= 1)
    foto("06_arquivos")
    pg.get_by_label("Buscar arquivos").fill("empacotar"); pg.keyboard.press("Enter"); pg.wait_for_timeout(2500)
    confere("arquivos: a busca devolve resultados", pg.get_by_text(re.compile("\\d+ resultados? para")).count() == 1)
    # rodada 10: a tela ganhou escrita (F34) e a frase deixou de começar por "Só leitura"; a lista de raízes segue sendo só work, e sem pasta liberada a escrita fica desligada
    confere("arquivos: só a raiz work é oferecida", pg.locator("p[data-escrita=nao]", has_text="Leitura dentro de: work.").count() == 1)
    vai("#/memoria", 2500)
    confere("memória: recentes à vista e saúde do hub no rodapé", pg.get_by_text(re.compile("Memórias recentes")).count() == 1 and pg.get_by_text(re.compile("Cópia de segurança|Sem registro de cópia")).count() == 1)
    foto("07_memoria")
    pg.get_by_label("Busca ampla").check(); pg.fill("#campo-mem", "margem"); pg.wait_for_timeout(2500)
    confere("memória: busca ampla (recall) devolve resultado legível", pg.locator("button.resultado").count() > 0, pg.locator("button.resultado").count())
    pg.locator("button.resultado").first.click(); pg.wait_for_timeout(1200)
    confere("memória: nota do resultado abre", pg.locator("article .k-md").count() == 1)
    pg.get_by_role("button", name="Fechar nota").click(); pg.fill("#campo-mem", ""); pg.get_by_label("Busca ampla").uncheck()
    pg.get_by_label("com habilidades").check(); pg.wait_for_timeout(2500)
    confere("memória: grafo com notas de habilidade", pg.get_by_text(re.compile("de [\\d.]+ notas")).count() == 1, pg.locator("section header p.k-meta").inner_text()[:50])
    foto("07b_memoria_grafo_com_habilidades", so_largo=True)
    vai("#/motor", 1200)
    for t in ["Consumo", "Processador e memória", "Modelos instalados"]: pg.locator("main").get_by_role("button", name=re.compile("^" + t)).click()
    pg.wait_for_timeout(11500)
    confere("motor: consumo em tokens, sem valor em dinheiro", pg.get_by_text("Valor em dinheiro não é calculado").count() == 1 and pg.get_by_text("$").count() == 0)
    confere("motor: série de processador e memória com gráfico", pg.locator("main svg[role=img]").count() == 1)
    confere("motor: lista de modelos com 'Usar este' e sem 'pelo terminal'", pg.locator("main").get_by_role("button", name="Usar este").count() >= 1 and pg.get_by_text("pelo terminal").count() == 0)
    foto("08_motor")
    vai("#/conversa")
print("FALHAS:", falhas or "nenhuma"); sys.exit(1 if falhas else 0)
