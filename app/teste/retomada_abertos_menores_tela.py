"""Retomada 18/11 · os 3 abertos menores do percurso do time, na TELA, versão do time (portátil):
(1) Sobre e versão não mostra o "serviço central" (só existe no computador do dono);
(2) a Sala em construção não fala em "dono" para o time;
(3) Cofre, Conectores e Personalizar › Conexões (com "Adicionar" aberto) não mostram "MCP" nem "JSON" no texto.
Motor sintético (sem rede). Uso: R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/retomada_abertos_menores_tela.py
"""
import json
import os
import re
import shutil
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3481, 3482, 9741
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
JARGAO = re.compile(r"\b(MCP|JSON)\b")


def antes(e):
    os.makedirs(f"{e.PR}/bin", exist_ok=True)
    for programa in ("node", "python3", "git", "tmux", "sh", "bash", "uname", "which", "env"):
        real = shutil.which(programa)
        if real: os.symlink(real, f"{e.PR}/bin/{programa}")


with T.ensaio("abertos_menores", antes=antes, portatil=True, inspeciona_casa=False, amb={
    "PATH": "{PR}/bin", "KOEMA_ASSINATURAS_BASE": "{PR}/assinaturas",
    "KOEMA_PRIMEIRA_MOTORES": json.dumps([{"id": "am", "nome": "Motor desta máquina", "base": f"http://127.0.0.1:{T.MOTOR}/v1"}]),
}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)  # noqa: E731
    corpo = lambda: pg.locator("main").inner_text()  # noqa: E731
    # primeiro acesso, o mínimo para chegar ao app
    pg.wait_for_selector("[data-primeira=boas-vindas]", timeout=15000)
    pg.get_by_role("button", name="Começar", exact=True).click()
    pg.wait_for_selector("[data-maquina]", timeout=20000); pg.get_by_role("button", name="Continuar", exact=True).click()
    if espera(lambda: pg.locator("[data-memorias]").count() > 0, 10): pg.get_by_role("button", name="Continuar", exact=True).click()
    pg.wait_for_selector("[data-primeira=motor]", timeout=15000)
    pg.get_by_role("button", name="Usar Motor desta máquina", exact=True).click()
    espera(lambda: pg.locator("[data-teste]").count() > 0, 30)
    for _ in range(4):
        if pg.get_by_role("button", name="Ir para a conversa", exact=True).count(): break
        if pg.get_by_role("button", name="Continuar", exact=True).count(): pg.get_by_role("button", name="Continuar", exact=True).click(); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name="Ir para a conversa", exact=True).click(); pg.wait_for_timeout(1500)

    def vai(rota, espera_txt=None):
        pg.goto(f"{T.B}/#/{rota}"); pg.wait_for_timeout(3000)
        if espera_txt: espera(lambda: espera_txt in corpo(), 15)
        return corpo()

    # (1) Sobre
    t = vai("config/sobre", "Esta interface"); foto("1_sobre_time")
    confere("(1) Sobre no time: sem o bloco do serviço central", "serviço central" not in t.lower(), t[:400])
    confere("(1) Sobre no time: a parte desta interface continua", "Esta interface" in t)
    # (2) Sala
    t = vai("agentes", "em construção")
    if "em construção" not in t.lower():
        pg.get_by_text("Sala", exact=True).first.click(); pg.wait_for_timeout(2000); t = corpo()
    foto("2_sala_time")
    confere("(2) Sala no time: diz que está em construção", "em construção" in t.lower(), t[:300])
    confere("(2) Sala no time: não fala em 'dono'", "dono" not in t.lower(), t[:300])
    # (3) jargão
    for rota, nome, marca in (("config/cofre", "Cofre", "Cofre"), ("config/conectores", "Conectores", "Conectores"),
                              ("config/personalizar?aba=conexoes&sub=seus", "Personalizar › Conexões", "Personalizar")):
        t = vai(rota, marca); foto(f"3_{re.sub(r'\W+', '_', nome)}")
        achado = sorted(set(JARGAO.findall(t)))
        confere(f"(3) {nome}: sem 'MCP'/'JSON' no texto da tela", not achado, achado)
    adicionar = pg.get_by_role("button", name=re.compile(r"^Adicionar", re.I))
    if adicionar.count():
        adicionar.first.click(); pg.wait_for_timeout(1500); foto("3_personalizar_adicionar")
        t = corpo(); achado = sorted(set(JARGAO.findall(t)))
        confere("(3) Personalizar › Adicionar conexão aberto: sem 'MCP'/'JSON'", not achado, achado)
    else:
        confere("(3) Personalizar › Conexões tem o botão Adicionar", False, corpo()[:300])
