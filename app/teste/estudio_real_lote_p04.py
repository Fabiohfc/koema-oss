"""Corridas nativas OD054–OD064 pelo Estúdio, com perfil e dados fictícios."""

import base64, json, os, re, struct, time, zlib

BASE_URL = "https://cafe-sintetico-ensaio.invalid/"
CORES = [
    {"role": "background", "hex": "#fffaf0"},
    {"role": "foreground", "hex": "#263238"},
    {"role": "accent", "hex": "#2a6f5e"},
]
DESIGN_MD = """---
name: Jardim de Ensaio
description: Identidade sintética usada na prova nativa.
category: cafe
---
# Jardim de Ensaio

## Overview
Uma cafeteria inventada, sem empresa ou pessoa real.

## Colors
- background: #fffaf0
- foreground: #263238
- accent: #2a6f5e

## Typography
- heading: Fraunces
- body: Inter
"""
HTML_SINTETICO = """<!doctype html><html lang="pt-BR"><head>
<meta name="theme-color" content="#2a6f5e">
<meta property="og:title" content="Café Sintético do Ensaio">
<style>body{background:#fffaf0;color:#263238}a{color:#2a6f5e}</style>
</head><body><main><h1>Café Sintético do Ensaio</h1>
<p>Cardápio fictício para prova local.</p></main></body></html>"""


def png_sintetico(width=800, height=600):
    row = b"\x00" + bytes((238, 232, 220)) * width
    raw = row * height
    chunk = lambda tag, body: (struct.pack(">I", len(body)) + tag + body +
                               struct.pack(">I", zlib.crc32(tag + body) & 0xffffffff))
    head = struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + \
        chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def seed_brand(e, brand_id, name, *, status="needs_input", brand=None, asset=None):
    root = os.path.join(e.DADOS, "estudio")
    project_id = f"brand-{brand_id}"
    project_dir = os.path.join(root, "projetos", project_id)
    brand_dir = os.path.join(root, "marcas", brand_id)
    os.makedirs(project_dir, exist_ok=True)
    os.makedirs(brand_dir, exist_ok=True)
    record = brand or {
        "name": name, "sourceUrl": BASE_URL, "colors": CORES,
        "logo": {"primary": None, "alternates": [], "notes": ""},
        "typography": {"display": {"family": "Fraunces"},
                       "body": {"family": "Inter"}},
        "imagery": {"style": "sintética", "subjects": [], "treatment": "",
                    "avoid": [], "samples": []},
        "voice": {"adjectives": ["editorial"], "tone": "Sintético"},
    }
    meta = {
        "id": brand_id, "sourceUrl": BASE_URL, "status": status,
        "projectId": project_id, "designSystemId": None, "locale": "pt-BR",
        "createdAt": 1, "updatedAt": 1,
    }
    for folder in (project_dir, brand_dir):
        with open(os.path.join(folder, "brand.json"), "w", encoding="utf-8") as f:
            json.dump(record, f, ensure_ascii=False)
    with open(os.path.join(brand_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)
    if asset == "logo":
        folder = os.path.join(project_dir, "logos")
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "wordmark.svg"), "w", encoding="utf-8") as f:
            f.write('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80">'
                    '<text x="4" y="56">Café Sintético</text></svg>')
    if asset == "imagery":
        folder = os.path.join(project_dir, "imagery")
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "hero.png"), "wb") as f:
            f.write(png_sintetico())
    state_path = os.path.join(root, "estado.json")
    try:
        with open(state_path, encoding="utf-8") as f:
            state = json.load(f)
    except FileNotFoundError:
        state = {"projetos": {}}
    state.setdefault("projetos", {})[project_id] = {
        "id": project_id, "nome": name, "kind": "brand", "sistema": None,
        "criado": "2026-12-10T00:00:00.000Z", "fase": "plano", "sessao": None,
        "turno": None, "pedido": None, "metadata": {"kind": "brand", "brandId": brand_id,
        "brandSourceUrl": BASE_URL}, "conversas": {}, "abas": None,
    }
    with open(state_path, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False)
    return project_id


