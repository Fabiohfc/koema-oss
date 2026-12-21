"""Corridas nativas do lote p03; helpers vêm de teste/estudio_real.py."""
import json
import os
import re
import shutil
import socket
import time
import zipfile
import io


def _porta_livre():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _portas_ensaio_livres():
    portas = []
    while len(portas) < 3:
        porta = _porta_livre()
        if porta not in portas:
            portas.append(porta)
    T.PONTE, T.MOTOR, T.CDP = portas
    T.B = f"http://127.0.0.1:{T.PONTE}"


_portas_ensaio_livres()


def semeia_lote(e):
    for letra in "abcdefghi":
        shutil.rmtree(os.path.join(E, f"corrida_p03{letra}"), ignore_errors=True)


def p03a(reg):
    reg["sem_sessao"] = True
    uid = "lote-p03-package"
    name = "Lote P03 Package"
    cat = catalogo_ds(e_ref)
    ck(reg, "OD034 pré-condição: sistema ausente", "user:" + uid not in cat)
    entrada_fresca(e_ref)
    sec = secao_ds(e_ref)
    md = "# Lote P03 Package\n\nSistema sintético para pacote do ensaio.\n"
    criado = cria_ds_tela(e_ref, name, "Ensaio", md)
    SHOT(e_ref, f"{CARPETA_ATUAL}/od034_criado.png")
    diretorio = dir_usuario(e_ref, uid)
    gerados = e_ref.api("estudio/sistema/atualizar", {"id": uid, "files": {"generated": {
        "USAGE.md": "Uso sintético do sistema P03 pela tela do Estúdio.\n",
        "tokens.css": ":root { --accent: #7a3e9d; }\n"}}})
    item = item_ds(e_ref, "user:" + uid)
    item.get_by_role("button", name=f"Ver pacote {name}", exact=True).click()
    detalhe = item.get_by_role("region", name=f"Pacote de {name}")
    detalhe.wait_for(state="visible", timeout=10000)
    info_manifest = json.loads(detalhe.locator("[data-package-manifest]").inner_text())
    info_files = sorted(detalhe.locator("[data-package-files]").inner_text().split(", "))
    SHOT(e_ref, f"{CARPETA_ATUAL}/od034_pacote.png")
    esperado = json.load(open(f"{diretorio}/manifest.json", encoding="utf-8"))
    arquivos = sorted(os.path.relpath(os.path.join(root, file), diretorio)
                      for root, _, names in os.walk(diretorio) for file in names)
    ck(reg, "OD034 tela exibe packageInfo com manifest e arquivos do disco",
       criado and gerados[0] == 200 and info_manifest == esperado and info_files == arquivos,
       {"files": len(info_files), "disk": len(arquivos)})
    G["p03_uid"] = uid


def p03b(reg):
    uid = G.get("p03_uid", "lote-p03-package")
    sid = "user:" + uid
    assets = e_ref.api(f"estudio/sistema/assets?id={sid}")[1] or {}
    root = dir_usuario(e_ref, uid)
    usage = open(f"{root}/USAGE.md", encoding="utf-8").read() if os.path.isfile(f"{root}/USAGE.md") else ""
    tokens = open(f"{root}/tokens.css", encoding="utf-8").read() if os.path.isfile(f"{root}/tokens.css") else ""
    ck(reg, "OD035 assets entregam USAGE.md e tokens.css do sistema", assets.get("usageMd") == usage
       and assets.get("tokensCss") == tokens and bool(usage) and bool(tokens),
       {"usage": len(usage), "tokens": len(tokens)})
    if sid in opcoes_picker(e_ref):
        pid, sess = cria_projeto(e_ref, reg, "Assets P03 Grão de Ensaio", "marketing", sistema=sid)
        before = n_recebidos()
        turnos_antes = len(proj(e_ref, sess).get("turnos") or [])
        envia_pedido(e_ref, sess, "Crie uma peça sintética para a cafeteria fictícia Grão de Ensaio.", reg)
        result = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA)
        turnos = (proj(e_ref, sess).get("turnos") or [])[turnos_antes:]
        systems = recebidos(before)
        SHOT(e_ref, f"{CARPETA_ATUAL}/od035_turno.png")
        captura(e_ref, reg, pid, sess)
        ck(reg, "OD035 tela conclui plano e produção com sistema e USAGE.md",
           result["ok"] and bool(turnos) and all(t.get("estado") == "completed" for t in turnos)
           and bool(systems) and any("Uso sintético do sistema P03" in item for item in systems)
           and any("Sistema sintético para pacote" in item for item in systems),
           {"turn": result, "turns": [t.get("estado") for t in turnos],
            "system_count": len(systems)})
    else:
        ck(reg, "OD035 tela oferece o sistema de pacote", False, sid)


