# Rodada 4: conversas guardadas, preferências e tela Configurações. Precisa da ponte de teste em 3031 com motor simulado (ver TROCA.md).
# Não toca em decisão nenhuma. Uso: python3 teste/rodada4.py
import json, sys
from playwright.sync_api import sync_playwright
B = "http://127.0.0.1:3031"; falhas = []
def confere(nome, ok, info=""):
    print("ok   " if ok else "FALHA", nome, info); ok or falhas.append(nome)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True); pg = b.new_page(viewport={"width": 1280, "height": 820})
    pg.goto(B); pg.wait_for_selector("textarea:not([disabled])", timeout=15000)
    confere("abre na Conversa, com saudação e 4 sugestões", pg.url.endswith("#/conversa") and pg.locator("main h2").count() == 1 and pg.locator("main .grid > button").count() == 4 and pg.evaluate("(() => { const r = document.querySelector('textarea').getBoundingClientRect(); return r.top > innerHeight * 0.3 && r.bottom < innerHeight * 0.7; })()"))
    confere("casca plana: lateral colada na borda, sem raio e sem vidro", pg.evaluate("(() => { const a = document.querySelector('aside'), r = a.getBoundingClientRect(), c = getComputedStyle(a); return r.left === 0 && r.top === 0 && r.height === innerHeight && r.width === 260 && c.borderTopLeftRadius === '0px' && c.backdropFilter === 'none' && getComputedStyle(document.body).backgroundImage === 'none'; })()"))
    pg.fill("textarea", "Algum agente está travado?"); pg.keyboard.press("Enter"); pg.wait_for_selector("article p.k-meta", timeout=40000)
    pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=15000)
    item = pg.locator("aside button.k-item", has_text="Algum agente está travado?")
    confere("recarregar: volta na mesma conversa (rodada 5: a conversa tem endereço) e ela segue na lista", item.count() == 1 and pg.locator("article").count() == 1 and "#/conversa/s_" in pg.url)
    item.click(); pg.wait_for_timeout(300)
    confere("clicar na lista reabre a conversa com a resposta", pg.locator("article .k-md").count() == 1 and pg.locator("div.justify-end > p").inner_text() == "Algum agente está travado?")
    pg.keyboard.press("Control+Shift+O"); pg.wait_for_timeout(200)
    confere("Ctrl+Shift+O abre conversa nova", pg.locator("article").count() == 0 and pg.locator("header h1").inner_text() == "Nova conversa")
    # resposta que termina com a pessoa em outra tela: ponto de não lido na lateral, some ao abrir
    pg.fill("textarea", "O que está comigo no quadro?"); pg.keyboard.press("Enter"); pg.evaluate("location.hash = '#/motor'"); pg.wait_for_timeout(8000)  # rodada 6: o ponto vem da caixa do servidor, relida a cada 6 s
    ponto = pg.locator("aside [aria-label^='resposta nova']"); tinha = ponto.count()
    pg.locator("aside button.k-item", has_text="O que está comigo no quadro?").click(); pg.wait_for_timeout(400)
    confere("não lido: ponto aparece com a resposta pronta em outra tela e some ao abrir", tinha == 1 and ponto.count() == 0, f"{tinha}")
    pg.go_back(); pg.wait_for_timeout(300); voltou = pg.url.endswith("#/motor"); pg.locator("header button[aria-label=Avançar]").click(); pg.wait_for_timeout(300)
    confere("voltar e avançar andam pelas telas visitadas", voltou and "#/conversa/s_" in pg.url)  # rodada 5: o endereço leva o id da conversa
    pg.keyboard.press("Control+,"); pg.wait_for_timeout(300); confere("Ctrl+, abre Configurações", "#/config" in pg.url); pg.go_back(); pg.wait_for_timeout(300)
    # rodada 5: o menu do rodapé deixou de existir (cada item ficou num endereço só; INVENTARIO, "O que deixou de existir e o que o substitui")
    confere("rodapé da lateral: sem menu; só o estado do motor e a engrenagem das Configurações", pg.locator("aside button[aria-haspopup=menu]").count() == 0 and pg.locator("aside button[aria-label=Configurações]").count() == 1)
    # rodada 6: o medidor virou "Contexto e uso" (6 linhas: contexto, limiares, conversa, velocidade, placa, memória) e divide a linha com modelo e permissão
    pg.locator("button[aria-label^='Contexto da conversa']").click(); uso = pg.locator("[role=dialog][aria-label='Contexto e uso'] dt").count(); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    confere("medidor de contexto e uso abre com 6 linhas e fecha no Esc", uso == 6 and pg.locator("[role=dialog][aria-label='Contexto e uso']").count() == 0)
    pg.keyboard.press("Control+b"); pg.wait_for_timeout(200); sem = pg.locator("aside").count() == 0; pg.keyboard.press("Control+b"); pg.wait_for_timeout(200)
    confere("Ctrl+B recolhe e mostra a lateral", sem and pg.locator("aside").count() == 1)
    pg.locator("aside section[aria-label='Precisa de você'] button").click(); pg.wait_for_timeout(300)
    confere("'Precisa de você' leva à Hoje", pg.url.endswith("#/hoje") and pg.locator("header h1").inner_text() == "Precisa de você")
    # preferências: aplicam na hora e sobrevivem a recarregar
    pg.locator("aside button[aria-label=Configurações]").click(); pg.wait_for_timeout(500)
    pg.get_by_role("radio", name="16").click(); pg.get_by_role("radio", name="Claro").click(); pg.get_by_role("radio", name="Compacta").click()
    est = lambda: pg.evaluate("[getComputedStyle(document.body).fontSize, document.documentElement.classList.contains('dark'), getComputedStyle(document.querySelector('header')).height]")
    antes = est(); pg.reload(); pg.wait_for_timeout(1200)
    confere("texto 16, tema claro e densidade compacta valem na hora e depois de recarregar", antes == ["16px", False, "38px"] and est() == antes, str(antes))
    pg.fill("input[aria-label='Buscar nas configurações']", "versao"); pg.wait_for_timeout(200)
    confere("busca das configurações acha a seção sem acento", pg.locator("nav[aria-label='Seções das configurações'] a").all_inner_texts() == ["Plugins", "Sobre e versão"])  # rodada 10: a seção nova "Plugins" também fala de versão (a das integrações)
    pg.goto(f"{B}/#/config/conversa"); pg.wait_for_timeout(500); pg.get_by_role("radio", name="Quebra linha").click(); pg.get_by_role("radio", name="Precisa de você").click()
    pg.goto("about:blank"); pg.goto(B); pg.wait_for_timeout(1200)
    confere("tela inicial escolhida (Hoje) vale ao abrir sem endereço", pg.url.endswith("#/hoje"))
    pg.goto(f"{B}/#/conversa"); pg.wait_for_selector("textarea:not([disabled])"); pg.fill("textarea", "linha 1"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    confere("'Enter quebra linha': Enter não envia", pg.locator("div.justify-end > p").count() == 0 and "\n" in pg.input_value("textarea"))
    pg.keyboard.press("Control+Enter"); pg.wait_for_selector("article p.k-meta", timeout=40000)
    confere("'Enter quebra linha': Ctrl+Enter envia", pg.locator("div.justify-end > p").count() == 1)
    # estado antigo ou torto não sombreia o novo
    pg.evaluate("localStorage.setItem('koema_prefs_v1', JSON.stringify({tema: 'roxo', fonte: 99, enter: 'envia'}))"); pg.reload(); pg.wait_for_timeout(1000)
    confere("valor inválido guardado cai no padrão (escuro, 14 px)", est()[:2] == ["14px", True])
    pg.goto(f"{B}/#/atualizacoes"); pg.wait_for_timeout(1200)
    confere("endereço antigo #/atualizacoes cai em Configurações > Sobre e versão", pg.url.endswith("#/config/sobre") and pg.locator("main h2").first.inner_text() == "Sobre e versão")
    # apagar conversa pede confirmação
    # rodada 7: conversa do harness tem "Tirar da lista" e "Apagar de verdade…"; nesta instância SÓ LEITURA as duas são recusadas (a prova de que
    # tiram e apagam está em teste/rodada7.py, bloco A5, e a volta em teste/rodada8.py). Aqui fica: o diálogo, o foco e a recusa.
    pg.goto(f"{B}/#/conversa"); pg.wait_for_timeout(800)  # rodada 5: Configurações é área própria, sem a lateral do app
    n = pg.locator("aside .group\\/c").count(); pg.locator("aside .group\\/c").first.hover(); pg.locator("aside .group\\/c button[title='Tirar da lista ou apagar']").first.click(); pg.wait_for_timeout(300)
    foco = pg.evaluate("document.activeElement.textContent"); pg.get_by_role("button", name="Tirar da lista", exact=True).click(); pg.wait_for_timeout(600)
    confere("tirar conversa da lista: foco nasce em Cancelar; em instância só leitura o servidor recusa e a lista fica igual", foco == "Cancelar" and pg.locator("aside .group\\/c").count() == n and pg.get_by_text("só de verificação").count() >= 1)
    cel = b.new_page(viewport={"width": 390, "height": 844})
    for t in ["conversa", "hoje", "config/aparencia", "config/atalhos", "config/sobre", "config/whatsapp"]:
        cel.goto(f"{B}/#/{t}"); cel.wait_for_timeout(1300)
        confere(f"390 px sem rolagem horizontal: {t}", cel.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    cel.goto(f"{B}/#/conversa"); cel.wait_for_timeout(900); cel.locator("header button[aria-label^='Abrir a lateral']").click(); cel.wait_for_timeout(300)
    gav = cel.locator("aside.fixed")
    aberta = gav.count() == 1 and gav.get_by_text("Recentes").is_visible() and gav.locator("button[aria-label=Configurações]").is_visible()
    gav.locator("nav[aria-label=Telas] button", has_text="WhatsApp").click(); cel.wait_for_timeout(400)
    confere("janela estreita: a lateral abre como gaveta (recentes, WhatsApp, configurações) e fecha ao escolher", aberta and gav.count() == 0 and cel.url.endswith("#/canais"))
    # a casca não se seleciona; o conteúdo sim
    pg.goto(f"{B}/#/hoje"); pg.wait_for_timeout(1200)
    confere("seleção: casca não selecionável, conteúdo selecionável, cursor padrão nos botões da casca", pg.evaluate("getComputedStyle(document.querySelector('aside p')).userSelect === 'none' && getComputedStyle(document.querySelector('main')).userSelect === 'text' && getComputedStyle(document.querySelector('aside button')).cursor === 'default'"))
    b.close()
print("FALHAS:", falhas or "nenhuma"); sys.exit(1 if falhas else 0)
