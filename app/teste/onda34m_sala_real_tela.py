"""Onda 34m · Sala com o Claude Code REAL (molde de teste/onda31s_sala_real_tela.py): colega "Revisor" por assinatura
(motor = Claude Code real desta máquina), e um fato sintético plantado no cofre. Prova que o colega da Sala agora
recebe a MESMA memória (sem a pergunta trazer o fato), falando como ELE MESMO, não como a Koema.
Precisa de rede: NÃO rodar dentro de `unshare -rn`. Só texto sintético vai para a nuvem.
Uso: R10_DIR=<rascunho curto> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda34m_sala_real_tela.py
"""
import os
import shutil
import stat
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3463, 3464, 9722
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
CASA_REAL = os.environ.get("KOEMA_TESTE_CASA_REAL", "/home/usuario")
CLAUDE_REAL = shutil.which("claude", path=f"{CASA_REAL}/.local/bin") or f"{CASA_REAL}/.local/bin/claude"
FATO = "a meta de visitas de novembro é 37 (MARCA-XYZ-34M-SALA)"
ATALHO = f"#!/bin/sh\nHOME='{CASA_REAL}' exec '{CLAUDE_REAL}' \"$@\"\n"


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(ATALHO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    Path(e.HUB, "nota_onda34m_sala.md").write_text("---\ntags: [reference]\ndate: 2026-11-18\n---\n# Metas de novembro\n\n" + FATO + "\n")
    T.confere("preparo: o Claude Code real existe e o atalho é executável", os.path.exists(CLAUDE_REAL) and os.access(claude, os.X_OK), CLAUDE_REAL)


with T.ensaio("onda34m_sala_real", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    tecla = pg.keyboard
    conversa = lambda: pg.locator("[data-falas]").inner_text()

    pg.goto(f"{T.B}/#/agentes/sala"); pg.wait_for_selector("main", timeout=15000)
    pg.get_by_role("button", name="Adicionar colega", exact=True).first.click()
    pg.wait_for_selector("[data-form-colega]", timeout=10000)
    campos = pg.locator("[data-form-colega] input")
    campos.nth(0).fill("revisor"); campos.nth(1).fill("Revisor")
    pg.locator("[data-form-colega] select").first.select_option("assinatura")
    campos.nth(2).fill("claude")
    pg.locator("[data-form-colega] textarea").fill("Revisa o que o dono pedir e responde com clareza, em poucas linhas.")
    pg.get_by_role("button", name="Salvar", exact=True).click()
    pg.wait_for_selector("[role=alertdialog]", timeout=8000); pg.get_by_role("alertdialog").get_by_role("button").last.click()
    confere("colega 'Revisor' cadastrado (motor = Claude Code real)", espera(lambda: any(c["id"] == "revisor" for c in e.api("sala/colegas")[1]["colegas"]), 10))

    pg.locator('aside[aria-label="Colegas da Sala"] button[aria-pressed]').filter(has_text="Revisor").first.click()
    pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=10000)
    PERGUNTA = "Qual é a meta de visitas de novembro? Responda só com o número, segundo o que você souber."
    e.campo().click(); tecla.type(PERGUNTA, delay=5); tecla.press("Enter")
    confere("o colega (Claude Code REAL) respondeu usando o fato do cofre (37), sem a pergunta trazer o número",
            espera(lambda: "37" in conversa().split(PERGUNTA)[-1], 120), conversa()[-600:])
    confere("a tela diz por onde respondeu (assinatura claude)", "respondeu por: assinatura claude" in conversa())
    foto("revisor_com_memoria")
    print("\n=== FALA DO COLEGA (para leitura humana) ===\n" + conversa().split(PERGUNTA)[-1][:800] + "\n=== FIM ===\n", flush=True)
