"""Onda 32m · "o que fizemos hoje" com o Claude Code REAL (molde de teste/onda29_caminho_real_tela.py): a ponte, a casa
e os dados do app são de ensaio; o programa de assinatura é o Claude Code de verdade desta máquina, por um atalho.
Só texto SINTÉTICO (os 8 fatos plantados abaixo) vai para a nuvem — nada do cofre real do dono.
Precisa de rede: NÃO rodar dentro de `unshare -rn`.
Uso: R10_DIR=<rascunho curto> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda32m_memoria_dia_real_tela.py
"""
import datetime
import os
import shutil
import stat
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3454, 3455, 9714
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
CASA_REAL = os.environ.get("KOEMA_TESTE_CASA_REAL", "/home/usuario")
CLAUDE_REAL = shutil.which("claude", path=f"{CASA_REAL}/.local/bin") or f"{CASA_REAL}/.local/bin/claude"
ATALHO = f"#!/bin/sh\nHOME='{CASA_REAL}' exec '{CLAUDE_REAL}' \"$@\"\n"

HOJE = datetime.date.today().isoformat()
ONTEM = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
ANTEONTEM = (datetime.date.today() - datetime.timedelta(days=2)).isoformat()
# 6 fatos de HOJE (cada um com uma palavra única, fácil de contar na resposta) + 2 de OUTRO DIA (não podem aparecer).
HOJE_FATOS = [
    ("Fechamento da margem", "fechamos a margem de outubro corrigindo o rateio de P&D (achado GLIPTONA-14)"),
    ("Tie-out do razão", "o tie-out do razão bateu depois de tirar um estorno duplicado (achado MANIVELA-22)"),
    ("Reunião de churn", "na reunião de churn ficou definido medir em ARR, não em contrato (achado TORRANTE-33)"),
    ("Regra de P&D", "fixamos a regra: P&D divide por peso de receita, não por cliente (achado ESFINGE-44)"),
    ("Split Aurora", "decidimos que o split Plataforma x Aurora só vale a partir de 2025 (achado OBLIQUO-55)"),
    ("Câmbio da planilha mestra", "achamos a célula de câmbio errada (valor 1) na planilha mestra (achado VENTANIA-66)"),
]
OUTRO_DIA_FATOS = [
    ("Budget 2027", ONTEM, "revisamos o budget 2027 com o FP&A (achado CARAMUJO-77, de ONTEM)"),
    ("Targets de gestores", ANTEONTEM, "fixamos o formato de targets por país (achado FOGUETE-88, de ANTEONTEM)"),
]


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(ATALHO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    for i, (titulo, fato) in enumerate(HOJE_FATOS):
        Path(e.HUB, f"nota_hoje_real_{i}.md").write_text(
            f"---\ndate: {HOJE}\ntags: [project]\nname: \"{titulo}\"\ndescription: \"{titulo} (hoje)\"\n---\n"
            f"# {titulo}\n\n**Why:** {fato}.\n**How to apply:** manter a decisão registrada nesta nota.\n")
    for i, (titulo, data, fato) in enumerate(OUTRO_DIA_FATOS):
        Path(e.HUB, f"nota_outrodia_real_{i}.md").write_text(
            f"---\ndate: {data}\ntags: [project]\nname: \"{titulo}\"\ndescription: \"{titulo}\"\n---\n"
            f"# {titulo}\n\n**Why:** {fato}.\n**How to apply:** manter a decisão registrada nesta nota.\n")
    T.confere("preparo: o Claude Code real existe e o atalho é executável", os.path.exists(CLAUDE_REAL) and os.access(claude, os.X_OK), CLAUDE_REAL)


with T.ensaio("onda32m_memoria_dia_real", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    tecla = pg.keyboard
    corpo = lambda: pg.locator("main").inner_text()

    sA = e.conversa_nova()
    pg.get_by_title("Modelo desta conversa. Abrir para escolher: Automático, um modelo fixo, uma assinatura ou uma fonte").click()
    pg.wait_for_selector("text=Assinaturas", timeout=10000)
    confere("o Claude Code real aparece como assinatura conectada", espera(lambda: pg.get_by_role("radio", name="Claude Code", exact=False).count() == 1 and pg.get_by_role("radio", name="Claude Code", exact=False).is_enabled(), 30))
    pg.get_by_role("radio", name="Claude Code", exact=False).click()
    PERGUNTA = "oi koema, o que fizemos hoje o dia todo? liste cada achado plantado que você tiver na memória, com a palavra entre parênteses de cada um."
    e.campo().click(); tecla.type(PERGUNTA, delay=5); tecla.press("Enter")
    espera(lambda: len(corpo().split(PERGUNTA)[-1].strip()) > 20, 180)  # começou a responder
    confere("o Claude Code real TERMINOU de responder (não ficou travado nem deu erro)",
            espera(lambda: "está respondendo" not in corpo() and "Koema · pensando" not in corpo(), 180), corpo()[-600:])
    foto("resposta_real_o_que_fizemos_hoje")
    resposta = corpo().split(PERGUNTA)[-1]
    achados_hoje = ["GLIPTONA-14", "MANIVELA-22", "TORRANTE-33", "ESFINGE-44", "OBLIQUO-55", "VENTANIA-66"]
    citados = [a for a in achados_hoje if a.split("-")[0] in resposta]  # a palavra única basta: o modelo às vezes omite o número do código
    confere(f"cita pelo menos 4 dos 6 achados de HOJE (citou {len(citados)}: {citados})", len(citados) >= 4, resposta[-800:])
    for outro in ["CARAMUJO-77", "FOGUETE-88"]:
        confere(f"NÃO cita achado de outro dia ({outro})", outro not in resposta, resposta[-400:])
    confere("a resposta não inventa data: não cita 'ontem' nem 'anteontem' como se fosse hoje", not any(x in resposta.lower() for x in ["caramujo", "foguete"]))

T.fim()
