"""Retomada 18/11 · PERCURSO DO TIME no pacote: modo portátil (sem kernel do dono = versão do time), motor local no ar
SEM modelo carregado, Claude Code REAL (logado na casa real, por atalho em ~/.local/bin da casa sintética).
Caminho da pessoa: primeiro acesso → conversa em "Automático" → "Ouvir" sob a resposta → cada item do menu lateral.
Grava foto + texto de cada tela em KOEMA_PRINTS e um resumo em <PRINTS>/percurso.json para leitura humana.
Precisa de rede: NÃO rodar dentro de `unshare -rn`. Só texto sintético vai para a nuvem.
Uso: KOEMA_TESTE_SERVIDOR=<servidor do pacote> R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/percurso_time_real_tela.py
"""
import json
import os
import re
import shutil
import stat
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3471, 3472, 9731
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
CASA_REAL = os.environ.get("KOEMA_TESTE_CASA_REAL", "/home/usuario")
CLAUDE_REAL = shutil.which("claude", path=f"{CASA_REAL}/.local/bin") or f"{CASA_REAL}/.local/bin/claude"
ATALHO = f"#!/bin/sh\nHOME='{CASA_REAL}' exec '{CLAUDE_REAL}' \"$@\"\n"
SUSPEITO = re.compile(r"Failed|Error|undefined|NaN|\bnull\b|JSON|\bMCP\b|TypeError|Cannot|não respondeu|falhou", re.I)