def p03c(reg):
    reg["sem_sessao"] = True
    entrada_fresca(e_ref)
    name = "Excluir P03 Sintetico"
    uid = "excluir-p03-sintetico"
    viu = cria_ds_tela(e_ref, name, "Ensaio", "# Exclusão P03\n\nConteúdo sintético.\n")
    root = dir_usuario(e_ref, uid)
    sec = secao_ds(e_ref)
    item = item_ds(e_ref, "user:" + uid)
    item.get_by_role("button", name=re.compile(r"^Excluir ")).click()
    dialog = item.get_by_role("alertdialog", name="Confirmar exclusão")
    reply = responde(e_ref, "POST", "estudio/sistema/apagar",
                     lambda: dialog.get_by_role("button", name="Confirmar exclusão", exact=True).click())
    removed = aviso(sec, "foi removido deste computador.")
    SHOT(e_ref, f"{CARPETA_ATUAL}/od038_excluido.png")
    ck(reg, "OD038 tela exclui sistema e remove do catálogo e disco",
       viu and reply[0] == 200 and removed and not os.path.exists(root)
       and "user:" + uid not in catalogo_ds(e_ref) and item_ds(e_ref, "user:" + uid).count() == 0,
       {"response": reply[0], "removed": removed})


def p03d(reg):
    reg["sem_sessao"] = True
    start = e_ref.api("estudio/marcas", {"designMd": DESIGN_MD_POMAR})
    bid = str((start[1] or {}).get("id") or "")
    state = espera_marca(e_ref, bid, lambda value: value == "ready", 60) if bid else {}
    meta = state.get("meta") or {}
    uid = str(meta.get("designSystemId") or "").removeprefix("user:")
    brand_root = os.path.join(e_ref.DADOS, "estudio", "marcas", bid)
    system_root = dir_usuario(e_ref, uid) if uid else ""
    asset_root = os.path.join(brand_root, "assets")
    os.makedirs(asset_root, exist_ok=True)
    try:
        with open(os.path.join(asset_root, "ensaio.svg"), "w", encoding="utf-8") as stream:
            stream.write("<svg aria-label='asset sintético P03' />")
        final = e_ref.api(f"estudio/marcas/{bid}/finalize", {}) if bid else (0, {})
        brand_file = os.path.isfile(os.path.join(system_root, "brand.json"))
        asset_file = os.path.join(system_root, "assets", "ensaio.svg")
        entrada_fresca(e_ref)
        item = item_ds(e_ref, "user:" + uid)
        item.get_by_role("button", name="Ver pacote Pomar Fictício", exact=True).click()
        detail = item.get_by_role("region", name="Pacote de Pomar Fictício")
        detail.wait_for(state="visible", timeout=10000)
        screen_files = detail.locator("[data-package-files]").inner_text().split(", ")
        SHOT(e_ref, f"{CARPETA_ATUAL}/od039_sync.png")
        ck(reg, "OD039 finalização sincroniza assets e os exibe no pacote pela tela",
           start[0] == 200 and meta.get("status") == "ready" and final[0] == 200
           and brand_file and ler(asset_file) == "<svg aria-label='asset sintético P03' />"
           and "brand.json" in screen_files and "assets/ensaio.svg" in screen_files,
           {"brand": bid, "system": uid, "finalize": final[0],
            "brand_json": brand_file, "asset": os.path.isfile(asset_file),
            "screen_files": screen_files})
    finally:
        shutil.rmtree(asset_root, ignore_errors=True)


