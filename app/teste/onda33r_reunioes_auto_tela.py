"""Onda 33r (item 2/3) · modo automático de Reuniões, na tela: liga o modo, o sinal de mentira (rota só-de-ensaio
`/api/k/reunioes/auto/simular`) faz o detector de verdade confirmar e gravar sozinho (`servidor/reunioes_auto/*`,
sem mock — só o sinal de entrada é fingido), aparece o aviso sem roubar o foco, "Parar" vira reunião na lista; os
três modos (desligado/perguntar/sempre); "não gravar esta". Microfone de mentira do Chrome
(`--use-fake-device-for-media-stream`, via `midia_falsa=True`) só porque ligar o "sentido Microfone" (o mesmo
consentimento que "Gravar" usa, exigido pelo painel) passa por getUserMedia de verdade no Chrome — a GRAVAÇÃO desta
rodada em si é inteiramente do lado do servidor (pw-record, Linux) e nunca passa pelo navegador; a prova REAL disso
é `teste/reunioes_auto_pipewire_teste.mjs`, não esta tela. Molde: teste/onda32r_reunioes_tela.py (fotos/confere) e
teste/onda30r_reunioes_tela.py. Portas próprias: 3404 (ponte), 3405 (motor de mentira, não usado aqui), 9664 (CDP).

`confirmaS`/`semMicS` ficam nos padrões de produção (8s / 60s — `servidor/koema-ui.mjs` não expõe override por
env): por isso os `espera(...)` abaixo usam folga generosa (o detector só tiquinha a cada 5s,
`REUNIOES_AUTO.iniciar()` padrão) — confirmar pode levar até ~13s reais. Nunca espera os 60s de semMicS: o teste usa
o botão "Parar" (controle manual, já prova que o fim funciona) em vez de aguardar o auto-stop por tempo — isso já
está provado à parte (teste unitário com N encolhido + prova real do PipeWire).

Uso:
  R10_DIR=<pasta curta> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<pasta/prints> python3 teste/onda33r_reunioes_auto_tela.py
"""
import re

import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3404, 3405, 9664
T.B = f"http://127.0.0.1:{T.PONTE}"


def liga_microfone(pg, espera):
    pg.goto(f"{T.B}/#/config/sentidos")
    pg.get_by_role("switch", name=re.compile("Microfone", re.I)).click()
    pg.get_by_role("alertdialog").wait_for()
    pg.get_by_role("button", name="Ligar microfone").click()
    espera(lambda: pg.get_by_role("switch", name=re.compile("Microfone", re.I)).get_attribute("aria-checked") == "true", 10)


