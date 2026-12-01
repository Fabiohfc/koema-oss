# Rodada 8 · fecha os 7 achados materiais do auditor da rodada 7 (e os menores que entraram), cada um com checagem na tela.
# Tudo com MOTOR SIMULADO (sem GPU, sem modelo local), em pasta TEMPORÁRIA (a mesma ponte de ensaio da rodada 7): nenhuma pendência,
# proposta de memória, regra, fluxo ou política real é criada. Navegador: um Chrome SEM JANELA aberto por este teste.
# Fotos em prints/rodada8/r8_*: 1280, 768 e 390 px, claro e escuro. Uso: python3 teste/rodada8.py
import json, os, re, subprocess, sys, tempfile, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada8"; os.makedirs(OUT, exist_ok=True)
B = "http://127.0.0.1:3045"
falhas = []
REAIS = [os.path.expanduser(x) for x in ("~/.koema/modelos", "~/.koema/harness", "~/Koema-area")]  # ~/.koema/fluxos fica fora: outra ponte (prévia, 3061) escreve nela
antes_reais = [os.path.exists(x) for x in REAIS]
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
E = tempfile.mkdtemp(prefix="koema_ensaio_r8_")
subprocess.run(["bash", "teste/ensaio_rodada7.sh"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL, check=True)
def api(rota):
    with urllib.request.urlopen(f"{B}/api/k/{rota}", timeout=20) as x: return json.loads(x.read() or b"{}")

try:
  with sync_playwright() as p:
    nav = p.chromium.launch(channel="chrome", headless=True); pg = nav.new_page(viewport={"width": 1280, "height": 820})
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
    def vai(h, espera=900): pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(espera)
    def foto(nome):
        for larg, alt in [(1280, 820), (768, 900), (390, 844)]:
            pg.set_viewport_size({"width": larg, "height": alt})
            for esc in (True, False):
                pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                pg.screenshot(path=f"{OUT}/r8_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
            sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
        pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", True); pg.wait_for_timeout(200)
    def nova(): pg.get_by_role("button", name="Nova conversa").first.click(); pg.wait_for_timeout(350)
    def diz(t): pg.fill("textarea", t); pg.locator("textarea").press("Enter")
    def parada(t=30000): pg.wait_for_selector("button[aria-label=Enviar]", timeout=t); pg.wait_for_timeout(500)
    cartao = pg.locator("section[aria-label='Pedido de aprovação']")
    def pedido(t=20000): cartao.wait_for(state="visible", timeout=t); pg.wait_for_timeout(250)
    def responde(nome): cartao.get_by_role("button", name=nome, exact=True).click(); pg.wait_for_timeout(700)
    def modo(nome):
        pg.get_by_role("button", name=re.compile("^(Só leitura|Escreve com aprovação)")).click(); pg.wait_for_timeout(250)
        pg.get_by_role("radio", name=re.compile("^" + nome)).click(); pg.wait_for_timeout(500)
    principal, dialogo, lateral = pg.locator("main"), pg.get_by_role("alertdialog"), pg.locator("aside")
    inteiro = lambda loc: loc.evaluate("e => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis'")  # texto sem corte
    sessao = lambda: pg.evaluate("location.hash").split("/")[-1]
    existe = lambda rel: os.path.exists(f"{E}/Koema-area/{rel}")
    linha_sessao = principal.locator("[role=status]", has_text="Sem cartão nesta conversa")

    pg.goto(f"{B}/#/conversa"); pg.evaluate("() => { localStorage.clear(); location.hash = '#/conversa'; }"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=20000)

    # ── 1 · "Nesta sessão": aparece na conversa (o quê, desde quando), tem "cancelar", e a tela Regras diz a verdade
    modo("Escreve com aprovação"); diz("Anota isso num arquivo"); pedido()
    confere("5 árvore: a linha da chamada mostra rótulo de pessoa e o arquivo, sem nome de ferramenta nem de campo", principal.locator("details summary", has_text="Gravar arquivo").first.is_visible() and not any(x in principal.locator("details summary", has_text="Gravar arquivo").first.inner_text() for x in ("gravar_arquivo", "caminho:", "conteudo:")), principal.locator("details summary", has_text="Gravar arquivo").first.inner_text()[:80])
    foto("05_arvore_rotulo_legivel_e_cartao")
    confere("1 antes de responder não há 'Nesta sessão' em vigor", linha_sessao.count() == 0)
    responde("Nesta sessão"); parada(); s1 = sessao()
    confere("1 conversa: 'Sem cartão nesta conversa: gravar arquivo · desde HH:MM' com 'cancelar'", linha_sessao.count() == 1 and bool(re.search(r"gravar arquivo · desde \d\d:\d\d", linha_sessao.inner_text())) and linha_sessao.get_by_role("button", name="cancelar").count() == 1, linha_sessao.inner_text() if linha_sessao.count() else "")
    foto("01_nesta_sessao_em_vigor_na_conversa")
    vai("#/config/regras", 1300)
    confere("1 Regras: não afirma mais 'toda escrita pede cartão' com 'Nesta sessão' em vigor; lista a conversa, desde quando, e tem Cancelar",
            pg.get_by_text("menos na conversa abaixo, em que você respondeu “Nesta sessão”").count() == 1 and pg.get_by_text("Toda escrita da Koema pede o cartão de aprovação.").count() == 0
            and pg.locator("section[aria-label='Nesta sessão em vigor']").get_by_text(re.compile("Pode gravar arquivo sem pedir, só na conversa “Anota isso num arquivo”")).count() == 1
            and pg.locator("section[aria-label='Nesta sessão em vigor']").get_by_role("button", name="Cancelar").count() == 1)
    foto("01b_regras_com_nesta_sessao")
    vai(f"#/conversa/{s1}"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=20000); pg.wait_for_timeout(900)
    confere("1 a linha continua depois de recarregar", linha_sessao.count() == 1)
    diz("Anota isso num arquivo"); parada()
    confere("1 com a permissão em vigor a segunda escrita passa sem cartão, e a resposta diz por quê", cartao.count() == 0 and principal.get_by_text("Passou sem cartão: você respondeu “Nesta sessão”").count() == 1)
    linha_sessao.get_by_role("button", name="cancelar").click(); pg.wait_for_timeout(900)
    confere("1 cancelar: a linha some, o servidor não lista mais a conversa, e avisa", linha_sessao.count() == 0 and api("h/regras")["nesta_sessao"] == [] and pg.get_by_text("volta a pedir o cartão").count() >= 1)
    diz("Anota isso num arquivo"); pedido()
    confere("1 depois de cancelar, a escrita volta a pedir o cartão", cartao.count() == 1)
    # ── 3 · prazo inteiro em "Precisa de você" (o cartão acima está aberto, com prazo de 25 s no ensaio)
    vai("#/hoje", 1500)  # o pedido aberto avisa a tela na hora (não espera a releitura de 6 s)
    prazo = principal.locator("section[aria-label='Com prazo']")
    txt = prazo.get_by_text(re.compile(r"^Sem resposta, fecha negado às \d\d:\d\d$"))
    confere("3 'Precisa de você': o pedido com prazo vem primeiro, num bloco próprio, com o prazo inteiro", prazo.count() == 1 and txt.count() == 1 and inteiro(txt) and principal.evaluate("m => m.querySelector(\"section[aria-label='Com prazo']\").getBoundingClientRect().top < (m.querySelector('article.k-hero, .k-card:not([aria-label])')?.getBoundingClientRect().top ?? 1e9)"))
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(400)
    confere("3 em 390 px o prazo continua inteiro", txt.count() == 1 and inteiro(txt) and txt.is_visible())
    pg.set_viewport_size({"width": 1280, "height": 820})
    foto("03_precisa_de_voce_prazo_inteiro")
    vai(f"#/conversa/{s1}"); pedido(); responde("Negar"); parada()

    # ── 4 · texto da regra "Sempre" com os nomes da tela; 3 · "começa a valer" inteiro; "Conferi" só quando vale
    nova(); modo("Escreve com aprovação"); diz("Grave a ata com regra"); pedido(); cartao.get_by_role("button", name="Sempre…").click(); pg.wait_for_timeout(1000)
    regra = cartao.locator("pre", has_text='Criar regra "Sempre"').inner_text()
    confere("4 texto da regra: 'gravar arquivo', 'Precisa de você', 'conversa'; sem 'gravar_arquivo', 'precisa de mim', 'sessão'", all(x in regra for x in ('para gravar arquivo', 'aparece em "Precisa de você"', 'conversa que leu conteúdo de fora')) and not any(x in regra for x in ("gravar_arquivo", "precisa de mim", "sessão")), regra[:120])
    confere("4 a tela não remenda mais o nome", cartao.get_by_text("precisa de mim").count() == 0)
    foto("04_sempre_texto_com_nomes_da_tela")
    cartao.get_by_role("button", name="Criar a regra e aprovar").click(); parada(); s2 = sessao()
    vai("#/hoje", 1300)
    comeca = principal.get_by_text(re.compile(r"^Começa a valer às \d\d:\d\d$"))
    conferi = principal.get_by_role("button", name="Conferi", exact=True)
    confere("3 regra criada: 'Começa a valer às HH:MM' inteiro; 'Conferi' inativo enquanto a regra não vale (antes recusava no clique)", comeca.count() == 1 and inteiro(comeca) and conferi.count() == 1 and conferi.is_disabled())
    foto("03b_regra_criada_comeca_a_valer")
    pg.wait_for_timeout(9000); vai("#/agentes", 300); vai("#/hoje", 1500)
    confere("3 passada a janela, 'Conferi' fica ativo e tira o aviso", conferi.is_enabled())
    conferi.click(); pg.wait_for_timeout(900)
    confere("3 conferida: o aviso sai da lista", principal.get_by_text(re.compile("^Regra criada: confira")).count() == 0)
    # menor 10 · revogar deixa rastro na conversa de origem
    vai("#/config/regras", 1200); pg.get_by_role("button", name="Revogar", exact=True).click(); pg.wait_for_timeout(400); dialogo.get_by_role("button", name="Revogar").click(); pg.wait_for_timeout(900)
    confere("1 Regras sem regra e sem 'Nesta sessão': aí sim 'toda escrita pede o cartão'", pg.get_by_text("Sem regra e sem “Nesta sessão” em vigor, toda escrita da Koema pede o cartão de aprovação.").count() == 1)
    vai(f"#/conversa/{s2}", 1500)
    confere("menor: a conversa de origem diz que a regra foi revogada (antes a nota sumia)", principal.get_by_text(re.compile("Regra “Sempre” criada neste turno: revogada por você")).count() == 1)

    # ── 5 · árvore com falha: rótulos de pessoa; o nome técnico fica na dobra
    nova(); diz("O que está comigo no quadro?"); parada()
    linhas = [x.strip() for x in principal.locator("article details details > summary").all_inner_texts()]
    confere("5 árvore (abre sozinha na falha): 'Ver o quadro' e 'apagar tudo'; nenhum nome com sublinhado à vista", any(l.startswith("Ver o quadro") for l in linhas) and any(l.startswith("apagar tudo") for l in linhas) and not any("_" in l for l in linhas), linhas)
    no = principal.locator("article details details", has_text="apagar tudo").first; no.locator("summary").first.click(); pg.wait_for_timeout(300)
    confere("5 o nome técnico continua a um clique, na dobra do nó", no.get_by_text("nome técnico da ferramenta:").is_visible() and "apagar_tudo" in no.inner_text())
    foto("05b_arvore_falha_rotulos")

    # ── 6 · "Compactar agora" dá retorno e o medidor guarda a última medida
    nova(); diz("Encha o contexto"); parada()
    medidor = pg.locator("button[aria-label^='Contexto da conversa']")
    confere("6 preparo: medidor em 90%", medidor.inner_text().strip() == "90%", medidor.inner_text())
    medidor.click(); pg.wait_for_timeout(300); pg.get_by_role("button", name="Compactar agora").click(); pg.wait_for_timeout(1200)
    confere("6 retorno do que aconteceu: aviso 'Compactado … Nada foi apagado' e linha na conversa", pg.get_by_text(re.compile("^Compactado: o começo da conversa virou resumo. Nada foi apagado")).count() >= 1 and principal.get_by_text(re.compile(r"^Você pediu para compactar às \d\d:\d\d")).count() == 1)
    confere("6 o medidor não vira 'não medido': mantém a última medida com 'há X'", bool(re.fullmatch(r"90% · (agora|há \d+ min)", medidor.inner_text().strip())), medidor.inner_text())
    medidor.click(); pg.wait_for_timeout(300)
    confere("6 no painel: 'última medida … antes de compactar. A próxima resposta mede de novo'", pg.get_by_role("dialog", name="Contexto e uso").get_by_text(re.compile("^última medida: .* tokens \\(90%\\), (agora|há \\d+ min), antes de compactar")).count() == 1)
    foto("06_compactar_retorno_e_ultima_medida")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    diz("E agora?"); parada()
    confere("6 a resposta seguinte mede de novo (sai o 'há X')", bool(re.fullmatch(r"\d+%", medidor.inner_text().strip())), medidor.inner_text())
    confere("menor: avisos de compactação do mesmo turno ficam numa linha só", max([principal.locator("article").nth(i).locator("details.k-detalhe", has_text="Nada foi apagado").count() for i in range(principal.locator("article").count())] or [0]) <= 1)

    # ── 2 · "Tirar da lista" tem volta pela tela
    nova(); diz("Conversa ZETA para tirar"); parada(); zeta = sessao()
    pg.wait_for_timeout(7000); nova(); pg.wait_for_timeout(600)
    confere("menor: conversa cuja resposta chegou com a pessoa nela não ganha ponto de 'não lida'", lateral.locator("div.group\\/c", has_text="Conversa ZETA para tirar").locator("[aria-label^='resposta nova']").count() == 0)
    item = lateral.locator("div.group\\/c", has_text="Conversa ZETA para tirar").first
    item.locator("button").first.focus(); pg.keyboard.press("Tab"); pg.wait_for_timeout(200)
    confere("menor: o X da lista é alcançável por teclado (Tab depois do item)", (pg.evaluate("document.activeElement.getAttribute('aria-label') || ''")).startswith("Tirar da lista ou apagar a conversa: Conversa ZETA"))
    pg.keyboard.press("Enter"); pg.wait_for_timeout(400)
    confere("7 diálogo de três botões aberto pelo teclado, foco em Cancelar", dialogo.count() == 1 and pg.evaluate("document.activeElement.textContent") == "Cancelar")
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(400)
    caixas = [b.bounding_box() for b in dialogo.locator("button").all()]
    confere("7 em 390 px os três botões cabem inteiros (Cancelar não é cortado)", len(caixas) == 3 and all(c["x"] >= 0 and c["x"] + c["width"] <= 390 for c in caixas), [(round(c["x"]), round(c["x"] + c["width"])) for c in caixas])
    for esc in (True, False):
        pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(250); pg.screenshot(path=f"{OUT}/r8_07_dialogo_tres_botoes_390_{'escuro' if esc else 'claro'}.png")
    pg.evaluate("document.documentElement.classList.add('dark')"); pg.set_viewport_size({"width": 1280, "height": 820}); pg.wait_for_timeout(300)
    dialogo.get_by_role("button", name="Tirar da lista", exact=True).click(); pg.wait_for_timeout(800)
    confere("2 Tirar da lista: some da lateral e o aviso diz onde trazer de volta", lateral.get_by_text("Conversa ZETA para tirar").count() == 0 and pg.get_by_text("Para trazer de volta: Configurações › Sessões.").count() >= 1)
    vai("#/config/sessoes", 1300)
    dobra = pg.get_by_text(re.compile(r"^Conversas tiradas da lista \(1\)$"))
    confere("2 Configurações › Sessões: 'Conversas tiradas da lista (1)'", dobra.count() == 1)
    dobra.click(); pg.wait_for_timeout(300)
    foto("02_conversas_tiradas_da_lista")
    pg.get_by_role("button", name="Trazer de volta").click(); pg.wait_for_timeout(1000)
    confere("2 Trazer de volta: sai das tiradas e aparece na lista de sessões", pg.get_by_text(re.compile(r"^Conversas tiradas da lista")).count() == 0 and principal.get_by_text("Conversa ZETA para tirar").count() >= 1 and api("h/sessoes/ocultas")["sessoes"] == [])
    vai("#/conversa", 1200)
    confere("2 a conversa volta à lateral e abre com o histórico", lateral.get_by_text("Conversa ZETA para tirar").count() == 1)
    lateral.get_by_text("Conversa ZETA para tirar").click(); pg.wait_for_timeout(900)
    confere("2 …com a pergunta e a resposta de antes", sessao() == zeta and principal.locator("article").count() == 1)
    foto("02b_conversa_de_volta_na_lista")

    # ── auditoria da rodada 8 (2ª passada): medidor com plano em vigor, plano legível, prazo da regra, filas com um texto só, Automações
    vai("#/conversa"); nova(); modo("Escreve com aprovação"); pg.get_by_role("switch", name="Planejar antes").click(); pg.wait_for_timeout(400)
    diz("Planeje a ata"); pg.locator("section[aria-label='Plano para revisar']").wait_for(state="visible", timeout=20000); pg.get_by_role("button", name="Aprovar o plano").click(); pg.wait_for_timeout(900)
    confere("A1 plano em vigor: a linha aparece, com Ver e Encerrar", principal.get_by_text("Plano em vigor").count() >= 1 and principal.get_by_role("button", name="Ver", exact=True).count() == 1)
    medidor.click(); pg.wait_for_timeout(300); cx = pg.get_by_role("dialog", name="Contexto e uso").bounding_box(); lat = lateral.bounding_box()
    confere("A1 com plano em vigor o painel do medidor abre inteiro na área de conteúdo (não por baixo da lateral)", cx["x"] >= lat["x"] + lat["width"] and cx["x"] + cx["width"] <= 1280, [round(cx["x"]), round(lat["width"])])
    foto("09_medidor_com_plano_em_vigor"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    principal.get_by_role("button", name="Ver", exact=True).click(); pg.wait_for_timeout(300)
    vig = principal.locator("section[aria-label='Plano em vigor']")
    confere("A2 'Ver' mostra o plano em vigor inteiro: título, passos, o que grava", vig.count() == 1 and vig.get_by_text("Gravar a ata da reunião").count() == 1 and vig.get_by_text(re.compile("grava: atas/ata.md")).count() == 1)
    foto("10_plano_em_vigor_aberto")
    principal.get_by_role("button", name="Encerrar").click(); pg.wait_for_timeout(400)
    confere("A2 Encerrar pergunta antes (rodada 9): diz que o plano e as tarefas pendentes saem e que não dá para desfazer", dialogo.get_by_text("Encerrar o plano em vigor?").count() == 1 and vig.count() == 1)
    dialogo.get_by_role("button", name="Encerrar o plano").click(); pg.wait_for_timeout(800)
    confere("A2 Encerrar avisa o que mudou", pg.get_by_text("Plano encerrado: as próximas escritas não têm mais plano para conferir.").count() >= 1 and vig.count() == 0)
    diz("Grave a ata com regra"); pedido(); cartao.get_by_role("button", name="Sempre…").click(); pg.wait_for_timeout(1000)
    regra = cartao.locator("pre", has_text='Criar regra "Sempre"').inner_text()
    confere("A5 texto da regra: prazo menor que um minuto não vira '0 min' (ensaio: 8 s) e os seletores usam os nomes do texto (Alvo, Validade, Teto)", "Começa a valer 8 s depois de criada" in regra and "0 min" not in regra and all(cartao.locator("label", has_text=re.compile("^" + n)).count() == 1 for n in ("Alvo", "Validade", "Teto")), regra[-260:-150])
    cartao.get_by_role("button", name="Desistir da regra").click(); responde("Negar"); parada()
    vai("#/motor", 1500); t_motor = principal.locator("button", has_text="Filas de teste de modelos").first.inner_text()
    vai("#/config/modelos", 1500); t_cfg = pg.locator("button", has_text="Filas de teste de modelos").first.inner_text()
    resumo_fila = lambda t: " ".join(t.split()).split("Filas de teste de modelos", 1)[1].strip().lstrip("0123456789 ").strip()
    confere("A4 Motor local e Configurações › Modelos dizem o mesmo sobre as filas", resumo_fila(t_motor) == resumo_fila(t_cfg), [resumo_fila(t_motor), resumo_fila(t_cfg)])
    vai("#/automacoes", 1000); principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
    confere("A3 Automações nova: a tela diz por que Testar e Ligar estão desligados", principal.get_by_text(re.compile("Testar e Ligar ficam disponíveis depois de salvar")).count() == 1 and "Salve o rascunho primeiro" in (principal.get_by_role("button", name="Testar").get_attribute("title") or ""))

    # ── menores · nome "Hoje" em Atalhos; abas de Automações sem sublinhado em canto arredondado
    vai("#/config/atalhos", 1000)
    confere("menor: Atalhos diz 'Precisa de você' (não 'Hoje')", pg.get_by_text("Conversa, Precisa de você, Agentes, Memória, Motor local, Atividade").count() == 1)
    vai("#/automacoes", 1200); principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
    pg.get_by_label("Acrescentar um passo").select_option("ler_fonte"); pg.wait_for_timeout(400)  # rascunho só na tela: nada é salvo
    aba = pg.locator("[role=tablist][aria-label='Painel do passo'] [role=tab][aria-selected=true]")
    confere("abas do painel do passo: aba ativa por fundo e peso, sem borda de destaque em canto arredondado", aba.count() == 1 and aba.evaluate("e => { const c = getComputedStyle(e); return c.borderBottomWidth === '0px' && c.backgroundColor !== 'rgba(0, 0, 0, 0)'; }"), aba.count())
    foto("08_automacao_abas_do_passo")

    confere("nenhum erro de página durante o teste", not erros, erros)
    nav.close()
finally:
    subprocess.run(["bash", "teste/ensaio_rodada7.sh", "parar"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL)
confere("nada real nasceu: ~/.koema/modelos, ~/.koema/harness e ~/Koema-area como estavam", [os.path.exists(x) for x in REAIS] == antes_reais)
print("\nFALHAS:", falhas or "nenhuma"); print("pasta temporária deixada em disco:", E)
sys.exit(1 if falhas else 0)
