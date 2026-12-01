# Onda ação e extensões · item 2 (auto-melhoria por proposta), NA TELA (Configurações › O que melhorei em mim).
#   A2.1 registro: melhoria feita, com "Não medido: motivo" por extenso (nunca um número inventado)
#   A2.2 abrir proposta: texto exato do servidor; nasce a cópia isolada; a fonte não é tocada
#   A2.3 registrar o pacote: o servidor diz quais testes vai EXECUTAR; o pacote mostra o quê, por quê, arquivos, testes medidos, diferença, como desfazer
#   A2.4 aprovar: "NÃO publica"; aparece o TEXTO do comando (aplicar e voltar) com Copiar; não existe botão Publicar; a fonte continua igual
#   A2.5 proposta que toca guarda: bloqueio explicado, com o arquivo; sem botão de decidir
#   A2.6 recusar com motivo
# A "fonte" é uma árvore SINTÉTICA do app na pasta do ensaio. Uso: R10_DIR=<rascunho> python3 teste/acao_2.py
import os, json
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_acao")
def antes(e):
    f = f"{e.PR}/fonte"
    for d in ("servidor", "teste", "src"): os.makedirs(f"{f}/{d}", exist_ok=True)
    open(f"{f}/servidor/koema-ui.mjs", "w").write("// ponte sintética (guarda)\n"); open(f"{f}/src/soma.mjs", "w").write("export const soma = (a, b) => a - b; // errado de propósito\n")
    open(f"{f}/teste/soma_teste.mjs", "w").write("import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { soma } from '../src/soma.mjs';\ntest('soma', () => assert.equal(soma(2, 3), 5));\n")
