"""Caminho vivo com o motor DE VERDADE: o programa de assinatura é o Claude Code real desta máquina (logado na casa real),
chamado por um atalho; a ponte, a casa e os dados do app são de ensaio. Prova o que o teste com assinatura de mentira não
prova: que uma resposta real chega, usa a lembrança entregue e fica na lista de conversas.
Precisa de rede (o Claude Code fala com o serviço dele): NÃO rodar dentro de `unshare -rn`. Só texto sintético vai na conversa.
Uso: R10_DIR=<rascunho curto> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda29_caminho_real_tela.py
"""
import os
import shutil
import stat
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3411, 3412, 9671
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
CASA_REAL = os.environ.get("KOEMA_TESTE_CASA_REAL", "/home/usuario")
CLAUDE_REAL = shutil.which("claude", path=f"{CASA_REAL}/.local/bin") or f"{CASA_REAL}/.local/bin/claude"
FATO = "a colheita de soja fechou 12% acima do plano em outubro (NOTA-CAMINHO-REAL)"
ATALHO = f"#!/bin/sh\nHOME='{CASA_REAL}' exec '{CLAUDE_REAL}' \"$@\"\n"


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(ATALHO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    Path(e.HUB, "nota_caminho_real.md").write_text("---\ntags: [reference]\ndate: 2026-11-13\n---\n# Colheita de outubro\n\n" + FATO + "\n")
    T.confere("preparo: o Claude Code real existe e o atalho é executável", os.path.exists(CLAUDE_REAL) and os.access(claude, os.X_OK), CLAUDE_REAL)


with T.ensaio("caminho_real", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:  # motor local no ar, sem modelo carregado: o cenário do time
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    tecla = pg.keyboard
    corpo = lambda: pg.locator("main").inner_text()

    # 1 · assinatura real escolhida à mão + pergunta que depende da lembrança
    sA = e.conversa_nova()
    pg.get_by_title("Modelo desta conversa. Abrir para escolher: Automático, um modelo fixo, uma assinatura ou uma fonte").click()
    pg.wait_for_selector("text=Assinaturas", timeout=10000)
    confere("1: o Claude Code real aparece como assinatura conectada", espera(lambda: pg.get_by_role("radio", name="Claude Code", exact=False).count() == 1 and pg.get_by_role("radio", name="Claude Code", exact=False).is_enabled(), 30))
    foto("1_seletor")
    pg.get_by_role("radio", name="Claude Code", exact=False).click()
    e.campo().click(); tecla.type("Segundo as suas lembranças, quanto a colheita de soja ficou acima do plano em outubro? Responda em uma frase.", delay=5); tecla.press("Enter")
    confere("1: o Claude Code real respondeu usando a lembrança entregue (cita 12%)", espera(lambda: "12%" in corpo().split("Responda em uma frase.")[-1], 180), corpo()[-500:])
    foto("1_resposta_real_com_lembranca")
    pg.get_by_role("button", name="Opções", exact=False).click()
    memoria = pg.locator("[data-abre-memoria]")
    confere("1: contador de lembranças > 0", espera(lambda: memoria.count() == 1 and "0 lembranças" not in memoria.inner_text(), 10), memoria.inner_text() if memoria.count() else "sem botão")
    foto("1_contador")
    pg.keyboard.press("Escape")

    # 2 · Automático, sem modelo local: "oi" é respondido pelo Claude Code real; anexar ligado
    sB = e.conversa_nova()
    confere("2: anexar LIGADO em Automático sem modelo local", espera(lambda: pg.get_by_label("Anexar arquivo", exact=True).is_enabled(), 15))
    marcador = e.campo().get_attribute("placeholder") or ""
    confere("2: o campo diz quem responde", "claude code" in marcador.lower(), marcador)
    e.campo().click(); tecla.type("Responda só com a palavra: funcionando", delay=5); tecla.press("Enter")
    confere("2: Automático respondeu pela assinatura real", espera(lambda: "funcionando" in corpo().split("com a palavra: funcionando")[-1].lower(), 180), corpo()[-400:])
    confere("2: a etiqueta diz quem respondeu", "Claude Code" in corpo())
    foto("2_automatico_real")

    # 3 · as duas conversas ficam na lista, com título, e abrem depois de recarregar
    espera(lambda: sum(1 for s in e.api("h/sessoes")[1]["sessoes"] if s["sessao"] in (sA, sB) and s.get("trocas", 0) >= 1) == 2, 15)
    lista = [s for s in e.api("h/sessoes")[1]["sessoes"] if s["sessao"] in (sA, sB)]
    confere("3: as duas conversas por assinatura estão na lista do servidor, com título", len(lista) == 2 and all(s.get("titulo") for s in lista), lista)
    pg.reload(); pg.wait_for_selector("nav, aside", timeout=15000)
    confere("3: depois de recarregar, a conversa aparece na lateral", espera(lambda: pg.get_by_role("button", name="Segundo as suas lembranças", exact=False).count() >= 1, 15))
    pg.get_by_role("button", name="Segundo as suas lembranças", exact=False).first.click()
    confere("3: abrir pela lateral mostra a resposta real", espera(lambda: "12%" in corpo(), 15))
    foto("3_lateral_e_conversa_reaberta")