with T.ensaio("onda33r_auto", inspeciona_casa=False, midia_falsa=True) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=((1280, 820), (768, 1024), (390, 844)), **k)

    liga_microfone(pg, espera)
    pg.goto(f"{T.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()

    # ---------- painel: nasce desligado, modos aparecem só depois de abrir, ficam travados sem o sentido Microfone ----------
    estado0 = e.api("reunioes/auto/estado")[1]
    confere("modo automático nasce DESLIGADO (padrão de fábrica)", estado0["config"]["modo"] == "desligado", estado0)
    pg.get_by_role("button", name="Gravação automática").click()
    pg.get_by_role("radio", name="Desligado").wait_for()
    confere("texto do consentimento explica o que liga (mic + som do computador; nada sai do computador)",
            "nada sai deste computador" in pg.locator(".reuniao-auto-config-corpo").inner_text().lower())
    foto("painel_fechado_vs_aberto")

    # ---------- modo "sempre": o sinal de mentira (mic) faz o detector confirmar e gravar sozinho ----------
    pg.get_by_role("radio", name="Gravar sempre").click()
    confere("modo salvo (rota de configurar, não só UI otimista)", espera(lambda: e.api("reunioes/auto/estado")[1]["config"]["modo"] == "sempre", 5))
    st, body = e.api("reunioes/auto/simular", {"mic": True})
    confere("rota de ensaio aceitou o sinal de mentira (mic=true)", st == 200, body)
    confere("item 2: sinal ativo por tempo suficiente faz o detector GRAVAR sozinho (sem clicar em nada)",
            espera(lambda: pg.locator(".reuniao-auto-gravando").count() == 1, 20))
    confere("aviso de gravação não rouba o foco (não é <dialog>/alertdialog)", pg.get_by_role("alertdialog").count() == 0)
    foto("gravando_sozinho")

    pg.get_by_role("button", name="Parar").click()
    confere("item 2: 'Parar' leva direto pra página da reunião (mesmo caminho de sempre)",
            espera(lambda: pg.get_by_role("article", name="Página da reunião").count() == 1, 15))
    confere("título automático (sem app de chamada detectado nesta rodada, nome genérico)", "Reunião automática" in pg.locator(".reuniao-titulo h1").inner_text())
    # as duas trilhas de ensaio (WAV_VAZIO) viram o MESMO texto simulado (tamanho do stub é igual nas duas) — a
    # remoção de eco (servidor/reunioes_auto/eco.mjs) enxerga isso como eco e funde pra 1 fala só, sob "Outros".
    espera(lambda: pg.get_by_role("button", name=re.compile(r"Transcrição \(\d+ fala")).count() == 1, 15)
    foto("reuniao_automatica_criada")
    pg.get_by_role("button", name="Fechar reunião").click()
    e.api("reunioes/auto/simular", {"mic": False})
    confere("sinal de mentira desligado entre os blocos (não vaza pro próximo)", espera(lambda: e.api("reunioes/auto/estado")[1]["estado"] == "ocioso", 10))
    # fechar a reunião volta a lista — o painel (com os modos) é remontado fechado; reabre pro próximo bloco
    pg.get_by_role("button", name="Gravação automática").click()
    pg.get_by_role("radio", name="Desligado").wait_for()

    # ---------- "não gravar esta": corta ANTES de começar a gravar, sinal continua ligado ----------
    e.api("reunioes/auto/simular", {"mic": True})
    confere("item 3: sinal ligado começa 'confirmando' (ainda não gravando)", espera(lambda: pg.locator(".reuniao-auto-faixa").count() == 1 and pg.locator(".reuniao-auto-gravando").count() == 0, 8))
    foto("confirmando_antes_de_gravar")
    pg.get_by_role("button", name="Não gravar esta").click()
    confere("item 3: 'não gravar esta' tira o aviso da tela", espera(lambda: pg.locator(".reuniao-auto-faixa").count() == 0, 5))
    pg.wait_for_timeout(9000)  # passa do confirmaS (8s) de propósito: com o sinal ainda ligado, não pode voltar a gravar
    confere("item 3: com o sinal ainda ligado, NÃO volta a gravar sozinho (recusa vale pra esta chamada)", pg.locator(".reuniao-auto-gravando").count() == 0)
    e.api("reunioes/auto/simular", {"mic": False})
    espera(lambda: e.api("reunioes/auto/estado")[1]["estado"] == "ocioso", 10)

    # ---------- modo "perguntar": pede confirmação antes de gravar ----------
    pg.get_by_role("radio", name="Perguntar a cada chamada").click()
    confere("modo 'perguntar' salvo", espera(lambda: e.api("reunioes/auto/estado")[1]["config"]["modo"] == "perguntar", 5))
    e.api("reunioes/auto/simular", {"mic": True})
    confere("item 3: modo 'perguntar' mostra a pergunta (nunca grava sem confirmar)", espera(lambda: pg.get_by_role("alert").filter(has_text=re.compile("gravar esta reunião", re.I)).count() == 1, 20))
    confere("ainda não gravou (perguntando ≠ gravando)", pg.locator(".reuniao-auto-gravando").count() == 0)
    foto("perguntando")
    pg.get_by_role("alert").get_by_role("button", name="Gravar").click()  # o aviso tem o seu próprio "Gravar"; a página também tem um
    confere("item 3: confirmar a pergunta começa a gravar", espera(lambda: pg.locator(".reuniao-auto-gravando").count() == 1, 10))
    pg.get_by_role("button", name="Parar").click()
    espera(lambda: pg.get_by_role("article", name="Página da reunião").count() == 1, 15)
    pg.get_by_role("button", name="Fechar reunião").click()
    e.api("reunioes/auto/simular", {"mic": False})
    espera(lambda: e.api("reunioes/auto/estado")[1]["estado"] == "ocioso", 10)
    pg.get_by_role("button", name="Gravação automática").click()
    pg.get_by_role("radio", name="Desligado").wait_for()

    # ---------- modo "desligado": sinal ligado não faz nada ----------
    pg.get_by_role("radio", name="Desligado").click()
    confere("modo 'desligado' salvo", espera(lambda: e.api("reunioes/auto/estado")[1]["config"]["modo"] == "desligado", 5))
    e.api("reunioes/auto/simular", {"mic": True})
    pg.wait_for_timeout(9000)
    confere("item 3: modo desligado — sinal ligado não mostra aviso nem grava", pg.locator(".reuniao-auto-faixa").count() == 0)
    e.api("reunioes/auto/simular", {"mic": False})
    foto("desligado_sinal_ligado_nao_reage")

    # ---------- "nunca gravar quando o programa for": lista persiste (painel já está aberto desde o início) ----------
    pg.get_by_role("checkbox", name="Zoom").click()
    confere("programa proibido persiste no servidor", espera(lambda: "zoom" in e.api("reunioes/auto/estado")[1]["config"]["programas_proibidos"], 5))
    pg.get_by_role("checkbox", name="Zoom").click()

    # ---------- aviso pronto para colar no chat ----------
    pg.get_by_role("button", name="Copiar aviso para o chat da reunião").click()
    confere("botão muda pra confirmar que copiou", espera(lambda: "copiado" in pg.get_by_role("button", name=re.compile("copiado", re.I)).inner_text().lower(), 5))

    confere("vozes: a tela já avisa em uma linha que o nome fica só neste computador e pode ser apagado",
            "só neste computador" in pg.locator(".reuniao-auto-config-corpo").inner_text().lower() and "apagar" in pg.locator(".reuniao-auto-config-corpo").inner_text().lower())
    foto("painel_completo")

T.fim()
