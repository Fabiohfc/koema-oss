"""Prova OD028 pelo fluxo vivo da tela do Estúdio."""
import pathlib
import re
import time


def cria_deck_z028(reg):
    ir_entrada(e_ref)
    pg = e_ref.pg
    pg.get_by_role("textbox", name="Nome do projeto").fill("Deck Sintético z028")
    pg.locator("label.est-campo", has_text="O que vamos criar").locator("select").select_option("ppt")
    pg.get_by_role("button", name="Criar projeto", exact=True).click()
    pg.wait_for_function(r"() => /^#\/criar\/estudio\/[0-9a-f-]+$/.test(window.location.hash)", timeout=20000)
    pid = re.search(r"#/criar/estudio/([0-9a-f-]+)", pg.url).group(1)
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    estado = estado_projeto(e_ref, pid)
    sess = estado["sessao"]
    fixado = e_ref.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, "modelo da conversa fixado em drael-v2", fixado[0] == 200, fixado[1])
    ck(reg, "sessão de escrita aprovada", proj(e_ref, sess).get("modo") == "escrita_aprovada")
    return pid, sess


def z028a(reg):
    pid, sess = cria_deck_z028(reg)
    estado = estado_projeto(e_ref, pid)
    projeto = estado.get("projeto") or {}
    ck(reg, "OD028 tipo ppt criado pela tela sem skill selecionada",
       projeto.get("kind") == "ppt" and not projeto.get("skillAtiva"), projeto)

    inicio = n_recebidos()
    pedido = (
        "Faça somente o plano de um deck sintético de três slides sobre uma horta fictícia. "
        "Não produza nem grave arquivo nesta etapa. Use apenas nomes inventados e inclua "
        "o título 'Horta de Ensaio'."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    resultado = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "craft-deck")
    ck(reg, "OD028 turno enviado pela tela concluiu sem erro", resultado.get("ok"), resultado)

    systems = recebidos(inicio)
    system = "\n".join(systems)
    ck(reg, "OD028 sistema efetivo foi recebido pela ponte", bool(systems), len(systems))
    arquivo_od = pathlib.Path(__file__).resolve().parents[1] / "servidor/estudio/od/craft/typography.md"
    esperado = arquivo_od.read_text(encoding="utf-8").strip()
    preambulo = (
        "The following craft rules are universal — they apply on top of the active design system above, "
        "regardless of brand. The DESIGN.md decides *which* tokens to use; craft rules decide *how* to use them. "
        "On any conflict between a craft rule and a brand DESIGN.md, the brand wins for token values; "
        "craft rules still apply to anything the brand does not override "
        "(letter-spacing, accent overuse caps, anti-slop patterns)."
    )
    bloco_od = (
        "## Active craft references — typography\n\n" + preambulo
        + "\n\n### typography\n\n" + esperado
    )
    ck(reg, "OD028 deck recebe somente typography no formato e conteúdo do OD",
       bool(systems) and all(bloco_od in item for item in systems), len(esperado))
    ck(reg, "OD028 preâmbulo e precedência do OD chegam antes do corpo",
       bool(systems) and all(bloco_od in item for item in systems))
    tem_skill = "## Active skill" in system
    ck(reg, "OD028 craft precede Active skill quando existe skill ativa",
       not tem_skill or system.index("## Active craft references — typography") < system.index("## Active skill"))

    try:
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_od028_craft.png")
    except Exception as exc:
        nota(reg, f"captura da tela indisponível: {type(exc).__name__}")
    captura(e_ref, reg, pid, sess)


def z028c(reg):
    pid, sess = cria_deck_z028(reg)
    status, ativacao = e_ref.api("estudio/projeto", {
        "acao": "recursos", "projeto": pid, "pluginsAtivos": ["scenarios/od-default"]})
    ck(reg, "OD028 plugin de cenário ativado pelo Estúdio",
       status == 200 and "scenarios/od-default" in ativacao.get("pluginsAtivos", []), ativacao)
    inicio = n_recebidos()
    envia_pedido(e_ref, sess, (
        "Faça somente o plano de um deck sintético de três slides sobre uma horta fictícia. "
        "Não produza nem grave arquivo nesta etapa. Use apenas nomes inventados e inclua "
        "o título 'Horta de Ensaio'."), reg)
    resultado = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "craft-plugin-snapshot")
    ck(reg, "OD028 turno do plugin concluído sem erro", resultado.get("ok"), resultado)
    systems = recebidos(inicio)
    system = "\n".join(systems)
    cabecalho = "## Active craft references — typography, color, anti-ai-slop"
    ck(reg, "OD028 craft aplicado do plugin ativo chega no prompt", bool(systems)
       and all(cabecalho in item for item in systems), len(systems))
    craft_dir = pathlib.Path(__file__).resolve().parents[1] / "servidor/estudio/od/craft"
    for slug in ("typography", "color", "anti-ai-slop"):
        esperado = ("### " + slug + "\n\n" + (craft_dir / f"{slug}.md").read_text(encoding="utf-8").strip())
        ck(reg, f"OD028 snapshot preserva corpo de craft {slug}",
           bool(systems) and all(esperado in item for item in systems))
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("z028a", z028a), ("z028c", z028c)]
