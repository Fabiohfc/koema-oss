"""Corrida pela tela do OD049, com origem inteiramente sintética."""
import re
import shutil


def s049a(reg):
    reg["sem_sessao"] = True
    titulo = "OD049 Ensaio Contexto Positivo"
    uid = "od049-ensaio-contexto-positivo"
    url = "https://github.com/ensaio-sintetico/produto-ficticio"
    raiz = dir_usuario(e_ref, uid)
    try:
        entrada_fresca(e_ref)
        sec = secao_ds(e_ref)
        sec.get_by_role("button", name="Criar com IA", exact=True).click()
        form = sec.get_by_role("form", name="Criar com IA")
        form.get_by_label("Nome do sistema", exact=True).fill(titulo)
        form.get_by_label("Resumo", exact=True).fill("Resumo original sintético do ensaio.")
        form.get_by_label("Repositório GitHub opcional", exact=True).fill(url)
        status, job = responde(e_ref, "POST", "estudio/sistema/jobs",
                               lambda: form.get_by_role("button", name="Gerar sistema").click())
        T.espera(lambda: aviso(sec, "Design system ready for review", 1), 90)
        entrada_fresca(e_ref)
        item = item_ds(e_ref, "user:" + uid)
        item.get_by_role("button", name=re.compile(r"^Editar ")).click()
        editor = item.get_by_role("form", name=f"Editar {titulo}")
        markdown = editor.locator("textarea").first.input_value()
        SHOT(e_ref, f"{CARPETA_ATUAL}/od049_contexto_positivo.png")
        ck(reg, "OD049 tela mescla contexto positivo sintético no rascunho",
           status == 200 and bool(job.get("id"))
           and "Resumo original sintético do ensaio." in markdown
           and "Fetched GitHub context:" in markdown
           and "Produto fictício com cartões claros" in markdown
           and "produto-ficticio-ui" in markdown,
           {"status": status, "job": job.get("id"),
            "resumo": "Resumo original sintético do ensaio." in markdown,
            "readme": "Produto fictício com cartões claros" in markdown})
    finally:
        shutil.rmtree(raiz, ignore_errors=True)


CORRIDAS_LOTE = [("s049a", s049a)]