def semeia_lote(e):
    seed_brand(e, "p04a-finalize", "Café Sintético Finalize")
    seed_brand(e, "p04b-retry", "Café Sintético Retry")
    seed_brand(e, "p04c-browser", "Café Sintético Browser")
    seed_brand(e, "p04g-invalid", "Kit Inválido Sintético", brand={
        "name": "Kit Inválido Sintético", "sourceUrl": BASE_URL,
        "colors": [{"role": "accent", "hex": "violeta"}],
        "logo": {"primary": None, "alternates": [], "notes": ""},
        "typography": {"display": {"family": "Inter"}, "body": {"family": "Inter"}},
        "imagery": {"style": "", "subjects": [], "treatment": "", "avoid": [], "samples": []},
    })
    seed_brand(e, "p04h-logo", "Logo Sintético", asset="logo")
    seed_brand(e, "p04i-imagery", "Imagem Sintética", asset="imagery")
    fonts = {
        "name": "Fontes Sintéticas", "sourceUrl": BASE_URL, "colors": CORES,
        "logo": {"primary": None, "alternates": [], "notes": ""},
        "typography": {
            "display": {"family": "Roboto", "googleFontsUrl":
                "https://fonts.googleapis.com/css2?family=Roboto:wght@400;700"},
            "body": {"family": "Roboto", "googleFontsUrl":
                "https://fonts.googleapis.com/css2?family=Roboto:wght@400;700"},
        },
        "imagery": {"style": "", "subjects": [], "treatment": "", "avoid": [], "samples": []},
    }
    seed_brand(e, "p04j-fonts", "Fontes Sintéticas", brand=fonts)


def id_row(e, brand_id):
    return e.pg.locator(f"li[data-marca='{brand_id}']")


def ir_kit(e):
    ir_entrada(e)
    e.pg.locator("[data-marcas-od]").wait_for(state="visible", timeout=20000)


def detail(e, brand_id):
    return e.api(f"estudio/marcas/{brand_id}")[1]


def status(e, brand_id):
    return (detail(e, brand_id).get("meta") or {}).get("status")


def finalize_tela(reg, brand_id, screenshot):
    ir_kit(e_ref)
    row = id_row(e_ref, brand_id)
    button = row.get_by_role("button", name=f"Finalizar {row.locator('strong').inner_text()}")
    ck(reg, f"{brand_id}: botão Finalizar visível na tela", button.count() == 1)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/{screenshot}", row)
    if button.count():
        button.click()
    T.espera(lambda: status(e_ref, brand_id) == "ready", 90)


def motor_real(reg, sufixo):
    name = f"Prova sintética {sufixo}"
    dialog = e_ref.pg.locator('[role="alertdialog"]')
    if dialog.count() and "ABRIR UM TERMINAL" in dialog.inner_text().upper():
        negar = dialog.get_by_role("button", name="Negar", exact=True)
        ck(reg, f"{sufixo}: pedido de terminal não autorizado é negado", negar.count() == 1)
        if negar.count():
            negar.click()
            T.espera(lambda: dialog.count() == 0, 10)
    e_ref.pg.goto(e_ref.B + "/#/criar/estudio")
    e_ref.pg.wait_for_selector("[data-estudio] [data-entrada]", timeout=20000)
    pid, sess = cria_projeto(e_ref, reg, name, "marketing")
    pedido = (f"Esta é uma verificação sintética {sufixo}. Responda só 'drael-v2 recebeu {sufixo}'. "
              "Não crie arquivos, não use ferramentas, terminal nem rede.")
    envia_pedido(e_ref, sess, pedido, reg)
    result = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, sufixo)
    turn_errors = [t.get("erro", "") for t in (proj(e_ref, sess).get("turnos") or [])
                   if t.get("estado") == "error"]
    if any("402" in err or "429" in err or "limit" in err.lower() for err in turn_errors):
        nota(reg, "Limite do motor observado; aguardando 60 segundos e repetindo com drael-v2.")
        time.sleep(60)
        envia_pedido(e_ref, sess, pedido, reg)
        result = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, sufixo + "-retry")
    ck(reg, f"{sufixo}: resposta do motor real drael-v2", result["ok"], result)
    captura(e_ref, reg, pid, sess, fases=("plano",))


