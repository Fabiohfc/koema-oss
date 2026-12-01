"""Onda 32m · "o que fizemos hoje" (e "ontem", e "sem data") na tela de verdade, pelo caminho da ASSINATURA (molde de
teste/onda29_caminho_vivo_tela.py): programa de assinatura de MENTIRA que ECOA o que recebeu (nunca fala com rede) —
o eco prova o que chegou de fato ao bloco [LEMBRANÇAS] (corpo das notas, período entendido, resumo do dia).
Uso: R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda32m_memoria_dia_tela.py
"""
import datetime
import os
import stat
from pathlib import Path
import ensaio_tela as T
import tmux_ensaio as TX  # noqa: F401 (mantém o mesmo molde das outras baterias; TX.padrao()/derruba() já rodam dentro de T.ensaio)

T.PONTE, T.MOTOR, T.CDP = 3451, 3452, 9711
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)

HOJE = datetime.date.today().isoformat()
ONTEM = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
MARCA_HOJE, MARCA_ONTEM = "MARCADOR-HOJE-ONDA32M-48213", "MARCADOR-ONTEM-ONDA32M-77012"
CLAUDE_FALSO = """#!/usr/bin/env node
// Mesmo programa de assinatura de MENTIRA do onda29 (ver teste/onda29_caminho_vivo_tela.py): finge o Claude Code, ECOA
// o que recebeu (prefixado), nunca fala com rede nem lê credencial real.
const args = process.argv.slice(2);
if (args[0] === 'auth' && args[1] === 'status') { process.stdout.write(JSON.stringify({ loggedIn: true })); process.exit(0); }
let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => {
  const resposta = 'ECO-ASSINATURA-MENTIRA: ' + entrada;
  for (let i = 0; i < resposta.length; i += 4000) {
    process.stdout.write(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: resposta.slice(i, i + 4000) } } }) + '\\n');
  }
  process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: '' }) + '\\n');
  process.exitCode = 0;
});
"""


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(CLAUDE_FALSO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    # Cofre sintético (item 1/3): uma nota de HOJE e uma de ONTEM, cada uma com corpo real (Why/How) e um marcador único
    # — se a entrega trouxer só título/descrição (o defeito medido), o marcador do CORPO nunca aparece no eco.
    Path(e.HUB, "nota_hoje_onda32m.md").write_text(
        f"---\ndate: {HOJE}\ntags: [project]\nname: \"Fechamento da margem de outubro\"\ndescription: \"Fechamento revisado hoje\"\n---\n"
        f"# Fechamento da margem de outubro\n\n**Why:** o rateio de P&D estava fixo em 25%; o correto é por peso de receita. {MARCA_HOJE}\n"
        "**How to apply:** usar SOMARPRODUTO por cliente na aba Margem, nunca percentual fixo.\n")
    Path(e.HUB, "nota_ontem_onda32m.md").write_text(
        f"---\ndate: {ONTEM}\ntags: [reference]\nname: \"Regra para targets de gestores\"\ndescription: \"Formato fixado ontem\"\n---\n"
        f"# Regra para targets de gestores\n\n**Why:** gestores reclamaram que a planilha misturava país na mesma linha. {MARCA_ONTEM}\n"
        "**How to apply:** uma linha por país, sempre; nunca somar países diferentes numa linha só.\n")
    T.confere("preparo: programa de assinatura de mentira é executável", os.access(claude, os.X_OK))


with T.ensaio("onda32m_memoria_dia", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    tecla = pg.keyboard

    def escolhe_claude_code():
        pg.get_by_title("Modelo desta conversa. Abrir para escolher: Automático, um modelo fixo, uma assinatura ou uma fonte").click()
        pg.wait_for_selector("text=Assinaturas", timeout=10000)
        espera(lambda: pg.get_by_role("radio", name="Claude Code", exact=False).count() == 1, 15)
        pg.get_by_role("radio", name="Claude Code", exact=False).click()

    def pergunta(texto):
        e.campo().click(); tecla.type(texto, delay=5); tecla.press("Enter")
        espera(lambda: "ECO-ASSINATURA-MENTIRA" in pg.locator("main").inner_text(), 20)
        return pg.locator("main").inner_text()

    # ───────── cena (a) · uma conversa de HOJE com trabalho de verdade (vira a "lista do dia") ─────────
    sA = e.conversa_nova()
    escolhe_claude_code()
    rA = pergunta("Revise a margem de outubro comigo.")
    confere("a (preparo): a conversa de hoje foi respondida pela assinatura de mentira", "ECO-ASSINATURA-MENTIRA" in rA)
    foto("a_conversa_de_hoje")

    # ───────── cena (b) · "o que fizemos hoje": corpo da nota de HOJE + lista do dia (cita a conversa da cena a) ─────────
    sB = e.conversa_nova()
    escolhe_claude_code()
    rB = pergunta("o que fizemos hoje")
    confere("b: o bloco diz de que período é", "Período da pergunta: hoje" in rB, rB[-900:])
    confere("b: traz o CORPO da nota de hoje (o marcador só existe no corpo, não no título/descrição)", MARCA_HOJE in rB, rB[-900:])
    confere("b: a lista do dia cita a conversa da cena (a)", "margem de outubro" in rB.lower())
    confere("b: NÃO traz o marcador de ONTEM", MARCA_ONTEM not in rB)
    foto("b_o_que_fizemos_hoje")

    # ───────── cena (c) · "o que fizemos ontem": corpo da nota de ONTEM; nenhuma conversa (a de hoje fica de fora) ─────────
    sC = e.conversa_nova()
    escolhe_claude_code()
    rC = pergunta("o que fizemos ontem")
    confere("c: o bloco diz de que período é (ontem)", "Período da pergunta: ontem" in rC, rC[-900:])
    confere("c: traz o CORPO da nota de ontem", MARCA_ONTEM in rC, rC[-900:])
    confere("c: NÃO traz o marcador de HOJE", MARCA_HOJE not in rC)
    confere("c: a lista do dia não inventa a conversa de hoje (ela é de hoje, não de ontem)", "Nenhuma conversa" in rC or "margem de outubro" not in rC.lower())
    foto("c_o_que_fizemos_ontem")

    # ───────── cena (d) · pergunta SEM data: nada muda (sem período, sem resumo do dia) ─────────
    sD = e.conversa_nova()
    escolhe_claude_code()
    rD = pergunta("qual é a regra para targets de gestores")
    confere("d: sem palavra de data, o bloco não ganha período (nada muda)", "Período da pergunta" not in rD, rD[-900:])
    confere("d: sem palavra de data, não dispara o resumo do dia", "Resumo do dia" not in rD)
    foto("d_pergunta_sem_data")
    for s in (sA, sB, sC, sD):
        assert s

T.fim()
