# Onda de tela 1 · parte 4: Predador com sessão própria, no molde de caderno de investigação, na TELA.
#   C1 a entrada na barra lateral abre a tela
#   C2 criar caso digitando: o caderno tem o índice Alvo · Brief · Plano · Achados · Incógnitas · Entrega; cada seção diz o que tem (e o estado vazio)
#   C3 criar caso por arquivo (o mesmo caminho de soltar: a caixa reconhece sem criar caso)
#   C4 plano com passos e estado; portão de licença, aprovar e despachar continuam onde estavam
#   C5 achados com a evidência de cada um (texto puro: marcação não vira elemento); achado sem evidência vira incógnita
#   C6 parar (texto do servidor) e retomar (texto do servidor); o terminal continua pedindo a confirmação dele
#   C7 lista de casos com busca
#   C8 `/predador <alvo>` na conversa: cartão de reconhecimento no lugar do erro; "Abrir caso" leva ao caderno; nada vai ao modelo
# Tudo simulado: o lançador é um programa de mentira na casa do ensaio; nenhum terminal é aberto (a confirmação dele é cancelada); os achados
# são escritos pelo teste na pasta do caso, como a sessão do estudo faria. Uso: R10_DIR=<rascunho> python3 teste/tela1_p4.py
import glob, os
import ensaio_tela as T
import tmux_ensaio as TX
PORQUE = "Ideia própria descrita em texto, sem código de terceiros."
ABSORCAO = """# Absorção

| ideia | evidência | já temos? | esforço | veredito |
|---|---|---|---|---|
| Fila com <b>prioridade</b> | docs/fila.md, seção 2 | não | médio | CONSTRUIR |
| Painel de métricas |  | parcial | alto | ADIAR |
"""
def antes(e):
    os.makedirs(f"{e.PR}/casa/.local/bin", exist_ok=True); os.makedirs(f"{e.PR}/predador", exist_ok=True)  # a raiz dos casos existe antes de a ponte subir, para o terminal aceitá-la
    arq = f"{e.PR}/casa/.local/bin/claude"; open(arq, "w").write("#!/bin/sh\necho 'programa de mentira do ensaio'\nexec sleep 3600\n"); os.chmod(arq, 0o755)
    open(f"{e.PR}/alvo_exemplo.md", "w").write("# Exemplo\n\nArquivo sintético para o reconhecimento.\n")

