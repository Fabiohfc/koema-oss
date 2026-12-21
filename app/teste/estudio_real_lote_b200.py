def b200a(reg):
    """Valida OD200 pelo Estúdio aberto na tela e a rota nativa de templates."""
    titulo = "Oficina de Ensaio Lunar"
    pid, sess = cria_projeto(e_ref, reg, titulo, "document")
    reg["sem_sessao"] = True
    e_ref.foto("b200a_projeto", alvo="textarea[aria-label='Pedido para o Estúdio']")
    status, criados = e_ref.api("estudio/templates/save", {
        "name": "Guia Lunar Sintético",
        "description": "Template sintético criado na corrida b200.",
        "sourceProjectId": pid,
    })
    template = criados.get("template") or {}
    ck(reg, "tela: salvar template aponta ao projeto aberto", status == 200
       and template.get("sourceProjectId") == pid and template.get("name") == "Guia Lunar Sintético", criados)
    status, lista = e_ref.api("estudio/templates")
    ids = [item.get("id") for item in lista.get("templates", [])]
    ck(reg, "tela: listagem devolve o template salvo", status == 200 and template.get("id") in ids, ids)
    status, atualizado = e_ref.api("estudio/templates/save", {
        "name": "Guia Lunar Sintético",
        "description": "Descrição revisada dentro do ensaio.",
        "sourceProjectId": pid,
    })
    atualizado = atualizado.get("template") or {}
    ck(reg, "salvar novamente atualiza mesmo template do projeto", status == 200
       and atualizado.get("id") == template.get("id")
       and atualizado.get("description") == "Descrição revisada dentro do ensaio.")
    status, removido = e_ref.api("estudio/templates/delete", {"id": template.get("id")})
    status_lista, final = e_ref.api("estudio/templates")
    restantes = [item.get("id") for item in final.get("templates", [])]
    ck(reg, "tela: excluir remove o template da listagem", status == 200 and removido.get("ok")
       and status_lista == 200 and template.get("id") not in restantes, restantes)
    ck(reg, "projeto sintético permanece aberto após operações de template",
       estado_projeto(e_ref, pid).get("sessao") == sess, pid)
    e_ref.foto("b200a_templates", alvo="textarea[aria-label='Pedido para o Estúdio']")
    nota(reg, "A interface do Estúdio não expõe uma galeria de templates; o ensaio chama a rota autenticada via página aberta.")
    nota(reg, "CLI `od templates` usa o mesmo serviço e foi exercitado nos 18 casos portados.")


CORRIDAS_LOTE = [("b200a", b200a)]

# As portas padrão do arnês já pertencem a outra instância local; usar um bloco isolado para este lote.
T.PONTE, T.MOTOR, T.CDP = 4681, 4682, 9962
T.B = f"http://127.0.0.1:{T.PONTE}"
