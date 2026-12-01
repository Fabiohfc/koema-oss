# Rodada 9 · fecha o material aberto de Automações (2ª auditoria, item 3) e os 2 achados de contraste de "Precisa de você":
#   (a) campo com erro marcado no próprio campo, mensagem ao lado, foco no primeiro; (b) rascunho incompleto salva, fica rascunho e o
#   servidor recusa ligar; (c) sair do editor com mudança não salva pergunta (Ficar / Descartar / Salvar rascunho).
# Tudo com MOTOR SIMULADO, em pasta TEMPORÁRIA (a ponte de ensaio da rodada 7): nenhum fluxo real. Chrome SEM JANELA aberto por este teste.
# Fotos em prints/rodada9/r9_*: 1280, 768 e 390 px, claro e escuro. Uso: python3 teste/rodada9.py
import json, os, re, subprocess, sys, tempfile, urllib.request
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get("KOEMA_PRINTS") or f"{RAIZ}/prints/rodada9"; os.makedirs(OUT, exist_ok=True)
B = "http://127.0.0.1:3045"
falhas = []
REAIS = [os.path.expanduser(x) for x in ("~/.koema/modelos", "~/.koema/harness", "~/Koema-area")]  # ~/.koema/fluxos fica fora: a prévia na 3061 (que não é deste teste) escreve nela
antes_reais = [os.path.exists(x) for x in REAIS]
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
E = tempfile.mkdtemp(prefix="koema_ensaio_r9_")
subprocess.run(["bash", "teste/ensaio_rodada7.sh"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL, check=True)
def api(rota):
    with urllib.request.urlopen(f"{B}/api/k/{rota}", timeout=20) as x: return json.loads(x.read() or b"{}")
# contraste do texto de um elemento contra o fundo composto (o mesmo cálculo de teste/acessibilidade_r8.py)
CONTRASTE = """(e) => { const rgb = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const sobre = (a, b) => ({ r: a.r * a.a + b.r * (1 - a.a), g: a.g * a.a + b.g * (1 - a.a), b: a.b * a.a + b.b * (1 - a.a), a: 1 });
  const pilha = []; for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.a > 0) { pilha.push(c); if (c.a === 1) break; } }
  let f = pilha.length && pilha.at(-1).a === 1 ? pilha.pop() : rgb(getComputedStyle(document.body).backgroundColor); for (const c of pilha.reverse()) f = sobre(c, f);
  const lum = (c) => { const g = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * g(c.r) + 0.7152 * g(c.g) + 0.0722 * g(c.b); };
  const a = lum(sobre(rgb(getComputedStyle(e).color), f)), b = lum(f); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100; }"""

try:
  with sync_playwright() as p:
    nav = p.chromium.launch(channel="chrome", headless=True); pg = nav.new_page(viewport={"width": 1280, "height": 820})
    erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
    def vai(h, espera=900): pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(espera)
    def hash_(): return pg.evaluate("location.hash")
    def foto(nome, larguras=((1280, 820), (768, 900), (390, 844))):
        for larg, alt in larguras:
            pg.set_viewport_size({"width": larg, "height": alt})
            for esc in (True, False):
                pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
                pg.screenshot(path=f"{OUT}/r9_{nome}_{larg}_{'escuro' if esc else 'claro'}.png")
            sw = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]"); confere(f"{larg} px sem rolagem horizontal: {nome}", sw[0] <= sw[1], sw)
        pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", True); pg.wait_for_timeout(200)
    principal, dialogo, lateral = pg.locator("main"), pg.get_by_role("alertdialog"), pg.locator("aside")
    invalidos = lambda: principal.locator("[aria-invalid=true]").count()
    foco = lambda: pg.evaluate("() => { const e = document.activeElement; return { rot: e.getAttribute('aria-label') || e.closest('label')?.innerText.split('\\n')[0] || e.tagName, inv: e.getAttribute('aria-invalid'), txt: e.textContent } }")
    salvar = principal.get_by_role("button", name="Salvar", exact=True)
    pg.goto(f"{B}/#/automacoes"); pg.evaluate("() => { localStorage.clear() }"); pg.reload(); pg.wait_for_timeout(1500)
    pg.evaluate("document.documentElement.classList.add('dark')")

    # ── (a) erro no campo · sem nome não há onde guardar: nada salva, o campo Nome fica marcado e recebe o foco
    principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
    vai("#/automacoes", 700); confere("c0 editor novo sem nenhuma mudança: sair não pergunta nada", hash_() == "#/automacoes" and dialogo.count() == 0)
    principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
    mais = pg.get_by_label("Acrescentar um passo"); mais.select_option("aviso_app"); pg.wait_for_timeout(300)
    salvar.click(); pg.wait_for_timeout(900)
    nome = pg.get_by_label("Nome da automação")
    confere("a1 sem nome: nada salva; o campo Nome fica marcado (aria-invalid), com a mensagem ligada a ele, e recebe o foco",
            api("f/fluxos")["fluxos"] == [] and dialogo.count() == 0 and nome.get_attribute("aria-invalid") == "true" and foco()["rot"] == "Nome da automação"
            and pg.locator(f"#{nome.get_attribute('aria-describedby')}").inner_text().startswith("Dê um nome à automação"), foco())
    confere("a1 o aviso diz que não salvou e quantos campos corrigir", pg.get_by_text(re.compile(r"^Não salvou: \d+ campos? a corrigir, marcados? na tela\.$")).count() >= 1)
    n_aviso = re.search(r"\d+", pg.get_by_text(re.compile(r"^Não salvou: ")).first.inner_text()).group(); n_faixa = re.search(r"\d+", principal.locator("[role=alert]").inner_text()).group()
    confere("a1 (3ª auditoria) o aviso, a faixa do topo e os campos marcados contam o mesmo número", int(n_aviso) == int(n_faixa) == invalidos() + 0 == 3, [n_aviso, n_faixa, invalidos()])
    confere("a1 a mensagem não repete: uma vez ao lado do campo, e o resumo do topo só conta", principal.get_by_text(re.compile("^Dê um nome à automação")).count() == 1 and principal.locator("[role=alert]").get_by_text(re.compile(r"campos? a completar ou corrigir")).count() == 1)
    nome.fill("Rascunho pela metade"); pg.wait_for_timeout(250)
    confere("a2 mexer no campo tira a marca dele na hora (sem salvar)", nome.get_attribute("aria-invalid") is None and principal.get_by_text(re.compile("^Dê um nome à automação")).count() == 0)

    # ── (b) rascunho incompleto salva: a confirmação do servidor diz INCOMPLETO; fica rascunho; campos que faltam marcados, foco no primeiro
    mais.select_option("pedir_koema"); pg.wait_for_timeout(300)
    passos = principal.locator("section[aria-label=Passos] button[aria-pressed]")
    salvar.click(); pg.wait_for_timeout(900)
    texto = dialogo.inner_text()
    confere("b1 salvar pela metade: a confirmação (texto do servidor) diz INCOMPLETO, quantos campos faltam e que não roda, não testa e não liga",
            'Salvar rascunho INCOMPLETO do fluxo "rascunho-pela-metade", versão 1' in texto and "Faltam 3 campo(s)" in texto and "Não roda, não testa e não liga até ser completado" in texto, texto[:200])
    dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1500)
    f0 = api("f/fluxos")["fluxos"][0]
    confere("b1 salvo: tem endereço, o servidor diz rascunho e incompleto, sem próxima execução", hash_() == "#/automacoes/rascunho-pela-metade" and [f0["estado"], f0["incompleto"], f0["proxima"]] == ["rascunho", True, None], f0)
    painel = principal.locator("section[aria-label^='Passo ']")
    area = lambda n=0: painel.locator("textarea").nth(n)  # campos de texto do passo aberto, por posição: depois de preenchido, o texto do campo entra no texto do rótulo e a busca por rótulo exato falha
    confere("b2 depois de salvar, o foco vai para o primeiro campo que falta (Título do aviso, passo 1) e ele está marcado", foco()["rot"] == "Título do aviso" and foco()["inv"] == "true" and passos.nth(0).get_attribute("aria-pressed") == "true", foco())
    confere("b2 os dois campos do passo aberto estão marcados, cada um com 'Preencha este campo' ao lado", invalidos() == 2 and painel.get_by_text(re.compile(r"^Preencha este campo \(até \d+ caracteres\)\.$")).count() == 2)
    confere("b2 na lista de passos, os dois passos com falta levam a etiqueta 'a completar'", passos.nth(0).get_by_text("a completar").count() == 1 and passos.nth(1).get_by_text("a completar").count() == 1)
    confere("b2 a tela diz o estado: 'rascunho incompleto: não liga nem testa até ser completado'", principal.get_by_text("rascunho incompleto: não liga nem testa até ser completado").count() == 1)
    testar, ligar = principal.get_by_role("button", name="Testar", exact=True), principal.get_by_role("button", name="Ligar", exact=True)
    confere("b3 Testar e Ligar desligados, e dizem por quê", testar.is_disabled() and ligar.is_disabled() and "rascunho incompleto não liga" in ligar.get_attribute("title") and "rascunho incompleto não testa" in testar.get_attribute("title"))
    foto("01_rascunho_incompleto_campos_marcados")
    passos.nth(1).click(); pg.wait_for_timeout(300)
    confere("b2 no outro passo, o campo 'Pedido à Koema' está marcado", painel.get_by_label("Pedido à Koema", exact=True).count() == 1 and area().get_attribute("aria-invalid") == "true")
    principal.get_by_role("button", name="Ir para o primeiro").click(); pg.wait_for_timeout(300)
    confere("b2 'Ir para o primeiro' volta ao passo 1 e põe o foco no campo", foco()["rot"] == "Título do aviso" and passos.nth(0).get_attribute("aria-pressed") == "true", foco())
    # o servidor recusa ligar, mesmo pedido direto (com o token da tela e o código de conferência certo)
    r = pg.evaluate("""async () => { const tk = document.querySelector('meta[name="koema-token"]').content, h = { 'content-type': 'application/json', 'x-koema-token': tk };
        const d = await (await fetch('/api/k/f/fluxo?id=rascunho-pela-metade', { headers: h })).json();
        const liga = async (extra) => { const x = await fetch('/api/k/f/ativar', { method: 'POST', headers: h, body: JSON.stringify({ id: d.id, versao: d.versao, sha: d.sha, ...extra }) }); return [x.status, (await x.json()).erro]; };
        const t = await fetch('/api/k/f/testar', { method: 'POST', headers: h, body: JSON.stringify({ id: d.id, versao: d.versao, sha: d.sha }) });
        return { liga: await liga({}), forca: await liga({ confirmacao: 'Ativar o fluxo' }), testa: t.status, erros: d.erros.length }; }""")
    confere("b3 pedido direto ao servidor: ligar o rascunho incompleto é recusado (422), com ou sem confirmação; testar também", r["liga"][0] == 422 and "incompleto" in r["liga"][1] and r["forca"][0] == 422 and r["testa"] == 422 and r["erros"] == 3, r)
    confere("b3 continua rascunho depois das tentativas", api("f/fluxos")["fluxos"][0]["estado"] == "rascunho")
    # recarregar a página: as marcas voltam (vêm do servidor), sem roubar o foco
    pg.reload(); pg.wait_for_timeout(1500); pg.evaluate("document.documentElement.classList.add('dark')")
    confere("b4 recarregar: o rascunho incompleto reabre com os campos marcados", invalidos() == 2 and principal.get_by_text(re.compile(r"^3 campos a completar ou corrigir, marcados abaixo\.$")).count() == 1)
    vai("#/automacoes", 1000)
    linha = principal.locator("section[aria-label=Automações] > div").first
    confere("b5 na lista: 'rascunho incompleto: abra e complete para poder ligar' e a chave de ligar desligada", linha.get_by_text(re.compile("rascunho incompleto: abra e complete para poder ligar")).count() == 1 and linha.get_by_role("switch").is_disabled() and dialogo.count() == 0)
    foto("02_lista_rascunho_incompleto")

    # ── (c) sair com mudança não salva: Ficar / Descartar / Salvar rascunho
    linha.get_by_role("link", name="Rascunho pela metade").click(); pg.wait_for_timeout(1000)
    confere("c0 o primeiro campo de texto do passo aberto é o 'Título do aviso'", painel.get_by_label("Título do aviso", exact=True).count() == 1)
    titulo = area(0); titulo.fill("Aviso de ensaio"); pg.wait_for_timeout(250)
    confere("a2 preencher o campo tira a marca só dele; o outro continua marcado", titulo.get_attribute("aria-invalid") is None and invalidos() == 1)
    lateral.get_by_role("button", name="Memória").first.click(); pg.wait_for_timeout(600)
    botoes = [b.strip() for b in dialogo.locator("button").all_inner_texts()]
    confere("c1 sair pela lateral com mudança: a tela não troca e pergunta 'Sair sem salvar?' com Ficar, Descartar e Salvar rascunho; foco em Ficar",
            hash_() == "#/automacoes/rascunho-pela-metade" and dialogo.get_by_text("Sair sem salvar?").count() == 1 and botoes == ["Ficar", "Descartar", "Salvar rascunho"] and foco()["txt"] == "Ficar" and titulo.input_value() == "Aviso de ensaio", botoes)
    foto("03_sair_sem_salvar")
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
    caixas = [b.bounding_box() for b in dialogo.locator("button").all()]
    confere("c1 em 390 px os três botões cabem inteiros", len(caixas) == 3 and all(c["x"] >= 0 and c["x"] + c["width"] <= 390 for c in caixas), [(round(c["x"]), round(c["x"] + c["width"])) for c in caixas])
    pg.set_viewport_size({"width": 1280, "height": 820}); pg.wait_for_timeout(300)
    dialogo.get_by_role("button", name="Ficar").click(); pg.wait_for_timeout(400)
    confere("c1 Ficar: continua no editor, com o que foi digitado", hash_() == "#/automacoes/rascunho-pela-metade" and dialogo.count() == 0 and titulo.input_value() == "Aviso de ensaio" and pg.locator("header h1").inner_text() == "Automações")
    pg.keyboard.press("Alt+2"); pg.wait_for_timeout(500)
    confere("c2 sair por atalho de teclado (Alt 2) também pergunta; Esc é Ficar", dialogo.count() == 1 and hash_() == "#/automacoes/rascunho-pela-metade")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    confere("c2 depois do Esc: no editor, texto intacto", dialogo.count() == 0 and titulo.input_value() == "Aviso de ensaio" and pg.locator("header h1").inner_text() == "Automações")
    principal.get_by_role("link", name="Voltar às automações").click(); pg.wait_for_timeout(500)
    dialogo.get_by_role("button", name="Descartar").click(); pg.wait_for_timeout(900)
    salvo = api("f/fluxo?id=rascunho-pela-metade")["definicao"]["passos"][0]["params"]["titulo"]
    confere("c3 Descartar: sai para onde a pessoa pediu e o servidor fica com o que estava salvo", hash_() == "#/automacoes" and salvo == "" and dialogo.count() == 0, salvo)
    principal.get_by_role("link", name="Rascunho pela metade").click(); pg.wait_for_timeout(1000)
    confere("c3 reabrindo: a mudança descartada não está lá", titulo.input_value() == "")
    titulo.fill("Aviso de ensaio"); area(1).fill("Texto do aviso de ensaio"); pg.wait_for_timeout(250)
    principal.get_by_role("link", name="Histórico").click(); pg.wait_for_timeout(500)
    confere("c4 sair para o Histórico da própria automação também pergunta", dialogo.count() == 1 and hash_() == "#/automacoes/rascunho-pela-metade")
    dialogo.get_by_role("button", name="Salvar rascunho").click(); pg.wait_for_timeout(1500)
    d = api("f/fluxo?id=rascunho-pela-metade")
    confere("c4 Salvar rascunho: guarda como está (ainda incompleto: falta o pedido do passo 2), sem segunda pergunta, e segue para o destino",
            hash_() == "#/automacoes/rascunho-pela-metade/historico" and dialogo.count() == 0 and d["definicao"]["passos"][0]["params"]["titulo"] == "Aviso de ensaio" and len(d["erros"]) == 1 and d["estado"] == "rascunho", d["erros"])
    confere("c4 o aviso diz que salvou incompleto", pg.get_by_text(re.compile(r"^Rascunho salvo incompleto: 1 campo a completar\. Não liga nem testa até lá\.$")).count() >= 1)

    # ── completar: as marcas somem, a confirmação volta a ser a normal, Testar e Ligar acordam e a automação liga
    vai("#/automacoes/rascunho-pela-metade", 1200)
    confere("d1 reabrindo: só o passo 2 marcado, e o painel já abre nele", invalidos() == 1 and passos.nth(1).get_attribute("aria-pressed") == "true" and passos.nth(0).get_by_text("a completar").count() == 0)
    area().fill("Diga oi em uma linha.")
    pg.get_by_label("Tipo do gatilho 1").select_option("horario"); pg.wait_for_timeout(200)
    principal.get_by_label("só em dia útil").uncheck(); pg.wait_for_timeout(200)
    salvar.click(); pg.wait_for_timeout(800)
    texto = dialogo.inner_text()
    confere("d1 completo: a confirmação é a normal (sem INCOMPLETO); desmarcar 'só em dia útil' vale como todos os dias e o servidor aceita", "INCOMPLETO" not in texto and 'Salvar rascunho do fluxo "rascunho-pela-metade"' in texto and "dom, seg, ter, qua, qui, sex, sáb às 08:00" in texto, texto[:260])
    dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1500)
    confere("d1 salvo completo: nenhuma marca, nenhum alerta, 'rascunho', Testar e Ligar ativos", invalidos() == 0 and principal.locator("[role=alert]").count() == 0 and principal.get_by_text("rascunho", exact=True).count() >= 1 and testar.is_enabled() and ligar.is_enabled() and api("f/fluxos")["fluxos"][0]["incompleto"] is False)
    ligar.click(); pg.wait_for_timeout(700); dialogo.get_by_role("button", name="Ligar").click(); pg.wait_for_timeout(1200)
    f1 = api("f/fluxos")["fluxos"][0]
    confere("d2 completo, liga: estado ativo e com próxima execução", f1["estado"] == "ativo" and f1["proxima"] is not None, f1["estado"])
    # editar a ligada e deixar pela metade: salva como versão 2 incompleta; a versão 1 continua ligada
    passos.nth(1).click(); pg.wait_for_timeout(250); area().fill(""); salvar.click(); pg.wait_for_timeout(800); dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1500)
    f2 = api("f/fluxos")["fluxos"][0]
    confere("d3 edição incompleta de automação ligada: vira versão 2 incompleta; a 1 segue ligada", [f2["estado"], f2["versao_ativa"], f2["ultima_versao"], f2["incompleto"]] == ["ativo", 1, 2, True] and ligar.is_disabled(), f2)
    vai("#/automacoes", 1000)
    confere("d3 a lista diz: 'há edição não ligada (versão 2, incompleta); a que roda é a 1'", principal.get_by_text("há edição não ligada (versão 2, incompleta); a que roda é a 1").count() == 1)

    # ── erro que NÃO é campo vazio continua não salvando (422), agora marcado no campo
    principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
    pg.get_by_label("Nome da automação").fill("Intervalo curto"); pg.get_by_label("Acrescentar um passo").select_option("ler_fonte")
    pg.get_by_label("Tipo do gatilho 1").select_option("intervalo"); pg.get_by_label("Minutos").fill("1"); salvar.click(); pg.wait_for_timeout(900)
    confere("e1 valor errado (intervalo de 1 min) não salva nem como rascunho: campo Minutos marcado, com o motivo, e foco nele",
            len(api("f/fluxos")["fluxos"]) == 1 and dialogo.count() == 0 and pg.get_by_label("Minutos").get_attribute("aria-invalid") == "true" and foco()["rot"] == "Minutos" and principal.get_by_text(re.compile("^Número inteiro de 5 a 1440")).count() == 1, foco())
    foto("04_valor_errado_marcado_no_campo")
    pg.get_by_label("Tipo do gatilho 1").select_option("manual"); pg.wait_for_timeout(200)
    confere("e2 com 'só quando eu mandar', a pergunta sobre máquina desligada na hora não aparece (não se aplica)", pg.get_by_label("Execução atrasada").count() == 0 and pg.get_by_label("Execuções por dia").count() == 1)
    lateral.get_by_role("button", name="Automações").first.click(); pg.wait_for_timeout(500); dialogo.get_by_role("button", name="Descartar").click(); pg.wait_for_timeout(700)
    confere("e3 automação nova nunca salva: Descartar sai sem deixar nada no servidor", hash_() == "#/automacoes" and len(api("f/fluxos")["fluxos"]) == 1)

    # ── 3ª auditoria · materiais M1 a M7 (o M8, Encerrar o plano, está em teste/rodada8.py)
    def nova_com(nome_, tipo="aviso_app"):
        vai("#/automacoes", 800); principal.get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900)
        pg.get_by_label("Nome da automação").fill(nome_); pg.get_by_label("Acrescentar um passo").select_option(tipo); pg.wait_for_timeout(300)
    msg_nome = lambda: pg.locator(f"#{pg.get_by_label('Nome da automação').get_attribute('aria-describedby')}").inner_text()
    antes_ = api("f/fluxo?id=rascunho-pela-metade")["sha"]
    nova_com("Rascunho pela metade"); area(0).fill("x"); area(1).fill("y"); salvar.click(); pg.wait_for_timeout(900)
    confere("M1 criar com nome que já existe: não salva por cima; o campo Nome diz que já existe", dialogo.count() == 0 and msg_nome().startswith("Já existe uma automação com este nome") and api("f/fluxo?id=rascunho-pela-metade")["sha"] == antes_ and foco()["rot"] == "Nome da automação", msg_nome())
    foto("05_nome_que_ja_existe", larguras=((1280, 820),))
    pg.get_by_label("Nome da automação").fill("nova"); salvar.click(); pg.wait_for_timeout(900)
    confere("M2 o nome 'nova' (endereço do editor vazio) é recusado no campo", dialogo.count() == 0 and msg_nome().startswith("Este nome é usado pela própria tela") and len(api("f/fluxos")["fluxos"]) == 1, msg_nome())
    pg.get_by_label("Nome da automação").fill("Fonte sem servico"); pg.locator("section[aria-label=Passos] button[aria-label='Tirar o passo 1']").click(); pg.wait_for_timeout(200)
    pg.get_by_label("Acrescentar um passo").select_option("ler_fonte"); pg.wait_for_timeout(300); painel.locator("select").first.select_option("logs"); pg.wait_for_timeout(300)
    salvar.click(); pg.wait_for_timeout(800); texto = dialogo.inner_text(); dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1500)
    servico = painel.get_by_label("Serviço", exact=True)
    confere("M3 fonte 'fim do log' sem o serviço: salva como rascunho INCOMPLETO, o campo Serviço fica marcado e Ligar e Testar ficam desligados", "INCOMPLETO" in texto and servico.get_attribute("aria-invalid") == "true" and ligar.is_disabled() and testar.is_disabled() and api("f/fluxos")["fluxos"][0]["incompleto"] is True, texto[:120])
    foto("06_fonte_sem_servico_marcada", larguras=((1280, 820),))
    servico.fill("koema-ui"); salvar.click(); pg.wait_for_timeout(800); dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1500)
    confere("M3 com o serviço preenchido: completo, Ligar acorda", invalidos() == 0 and ligar.is_enabled())
    principal.get_by_role("tab", name="Ajustes").click(); pg.wait_for_timeout(200); prazo = painel.locator("input[type=number]").first; prazo.fill("90"); salvar.click(); pg.wait_for_timeout(900)
    confere("M4 tempo máximo fora do teto: a mensagem fala em SEGUNDOS, como o campo (antes: 'entre 1000 e 60000')", prazo.get_attribute("aria-invalid") == "true" and painel.get_by_text("Número inteiro de 1 a 60, em segundos.").count() == 1, painel.inner_text()[-200:])
    foto("07_tempo_maximo_em_segundos", larguras=((1280, 820),))
    prazo.fill(""); pg.wait_for_timeout(200)
    confere("M4 desfeita a mudança, não há o que salvar nem pergunta ao sair", salvar.is_disabled())
    # M6 · arquivar tem volta
    principal.get_by_role("button", name="Arquivar esta automação").click(); pg.wait_for_timeout(500); dialogo.get_by_role("button", name="Arquivar").click(); pg.wait_for_timeout(1200)
    arq = principal.get_by_role("button", name=re.compile("^Arquivadas"))
    confere("M6 arquivada: sai da lista principal e aparece em 'Arquivadas 1'; o aviso diz onde", hash_() == "#/automacoes" and arq.count() == 1 and "1" in arq.inner_text() and pg.get_by_text(re.compile("Ela fica em “Arquivadas”")).count() >= 1 and principal.locator("section[aria-label=Automações]").get_by_text("Fonte sem servico").count() == 0)
    arq.click(); pg.wait_for_timeout(300); foto("08_arquivadas_na_lista", larguras=((1280, 820), (390, 844)))
    principal.get_by_role("link", name="Fonte sem servico").click(); pg.wait_for_timeout(1000)
    confere("M6 aberta, a tela diz 'arquivada' (não 'rascunho') e como voltar; Salvar fica ativo", principal.get_by_text("arquivada: não roda e fica fora da lista; Salvar traz de volta como rascunho").count() == 1 and salvar.is_enabled())
    salvar.click(); pg.wait_for_timeout(800); dialogo.get_by_role("button", name="Salvar o rascunho").click(); pg.wait_for_timeout(1500); vai("#/automacoes", 1000)
    confere("M6 salvar traz de volta: está na lista como rascunho, e 'Arquivadas' some", principal.locator("section[aria-label=Automações]").get_by_text("Fonte sem servico").count() == 1 and arq.count() == 0 and [f["estado"] for f in api("f/fluxos")["fluxos"] if f["id"] == "fonte-sem-servico"] == ["rascunho"])
    # M7 · WhatsApp: resposta digitada não se perde ao trocar de tela
    vai("#/canais", 2500); principal.get_by_role("button", name="Responder", exact=True).first.click(); pg.wait_for_timeout(900)
    caixa = principal.locator("textarea"); caixa.fill("Resposta pela metade"); pg.wait_for_timeout(200)
    vai("#/motor", 800); vai("#/canais", 2500)
    confere("M7 WhatsApp: a resposta em andamento reaparece ao voltar para a tela", caixa.count() == 1 and caixa.input_value() == "Resposta pela metade")
    foto("09_whatsapp_resposta_guardada", larguras=((1280, 820),))
    principal.get_by_role("button", name="Cancelar", exact=True).click(); pg.wait_for_timeout(300); vai("#/motor", 600); vai("#/canais", 2000)
    confere("M7 cancelada, não volta", principal.locator("textarea").count() == 0)

    # ── contraste: "Precisa de você", 768 px, escuro, dobra "Frentes abertas" com o ponteiro em cima (era 4,21:1)
    vai("#/hoje", 1500); pg.set_viewport_size({"width": 768, "height": 860}); pg.wait_for_timeout(400)
    dobra = pg.locator("button#frentes"); dobra.scroll_into_view_if_needed(); partes = dobra.locator("span.font-semibold + span, span.k-meta")
    fora_ = [partes.nth(i).evaluate(CONTRASTE) for i in range(partes.count())]
    dobra.hover(); pg.wait_for_timeout(350)
    dentro = [partes.nth(i).evaluate(CONTRASTE) for i in range(partes.count())]
    confere("f1 dobra 'Frentes abertas' a 768 px no escuro: contador e subtítulo com 4,5:1 ou mais, com e sem o ponteiro em cima", partes.count() == 2 and min(fora_ + dentro) >= 4.5, {"sem ponteiro": fora_, "com ponteiro": dentro})
    pg.mouse.move(2, 2); pg.set_viewport_size({"width": 1280, "height": 820})

    confere("nenhum erro de página durante o teste", not erros, erros)
    nav.close()
finally:
    subprocess.run(["bash", "teste/ensaio_rodada7.sh", "parar"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL)
confere("nada real nasceu: ~/.koema/modelos, ~/.koema/harness e ~/Koema-area como estavam", [os.path.exists(x) for x in REAIS] == antes_reais)
print("\nFALHAS:", falhas or "nenhuma"); print("pasta temporária deixada em disco:", E)
sys.exit(1 if falhas else 0)
