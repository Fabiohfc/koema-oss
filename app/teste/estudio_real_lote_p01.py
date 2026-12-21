"""Provas comportamentais OD001–OD010 no Estúdio, com o motor real."""
import re
import time

# Portas de ensaio do lote; 3581/3582/9861 ficaram ocupadas após a primeira rodada.
T.PONTE, T.MOTOR, T.CDP = 3681, 3682, 9981
T.B = f"http://127.0.0.1:{T.PONTE}"


def preparar(reg, nome, kind, pedido, legado=None):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, nome, kind, legado=legado)
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, pedido, reg)
    r = espera_turno(e_ref, reg, sess, fim, "pedido-inicial")
    ck(reg, "pedido inicial terminou", r["ok"], r)
    if estado_projeto(e_ref, pid).get("perguntas") or formularios_visiveis(e_ref):
        info = responde_formulario(e_ref, reg)
        ck(reg, "question-form respondido pela tela", info.get("enviado"), info.get("feitos"))
        r = espera_turno(e_ref, reg, sess, fim, "respostas")
        ck(reg, "turno após respostas terminou", r["ok"], r)
    if not estado_projeto(e_ref, pid).get("arquivos") and "Pode produzir" not in pedido:
        envia_pedido(e_ref, sess, "Pode produzir agora: " + pedido, reg)
        r = espera_turno(e_ref, reg, sess, fim, "producao")
        ck(reg, "produção solicitada pela tela terminou", r["ok"], r)
    html = le_principal(e_ref, pid) or ""
    ck(reg, "efeito visível: arquivo HTML gravado", bool(html), estado_projeto(e_ref, pid).get("arquivos"))
    capturados = recebidos(d0)
    ck(reg, "system usado nesta corrida foi recebido pela ponte", bool(capturados), len(capturados))
    shot_previa(e_ref, reg["id"])
    try:
        e_ref.pg.locator("[data-dialogo]").screenshot(
            path=f"{CARPETA_ATUAL}/dialogo_conversa.png"
        )
    except Exception:
        pass
    captura(e_ref, reg, pid, sess)
    return pid, sess, html, capturados


def p01a(reg):
    pedido = ("Crie agora uma landing page para a cafeteria fictícia Casa Neblina Sintética. "
              "Use o título visível 'Café de Ensaio, sem pressa' e mostre o menu de teste.")
    _, _, html, systems = preparar(reg, "OD001 Casa Neblina", "marketing", pedido)
    ck(reg, "OD001 bifurca para OD Next no projeto elegível da tela",
       any("# OD Next Core Strategy" in s and "## Núcleo OD Next" in s for s in systems))
    ck(reg, "OD001 comportamento da peça corresponde ao pedido do usuário",
       "Café de Ensaio, sem pressa" in re.sub(r"<[^>]+>", " ", html))


def p01b(reg):
    pedido = ("Crie agora uma página para a cafeteria fictícia Vento de Papel. "
              "O título visível deve ser 'Menu de prova do lote'.")
    _, _, html, systems = preparar(reg, "OD002 override classic", "marketing", pedido, legado="classic")
    s = "\n".join(systems)
    ck(reg, "OD002 override explícito da tela seleciona classic e exclui OD Next",
       "[Perfil legado classic]" in s and "You are an expert designer working with the user as a manager" in s
       and "# OD Next Core Strategy" not in s)
    ck(reg, "OD002 peça produzida atende ao pedido sob o override",
       "Menu de prova do lote" in re.sub(r"<[^>]+>", " ", html))


def p01c(reg):
    pedido = ("Crie agora uma página de menu para a cafeteria fictícia Grão Circular. "
              "Inclua o texto exato 'Menu circular de ensaio'.")
    _, _, html, systems = preparar(reg, "OD003 legado slim", "marketing", pedido, legado="slim")
    s = "\n".join(systems)
    ck(reg, "OD003 turno real recebeu o charter slim literal, distinto de classic e OD Next",
       "# OpenDesign Charter" in s and "Never allow accidental overlaps or obstructions" in s
       and "# OD Next Core Strategy" not in s and "[Perfil legado slim]" in s)
    ck(reg, "OD003 comportamento slim entrega o HTML solicitado",
       "Menu circular de ensaio" in re.sub(r"<[^>]+>", " ", html))


