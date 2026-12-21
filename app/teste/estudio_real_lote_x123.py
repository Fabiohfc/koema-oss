import os
import tempfile

# Portas já vêm de KOEMA_ENSAIO_PORTAS (exportado pelo enxame); estudio_real.py faz monkey-patch no ensaio_tela.
# Não sobrescrever T.PONTE/T.MOTOR/T.CDP aqui — quebraria o patch.


def x123a(reg):
    """OD123: importar projeto local pela tela copia arquivos e confirma na seção de sistemas."""
    reg["sem_sessao"] = True

    # Pasta sintética com dois arquivos regulares e um oculto (deve ser ignorado).
    origem = tempfile.mkdtemp(prefix="od123-import-")
    try:
        with open(os.path.join(origem, "index.html"), "w", encoding="utf-8") as f:
            f.write("<!doctype html><html><body><h1>Grão de Ensaio</h1></body></html>")
        with open(os.path.join(origem, "notas.md"), "w", encoding="utf-8") as f:
            f.write("# Notas fictícias\nConteúdo sintético para o ensaio.\n")
        with open(os.path.join(origem, ".segredo"), "w", encoding="utf-8") as f:
            f.write("deve ser ignorado")

        entrada_fresca(e_ref)
        secao = secao_ds(e_ref)
        btn = secao.get_by_role("button", name="Importar projeto local")
        ck(reg, "botão 'Importar projeto local' visível na seção de sistemas", btn.count() == 1)
        if btn.count() != 1:
            return
        btn.click()
        form = secao.locator("form[aria-label='Importar projeto local']")
        ck(reg, "formulário de importação abriu", form.count() == 1)
        if form.count() != 1:
            return

        campo_path = form.locator("label.est-campo", has_text="Pasta do projeto local").locator("input")
        campo_nome = form.locator("label.est-campo", has_text="Nome (opcional)").locator("input")
        submit = form.get_by_role("button", name="Importar", exact=True)

        campo_path.fill(origem)
        campo_nome.fill("Ensaio OD123")
        SHOT(e_ref, f"{CARPETA_ATUAL}/antes_importar.png")

        resposta = responde(e_ref, "POST", "estudio/sistema/importar", lambda: submit.click())
        ck(reg, "POST /api/k/estudio/sistema/importar devolveu 200", resposta[0] == 200,
           {"status": resposta[0], "id": (resposta[1] or {}).get("id")})

        confirmou = aviso(secao, 'Projeto importado como "Ensaio OD123".', 20)
        ck(reg, "tela confirmou importação com o nome informado", confirmou)
        SHOT(e_ref, f"{CARPETA_ATUAL}/depois_importar.png")

        # Verifica que os arquivos chegaram ao diretório de sistemas do usuário.
        sid = (resposta[1] or {}).get("id") or ""
        if sid:
            pasta_sistema = dir_usuario(e_ref, sid)
            tem_index = os.path.isfile(os.path.join(pasta_sistema, "index.html"))
            tem_notas = os.path.isfile(os.path.join(pasta_sistema, "notas.md"))
            tem_segredo = os.path.isfile(os.path.join(pasta_sistema, ".segredo"))
            ck(reg, "index.html copiado para o sistema importado", tem_index)
            ck(reg, "notas.md copiado para o sistema importado", tem_notas)
            ck(reg, "arquivo oculto .segredo foi ignorado na importação", not tem_segredo)
        else:
            ck(reg, "id do sistema retornado para verificação dos arquivos", False, resposta[1])
    finally:
        __import__("shutil").rmtree(origem, ignore_errors=True)


CORRIDAS_LOTE = [("x123a", x123a)]