def p04a(reg):
    finalize_tela(reg, "p04a-finalize", "od054_finalize_tela.png")
    d = detail(e_ref, "p04a-finalize")
    meta = d.get("meta") or {}
    ck(reg, "OD054 botão Finalizar leva marca válida a ready",
       meta.get("status") == "ready" and bool(meta.get("designSystemId")),
       (d.get("meta") or {}))
    G["p04_pid"] = meta.get("projectId")
    motor_real(reg, "OD054")


def p04b(reg):
    motor_real(reg, "OD055")
    ir_kit(e_ref)
    row = id_row(e_ref, "p04b-retry")
    button = row.get_by_role("button", name="Continuar extração")
    ck(reg, "OD055 botão Continue extraction visível em needs_input", button.count() == 1)
    before = (detail(e_ref, "p04b-retry").get("meta") or {}).get("projectId")
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/od055_continue_tela.png", row)
    if button.count():
        button.click()
    reused = T.espera(lambda: (detail(e_ref, "p04b-retry").get("meta") or {}).get("projectId") == before, 30)
    ck(reg, "OD055 retry mantém o projeto backing original", reused and bool(before), before)
    T.espera(lambda: status(e_ref, "p04b-retry") in ("failed", "ready"), 30)
    after = detail(e_ref, "p04b-retry").get("meta") or {}
    ck(reg, "OD055 retry registra resultado da tentativa no mesmo backing project",
       after.get("projectId") == before and after.get("status") in ("failed", "ready"),
       {"projectId": after.get("projectId"), "status": after.get("status"),
        "error": after.get("extractionTerminalError") or after.get("error")})
    SHOT(e_ref, f"{CARPETA_ATUAL}/od055_continue_resultado.png")


def p04c(reg):
    motor_real(reg, "OD056")
    ir_kit(e_ref)
    row = id_row(e_ref, "p04c-browser")
    form = row.get_by_role("form", name=re.compile("Colheita do Browser"))
    form.wait_for(state="visible", timeout=20000)
    ck(reg, "OD056 caixa para colheita do Browser visível em needs_input",
       form.count() == 1)
    form.locator("textarea").fill(HTML_SINTETICO)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/od056_browser_html.png", form)
    form.get_by_role("button", name="Usar colheita do Browser").click()
    T.espera(lambda: status(e_ref, "p04c-browser") == "ready", 90)
    d = detail(e_ref, "p04c-browser")
    colors = json.dumps(d.get("brand", {}).get("colors", []))
    ck(reg, "OD056 HTML sintético deriva cor de destaque e finaliza",
       status(e_ref, "p04c-browser") == "ready" and "#2a6f5e" in colors, colors)


def p04d(reg):
    system_id = (detail(e_ref, "p04a-finalize").get("meta") or {}).get("designSystemId")
    entrada_fresca(e_ref)
    sec = secao_ds(e_ref)
    sec.get_by_role("tab", name=re.compile("^Seus sistemas")).click()
    li = item_ds(e_ref, system_id) if system_id else e_ref.pg.locator("li[data-sistema]").filter(has_text="Café Sintético")
    ck(reg, "OD057 DESIGN.md gerado aparece como sistema na tela",
       bool(system_id) and li.count() == 1, system_id)
    if li.count():
        SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/od057_catalogo.png", li)
    encoded = system_id.replace("user:", "user%3A") if system_id else ""
    design = e_ref.api(f"estudio/sistema?id={encoded}")[1] if system_id else ""
    ck(reg, "OD057 sistema expõe nome e cor serializados no DESIGN.md",
       "Café Sintético" in design and "#2a6f5e" in design, design[:180])
    motor_real(reg, "OD057")


