"""Onda 31s (D619) · Sala de verdade, sem modelo local: cria um colega, manda mensagem, vê a resposta REAL dele (o eco prova
que o texto e a identidade do colega chegaram ao motor), recarrega e reinicia a ponte (a conversa continua), "Toda a Sala"
com dois colegas e o botão de parar, agente de fora sem campo de mensagem falso, e o menu nos dois modos (time e dono).
Motor: um programa de ASSINATURA DE MENTIRA (mesmo truque de onda29_caminho_vivo_tela.py) ecoando o que recebeu, com um
atraso pequeno para dar tempo de clicar em Parar no meio de "Toda a Sala". Nunca fala com rede.
Uso: R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda31s_sala_tela.py
"""
import os
import stat
from pathlib import Path
import ensaio_tela as T
import tmux_ensaio as TX

T.PONTE, T.MOTOR, T.CDP = 3434, 3435, 9694
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820), (768, 1024), (390, 844))

CLAUDE_FALSO = """#!/usr/bin/env node
// Onda 31s · assinatura de MENTIRA: finge o Claude Code para o detector de login e para a conversa (stream-json pela
// entrada padrão). ECOA o que recebeu, com um atraso pequeno (dá tempo de clicar em "Parar" no meio de "Toda a Sala").
// Nunca fala com rede.
const args = process.argv.slice(2);
if (args[0] === 'auth' && args[1] === 'status') { process.stdout.write(JSON.stringify({ loggedIn: true })); process.exit(0); }
let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => {
  setTimeout(() => {
    const resposta = 'ECO-SALA-ONDA31S: ' + entrada;
    for (let i = 0; i < resposta.length; i += 4000) {
      process.stdout.write(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: resposta.slice(i, i + 4000) } } }) + '\\n');
    }
    process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: '' }) + '\\n');
    process.exitCode = 0;
  }, 1800);
});
"""


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(CLAUDE_FALSO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    T.confere("preparo: assinatura de mentira é executável", os.access(claude, os.X_OK))


with T.ensaio("onda31s_sala", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:  # motor local no ar, sem modelo carregado: o cenário do time, sem modelo
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    tecla = pg.keyboard
    conversa = lambda: pg.locator("[data-falas]").inner_text()
    # O botão de SELECIONAR um colega na lateral tem `aria-pressed` nos dois casos (nome comum ou nome que coincide com um
    # personagem conhecido, que ganha também um botão "Ver ficha" sem aria-pressed — por isso o filtro).
    seleciona = lambda nome: pg.locator('aside[aria-label="Colegas da Sala"] button[aria-pressed]').filter(has_text=nome).first.click()

    def cria_colega(id_, nome, papel="Papel de colega com mais de vinte caracteres, para passar na validação do cadastro."):
        pg.get_by_role("button", name="Adicionar colega", exact=True).first.click()
        pg.wait_for_selector("[data-form-colega]", timeout=10000)
        campos = pg.locator("[data-form-colega] input")
        campos.nth(0).fill(id_)
        campos.nth(1).fill(nome)
        pg.locator("[data-form-colega] select").first.select_option("assinatura")
        campos.nth(2).fill("claude")
        pg.locator("[data-form-colega] textarea").fill(papel)
        pg.get_by_role("button", name="Salvar", exact=True).click()
        pg.wait_for_selector("[role=alertdialog]", timeout=8000)
        pg.get_by_role("alertdialog").get_by_role("button").last.click()
        espera(lambda: f"@{id_}" in pg.locator("[data-colegas]").inner_text(), 10)

    # ───────── 1 · cria um colega (A4: sem modelo local, o motor padrão NÃO é "local:" — nota no campo) ─────────
    pg.goto(f"{T.B}/#/agentes/sala"); pg.wait_for_selector("main", timeout=15000)
    pg.get_by_role("button", name="Adicionar colega", exact=True).first.click()
    pg.wait_for_selector("[data-form-colega]", timeout=10000)
    nota = pg.locator("[data-form-colega] [data-nota-motor]")
    valor_motor = lambda: pg.locator("[data-form-colega] input").nth(2).input_value()
    confere("A4: sem modelo local, o CAMPO Motor já nasce com outro valor, nunca 'local:' (a regra única escolheu)",
            espera(lambda: valor_motor() not in ("", "local:"), 10), valor_motor())
    confere("A4: a nota do campo diz por onde (sem modelo local: começa pela assinatura/fonte X)",
            espera(lambda: nota.count() == 1 and "sem modelo local" in nota.inner_text(), 10), nota.inner_text() if nota.count() else "sem nota")
    foto("1_form_nota_motor")
    campos = pg.locator("[data-form-colega] input")
    campos.nth(0).fill("revisor"); campos.nth(1).fill("Revisor")
    pg.locator("[data-form-colega] select").first.select_option("assinatura")
    campos.nth(2).fill("claude")
    pg.locator("[data-form-colega] textarea").fill("Revisa o que o dono pedir e responde com clareza, em poucas linhas.")
    pg.get_by_role("button", name="Salvar", exact=True).click()
    pg.wait_for_selector("[role=alertdialog]", timeout=8000); pg.get_by_role("alertdialog").get_by_role("button").last.click()
    confere("1: colega 'Revisor' cadastrado de verdade (aparece em sala/colegas)", espera(lambda: any(c["id"] == "revisor" for c in e.api("sala/colegas")[1]["colegas"]), 10))
    foto("1_colega_criado")

    # ───────── 2 · A1: escreve de verdade para o colega; a resposta REAL chega (eco prova que texto + identidade chegaram ao motor) ─────────
    seleciona("Revisor")
    pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=10000)
    e.campo().click(); tecla.type("Responda só com a palavra: presente", delay=10); tecla.press("Enter")
    confere("2: a resposta REAL do colega chega (eco contém a identidade do papel E o texto do dono)",
            espera(lambda: "ECO-SALA-ONDA31S" in conversa() and "Revisor" in conversa() and "Responda só com a palavra: presente" in conversa(), 20), conversa()[-600:])
    confere("2: a tela diz por onde o colega respondeu (assinatura)", espera(lambda: "respondeu por" in conversa() and "assinatura" in conversa(), 10), conversa()[-300:])
    foto("2_resposta_real_com_eco")

    # ───────── 3 · persistência: recarrega e reinicia a ponte, a conversa continua (gravada em disco, não na memória do processo) ─────────
    pg.reload(); pg.wait_for_selector("main", timeout=15000)
    seleciona("Revisor"); pg.wait_for_selector("[data-falas]", timeout=10000)
    confere("3: depois de RECARREGAR a página, a conversa continua na tela", espera(lambda: "ECO-SALA-ONDA31S" in conversa(), 10), conversa()[-300:])
    foto("3_depois_de_recarregar")
    confere("3: reinício da ponte própria (processo novo, mesmos dados em disco)", e.reinicia_ponte())
    pg.goto(f"{T.B}/#/agentes/sala"); pg.wait_for_selector("main", timeout=15000)
    seleciona("Revisor"); pg.wait_for_selector("[data-falas]", timeout=10000)
    confere("3: depois de REINICIAR A PONTE, a conversa de antes continua (estava em disco, não na memória do processo)",
            espera(lambda: "ECO-SALA-ONDA31S" in conversa(), 10), conversa()[-300:])
    foto("3_depois_de_reiniciar_a_ponte")

    # ───────── 4 · A2: "Toda a Sala" com dois colegas, teto e botão de Parar ─────────
    cria_colega("vigia", "Vigia")
    pg.get_by_role("button", name="Toda a Sala", exact=True).click()
    pg.wait_for_selector("[data-toda-sala] textarea", timeout=10000)
    pg.locator("[data-toda-sala] textarea").click(); tecla.type("oi, toda a sala", delay=10)
    pg.locator("[data-enviar-toda-sala]").click()
    confere("4: 'Toda a Sala' começou (botão de Parar aparece enquanto manda, um de cada vez)", espera(lambda: pg.locator("[data-parar-toda-sala]").count() == 1, 5))
    pg.locator("[data-parar-toda-sala]").click(timeout=5000)  # clica JÁ: cada colega leva ~1.8 s (atraso da assinatura de mentira) — sem tirar foto no meio, que daria tempo demais
    pg.wait_for_timeout(3000)  # dá tempo do primeiro colega (1.8 s de atraso) terminar OU não, conforme o Parar pegou a tempo
    falas_depois = conversa()
    confere("4: depois de Parar, 'Toda a Sala' não ficou enviando para sempre (botão volta a 'Enviar a todos')", espera(lambda: pg.locator("[data-enviar-toda-sala]").count() == 1, 10))
    confere("4: pelo menos um colega recebeu 'oi, toda a sala' (o laço chegou a rodar)", "oi, toda a sala" in falas_depois)
    foto("4_toda_a_sala_depois_de_parar")

    # ───────── 5 · A3: agente de fora (sessão de terminal observada) não ganha campo de mensagem de mentira ─────────
    TX.tmux("new-session", "-d", "-s", "r10fora-externo", "sleep", "120")
    pg.goto(f"{T.B}/#/agentes/sala"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(6000)  # a Sala lê a cada 5 s
    alvo = pg.locator("button", has_text="r10fora-externo")
    confere("5: a sessão de fora aparece na lista (observada, sem ser um colega do cadastro)", espera(lambda: alvo.count() >= 1, 10))
    if alvo.count():
        alvo.first.click()
        confere("5: sem campo de mensagem de mentira para o agente de fora (só leitura, dito por extenso)",
                pg.locator("[data-somente-leitura]").count() == 1 and pg.locator("textarea[aria-label='Mensagem']").count() == 0,
                pg.locator("[data-somente-leitura]").inner_text() if pg.locator("[data-somente-leitura]").count() else "sem nota")
        foto("5_agente_de_fora_so_leitura")
    TX.tmux("kill-session", "-t", "r10fora-externo")

    # ───────── 6 · menu no modo "dono" (este ensaio, sem kernel sintético mas tratado como dono: ver nota no RELATORIO) ─────────
    pg.goto(f"{T.B}/#/hoje"); pg.wait_for_selector("aside", timeout=15000)
    lateral = pg.locator("aside").first.inner_text()
    confere("6 (dono): Criar e Reuniões aparecem na lateral neste modo (ensaio = tratado como o computador do dono)", "Criar" in lateral and "Reuniões" in lateral)
    foto("6_menu_modo_dono")
