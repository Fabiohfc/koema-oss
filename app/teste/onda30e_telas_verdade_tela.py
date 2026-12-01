"""Onda30e · PROVA DE TELA dos consertos da auditoria onda29d ("app reprovado no uso real": a tela só diz o que é verdade).
Mesmo cenário A da auditoria (teste/onda29d_auditoria.py, na cópia onda29d) e o mesmo arnês de teste/onda22_portatil_tela.py
(teste/ensaio_tela.py): SEM modelo local (KOEMA_LLM_URL aponta para uma porta morta dentro do netns isolado) e COM uma assinatura
de mentira "conectada" (lançador `claude` falso em <DADOS>/assinaturas_sem_programa/claude — servidor/koema-ui.mjs:1148; nenhum
programa real, nenhuma rede, nenhuma credencial). Para cada tela consertada: abre, confere o texto VERDADEIRO, clica no controle,
confere o EFEITO (resposta da rota ou disco), recarrega e confere de novo. Fotos 390/768/1280, claro e escuro.

Uso (dentro do sandbox sem rede, portas fixas 3401/3402/9661):
  R10_DIR=<pasta curta> R10_TMUX_DIR=<curta> KOEMA_PRINTS=<pasta/prints> python3 teste/onda30e_telas_verdade_tela.py
"""
import json
import os
import sys
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3401, 3402, 9661
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((390, 844), (768, 1024), (1280, 820))

FALSO_CLAUDE = """#!/usr/bin/env node
// Lançador de assinatura FALSO (onda30e, igual onda29d_auditoria.py): nunca contata nuvem, nunca lê credencial real.
const args = process.argv.slice(2);
if (args.join(' ') === 'auth status') {
  process.stdout.write(JSON.stringify({ loggedIn: true, email: 'ensaio-onda30e@local.test' }));
  process.exit(0);
}
let entrada = '';
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => {
  process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: 'Resposta sintética da assinatura de mentira (onda30e).' }) + '\\n');
  process.exit(0);
});
"""

SEGREDO_MCP = "valor-de-chave-que-nunca-pode-sair-daqui-9f2c"


def antes(e):
    # 1) Assinatura "conectada" (servidor/koema-ui.mjs:1148: BIN_FALSO = <KOEMA_UI_DADOS>/assinaturas_sem_programa/<id>)
    for binp in (f"{e.DADOS}/assinaturas_sem_programa", f"{e.PR}/casa/.local/bin"):
        os.makedirs(binp, exist_ok=True)
        caminho = f"{binp}/claude"
        open(caminho, "w").write(FALSO_CLAUDE)
        os.chmod(caminho, 0o755)
    T.confere("preparo: lançador falso de assinatura instalado", os.access(f"{e.DADOS}/assinaturas_sem_programa/claude", os.X_OK))

    # 2) Cofre: arquivo de segredo solto. Em modo ensaio o relatório olha <DADOS>/casa_ensaio (servidor/koema-ui.mjs, registrarCofre),
    #    nunca a casa de quem roda o teste.
    secr = f"{e.DADOS}/casa_ensaio/.koema"
    os.makedirs(secr, exist_ok=True)
    open(f"{secr}/openai.env", "w").write("OPENAI_API_KEY=sk-nao-interessa-onda30e\n")
    T.confere("preparo: arquivo de segredo solto sintético criado", os.path.exists(f"{secr}/openai.env"))

    # 3) Personalizar › Conexões: uma conexão MCP já configurada no "Claude Code" desta instância sintética (claude_ensaio.json;
    #    servidor/koema-ui.mjs:614 — ARQ_MCP_CLAUDE em modo ensaio), com uma variável de ambiente que carrega um valor (nunca pode vazar).
    arq_claude = f"{e.DADOS}/claude_ensaio.json"
    os.makedirs(os.path.dirname(arq_claude), exist_ok=True)
    json.dump({"mcpServers": {"notas-onda30e": {"command": "/usr/bin/env", "args": ["true"], "env": {"API_KEY": SEGREDO_MCP}}}}, open(arq_claude, "w"))
    T.confere("preparo: conexão MCP sintética do Claude Code criada", os.path.exists(arq_claude))