def p01d(reg):
    pedido = ("Planeje e produza uma landing para a cafeteria fictícia Ramo Sintético, "
              "com o objetivo de divulgar o menu. No plano, declare a direção visual e as entregas; "
              "na peça, use o título 'Ramo de ensaio'.")
    pid, sess, html, systems = preparar(reg, "OD004 plano e composição", "marketing", pedido)
    texto = " ".join(m.get("texto", "") for m in proj(e_ref, sess).get("mensagens", []))
    ck(reg, "OD004 turno real anuncia Design Spec/direção e descreve a entrega",
       bool(re.search(r"Design Spec|direção visual", texto, re.I))
       and bool(re.search(r"landing|página|entrega", texto, re.I)))
    s = "\n".join(systems)
    titulos = ["## Execução e segurança", "## Perfil de execução", "## Identidade da receita",
               "## Plano", "## Contexto estável", "# OD Next Core Strategy",
               "## Orquestração", "## Perfil da tarefa: marketing", "## Estágio", "## Saída"]
    presentes = [s.find(t) for t in titulos]
    ck(reg, "OD004 system efetivo mantém sequência de seções do OD",
       all(i >= 0 for i in presentes) and presentes == sorted(presentes), presentes)
    ck(reg, "OD004 arquivo final reflete a direção/título pedido", "Ramo de ensaio" in html)


def p01e(reg):
    pedido = ("Crie agora uma página para a cafeteria fictícia Migalha Sintética. "
              "Fato: o item se chama 'Bolo de teste 17'. Instrução: o botão principal "
              "deve dizer exatamente 'Visite a cozinha de ensaio'.")
    _, _, html, systems = preparar(reg, "OD005 fato e instrução", "marketing", pedido)
    s = "\n".join(systems)
    visivel = re.sub(r"<[^>]+>", " ", html)
    ck(reg, "OD005 contexto recebido distingue fatos e instruções em tags estáveis",
       '<od-next-context kind="fact"' in s and '<od-next-context kind="instruction"' in s)
    ck(reg, "OD005 artefato preserva o fato fornecido sem inventar nome do item",
       "Bolo de teste 17" in visivel)
    ck(reg, "OD005 artefato executa literalmente a instrução do CTA",
       "Visite a cozinha de ensaio" in visivel)


def p01f(reg):
    pedido = ("Não crie arquivo. Apenas liste um plano curto para uma futura página da "
              "cafeteria fictícia Ponto de Ensaio: objetivo, entregas, direção visual, "
              "passos e suposições. Termine sem iniciar produção.")
    pid, sess = cria_projeto(e_ref, reg, "OD006 plano sem artefato", "marketing")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, pedido, reg)
    r = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "somente-plano")
    ck(reg, "OD006 solicitação de plano somente terminou", r["ok"], r)
    st = proj(e_ref, sess)
    texto = " ".join(m.get("texto", "") for m in st.get("mensagens", []) if m.get("papel") != "user")
    ck(reg, "OD006 respeita escopo: responde com plano e não emite marcador de produção",
       bool(re.search(r"objetivo|entrega", texto, re.I))
       and "<od-production-ready" not in texto)
    ck(reg, "OD006 respeita pedido sem criar artefato", not (estado_projeto(e_ref, pid).get("arquivos") or []))
    ck(reg, "OD006 núcleo de estratégia estava no system recebido",
       any("# OD Next Core Strategy" in s for s in recebidos(d0)))
    try:
        e_ref.pg.locator("[data-dialogo]").screenshot(path=f"{CARPETA_ATUAL}/dialogo_conversa.png")
    except Exception:
        pass
    captura(e_ref, reg, pid, estado_projeto(e_ref, pid)["sessao"])


def p01g(reg):
    pedido = ("Crie uma landing para a cafeteria fictícia Linha de Ensaio. "
              "Use tipografia de leitura confortável, contraste alto entre texto e fundo, "
              "e espaçamentos em múltiplos de 4px. Inclua 'Coado da bancada de teste'.")
    _, _, html, systems = preparar(reg, "OD007 piso numérico", "marketing", pedido)
    css = " ".join(re.findall(r"<style[^>]*>([\s\S]*?)</style>", html, re.I))
    corpo = re.search(r"\bbody\s*\{([^}]+)\}", css, re.I)
    base = re.search(r"font-size\s*:\s*([\d.]+)(px|rem)", corpo.group(1), re.I) if corpo else None
    raiz = re.search(r"\bhtml\s*\{([^}]+)\}", css, re.I)
    herdado = re.search(r"font-size\s*:\s*([\d.]+)(px|rem)", raiz.group(1), re.I) if raiz else None
    medida = base or herdado
    tamanho = (float(medida.group(1)) * (16 if medida.group(2).lower() == "rem" else 1)
               if medida else 16)
    tokens = re.findall(r"--(?:sp(?:acing)?|space|e|s)(?:-[\w-]+|\d+)\s*:\s*([\d.]+)(px|rem)", css, re.I)
    espacamentos = [float(n) * (16 if u.lower() == "rem" else 1) for n, u in tokens]
    ck(reg, "OD007 HTML produzido define texto base >=16px e escala legível",
       tamanho >= 16, tamanho)
    ck(reg, "OD007 espaçamentos amostrados seguem múltiplos de 4px",
       bool(espacamentos) and all(x.is_integer() and int(x) % 4 == 0 for x in espacamentos), espacamentos[:30])
    ck(reg, "OD007 HTML está fechado e completo",
       "</body>" in html.lower() and "</html>" in html.lower(), len(html))
    ck(reg, "OD007 regras numéricas de contraste/spacing chegaram ao turno",
       any("4.5:1" in s and "multiples of 4 or 8" in s for s in systems))