with T.ensaio("a2", amb={"KOEMA_CANVAS_FONTE": "{PR}/fonte"}, antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    fonte = f"{e.PR}/fonte"
    st, r = api("melhorias/incluir", {"o_que": "Resposta mais curta no resumo do dia <b>x</b>", "por_que": "o resumo passava de uma tela", "antes": "40 linhas", "depois": "12 linhas", "nao_medido": "não há régua de leitura no ensaio", "desfazer": "voltar o texto das instruções", "origem": {"tipo": "manual"}})
    pg.goto(f"{e.B}/#/config/melhorias"); pg.locator("[data-melhorias]").wait_for(timeout=15000)
    reg = pg.locator("[data-registro] [data-melhoria]")
    confere("A2.1: o registro mostra a melhoria com 'Não medido: motivo' e como desfazer; texto como texto", st == 200 and espera(lambda: reg.count() == 1, 10) and "Não medido: não há régua de leitura no ensaio" in reg.inner_text() and "Como desfazer: voltar o texto" in reg.inner_text()
            and "<b>x</b>" in reg.inner_text() and reg.locator("b").count() == 0, reg.inner_text().replace("\n", " | ") if reg.count() else [st, r])
    e.foto("registro")
    pg.get_by_role("tab", name="Propostas").click(); P = pg.locator("[data-propostas]"); P.wait_for(timeout=10000)
    confere("A2.2: não existe botão Publicar em lugar nenhum da área", pg.get_by_role("button", name="Publicar").count() == 0 and "Aprovar não publica" in P.inner_text())
    def abre(titulo, porque):
        if P.locator("[data-nova-proposta]").count() == 0: P.get_by_role("button", name="Abrir proposta").click()
        P.get_by_label("Título da proposta").fill(titulo); P.get_by_label("Por que mudar").fill(porque); P.get_by_role("button", name="Conferir e abrir a cópia").click()
        e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text(); e.dlg().get_by_role("button", name="Abrir a cópia").click()
        espera(lambda: P.locator("[data-proposta-aberta]").count() == 1 and P.locator("[data-registrar]").count() == 1, 15)
        return txt, next(p for p in api("melhorias/propostas")[1]["propostas"] if p["titulo"] == titulo)
    txt, p1 = abre("Consertar a soma", "a soma subtrai")
    confere("A2.2: abrir mostra o texto do servidor e cria a cópia isolada (fora da fonte)", "cópia" in txt.lower() and os.path.isfile(f"{p1['copia']}/src/soma.mjs") and not p1["copia"].startswith(fonte) and p1["estado"] == "aberta", [txt[:160].replace("\n", " | "), p1["copia"][-60:]])
    open(f"{p1['copia']}/src/soma.mjs", "w").write("export const soma = (a, b) => a + b;\n")  # o que a conversa faria na cópia, com cartão
    A = P.locator("[data-proposta-aberta]")
    A.get_by_label("O que muda").fill("A soma passa a somar"); A.get_by_label("Testes a executar").fill("teste/soma_teste.mjs"); A.get_by_role("button", name="Registrar o pacote").click()
    e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("A2.3: registrar diz quais testes da cópia o app vai EXECUTAR e que não publica", "EXECUTAR" in txt and "teste/soma_teste.mjs" in txt and "não publica nada" in txt, txt[:260].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Registrar o pacote").click(); pk = A.locator("[data-pacote]")
    confere("A2.3: o pacote aparece: o quê, por quê, arquivo com +/−, teste 1 de 1 medido pelo servidor, como desfazer", espera(lambda: pk.count() == 1, 60) and all(x in pk.inner_text() for x in ("A soma passa a somar", "a soma subtrai", "src/soma.mjs", "alterado", "+1 −1", "node --test teste/soma_teste.mjs: 1 de 1", "Como desfazer")), pk.inner_text().replace("\n", " | ") if pk.count() else A.inner_text()[:300])
    pk.locator("summary").click()
    confere("A2.3: a diferença abre em texto de fonte fixa", "a - b" in pk.locator("[data-diferenca]").inner_text() and "a + b" in pk.locator("[data-diferenca]").inner_text(), pk.locator("[data-diferenca]").inner_text()[:160])
    e.foto("pacote")
    A.get_by_role("button", name="Aprovar…").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("A2.4: aprovar diz que NÃO publica", "Aprovar NÃO publica" in txt, txt[:200].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Aprovar (não publica)").click(); cmd = A.locator("[data-comando]")
    confere("A2.4: aparece o TEXTO do comando de aplicar e o de voltar, com Copiar; nada de botão Publicar", espera(lambda: cmd.count() == 1 and cmd.locator("[data-comando-texto='aplicar']").count() == 1, 10) and "rsync" in cmd.locator("[data-comando-texto='aplicar']").inner_text()
            and "Rode no SEU terminal" in cmd.locator("[data-comando-texto='aplicar']").inner_text() and cmd.locator("[data-comando-texto='voltar']").count() == 1 and cmd.get_by_role("button", name="Copiar").count() == 2 and "Nada foi publicado" in cmd.inner_text() and pg.get_by_role("button", name="Publicar").count() == 0)
    confere("A2.4: a FONTE continua igual depois de aprovar (o app não aplicou)", "a - b" in open(f"{fonte}/src/soma.mjs").read())
    e.foto("aprovada_comando")
    txt, p2 = abre("Mexer na ponte", "teste de guarda")
    open(f"{p2['copia']}/servidor/koema-ui.mjs", "a").write("// mexido\n"); A2 = P.locator(f"[data-proposta-aberta='{p2['id']}']")
    A2.get_by_label("O que muda").fill("Mexe na ponte"); A2.get_by_label("Por que não há teste").fill("teste de bloqueio de guarda"); A2.get_by_role("button", name="Registrar o pacote").click()
    blo = A2.locator("[data-bloqueio]")
    confere("A2.5: tocar em guarda = bloqueio explicado, com o arquivo; sem Aprovar", espera(lambda: blo.count() == 1, 15) and "servidor/koema-ui.mjs" in blo.inner_text() and "só o dono muda" in blo.inner_text() and A2.get_by_role("button", name="Aprovar…").count() == 0 and "barrada" in P.locator(f"[data-proposta='{p2['id']}']").inner_text(), blo.inner_text().replace("\n", " | ") if blo.count() else A2.inner_text()[:300])
    confere("A2.5: a lista de caminhos de guarda fica à vista (dobrada)", "servidor/harness/harness.mjs" in P.locator("[data-protegidos]").text_content())
    e.foto("bloqueio_guarda")
    txt, p3 = abre("Outra soma", "para recusar"); open(f"{p3['copia']}/src/soma.mjs", "a").write("// nota\n"); A3 = P.locator(f"[data-proposta-aberta='{p3['id']}']")
    A3.get_by_label("O que muda").fill("Acrescenta uma nota"); A3.get_by_label("Por que não há teste").fill("mudança só de comentário"); A3.get_by_role("button", name="Registrar o pacote").click()
    e.dlg().wait_for(timeout=8000); e.dlg().get_by_role("button", name="Registrar o pacote").click()
    confere("A2.6 (preparo): pacote sem teste diz 'Sem teste' com o motivo", espera(lambda: A3.locator("[data-pacote]").count() == 1 and "Sem teste: mudança só de comentário" in A3.locator("[data-testes]").inner_text(), 20))
    A3.get_by_role("button", name="Recusar…").click(); e.dlg().wait_for(timeout=8000); e.dlg().locator("input, textarea").first.fill("não vale a pena"); e.dlg().get_by_role("button", name="Continuar").click()
    espera(lambda: "Motivo: não vale a pena" in e.dlg().inner_text(), 8); e.dlg().get_by_role("button", name="Recusar", exact=True).click()
    confere("A2.6: recusada com o motivo; não reabre", espera(lambda: "Recusada: não vale a pena" in A3.inner_text(), 10) and next(p for p in api("melhorias/propostas")[1]["propostas"] if p["id"] == p3["id"])["estado"] == "recusado", A3.inner_text()[:200].replace("\n", " | "))
T.fim()