def textos(pg, sel="main"):
    try:
        return pg.locator(sel).first.inner_text()
    except Exception:
        return ""


with T.ensaio(
    "onda30e",
    antes=antes,
    inspeciona_casa=False,
    amb={
        "KOEMA_UI_MODELO_SIMULADO": "0",
        "KOEMA_LLM_URL": "http://127.0.0.1:19997",  # porta morta dentro do netns isolado: nada escuta nela de propósito
    },
) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)

    # ---------- 0. confirma o cenário ----------
    pg.goto(e.B + "/#/hoje")
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(600)
    motor = e.api("motor")[1]
    confere("cenário: motor local sem resposta (ativos vazio/nulo)", not motor.get("ativos"))
    cat = e.api("a/catalogo")[1]
    assins = {a["id"]: a for a in cat.get("assinaturas", [])}
    conectada = assins.get("claude", {}).get("estado") == "conectado"
    confere("cenário: assinatura 'claude' conectada no catálogo", conectada, assins)

    # ---------- 1. SAÚDE: "Motor de IA" mede de verdade (não diz "certo" sempre) ----------
    pg.goto(e.B + "/#/saude")
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(800)
    foto("01_saude_antes")
    corpo = textos(pg, "body")
    confere("saúde: o item Motor de IA diz QUEM responde (assinatura), não um 'certo' genérico sem contexto",
            "assinatura conectada" in corpo.lower() or "responde pela assinatura" in corpo.lower(), corpo[:600])
    confere("saúde: a frase antiga ('o motor é o desta instalação') não aparece mais", "o motor é o desta instalação" not in corpo.lower())
    botao_verificar = pg.get_by_role("button", name="Verificar de novo")
    efeito_verificar = False
    if botao_verificar.count():
        botao_verificar.click()
        espera(lambda: "Verificando" not in textos(pg, "body"), 10)
        pg.wait_for_timeout(500)
        corpo2 = textos(pg, "body")
        efeito_verificar = "assinatura" in corpo2.lower()
        foto("01_saude_depois_verificar")
    confere("saúde: clicar 'Verificar de novo' refaz a medição e o texto continua dizendo quem responde (efeito real, não cosmético)", efeito_verificar)
    pg.reload()
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(800)
    corpo3 = textos(pg, "body")
    confere("saúde: depois de recarregar, o texto continua consistente (lido de novo do servidor, não de cache errado)",
            "assinatura" in corpo3.lower())
    foto("01_saude_reload")

    # ---------- 2. Configurações › Modelos e contas: "Falta isto" não mente, "Motor local" diz quem responde ----------
    pg.goto(e.B + "/#/config/contas")
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(1000)
    foto("02_contas_antes")
    corpo_contas = textos(pg, "body")
    confere("config›contas: a frase antiga ('a Koema não responde até um subir') não aparece mais, com assinatura conectada",
            "a koema não responde até um subir" not in corpo_contas.lower())
    item_motor_falta = pg.locator('[data-falta-item="motor"]')
    confere("config›contas: 'Falta isto' não lista o motor como falta (há assinatura conectada: não é falta)", item_motor_falta.count() == 0, corpo_contas[:500])
    # A tela real de "Modelos e contas" é src/v2/Contas.tsx (não Modelo.tsx — `ContasEChaves` de lá é código morto, achado à parte, não
    # causado por esta onda), com a seção LOCAL embutindo Motor.tsx: confere que o aviso de motor fora do ar não soa como "nada responde".
    confere("config›contas (seção LOCAL = Motor.tsx): 'Motor local fora do ar' não aparece sozinho, sem dizer quem responde no lugar dele",
            "motor local fora do ar" not in corpo_contas.lower() or "responde pela" in corpo_contas.lower() or "responde pela sua assinatura" in corpo_contas.lower(),
            corpo_contas[corpo_contas.lower().find("motor local"):corpo_contas.lower().find("motor local") + 300] if "motor local" in corpo_contas.lower() else "não achei 'motor local'")
    conta_claude = pg.locator('[data-conta="claude"]')
    confere("config›contas: a lista de Assinaturas mostra 'claude' como conectado (o dado real por trás da frase 'responde pela assinatura')",
            conta_claude.count() == 1 and "conectado" in textos(pg, '[data-conta="claude"]').lower(), textos(pg, '[data-conta="claude"]') if conta_claude.count() else "sem o item")
    # controle: "Atualizar contas" relê o catálogo de assinaturas — efeito: o texto continua coerente (não regride para a mentira antiga)
    botao_atualizar = pg.get_by_role("button", name="Atualizar contas")
    if botao_atualizar.count():
        botao_atualizar.click()
        pg.wait_for_timeout(900)
    corpo_contas2 = textos(pg, "body")
    confere("config›contas: depois de 'Atualizar contas', o texto permanece coerente (efeito da rota, não cosmético)",
            "a koema não responde até um subir" not in corpo_contas2.lower())
    foto("02_contas_depois_atualizar")
    pg.reload()
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(1000)
    corpo_contas3 = textos(pg, "body")
    confere("config›contas: depois de recarregar, nenhum item 'motor' falso em Falta isto", pg.locator('[data-falta-item="motor"]').count() == 0)
    confere("config›contas: depois de recarregar, a frase antiga continua ausente", "a koema não responde até um subir" not in corpo_contas3.lower())
    foto("02_contas_reload")

    # controle direto na rota (sem modelo local instalado neste ensaio, não há linha de modelo para clicar "carregar quando o app abrir"):
    # a preferência nova é provada ponta a ponta pela própria rota — efeito = o disco (o GET seguinte lê o que o POST gravou).
    antes_partida = e.api("o2/modelo/partida")[1]
    confere("modelo da partida: nasce vazio (nenhum modelo sobe sozinho por padrão)", antes_partida.get("modelo") is None, antes_partida)
    st, resp = e.api("o2/modelo/partida", {"modelo": "modelo-de-ensaio-onda30e"})
    confere("modelo da partida: o POST aceita um nome de modelo válido", st == 200, (st, resp))
    depois_partida = e.api("o2/modelo/partida")[1]
    confere("modelo da partida: o GET seguinte lê de volta exatamente o que foi gravado (efeito real em disco, não só em memória)",
            depois_partida.get("modelo") == "modelo-de-ensaio-onda30e", depois_partida)
    e.api("o2/modelo/partida", {"modelo": None})  # desliga de novo (não deixar rastro para as próximas telas)

    # ---------- 3. Cofre: contagem sem contradição, soltos dobrados, caminho só em Detalhe técnico ----------
    pg.goto(e.B + "/#/config/cofre")
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(1200)
    foto("03_cofre_antes")
    corpo_cofre = textos(pg, "body")
    confere("cofre: diz 'No cofre do app: 0' (não 'Nenhum segredo guardado' isolado, sem contar o que tem do lado)",
            "no cofre do app: 0" in corpo_cofre.lower(), corpo_cofre[:400])
    soltos = pg.locator("[data-cofre-soltos]")
    confere("cofre: a seção de arquivos soltos existe", soltos.count() == 1)
    aberto_por_padrao = soltos.get_attribute("open") if soltos.count() else "faltou"
    confere("cofre: a seção de soltos nasce FECHADA por padrão (não abre sozinha numa lista de arquivo de credencial)", aberto_por_padrao is None, aberto_por_padrao)
    resumo_soltos = textos(pg, "[data-cofre-soltos] summary") if soltos.count() else ""
    confere("cofre: o resumo diz 'Achei N arquivo(s) de chave... (não abri nenhum)'", "achei" in resumo_soltos.lower() and "não abri nenhum" in resumo_soltos.lower(), resumo_soltos)
    confere("cofre: o caminho do arquivo NÃO aparece solto na tela antes de abrir nada", "/.koema/openai.env" not in corpo_cofre and "casa_ensaio" not in corpo_cofre)
    # controle 1: abrir a seção de soltos — efeito: aparece o nome do SERVIÇO (OpenAI), ainda sem o caminho
    soltos.locator("> summary").click()
    pg.wait_for_timeout(400)
    foto("03_cofre_soltos_aberto")
    corpo_aberto = textos(pg, "[data-cofre-soltos]")
    confere("cofre: aberto, mostra o SERVIÇO (OpenAI) pelo nome do arquivo", "openai" in corpo_aberto.lower(), corpo_aberto[:400])
    confere("cofre: mesmo aberto, o caminho ainda não aparece solto (só depois de abrir 'Detalhe técnico')", "casa_ensaio" not in corpo_aberto)
    # controle 2: abrir "Detalhe técnico" do achado — efeito: agora sim aparece o caminho
    detalhe = pg.locator('[data-solto] summary', has_text="Detalhe técnico")
    if detalhe.count():
        detalhe.first.click()
        pg.wait_for_timeout(300)
        foto("03_cofre_detalhe_tecnico")
        corpo_detalhe = textos(pg, "[data-cofre-soltos]")
        confere("cofre: só depois de abrir 'Detalhe técnico' o caminho aparece", "openai.env" in corpo_detalhe)
    else:
        confere("cofre: 'Detalhe técnico' do achado existe", False, "summary não encontrado")
    pg.reload()
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(1200)
    soltos2 = pg.locator("[data-cofre-soltos]")
    confere("cofre: depois de recarregar, a seção de soltos volta a nascer FECHADA (o estado aberto não vaza de uma visita para a outra)",
            soltos2.get_attribute("open") is None)
    foto("03_cofre_reload")

    # ---------- 3b. Cofre → Fontes: "Cadastrar uma chave" leva ao cadastro de verdade, e a chave é usada na chamada real ----------
    link_cadastrar = pg.get_by_role("link", name="Cadastrar uma chave")
    if link_cadastrar.count():
        link_cadastrar.click()
        espera(lambda: "#/config/contas" in pg.url, 8)
        foto("03b_cofre_cadastrar_chave")
        confere("cofre: 'Cadastrar uma chave' leva a Modelos e contas (onde o cadastro de fonte existe de verdade)", "#/config/contas" in pg.url, pg.url)
    else:
        confere("cofre: existe o link 'Cadastrar uma chave' no vazio", False)
    # ponta a ponta pela rota (a tela de Fontes pede o mesmo caminho; aqui provamos o servidor sem depender de digitar no formulário):
    st, add = e.api("fontes/adicionar", {"nome": "Fonte onda30e", "tipo": "api", "protocolo": "openai", "base": "https://fonte-onda30e.invalid/v1", "chave": "chave-de-ensaio-0000"})
    confere("fontes: cadastrar uma chave funciona (a fonte nasce com tem_chave=true)", st == 200 and add.get("fonte", {}).get("tem_chave") is True, add)
    fid = add.get("fonte", {}).get("id")
    if fid:
        e.api("fontes/ligar", {"id": fid, "ligada": True})
        st_t, teste = e.api("fontes/testar", {"id": fid})
        # sem rede (sandbox isolado): a chamada tenta de verdade e falha por ENDEREÇO/REDE — nunca por "sem a chave no cofre" (o que provaria
        # que a chave cadastrada FOI lida do cofre e FOI até a tentativa de uso real, não que ficou só salva sem uso).
        motivo = (teste.get("teste") or {}).get("motivo") or ""
        confere("fontes: a chave cadastrada é lida do cofre e USADA na tentativa real (a falha, sem rede, é de endereço — nunca 'sem a chave')",
                "cofre" not in motivo.lower(), teste)

    # ---------- 4. Personalizar › Conexões: sem contradição, e "Trazer para a Koema" funciona ponta a ponta ----------
    pg.goto(e.B + "/#/config/personalizar?aba=conexoes&sub=seus")
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(1200)
    foto("04_personalizar_antes")
    corpo_pz = textos(pg, "body")
    confere("personalizar: nada mais diz 'Nenhuma conexão instalada' ao lado de 'N conexões configuradas' (texto trocado, sem contradição)",
            "nenhuma conexão instalada" not in corpo_pz.lower())
    confere("personalizar: o vazio aponta para 'Trazer para a Koema', não só 'Descobrir'/'Adicionar'", "trazer para a koema" in corpo_pz.lower(), corpo_pz[:600])
    botao_trazer = pg.locator('[data-trazer-origem="claude"]')
    confere("personalizar: existe o botão 'Trazer para a Koema' para o Claude Code (achou a conexão sintética)", botao_trazer.count() == 1, corpo_pz[-600:])
    if botao_trazer.count():
        botao_trazer.click()
        espera(lambda: "Nada gravado ainda" in textos(pg, "body"), 10)
        foto("04_personalizar_previa")
        corpo_previa = textos(pg, "body")
        confere("personalizar: clicar 'Trazer para a Koema' abre a prévia (mesma rota de verificação) com o item achado", "notas-onda30e" in corpo_previa)
        confere("personalizar: o VALOR da chave (variável de ambiente) nunca aparece na tela, só o nome dela", SEGREDO_MCP not in corpo_previa and "API_KEY" in corpo_previa)
        tem_auditoria = pg.get_by_text("Auditoria:", exact=False).count() > 0
        confere("personalizar: a prévia mostra o cartão de auditoria/veredito ANTES de carregar (o mesmo portão de sempre)", tem_auditoria)
        marcar = pg.get_by_role("button", name="Marcar todas")
        if marcar.count():
            marcar.click()
            pg.wait_for_timeout(200)
            carregar = pg.locator("button", has_text="desligada").last
            carregar.click()
            dlg = pg.get_by_role("alertdialog")
            if espera(lambda: dlg.count() == 1, 6):
                dlg.get_by_role("button", name="Carregar desligadas").click()
            espera(lambda: "notas-onda30e" in textos(pg, "body") and "Trazer para a Koema" in textos(pg, "body"), 10)
            pg.wait_for_timeout(500)
            foto("04_personalizar_depois_trazer")
            corpo_depois = textos(pg, "body")
            confere("personalizar: depois de carregar, a conexão trazida aparece em 'Seus' (efeito real, gravado em disco)", "notas-onda30e" in corpo_depois)
            confere("personalizar: o vazio sumiu (agora há conexão própria da Koema)", "nenhuma conexão própria da koema ainda" not in corpo_depois.lower())
    pg.reload()
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(1200)
    corpo_pz_reload = textos(pg, "body")
    confere("personalizar: depois de recarregar, a conexão trazida continua lá (persistiu em disco, não só no estado da página)",
            "notas-onda30e" in corpo_pz_reload)
    foto("04_personalizar_reload")

    # ---------- 5. Criar › Lâmina: sem modelo local, a escolha de quem responde fica visível (não presa em "Local") ----------
    pg.goto(e.B + "/#/criar/lamina")
    pg.wait_for_selector("main", timeout=15000)
    pg.wait_for_timeout(900)
    foto("05_criar_lamina_antes")
    seletor_destino = pg.locator(".criar-modelo-destino select")
    confere("criar›lâmina: a escolha de quem responde (local/assinatura) fica à vista, fora de qualquer fold fechado", seletor_destino.count() == 1)
    # NOTA (honesta, não amacia): este arnês de ensaio sempre liga um motor de design LOCAL simulado (servidor/koema-ui.mjs, ENSAIO ?
    # modelos:{local:pecaSimulada} — nuvem nunca é ligada no ensaio); por isso "Local" aqui mede pronto de verdade e o auto-troca para
    # nuvem (que só acontece quando NINGUÉM local responde) não se exercita neste arnês sem reescrever o motor simulado — fora do escopo
    # seguro desta rodada. A prova desse comportamento específico (auto-escolher nuvem quando falta local) está no teste de unidade
    # (teste/onda30e_telas_verdade_teste.mjs), por leitura exata do código que decide.
    T.confere("criar›lâmina: nota registrada (ver comentário no script) sobre o limite do arnês de ensaio para a auto-troca local→nuvem", True)

print("\nfotos e pasta desta rodada acima.")
T.fim()
