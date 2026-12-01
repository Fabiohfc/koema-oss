# Onda uso diário · item 3: navegar, ler e editar arquivos. O fluxo inteiro (criar, editar, mover, lixeira, restaurar) já tem prova na
# rodada 10 (teste/rodada10_funcoes.py, F34); aqui fica o que faltava provar NA TELA:
#   D3.1 editar um arquivo comum e salvar com a confirmação do servidor; mandar para a lixeira e trazer de volta pela lista de mudanças
#   D3.2 caminho de GUARDA do app (cópia sintética de uma árvore do app dentro da pasta de escrita): salvar e lixeira recusam com 403 e a
#        mensagem do servidor aparece por extenso na tela; o arquivo não muda
# Tudo sintético. Uso: R10_DIR=<rascunho> python3 teste/diario_3.py
import json, os, re
import ensaio_tela as T
def antes(e):
    e.ESC = f"{e.PR}/escrita"; os.makedirs(f"{e.ESC}/copia-do-app/servidor/harness", exist_ok=True)
    open(f"{e.ESC}/nota.md", "w").write("# Nota de ensaio\n\nlinha original\n")
    open(f"{e.ESC}/copia-do-app/servidor/koema-ui.mjs", "w").write("// árvore sintética do app\n")
    open(f"{e.ESC}/copia-do-app/servidor/harness/harness.mjs", "w").write("// guarda sintética\n")
    json.dump({"escrita": e.ESC}, open(f"{e.DADOS}/raizes.json", "w"))
with T.ensaio("d3", antes=antes, amb={"KOEMA_UI_RAIZES_ESCRITA": "{PR}/escrita"}) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    ESC = e.ESC; corpo = pg.locator("main"); dlg = pg.get_by_role("alertdialog"); aviso = pg.locator(".fixed.bottom-14 [role=status], .fixed.bottom-14 [role=alert]")
    botao = lambda onde, nome: onde.get_by_role("button", name=nome, exact=True)
    item = lambda nome: corpo.get_by_role("button", name=re.compile(rf"^{re.escape(nome)}\b"))
    aa = corpo.locator("[data-acoes-arquivo]")
    pg.goto(f"{e.B}/#/arquivos"); corpo.locator("[data-acoes-pasta]").wait_for(timeout=20000)
    # ---------- D3.1 ----------
    item("nota.md").first.click(); botao(aa, "Editar").wait_for(timeout=10000); botao(aa, "Editar").click()
    caixa = corpo.locator("textarea").first; caixa.fill("# Nota de ensaio\n\nlinha editada pela tela\n")
    botao(aa, "Salvar").click(); dlg.wait_for(timeout=8000)
    confere("D3.1: salvar mostra o texto do servidor antes de gravar; nada mudou ainda", "nota.md" in dlg.inner_text() and "linha original" in e.le(f"{ESC}/nota.md"), dlg.inner_text()[:100].replace("\n", " | "))
    botao(dlg, "Salvar").click(); confere("D3.1: confirmado, o disco tem o texto novo", espera(lambda: "linha editada pela tela" in e.le(f"{ESC}/nota.md"), 8))
    botao(aa, "Lixeira").click(); dlg.wait_for(timeout=8000); botao(dlg, "Mandar para a lixeira").click()
    confere("D3.1: lixeira tira o arquivo da pasta (fica guardado na lixeira da própria pasta)", espera(lambda: not os.path.exists(f"{ESC}/nota.md"), 8) and os.path.exists(f"{ESC}/.koema-lixeira/manifesto.jsonl"))
    feitos = corpo.locator("[data-feitos]"); feitos.get_by_role("button", name="Desfazer").first.click(); dlg.wait_for(timeout=8000); botao(dlg, "Desfazer").click()
    confere("D3.1: 'Desfazer' na lista de mudanças traz o arquivo de volta, com o texto editado", espera(lambda: "linha editada pela tela" in (e.le(f"{ESC}/nota.md") or ""), 8))
    e.foto("arquivo_restaurado")
    # ---------- D3.2 ----------
    GUARDA = f"{ESC}/copia-do-app/servidor/harness/harness.mjs"
    pg.goto(f"{e.B}/#/arquivos"); pg.reload(); corpo.locator("[data-acoes-pasta]").wait_for(timeout=20000)
    for p in ("copia-do-app", "servidor", "harness", "harness.mjs"): item(p).first.click(); pg.wait_for_timeout(400)
    botao(aa, "Editar").click(); corpo.locator("textarea").first.fill("// trocado pela tela\n"); botao(aa, "Salvar").click()
    msg = pg.locator("[data-recusa]")
    confere("D3.2: salvar num arquivo de guarda do app: a recusa do servidor (403) fica à vista por extenso e nenhum diálogo de confirmação abre",
            espera(lambda: msg.count() == 1 and "caminho de guarda" in msg.inner_text() and "nenhum cartão libera" in msg.inner_text(), 8) and dlg.count() == 0, msg.inner_text()[:160] if msg.count() else None)
    pg.wait_for_timeout(9000)
    confere("D3.2: a recusa continua na tela depois que o aviso passageiro some", msg.count() == 1)
    e.foto("recusa_guarda")
    confere("D3.2: o arquivo de guarda não mudou", e.le(GUARDA) == "// guarda sintética\n")
    st, r = api("o2/arquivo/lixeira", {"caminho": GUARDA})
    confere("D3.2: lixeira no arquivo de guarda: o servidor recusa com 403 e o mesmo motivo", st == 403 and "nenhum cartão libera" in r.get("erro", ""), [st, r.get("erro", "")[:80]])
    confere("D3.2: o arquivo de guarda continua no lugar", os.path.exists(GUARDA))
    msg.get_by_role("button", name="Fechar o aviso de recusa").click(); confere("D3.2: o aviso de recusa fecha", espera(lambda: msg.count() == 0, 5))
T.fim()