def p03e(reg):
    reg["sem_sessao"] = True
    entrada_fresca(e_ref)
    uid = "od040-p03-sintetico"
    name = "OD040 P03 Sintetico"
    criado = cria_ds_tela(e_ref, name, "Ensaio", "# OD040 P03\n\nSistema sintético.\n")
    root = dir_usuario(e_ref, uid)
    card = f"{root}/preview/cartao.html"
    first = e_ref.api("estudio/sistema/atualizar", {"id": uid, "files": {"generated": {
        "preview/cartao.html": "<p>gerado v1</p>", "README.md": "gerado v1\n"}}})
    manual = "<p>editado pela pessoa dona</p>"
    item = item_ds(e_ref, "user:" + uid)
    item.get_by_role("button", name=re.compile(r"^Editar ")).click()
    form = item.get_by_role("form", name=re.compile(r"^Editar "))
    campos = form.locator("textarea")
    campos.nth(1).wait_for(state="visible", timeout=10000)
    ck(reg, "OD040 tela de edição oferece campos DESIGN.md e README.md", campos.count() >= 2,
       campos.count())
    if campos.count() < 2:
        return
    editor = campos.nth(1)
    initial = editor.input_value()
    editor.fill(manual)
    saved = responde(e_ref, "POST", "estudio/sistema/atualizar",
                     lambda: form.get_by_role("button", name="Salvar", exact=True).click())
    SHOT(e_ref, f"{CARPETA_ATUAL}/od040_editor.png")
    second = e_ref.api("estudio/sistema/atualizar", {"id": uid, "files": {"generated": {
        "preview/cartao.html": "<p>gerado v2</p>", "README.md": "gerado v2\n"}}})
    ck(reg, "OD040 gerador preserva README editado e atualiza preview intocado",
       criado and first[0] == 200 and initial == "gerado v1\n"
       and saved[0] == 200 and second[0] == 200
       and ler(card) == "<p>gerado v2</p>" and ler(f"{root}/README.md") == manual,
       {"card": ler(card), "readme": ler(f"{root}/README.md")})


def p03f(reg):
    reg["sem_sessao"] = True
    entrada_fresca(e_ref)
    source = os.path.join(e_ref.PR, "casa", "p03_import_sintetico")
    os.makedirs(os.path.join(source, "src", "styles"), exist_ok=True)
    try:
        with open(os.path.join(source, "package.json"), "w", encoding="utf-8") as stream:
            json.dump({"name": "projeto-sintetico-p03"}, stream)
        with open(os.path.join(source, "src", "styles", "tokens.css"), "w", encoding="utf-8") as stream:
            stream.write(":root { --color-accent: #7a3e9d; --gap: 12px; }\n")
        sec = secao_ds(e_ref)
        sec.get_by_role("button", name="Importar projeto local", exact=True).click()
        form = sec.get_by_role("form", name="Importar projeto local")
        form.get_by_label("Pasta do projeto local", exact=True).fill(source)
        form.get_by_label("Nome (opcional)", exact=True).fill("Projeto Sintético P03")
        result = responde(e_ref, "POST", "estudio/sistema/importar",
                          lambda: form.get_by_role("button", name="Importar", exact=True).click())
        uid = str((result[1] or {}).get("id") or "")
        directory = dir_usuario(e_ref, uid) if uid else ""
        evidence = json.load(open(f"{directory}/source/token-evidence.json", encoding="utf-8")) if uid else {}
        SHOT(e_ref, f"{CARPETA_ATUAL}/od046_importado.png")
        ck(reg, "OD046 importação pela tela grava evidência de cores e spacing no pacote",
           result[0] == 200 and bool(uid) and set(evidence.get("scannedFiles") or []) == {
               "package.json", "src/styles/tokens.css"}
           and any(row.get("value") == "#7a3e9d" for row in evidence.get("colors", []))
           and any(row.get("value") == "12px" for row in evidence.get("spacing", [])),
           {"id": uid, "scanned": evidence.get("scannedFiles")})
    finally:
        shutil.rmtree(source, ignore_errors=True)