with T.ensaio("p4", antes=antes, amb={"KOEMA_UI_RAIZES_TERMINAL": "{PR}/dados/work:{PR}/predador"}) as e:  # o terminal do caso abre na pasta do caso
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    caixa = pg.get_by_label("Alvo: solte um arquivo ou pasta, cole um link ou escreva a ideia"); rec = pg.get_by_role("region", name="Reconhecimento")
    indice = pg.get_by_role("navigation", name="Caderno do caso"); passos = pg.get_by_role("region", name="Linha do tempo").locator("li")
    def confirma(rotulo): e.dlg().wait_for(timeout=8000); t = e.dlg().inner_text(); e.dlg().get_by_role("button", name=rotulo, exact=True).click(); pg.wait_for_timeout(300); return t
    def abre_caso(texto, apelido):
        pg.goto(f"{e.B}/#/predador"); caixa.wait_for(timeout=20000); caixa.fill(texto); pg.get_by_role("button", name="Reconhecer").click(); rec.wait_for(timeout=8000)
        pg.get_by_label("Apelido do caso (opcional)").fill(apelido); pg.get_by_role("button", name="Abrir caso").click(); pg.wait_for_url("**/#/predador/*", timeout=8000); indice.wait_for(timeout=10000)
        return pg.url.rsplit("/", 1)[1]
    nomes = lambda: [" ".join(b.split()) for b in indice.get_by_role("button").all_inner_texts()]
    cad = lambda c: api(f"p/caderno?id={c}")[1]
    # ---------- C1: lateral ----------
    pg.get_by_role("navigation", name="Telas").get_by_role("button", name="Predador").click()
    confere("C1: a entrada 'Predador' da barra lateral abre a tela, com a caixa do alvo", espera(lambda: caixa.is_visible(), 15) and pg.evaluate("location.hash") == "#/predador")
    # ---------- C3 (antes de abrir caso): arquivo ----------
    pg.get_by_label("Escolher arquivo do alvo").set_input_files(f"{e.PR}/alvo_exemplo.md")
    confere("C3: arquivo entregue à caixa é reconhecido por fora, sem criar caso", espera(lambda: rec.count() == 1 and "alvo_exemplo.md" in rec.inner_text(), 10) and glob.glob(f"{e.PR}/predador/*_*") == [], rec.inner_text()[:120].replace("\n", " | ") if rec.count() else None)
    pg.get_by_role("button", name="Abrir caso").click(); pg.wait_for_url("**/#/predador/*", timeout=8000); indice.wait_for(timeout=10000); CA = pg.url.rsplit("/", 1)[1]
    indice.get_by_role("button", name="Alvo").click()
    confere("C3: aberto por arquivo, o Alvo do caderno mostra o arquivo guardado (nome como texto)", espera(lambda: pg.locator("[data-item-alvo]").count() == 1 and "alvo_exemplo.md" in pg.locator("[data-item-alvo]").inner_text(), 10))
    # ---------- C2: caso digitado e o caderno ----------
    C = abre_caso("Fila de tarefas com prioridade e nova tentativa automática", "fila")
    confere("C2: o caderno tem o índice Alvo · Brief · Plano · Achados · Incógnitas · Entrega, com as contagens", espera(lambda: nomes() == ["Alvo 1", "Pedido", "Plano", "Achados 0", "Incógnitas 1", "Entrega"], 10), nomes())
    confere("C2: Entrega fica desligada até o despacho", indice.get_by_role("button", name="Entrega").is_disabled())
    indice.get_by_role("button", name="Alvo").click(); indice.get_by_role("button", name="Pedido").click(); indice.get_by_role("button", name="Achados").click(); indice.get_by_role("button", name="Incógnitas").click()
    confere("C2: Alvo diz o tipo reconhecido; Brief diz a intenção e que falta o nível", espera(lambda: "Ideia em texto" in pg.locator("[data-item-alvo]").inner_text() and "Intenção" in pg.locator("[data-brief]").inner_text() and "ainda não preenchido" in pg.locator("[data-brief]").inner_text(), 10))
    confere("C2: Achados diz o estado vazio; Incógnitas aponta o portão de licença pendente", pg.get_by_text("Nenhum achado ainda").is_visible() and "portão de licença ainda não preenchido" in pg.locator("[data-incognita]").first.inner_text())
    confere("C4: o Plano continua com os 9 passos e o estado de cada um; o 2 espera você", passos.count() == 9 and "esperando você" in passos.nth(1).inner_text())
    pg.wait_for_timeout(900); pg.evaluate("document.querySelector('#conteudo').scrollTo({ top: 0, behavior: 'instant' })"); pg.wait_for_timeout(300); e.foto("caderno")  # a rolagem suave do índice termina antes da foto
    # ---------- C4: portão, aprovar, despachar ----------
    pg.get_by_role("radio", name="Nível 0").click(); pg.get_by_label("Por quê (obrigatório)").fill(PORQUE); pg.get_by_role("button", name="Salvar o portão de licença").click()
    aprovar = pg.get_by_role("button", name="Aprovar o plano"); aprovar.and_(pg.locator(":enabled")).wait_for(timeout=8000); aprovar.click(); confirma("Aprovar")
    pg.locator("[data-passo=pronto_para_despachar]").wait_for(timeout=10000)
    confere("C4: com o nível salvo, a incógnita do portão sai e o Brief passa a dizer o nível", espera(lambda: nomes()[4] == "Incógnitas 0" and "Nível 0" in pg.locator("[data-brief]").inner_text(), 10), nomes())
    pg.locator("input[name=lancador][value=claude]").check(); pg.get_by_role("button", name="Despachar").click(); confirma("Despachar")
    e.dlg().get_by_text("Abrir um terminal").first.wait_for(timeout=8000); e.dlg().get_by_role("button", name="Cancelar").click(); pg.locator("[data-passo=estudo]").wait_for(timeout=10000)
    confere("C4: despachado: o Brief diz o lançador e a Entrega passa a existir no índice", espera(lambda: "Claude Code" in pg.locator("[data-brief]").inner_text() and indice.get_by_role("button", name="Entrega").is_enabled(), 10))
    # ---------- C6: parar e retomar ----------
    passos.nth(2).get_by_role("button", name="Parar").click(); t = confirma("Parar")
    confere("C6: parar mostra o texto do servidor e, confirmado, o estudo fica parado com 'Retomar'", C in t and espera(lambda: cad(C)["pode"]["retomar"] is True and pg.locator("[data-retomar]").count() == 1, 12), t[:120].replace("\n", " | "))
    pg.locator("[data-retomar]").scroll_into_view_if_needed(); e.foto("caderno_parado")
    pg.locator("[data-retomar]").click(); t = confirma("Retomar")
    e.dlg().get_by_text("Abrir um terminal").first.wait_for(timeout=8000); e.dlg().get_by_role("button", name="Cancelar").click()
    confere("C6: retomar mostra o texto do servidor (o do despacho) e o estudo volta a andar; some o 'Retomar'", "Despachar o estudo do caso " + C in t and espera(lambda: cad(C)["pode"]["parar"] is True and pg.locator("[data-retomar]").count() == 0, 12), t[:120].replace("\n", " | "))
    confere("C6: nenhum terminal foi aberto (a confirmação dele foi cancelada)", not [x for x in TX.sessoes() if x.startswith("kapp-teste-")])
    # ---------- C5: achados ----------
    pasta = glob.glob(f"{e.PR}/predador/*_{C}")[0]; open(f"{pasta}/ABSORCAO.md", "w").write(ABSORCAO)
    ach = pg.locator("[data-achado]")
    confere("C5: os achados escritos pela sessão aparecem, cada um com a evidência", espera(lambda: ach.count() == 2 and nomes()[3] == "Achados 2", 12) and "docs/fila.md, seção 2" in ach.nth(0).inner_text() and "construir" in ach.nth(0).inner_text(), ach.all_inner_texts())
    confere("C5: achado sem evidência é dito por extenso e vira incógnita", "sem evidência: não vale como achado" in ach.nth(1).inner_text() and any("achado 2 sem evidência" in x for x in pg.locator("[data-incognita]").all_inner_texts()))
    confere("C5: o que a sessão escreveu é texto puro (a marcação não vira elemento) e leva o aviso de não confiável", ach.locator("b, a, strong").count() == 0 and "<b>prioridade</b>" in ach.nth(0).inner_text() and pg.get_by_text("conteúdo não confiável: escrito pela sessão").first.is_visible())
    ach.first.scroll_into_view_if_needed(); e.foto("caderno_achados")
    # ---------- C7: busca ----------
    abre_caso("Leitor de planilha com fórmulas", "leitor"); pg.goto(f"{e.B}/#/predador")
    casos = pg.get_by_role("region", name="Casos"); busca = pg.get_by_label("Buscar nos casos"); busca.wait_for(timeout=15000)
    confere("C7: a lista de casos mostra os três abertos, com os filtros de sempre", espera(lambda: casos.get_by_role("link").count() == 3, 10) and casos.get_by_role("tab").count() == 4)
    busca.fill("leitor")
    confere("C7: a busca vai ao servidor e fica só o caso que casa, de qualquer estado", espera(lambda: casos.get_by_role("link").count() == 1 and "leitor" in casos.get_by_role("link").first.inner_text(), 10) and "1 caso com “leitor”" in casos.locator("[data-resultado-busca]").inner_text())
    busca.scroll_into_view_if_needed(); e.foto("casos_busca")
    busca.fill("termo-que-nao-existe")
    confere("C7: busca sem resultado diz que não achou e como voltar", espera(lambda: casos.get_by_text("Nenhum caso com esses termos").count() == 1, 10))
    busca.fill("")
    confere("C7: apagada a busca, voltam os filtros e os três casos", espera(lambda: casos.get_by_role("tab").count() == 4 and casos.get_by_role("link").count() == 3, 10))
    # ---------- C8: /predador na conversa ----------
    S = e.conversa_nova(); cartao = pg.locator("[data-comando-predador]")
    e.campo().fill("/predador Gerador de relatório semanal"); pg.keyboard.press("Enter")
    confere("C8: '/predador <alvo>' mostra o cartão de reconhecimento (não um erro), limpa o campo e não cria turno nem caso", espera(lambda: cartao.count() == 1, 10) and "Nada foi enviado ao modelo" in cartao.inner_text() and "Ideia em texto" in cartao.inner_text() and e.campo().input_value() == "" and len(e.proj(S)["turnos"]) == 0 and len(glob.glob(f"{e.PR}/predador/*_*")) == 3, cartao.inner_text()[:160].replace("\n", " | ") if cartao.count() else None)
    confere("C8: nenhum aviso de erro apareceu", pg.get_by_text("Não deu").count() == 0)
    e.foto("conversa_comando_predador")
    cartao.get_by_role("button", name="Abrir caso").click(); pg.wait_for_url("**/#/predador/*", timeout=8000)
    confere("C8: 'Abrir caso' cria o caso e leva ao caderno dele", espera(lambda: indice.count() == 1 and nomes()[0] == "Alvo 1", 10) and len(glob.glob(f"{e.PR}/predador/*_*")) == 4)
    e.conversa_nova(); e.campo().fill("/predador"); pg.keyboard.press("Enter")
    confere("C8: '/predador' sem alvo: a frase do servidor diz o que falta, sem cartão", espera(lambda: pg.get_by_text("diga o alvo").count() == 1, 8) and cartao.count() == 0)
T.fim()
