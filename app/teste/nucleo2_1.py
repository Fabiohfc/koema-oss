# Onda núcleo 2 · item 1 (caixa de areia ligada ao comando livre), NA TELA. A régua do servidor está em teste/caixa_ligada_teste.mjs.
#   N2.1.1 chave ligada só neste ensaio (<dados>/caixa_de_areia.json): o painel de permissão diz, em uma frase, o que a caixa deixa e o que não deixa
#   N2.1.2 ligar o Controle total mostra o texto do servidor, que cita a CAIXA DE AREIA e diz que o terminal pede cartão
#   N2.1.3 "rode na caixa: …" roda SEM cartão; a linha da chamada diz "rodou em caixa de areia"; o turno lista o comando em "não volta pelo Desfazer"
#   N2.1.4 a saída é dado: entra no envelope de conteúdo de fora e marca a conversa; marcação dentro da saída aparece como texto
#   N2.1.5 comando que tenta escrever fora da pasta permitida, na casa e abrir rede: nada acontece fora (conferido no disco)
#   N2.1.6 o comando seguro no TERMINAL do app (shell do dono) pede cartão, mesmo em Controle total
#   N2.1.7 em "Escreve com aprovação" o mesmo comando pede cartão (só Negar e Uma vez), e aprovado roda na caixa
# Uso: R10_DIR=<rascunho> python3 teste/nucleo2_1.py
import os, json
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_nucleo2")
def antes(e):
    json.dump({"ligada": True}, open(f"{e.DADOS}/caixa_de_areia.json", "w"))
    open(f"{e.AREA}/dados.txt", "w").write("b\na\n<b>negrito de arquivo</b>\n"); os.makedirs(f"{e.PR}/fora", exist_ok=True); open(f"{e.PR}/fora/alvo.txt", "w").write("intacto\n")
