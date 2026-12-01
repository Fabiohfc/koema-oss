"""Onda 34m · Automação ("criar por IA", F5) com o Claude Code REAL: sem modelo local, `gerarFluxo` cai no caminho
`pedirSemLocal` (servidor/koema-ui.mjs) que fala com a assinatura — a MESMA regra que a Conversa usa quando não há
modelo local pronto. Prova que esse caminho agora recebe memória: um fato sintético plantado no cofre aparece na
resposta do Claude Code real (dúvidas/explicação), sem a pergunta trazer o fato.
Chama a rota /api/k/f/pedir pela PÁGINA real do app (token real, mesma origem) — não é preciso montar o fluxo inteiro
na tela para provar que o texto que SAI da ponte carrega a lembrança.
Precisa de rede: NÃO rodar dentro de `unshare -rn`. Só texto sintético vai para a nuvem.
Uso: R10_DIR=<rascunho curto> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda34m_automacao_real_tela.py
"""
import os
import shutil
import stat
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3465, 3466, 9723
T.B = f"http://127.0.0.1:{T.PONTE}"
CASA_REAL = os.environ.get("KOEMA_TESTE_CASA_REAL", "/home/usuario")
CLAUDE_REAL = shutil.which("claude", path=f"{CASA_REAL}/.local/bin") or f"{CASA_REAL}/.local/bin/claude"
FATO = "a meta de visitas de novembro é 37 (MARCA-XYZ-34M-AUTOMACAO)"
ATALHO = f"#!/bin/sh\nHOME='{CASA_REAL}' exec '{CLAUDE_REAL}' \"$@\"\n"


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(ATALHO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    Path(e.HUB, "nota_onda34m_automacao.md").write_text("---\ntags: [reference]\ndate: 2026-11-18\n---\n# Metas de novembro\n\n" + FATO + "\n")
    T.confere("preparo: o Claude Code real existe e o atalho é executável", os.path.exists(CLAUDE_REAL) and os.access(claude, os.X_OK), CLAUDE_REAL)


with T.ensaio("onda34m_automacao_real", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:  # sem modelo local pronto: gerarFluxo cai em pedirSemLocal
    pg, confere, espera = e.pg, T.confere, T.espera

    pg.goto(f"{T.B}/#/automacoes"); pg.wait_for_selector("main", timeout=15000)
    status_m, corpo_m = e.api("memoria?q=meta%20de%20visitas%20de%20novembro")
    print("\n=== DIAGNÓSTICO: GET /api/k/memoria?q=... (buscar() isolado, sem memoriaPara) ===\n" + str(corpo_m)[:800] + "\n=== FIM DIAGNÓSTICO ===\n", flush=True)
    confere("diagnóstico: buscar()/HUB acham a nota plantada (prova que o problema, se houver, não é HUB/buscar)", corpo_m.get("total_notas", 0) >= 1 and len(corpo_m.get("resultados", [])) >= 1, corpo_m)
    PEDIDO = "Monte uma automação que avisa, todo dia, se já batemos a meta de visitas de novembro. Antes de montar, diga no campo duvidas qual número de meta você está usando, segundo suas lembranças."
    status, corpo = e.api("f/pedir", {"pedido": PEDIDO})
    print("\n=== RESPOSTA CRUA DE /api/k/f/pedir (leitura humana) ===\n" + str(corpo)[:2000] + "\n=== FIM ===\n", flush=True)
    texto_resposta = " ".join(str(x) for x in [corpo.get("duvidas"), corpo.get("explicacao"), corpo.get("erros"), corpo.get("definicao")])
    confere("a rota respondeu (200), veio pelo Claude Code real", status == 200, (status, str(corpo)[:300]))
    confere("o texto que a assinatura devolveu cita o fato do cofre (37), sem a pergunta trazer o número", "37" in texto_resposta, texto_resposta[:500])