def antes(e):
    os.makedirs(f"{e.PR}/bin", exist_ok=True)
    for programa in ("node", "python3", "git", "tmux", "sh", "bash", "uname", "which", "env"):
        real = shutil.which(programa)
        if real: os.symlink(real, f"{e.PR}/bin/{programa}")
    binlocal = Path(e.PR) / "casa" / ".local" / "bin"
    binlocal.mkdir(parents=True, exist_ok=True)
    claude = binlocal / "claude"
    claude.write_text(ATALHO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    T.confere("preparo: o Claude Code real existe e o atalho é executável", os.path.exists(CLAUDE_REAL) and os.access(claude, os.X_OK), CLAUDE_REAL)


with T.ensaio("percurso_time", antes=antes, portatil=True, inspeciona_casa=False, amb={
    "PATH": "{PR}/bin", "KOEMA_ASSINATURAS_BASE": "{PR}/assinaturas",
    "KOEMA_PRIMEIRA_MOTORES": json.dumps([{"id": "perc", "nome": "Motor desta máquina", "base": f"http://127.0.0.1:{T.MOTOR}/v1"}]),
}, motor_amb={"SIM_OCIOSO": "1"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)  # noqa: E731
    OUT = Path(os.environ["KOEMA_PRINTS"]); telas = []
    corpo = lambda: pg.locator("main").inner_text() if pg.locator("main").count() else pg.locator("body").inner_text()  # noqa: E731

    # 1. primeiro acesso, do jeito que a pessoa faz (sem importar nada)
    pg.wait_for_selector("[data-primeira=boas-vindas]", timeout=15000); foto("p01_boas_vindas")
    pg.get_by_role("button", name="Começar", exact=True).click()
    pg.wait_for_selector("[data-maquina]", timeout=20000); foto("p02_computador")
    pg.get_by_role("button", name="Continuar", exact=True).click()
    if espera(lambda: pg.locator("[data-memorias]").count() > 0, 10):
        foto("p03_memorias"); pg.get_by_role("button", name="Continuar", exact=True).click()
    pg.wait_for_selector("[data-primeira=motor]", timeout=15000); foto("p04_motor")
    telas.append({"tela": "primeiro acesso › motor", "texto": pg.locator("[data-primeira=motor]").inner_text()[:1500]})
    pg.get_by_role("button", name="Usar Claude Code", exact=True).click()  # o caminho do time: assinatura, sem modelo local
    espera(lambda: pg.locator("[data-teste]").count() > 0, 30); foto("p05_motor_teste")
    telas.append({"tela": "primeiro acesso › teste do motor", "texto": pg.locator("body").inner_text()[-1200:]})
    for _ in range(4):
        if pg.get_by_role("button", name="Ir para a conversa", exact=True).count(): break
        if pg.get_by_role("button", name="Continuar", exact=True).count(): pg.get_by_role("button", name="Continuar", exact=True).click(); pg.wait_for_timeout(1500)
    foto("p06_fim_primeira")
    confere("primeiro acesso chega ao botão 'Ir para a conversa'", pg.get_by_role("button", name="Ir para a conversa", exact=True).count() == 1, pg.locator("body").inner_text()[-600:])
    pg.get_by_role("button", name="Ir para a conversa", exact=True).click()

    # 2. conversa em Automático (o padrão: não escolho assinatura na mão)
    PERGUNTA = "Oi! Em duas frases: quem é você e o que você consegue fazer por mim aqui?"
    e.campo().click(); pg.keyboard.type(PERGUNTA, delay=5); pg.keyboard.press("Enter")
    ok = espera(lambda: len(corpo().split(PERGUNTA)[-1].strip()) > 120 and "Claude Code" in corpo().split(PERGUNTA)[-1], 180)  # assinatura: o rodapé diz só "Claude Code"
    pg.wait_for_timeout(3000); foto("c01_resposta_assinatura")
    resposta = corpo().split(PERGUNTA)[-1].strip()
    confere("conversa: respondeu pelo Claude Code real (não pelo motor simulado)", ok and "simulado" not in resposta and "Claude Code" in corpo().split(PERGUNTA)[-1], resposta[:600])
    telas.append({"tela": "conversa › Automático", "texto": resposta[:2000]})
    ouvir = pg.get_by_role("button", name=re.compile("Ouvir", re.I))
    if ouvir.count():
        ouvir.last.click(); pg.wait_for_timeout(5000); foto("c02_ouvir")
        telas.append({"tela": "conversa › Ouvir", "texto": corpo()[-800:]})
    else:
        telas.append({"tela": "conversa › Ouvir", "texto": "(nenhum botão Ouvir sob a resposta)"})

    # 2b. microfone do campo (ditado): no time não há motor de voz
    mic = pg.get_by_role("button", name=re.compile("ditad|microfone|falar", re.I))
    if mic.count():
        mic.first.click(); pg.wait_for_timeout(4000); foto("c03_microfone")
        telas.append({"tela": "conversa › microfone", "texto": pg.locator("body").inner_text()[-700:]})
        pg.keyboard.press("Escape")

    # 3. cada item da lateral, clicado pelo nome (como a pessoa faz)
    lateral = pg.locator("aside").first
    nomes = [n for n in ("Precisa de você", "Agentes", "Automações", "Repositório", "Memória", "Arquivos", "Atividade", "WhatsApp", "Terminal",
                         "Criar", "Reuniões", "Predador") if lateral.get_by_text(n, exact=True).count()]
    telas.append({"tela": "lateral (itens visíveis no modo time)", "texto": json.dumps(nomes, ensure_ascii=False)})
    def registra(rotulo, slug):
        pg.wait_for_timeout(3500); foto(slug); txt = corpo()
        telas.append({"tela": rotulo, "texto": txt[:1500], "suspeitos": sorted(set(m.group(0) for m in SUSPEITO.finditer(txt)))})
    for n, nome in enumerate(nomes, 1):
        lateral.get_by_text(nome, exact=True).first.click(); registra(nome, f"t{n:02d}_{re.sub(r'\W+', '_', nome)}")
    pg.goto(f"{T.B}/#/saude"); registra("Saúde", "t90_saude")
    # 4. cada seção de Configurações, clicada pelo nome
    pg.goto(f"{T.B}/#/config"); pg.wait_for_timeout(2500)
    SECOES = ("Geral", "Aparência", "Conversa", "Modelos e contas", "Segurança e pastas", "Regras", "Personalizar", "Mods", "Navegador do agente",
              "Uso do computador", "Voz e captura", "Cofre", "Conectores", "WhatsApp", "Sincronizar e importar", "Código da Koema",
              "Serviços e registros", "O que melhorei em mim", "Sobre e versão")
    achadas = []
    for n, s in enumerate(SECOES, 1):
        b = pg.get_by_role("button", name=s, exact=True)
        if not b.count(): b = pg.get_by_role("link", name=s, exact=True)
        if not b.count(): continue
        achadas.append(s); b.first.click(); registra(f"config › {s}", f"s{n:02d}_{re.sub(r'\W+', '_', s)}")
    telas.append({"tela": "config › seções achadas", "texto": json.dumps(achadas, ensure_ascii=False)})
    (OUT / "percurso.json").write_text(json.dumps(telas, ensure_ascii=False, indent=1))
    print(f"percurso: {len(telas)} registros em {OUT}/percurso.json", flush=True)