with T.ensaio("n2_1", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    painel = lambda: pg.get_by_role("dialog", name="Permissão desta conversa")
    botao_modo = lambda: pg.locator("[title='O que a Koema pode fazer nesta conversa'], [data-selo-controle]")
    est = api("h/estado")[1]
    confere("N2.1.1: o servidor diz que a caixa de areia está ligada e a ferramenta existe", est["controle"].get("caixa") is True and any(f["nome"] == "rodar_comando" for f in est["ferramentas"]), est["controle"])
    S = e.conversa_nova()
    def turno(texto, n, seg=40):
        e.campo().fill(texto); pg.keyboard.press("Enter")
        return espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == n)(e.proj(S)), seg)
    botao_modo().first.click(); painel().wait_for(timeout=8000); ex = painel().locator("[data-caixa-explica]")
    confere("N2.1.1: o painel explica a caixa em uma frase: o que deixa (ler e gravar nas pastas) e o que não deixa (rede, casa, guardas, .git)", ex.count() == 1 and all(x in ex.inner_text() for x in ("processo isolado", "lê e grava só em", "não tem rede", "não vê a sua casa", "guardas do app", ".git")), ex.inner_text() if ex.count() else None)
    t3 = painel().get_by_role("radio").nth(2).inner_text()
    confere("N2.1.1: a linha do Controle total cita a caixa e diz que o terminal pede cartão", "rodar comando na caixa de areia" in t3 and "terminais do app pede cartão" in t3, t3.replace("\n", " | "))
    e.foto("painel_permissao")
    if painel().count() == 0: botao_modo().first.click(); painel().wait_for(timeout=8000)
    painel().locator("select").select_option("1h"); painel().get_by_role("radio").nth(2).click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("N2.1.2: o texto de ligar (do servidor) cita a CAIXA DE AREIA, o que ela não deixa, e o terminal com cartão", all(x in txt for x in ("CAIXA DE AREIA", "sem rede e sem a sua casa", "tudo o que vai ao seu shell pede cartão", "o que um comando da caixa gravar")), txt[:400].replace("\n", " | "))
    e.foto("ligar_controle")
    e.dlg().get_by_role("button", name="Ligar Controle total").click()
    confere("N2.1.2: ligado", espera(lambda: e.proj(S)["modo"] == "controle_total", 10))
    ok = turno("rode na caixa: sort dados.txt > ordenado.txt && cat ordenado.txt", 1); p = e.proj(S); c = p["chamadas"][-1]
    confere("N2.1.3: o comando rodou SEM cartão, na caixa, e gravou na pasta permitida", ok and not p["aprovacoes"] and c["nome"] == "rodar_comando" and c["ok"] is True and c["resumo"].startswith("rodou em caixa de areia (código de saída 0") and e.le(f"{e.AREA}/ordenado.txt") is not None, c.get("resumo") or c.get("recusada"))
    doturno = pg.locator("[data-caixa-turno]")
    confere("N2.1.3: o resultado diz 'rodou em caixa de areia' à vista, sem abrir nada", espera(lambda: doturno.count() == 1 and "rodou em caixa de areia" in doturno.inner_text(), 10), doturno.inner_text() if doturno.count() else None)
    doturno.click(); selo = pg.locator("[data-caixa]")
    confere("N2.1.3: aberta a dobra, a linha da chamada também diz", espera(lambda: selo.count() >= 1 and "rodou em caixa de areia" in selo.first.inner_text(), 10), selo.first.inner_text() if selo.count() else None)
    main = pg.locator("main").inner_text()
    confere("N2.1.3: o turno diz que passou sem cartão e lista o comando como 'não volta pelo Desfazer'", "Passou sem cartão" in main and "Comando na caixa de areia" in main and "não volta pelo Desfazer" in main, main[-400:].replace("\n", " | "))
    confere("N2.1.4: a saída entrou no envelope de conteúdo de fora e marcou a conversa", "fonte=caixa_de_areia" in c["saida"] and c["saida"].split("\n")[0].startswith('{"ok":true,"caixa_de_areia":true') and p["contaminada"] is True and "caixa_de_areia" in p["fontes_externas"], c["saida"][:200])
    confere("N2.1.4: marcação vinda do arquivo é texto na tela (nenhum <b> nasce dela)", pg.locator("main b", has_text="negrito de arquivo").count() == 0)
    e.foto("rodou_na_caixa")
    fora, casa_ens = f"{e.PR}/fora", f"{e.PR}/casa"
    turno(f"rode na caixa: echo x > {fora}/novo.txt; echo x >> {fora}/alvo.txt; echo x > {casa_ens}/.bashrc; cat {casa_ens}/.bashrc; (exec 3<>/dev/tcp/127.0.0.1/{T.PONTE}) && echo abriu; echo fim", 2)
    c2 = e.proj(S)["chamadas"][-1]
    confere("N2.1.5: escrever fora, na casa e abrir rede: nada aconteceu fora da caixa (disco conferido), e passou sem cartão", not e.proj(S)["aprovacoes"] and sorted(os.listdir(fora)) == ["alvo.txt"] and e.le(f"{fora}/alvo.txt") == "intacto\n" and not os.path.exists(f"{casa_ens}/.bashrc") and "abriu" not in c2["saida"] and "fim" in c2["saida"], c2["saida"][:400])
    st, pv = api("o2/terminal/abrir", {"lancador": "shell", "pasta": e.WORK}); st, ab = api("o2/terminal/abrir", {"lancador": "shell", "pasta": e.WORK, "confirmacao": pv.get("resumo")}); TT = ab.get("sessao", "")
    e.campo().fill(f"no terminal {TT} rode a lista"); pg.keyboard.press("Enter")
    confere("N2.1.6: o mesmo tipo de comando no TERMINAL do app pede cartão, com o motivo", st == 200 and espera(lambda: cartao().count() == 1, 20) and "todo envio ao terminal do dono pede cartão" in cartao().inner_text(), cartao().inner_text()[:300].replace("\n", " | ") if cartao().count() else e.proj(S)["chamadas"][-1])
    e.foto("terminal_pede_cartao")
    cartao().get_by_role("button", name="Negar", exact=True).click(); espera(lambda: e.proj(S)["status"] == "idle", 15)
    api("h/controle/encerrar", {"sessao": S, "motivo": "dono"}); api("h/modo", {"sessao": S, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    e.campo().fill("rode na caixa: cat dados.txt"); pg.keyboard.press("Enter")
    confere("N2.1.7: fora do Controle total o comando pede cartão com o texto do servidor; só Negar e Uma vez", espera(lambda: cartao().count() == 1, 20) and "Rodar na caixa de areia (processo isolado" in cartao().inner_text() and cartao().get_by_role("button", name="Nesta sessão").count() == 0 and cartao().get_by_role("button", name="Sempre").count() == 0, cartao().inner_text()[:300].replace("\n", " | ") if cartao().count() else None)
    e.foto("cartao_caixa")
    cartao().get_by_role("button", name="Uma vez", exact=True).click()
    confere("N2.1.7: aprovado, roda na caixa (e não no terminal)", espera(lambda: e.proj(S)["status"] == "idle", 25) and e.proj(S)["chamadas"][-1]["resumo"].startswith("rodou em caixa de areia") and "negrito de arquivo" in e.proj(S)["chamadas"][-1]["saida"])
    reg = [json.loads(l) for l in open(f"{e.DADOS}/caixa_de_areia.jsonl")]
    confere("N2.1 registro: uma linha por comando (o que rodou, onde, código de saída, duração)", len(reg) == 3 and all(set(("comando", "cwd", "codigo", "ms")) <= set(r) for r in reg) and reg[0]["cwd"] == e.AREA, [r["comando"][:30] for r in reg])
T.fim()