def p01h(reg):
    pedido = ("Crie uma página de menu para a cafeteria fictícia Cinza de Ensaio. "
              "Prefira fundo neutro claro, sem gradientes, sem bege/creme como fundo, "
              "sem fonte de interface como display e sem métricas inventadas. "
              "Mostre 'Menu de laboratório fictício'.")
    _, _, html, systems = preparar(reg, "OD008 anti-clichê", "marketing", pedido)
    css = " ".join(re.findall(r"<style[^>]*>([\s\S]*?)</style>", html, re.I)).lower()
    visivel = re.sub(r"<[^>]+>", " ", html).lower()
    ck(reg, "OD008 peça evita clichês e métricas inventadas", not any(x in css for x in (
       "linear-gradient", "radial-gradient", "#f5f5dc", "#fffdd0", "#faebd7"))
       and not re.search(r"\b\d+(?:\.\d+)?\s*[x×%]\b", visivel), css[:300])
    ck(reg, "OD008 peça não usa lorem nem placeholders vazios",
       "lorem ipsum" not in visivel and "[ prato" not in visivel
       and "menu de laboratório fictício" in visivel)
    ck(reg, "OD008 baseline anti-clichê foi recebido pelo motor",
       any("Anti-cliché defaults" in s and "purple-gradient wash" in s for s in systems))


def p01i(reg):
    pedido = ("Crie um infográfico HTML para a cafeteria fictícia Dado de Ensaio: "
              "gráfico feito por código mostrando proporções sintéticas do menu (40% coado, "
              "35% chá, 25% leite). Não use imagens externas; rotule os dados como fictícios.")
    _, _, html, systems = preparar(reg, "OD009 imagem por tipo", "marketing", pedido)
    visivel = re.sub(r"<[^>]+>", " ", html)
    ck(reg, "OD009 gráfico/diagrama foi construído em SVG/CSS/HTML, sem imagem hotlink",
       bool(re.search(r"<svg\b|<canvas\b", html, re.I))
       and not re.search(r"<img[^>]+src=[\"']https?://", html, re.I))
    ck(reg, "OD009 dados são identificados como sintéticos no artefato",
       "fict" in visivel.lower() and all(x in visivel for x in ("40%", "35%", "25%")))
    ck(reg, "OD009 regra de charts-by-code chegou ao system recebido",
       any("Charts, diagrams, icons" in s and "built in code" in s for s in systems))


def p01j(reg):
    pedido = ("Crie uma página de cardápio para a cafeteria fictícia Fluxo de Ensaio. "
              "Use conteúdo em fluxo normal, sem sobrepor blocos. Um parágrafo longo deve quebrar "
              "naturalmente; deixe rótulos e legendas em blocos separados. Inclua 'Fluxo sem colisão'.")
    _, _, html, systems = preparar(reg, "OD010 geometria e layout", "marketing", pedido)
    css = " ".join(re.findall(r"<style[^>]*>([\s\S]*?)</style>", html, re.I))
    main = re.search(r"<main\b[^>]*>([\s\S]*?)</main>", html, re.I)
    bloco = main.group(1) if main else ""
    ck(reg, "OD010 conteúdo principal está presente em main e no fluxo do documento",
       bool(main) and "Fluxo sem colisão" in re.sub(r"<[^>]+>", " ", bloco))
    ck(reg, "OD010 CSS não sobrepõe o main nem usa deslocamento negativo nele",
       not re.search(r"main\s*\{[^}]*position\s*:\s*(?:absolute|fixed)|main\s*\{[^}]*margin[^:]*:\s*-", css, re.I), css[:300])
    ck(reg, "OD010 mecânicas de layout chegaram ao turno recebido",
       any("Layout mechanics" in s and "normal flow" in s and "negative margins" in s for s in systems))


CORRIDAS_LOTE = [
    ("p01a", p01a), ("p01b", p01b), ("p01c", p01c), ("p01d", p01d),
    ("p01e", p01e), ("p01f", p01f), ("p01g", p01g), ("p01h", p01h),
    ("p01i", p01i), ("p01j", p01j),
]