def p04e(reg):
    ir_kit(e_ref)
    e_ref.pg.get_by_role("button", name="Extrair marca de um site").click()
    e_ref.pg.get_by_role("button", name="Colar DESIGN.md").click()
    form = e_ref.pg.get_by_role("form", name="Importar DESIGN.md")
    form.locator("textarea").fill(DESIGN_MD)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/od058_import_design_md.png", form)
    form.get_by_role("button", name="Importar DESIGN.md").click()
    e_ref.pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=30000)
    found = T.espera(lambda: any(
        (x.get("brand") or {}).get("name") == "Jardim de Ensaio"
        for x in e_ref.api("estudio/marcas")[1].get("brands", [])), 30)
    brand = next((x for x in e_ref.api("estudio/marcas")[1].get("brands", [])
                  if (x.get("brand") or {}).get("name") == "Jardim de Ensaio"), None)
    ck(reg, "OD058 Markdown colado pela tela vira marca pronta", found and
       brand["meta"].get("status") == "ready" if brand else False)
    if brand:
        ck(reg, "OD058 parser preserva a cor accent do texto", "#2a6f5e" in json.dumps(brand["brand"]))
    motor_real(reg, "OD058")


def p04f(reg):
    pid = G.get("p04_pid")
    state = e_ref.api(f"estudio/projeto?id={pid}")[1] if pid else {}
    files = state.get("arquivos", [])
    ck(reg, "OD059 rebuildSystem grava arquivos system/ no projeto",
       any(x.startswith("system/") for x in files), files)
    if pid:
        abre_projeto(e_ref, pid)
        ck(reg, "OD059 projeto da marca continua visível na tela", e_ref.pg.locator("[data-estudio]").count() == 1)
        SHOT(e_ref, f"{CARPETA_ATUAL}/od059_projeto_system.png")
    motor_real(reg, "OD059")


def p04g(reg):
    finalize_tela(reg, "p04g-invalid", "od060_brand_invalida_tela.png")
    row = id_row(e_ref, "p04g-invalid")
    T.espera(lambda: row.locator("[role=alert]").count() > 0 or
             e_ref.pg.locator("[role=alert]").count() > 0, 20)
    alert = e_ref.pg.locator("[role=alert]").all_inner_texts()
    ck(reg, "OD060 finalize rejeita marca sintética inválida e mostra erro",
       status(e_ref, "p04g-invalid") != "ready" and bool(alert), alert)
    motor_real(reg, "OD060")


def p04h(reg):
    finalize_tela(reg, "p04h-logo", "od062_logo_tela.png")
    brand = detail(e_ref, "p04h-logo").get("brand") or {}
    primary = (brand.get("logo") or {}).get("primary") or ""
    ck(reg, "OD062 finalize adota SVG local para logo.primary",
       status(e_ref, "p04h-logo") == "ready" and "wordmark.svg" in primary, primary)
    motor_real(reg, "OD062")


def p04i(reg):
    finalize_tela(reg, "p04i-imagery", "od063_imagery_tela.png")
    brand = detail(e_ref, "p04i-imagery").get("brand") or {}
    samples = (brand.get("imagery") or {}).get("samples") or []
    ck(reg, "OD063 finalize adota PNG sintético local como amostra",
       status(e_ref, "p04i-imagery") == "ready" and
       any("hero.png" in str(x) for x in samples), samples)
    motor_real(reg, "OD063")


def p04j(reg):
    finalize_tela(reg, "p04j-fonts", "od064_fontes_tela.png")
    d = detail(e_ref, "p04j-fonts")
    pid = (d.get("meta") or {}).get("projectId")
    font_dir = os.path.join(e_ref.DADOS, "estudio", "marcas", "p04j-fonts", "fonts")
    fonts = sorted(x for x in os.listdir(font_dir) if x.lower().endswith((".woff", ".woff2", ".ttf"))) if os.path.isdir(font_dir) else []
    ck(reg, "OD064 finalize baixa e hospeda fonte Google localmente",
       status(e_ref, "p04j-fonts") == "ready" and bool(fonts), fonts)
    motor_real(reg, "OD064")


CORRIDAS_LOTE = [
    ("p04a", p04a), ("p04b", p04b), ("p04c", p04c), ("p04d", p04d),
    ("p04e", p04e), ("p04f", p04f), ("p04g", p04g), ("p04h", p04h),
    ("p04i", p04i), ("p04j", p04j),
]