def p03g(reg):
    reg["sem_sessao"] = True
    return _job_contexto(reg, "p03-contexto-github")


def p03h(reg):
    reg["sem_sessao"] = True
    return _job_contexto(reg, "p03-merge-github")


def _job_contexto(reg, uid):
    entrada_fresca(e_ref)
    title = "Contexto P03 Sintético"
    sec = secao_ds(e_ref)
    form_existente = sec.get_by_role("form", name="Criar com IA")
    if form_existente.count() == 0:
        sec.get_by_role("button", name="Criar com IA", exact=True).click()
    form = sec.get_by_role("form", name="Criar com IA")
    form.get_by_label("Nome do sistema", exact=True).fill(title + " " + uid)
    form.get_by_label("Resumo", exact=True).fill("Produto fictício para validar contexto de repositório.")
    form.get_by_label("Repositório GitHub opcional", exact=True).fill(
        "https://github.com/ensaio-sintetico/produto-ficticio")
    reply = responde(e_ref, "POST", "estudio/sistema/jobs",
                    lambda: form.get_by_role("button", name="Gerar sistema", exact=True).click())
    job_id = (reply[1] or {}).get("id")
    if not job_id:
        return ck(reg, "OD048/OD049 tela inicia job com repositório sintético", False, reply)
    T.espera(lambda: (e_ref.api(f"estudio/sistema/job?id={job_id}")[1] or {}).get("status")
             in ("succeeded", "failed"), 60)
    job = e_ref.api(f"estudio/sistema/job?id={job_id}")[1] or {}
    messages = " ".join(str(step.get("message") or "") for step in job.get("steps") or [])
    design_id = str(job.get("designSystemId") or "").removeprefix("user:") or re.sub(
        r"[^a-z0-9]+", "-", f"{title} {uid}".lower()).strip("-")[:64]
    design = le_ds(e_ref, f"user:{design_id}")[1] if design_id else ""
    G[f"{uid}_job"] = job
    G[f"{uid}_design"] = design
    SHOT(e_ref, f"{CARPETA_ATUAL}/{uid}.png")
    if "contexto-github" in uid:
        ck(reg, "OD048 job da tela coleta contexto GitHub sintético",
           job.get("status") == "succeeded" and "GitHub context unavailable" in messages,
           {"status": job.get("status"), "steps": messages[:500]})
    else:
        ck(reg, "OD049 merge injeta notas coletadas no rascunho", job.get("status") == "succeeded"
           and "Source context:" in str(design) and "GitHub repository metadata unavailable" in str(design),
           {"status": job.get("status"), "design": str(design)[:500]})
    return job


def p03i(reg):
    reg["sem_sessao"] = True
    entrada_fresca(e_ref)
    uid = G.get("p03_uid", "lote-p03-package")
    root = dir_usuario(e_ref, uid)
    item = item_ds(e_ref, "user:" + uid)
    raw = baixa_pela_tela(e_ref, item.get_by_role("button", name=re.compile(r"^Baixar ")))
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
        names = archive.namelist()
        skills = archive.read("SKILLS.md").decode("utf-8")
    except Exception as error:
        archive, names, skills = None, [], str(error)
    SHOT(e_ref, f"{CARPETA_ATUAL}/od051_baixado.png")
    ck(reg, "OD051 download pela tela inclui guia, resumo sem frontmatter e referências web",
       archive is not None and "SKILLS.md" in names and "Landing pages & marketing sites" in skills
       and not re.search(r"(?m)^name: Lote P03 Package$", skills)
       and not skills.startswith("---"),
       {"names": names[:12], "skills": skills[:240], "bytes": len(raw)})


CORRIDAS_LOTE = [
    ("p03a", p03a),
    ("p03b", p03b),
    ("p03c", p03c),
    ("p03d", p03d),
    ("p03e", p03e),
    ("p03f", p03f),
    ("p03g", p03g),
    ("p03h", p03h),
    ("p03i", p03i),
]
