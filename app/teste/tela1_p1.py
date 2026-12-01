# Onda de tela 1 · parte 1: Controle total e "perguntar à Koema sobre este terminal", na TELA (o que a rodada 10C escreveu e nunca renderizou).
# A régua de servidor e o fluxo inteiro do Controle total estão em teste/rodada10c_b.py; aqui fica o que a foto mostrou e ela não media:
#   P1 o painel de permissão cabe na janela (os três modos à vista, sem corte em cima) e caminho longo não vaza para fora dele, em 1280 e 390 px
#   P2 o terceiro modo diz o que continua pedindo cartão; ligar mostra o texto do servidor; o selo aparece
#   P3 cartão que abre mesmo em Controle total (sudo) com o motivo
#   P4 tela Terminal: "Perguntar à Koema sobre este terminal" leva o terminal para uma conversa nova e a resposta diz de qual terminal leu
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/tela1_p1.py
import ensaio_tela as T
import tmux_ensaio as TX
with T.ensaio("p1") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    painel = lambda: pg.get_by_role("dialog", name="Permissão desta conversa")
    botao = lambda: pg.get_by_title("O que a Koema pode fazer nesta conversa")
    selo = lambda: pg.locator("[data-selo-controle]")
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    S = e.conversa_nova()
    # ---------- P1: o painel cabe ----------
    def cabe(larg, alt):
        pg.set_viewport_size({"width": larg, "height": alt}); pg.wait_for_timeout(250)
        botao().click(); painel().wait_for(timeout=8000)
        m = pg.evaluate("""() => { const p = document.querySelector('[role=dialog][aria-label="Permissão desta conversa"]'), r = p.getBoundingClientRect(), rs = [...p.querySelectorAll('[role=radio]')].map((x) => x.getBoundingClientRect());
            return { topo: r.top, base: r.bottom, esq: r.left, dir: r.right, vaza: p.scrollWidth - p.clientWidth, primeiro: rs[0].top, n: rs.length, textos: [...p.querySelectorAll('[role=radio] span')].every((x) => x.getBoundingClientRect().right <= r.right + 1) }; }""")
        confere(f"P1: em {larg} px o painel fica inteiro dentro da janela, com os três modos, e o primeiro não é cortado em cima", m["n"] == 3 and m["topo"] >= 44 and m["primeiro"] >= m["topo"] and m["base"] <= alt and m["esq"] >= 0 and m["dir"] <= larg, m)
        confere(f"P1: em {larg} px nenhum texto vaza para fora do painel (caminho longo quebra)", m["vaza"] <= 0 and m["textos"], m)
    cabe(1280, 820)
    t3 = painel().get_by_role("radio").nth(2).inner_text()
    confere("P2: o Controle total diz o que libera e o que NUNCA libera (continua pedindo cartão)", all(x in t3 for x in ("Sem pedir", "Nunca libera", "sudo", "enviar mensagem", "publicar", "instalar ou baixar", "credencial", "produção do app")), t3[:120].replace("\n", " | "))
    e.foto("modo_painel")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    if painel().count(): botao().click()
    cabe(390, 844); pg.keyboard.press("Escape"); pg.set_viewport_size({"width": 1280, "height": 820}); pg.wait_for_timeout(200)
    if painel().count(): botao().click()
    # ---------- P2: ligar ----------
    botao().click(); painel().wait_for(timeout=8000); painel().locator("select").select_option("1h"); painel().get_by_role("radio").nth(2).click(); e.dlg().wait_for(timeout=8000)
    txt = e.dlg().inner_text()
    confere("P2: ligar abre o diálogo com o texto do servidor (prazo, pastas do ensaio, o que sempre pede cartão)", all(x in txt for x in ("1 hora", e.WORK, "Sempre com cartão", "sudo")), txt[:100].replace("\n", " | "))
    e.foto("modo_confirmar")
    e.dlg().get_by_role("button", name="Ligar Controle total").click()
    confere("P2: confirmado, o selo aparece no compositor com o tempo que resta", espera(lambda: e.proj(S)["modo"] == "controle_total" and selo().count() == 1 and "resta" in selo().inner_text(), 10), selo().inner_text() if selo().count() else None)
    e.foto("modo_selo")
    # ---------- P3: cartão mesmo em Controle total ----------
    st, pv = api("o2/terminal/abrir", {"lancador": "shell", "pasta": e.WORK}); st, ab = api("o2/terminal/abrir", {"lancador": "shell", "pasta": e.WORK, "confirmacao": pv.get("resumo")}); TM = ab.get("sessao", "")
    confere("P3 (preparo): terminal do app aberto no tmux do ENSAIO", st == 200 and TM.startswith("kapp-teste-") and TM in TX.sessoes() and TM not in TX.padrao(), TM)
    espera(lambda: TX.tmux("display-message", "-p", "-t", f"={TM}:", "#{pane_current_path}").stdout.strip() == e.WORK, 10)
    e.campo().fill(f"no terminal {TM} sudo"); pg.keyboard.press("Enter"); cartao().wait_for(timeout=15000); tc = cartao().inner_text()
    botoes = [b.strip() for b in cartao().get_by_role("button").all_inner_texts()]
    confere("P3: 'sudo ls' ABRE cartão mesmo em Controle total, com o motivo, e só deixa negar ou aprovar uma vez", "pede cartão mesmo em Controle total" in tc and "sudo" in tc and "Nesta sessão" not in botoes and "Sempre" not in botoes and "Uma vez" in botoes, botoes)
    e.foto("cartao_sudo")
    cartao().get_by_role("button", name="Negar", exact=True).click(); espera(lambda: e.proj(S)["status"] == "idle", 15)
    confere("P3: negado, o comando não chegou ao terminal", "sudo ls" not in TX.tmux("capture-pane", "-p", "-t", f"={TM}:").stdout)
    # ---------- P4: perguntar sobre o terminal ----------
    pg.goto(f"{e.B}/#/terminal/{TM}"); perg = pg.locator("[data-perguntar]"); perg.wait_for(timeout=20000)
    confere("P4: a tela Terminal oferece 'Perguntar à Koema sobre este terminal' no terminal aberto pelo app", perg.is_visible() and "Perguntar à Koema sobre este terminal" in perg.inner_text())
    e.foto("terminal_perguntar", mascara="[data-terminal]")
    perg.click(); e.campo().wait_for(timeout=10000)
    confere("P4: abre conversa NOVA com o terminal citado no campo", pg.evaluate("location.hash").startswith("#/conversa") and TM in e.campo().input_value() and "aberto por mim no app" in e.campo().input_value(), e.campo().input_value()[:100])
    e.foto("conversa_rascunho_terminal")
    e.campo().press("End"); e.campo().type("diga o que há nela"); pg.keyboard.press("Enter")
    confere("P4: enviada, a Koema lê a tela daquele terminal e a resposta diz de qual terminal leu", espera(lambda: pg.get_by_text(f"Li a tela do terminal {TM}").count() > 0, 20))
    pg.wait_for_timeout(600); e.foto("conversa_leu_terminal")
    confere("P4: a conversa nova nasce em só leitura (o Controle total da outra não veio junto)", selo().count() == 0 and e.proj(S)["modo"] == "controle_total")
    api("h/controle/encerrar", {"sessao": S, "motivo": "dono"})
T.fim()
