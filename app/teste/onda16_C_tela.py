"""Onda16 C: ensaio com casa isolada, dados sintéticos e nenhuma automação ligada.
R10_DIR e KOEMA_PRINTS devem apontar para pasta NOVA. Usa o ensaio oficial.
Comando de integração (fora do sandbox):
R10_TMUX_DIR=/tmp/onda16_c_tmux R10_DIR=~/work/koema_claude8/prints_onda16_C/ensaio KOEMA_PRINTS=~/work/koema_claude8/prints_onda16_C python3 teste/onda16_C_tela.py
"""
import json, os, subprocess
import ensaio_tela as T

def semear(e):
    # Peça de ensaio produzida pelo acervo real; miniatura vem de d/html, sem imagem de fachada.
    programa = """
    import { criarDesign } from './servidor/design/design.mjs';
    const peca = { formato: 1, tipo: 'lamina', sistema: 'koema', nome: 'Ensaio · Uma ideia por vez', quadro: { largura: 1920, altura: 1080 }, paginas: [{ id: 'p1', elementos: [
      { id: 'titulo', tipo: 'titulo', caixa: [100, 100, 1500, 160], texto: 'Uma ideia por vez' },
      { id: 'corpo', tipo: 'texto', caixa: [100, 340, 1300, 240], texto: 'Projeto sintético do ensaio de tela. A miniatura é a própria peça renderizada.' }
    ] }] };
    const d = criarDesign({ raiz: process.argv[1], env: {}, modelos: { local: async () => peca } });
    await d.gerar({ pedido: 'Uma ideia por vez', brief: { tipo: 'lamina', sistema: 'koema' } });
    """
    subprocess.run(["node", "--input-type=module", "-e", programa, os.path.join(e.PR, "design")], cwd=T.RAIZ, check=True)

with T.ensaio("onda16_C", amb={"KOEMA_DESIGN_RAIZ": "{PR}/design"}, antes=semear) as e:
    pg = e.pg
    pg.goto(e.B + "/#/criar")
    # P2-14: novo layout com caixa de pedido no topo e chips de formato
    pg.get_by_role("heading", name="O que vamos criar hoje?").wait_for()
    pg.get_by_text("Carregando suas criações…").wait_for(state="hidden")
    e.confere("caixa de pedido visível", pg.get_by_placeholder("Descreva o que quer criar").count() == 1)
    e.confere("chips de formato disponíveis", pg.locator("nav[aria-label='Formatos disponíveis'] a.k-badge").count() >= 2)
    e.confere("mais formatos recolhido", pg.locator("details summary").filter(has_text="Mais formatos em breve").count() == 1)
    e.foto("criar_inicio")
    e.confere("projeto recente usa miniatura real do servidor", e.espera(lambda: pg.locator(".criar-miniatura iframe").count() == 1))
    rec = pg.locator("a.criar-recente").first.inner_text()
    e.confere("18d P2-12: cartão da lâmina diz a versão de verdade (nunca 'vundefined') e a data dd/mm/aaaa", "vundefined" not in rec and "Lâmina · v1" in rec and __import__("re").search(r"\d{2}/\d{2}/\d{4}", rec) is not None, rec)
    e.foto("criar_projeto_recente", larguras=((1280, 820), (768, 900), (390, 844)))
    pg.locator("a.criar-recente").first.click()
    pg.locator(".criar-quadro iframe").wait_for()
    e.confere("projeto abre editor com versões e exportação", pg.locator(".criar-versoes button").count() == 1 and pg.get_by_role("button", name="PDF", exact=True).count() == 1)
    e.foto("criar_projeto_aberto")
    pg.get_by_role("link", name="Voltar aos projetos", exact=True).click()
    # Compartilhados só aparece se existir; no ensaio sintético não há, então pulamos essa verificação
    # Busca de projetos continua acessível via input existente
    busca = pg.get_by_role("searchbox", name="Buscar projetos")
    if busca.count() > 0:
        busca.fill("Projeto ausente")
        pg.get_by_role("heading", name="Nenhum projeto encontrado").wait_for()
        e.foto("criar_busca_vazia")
        busca.fill("")
    # Navega para lâmina via chip
    pg.locator("nav[aria-label='Formatos disponíveis'] a[href*='/criar/lamina']").click()
    pg.get_by_role("log", name="Conversa da criação").wait_for()
    e.confere("brief continua acessível", pg.get_by_text("Resumo do pedido e sistema de design", exact=True).count() == 1)
    e.foto("criar_editor_lamina")
    pg.goto(e.B + "/#/criar/imagem")
    pg.get_by_text("Opções da imagem", exact=True).wait_for()
    e.foto("criar_editor_imagem")

    pg.goto(e.B + "/#/automacoes")
    pg.get_by_role("textbox", name="Descreva sua automação").wait_for()
    e.confere("conversa é o modo inicial", pg.get_by_role("button", name="Conversa", exact=True).get_attribute("aria-pressed") == "true")
    e.confere("a lista anterior segue alcançável", pg.get_by_text("Suas automações · avisos e agendamentos", exact=True).count() == 1)
    e.foto("automacoes_inicio", larguras=((1280, 820), (768, 900), (390, 844)))

    # Resposta da IA injetada só no navegador; rotas de persistência continuam reais.
    # O backend/harness é exercitado separadamente por onda16_C_teste.mjs.
    proposta = {"id": "rotina-ensaio", "nome": "Revisar pendências", "gatilhos": [{"id": "manual", "tipo": "manual"}], "passos": [
        {"id": "ler", "tipo": "ler_fonte", "params": {"fonte": "quadro"}},
        {"id": "avisar", "tipo": "aviso_app", "params": {"titulo": "Pendências", "texto": "{{passos.ler.saida}}"}},
    ]}
    pedidos = []
    def agente(route):
        pedidos.append(route.request.post_data_json)
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "definicao": proposta}))
    pg.route("**/api/k/f/pedir", agente)
    pg.get_by_role("textbox", name="Descreva sua automação").fill("Leia as pendências e me avise no app")
    pg.get_by_role("button", name="Enviar", exact=True).click()
    pg.get_by_text("Rascunho atualizado", exact=False).wait_for()
    e.confere("proposta forma os dois passos no grafo", pg.locator('[data-no="ler"]').count() == 1 and pg.locator('[data-no="avisar"]').count() == 1)
    e.confere("propor não salva nem liga", e.api("f/fluxos")[1].get("fluxos") == [])
    e.foto("automacoes_proposta")
    pg.get_by_role("button", name="Modo avançado", exact=True).click()
    e.confere("rascunho é o mesmo no modo avançado", pg.get_by_role("textbox", name="Nome da automação").input_value() == proposta["nome"])
    pg.get_by_role("radio", name="Grafo", exact=True).click()
    pg.locator('[data-no="avisar"]').click()
    e.foto("automacoes_avancado_grafo")
    pg.get_by_role("radio", name="Lista", exact=True).click()
    e.foto("automacoes_avancado_lista")
    pg.get_by_role("button", name="Salvar", exact=True).click()
    e.dlg().wait_for()
    e.dlg().get_by_role("button", name="Salvar o rascunho", exact=True).click()
    pg.wait_for_url("**/#/automacoes/rotina-ensaio")
    e.confere("salvar não ativa", e.api("f/fluxo?id=rotina-ensaio")[1].get("estado") == "rascunho")
    e.confere("18d P3-19: salvo e desligado → Testar e Ligar ativos e o selo diz 'rascunho salvo'", pg.get_by_role("button", name="Testar", exact=True).is_enabled() and pg.get_by_role("button", name="Ligar", exact=True).is_enabled() and "rascunho salvo" in pg.locator("main").inner_text())
    e.foto("automacoes_salva_desligada")
    pg.get_by_role("textbox", name="Nome da automação").fill("Revisar pendências (editada)"); pg.wait_for_timeout(200)
    e.confere("18d P3-19: com mudança não salva, Testar e Ligar desligados (rodam a versão salva)", not pg.get_by_role("button", name="Testar", exact=True).is_enabled() and not pg.get_by_role("button", name="Ligar", exact=True).is_enabled())
    e.foto("automacoes_mudanca_pendente")
    pg.get_by_role("textbox", name="Nome da automação").fill(proposta["nome"]); pg.wait_for_timeout(200)
    pg.get_by_text("Catálogo de passos e conectores", exact=True).click()
    e.confere("18d P2-7: o catálogo diz 'Parâmetros', nunca 'args'", "args" not in pg.locator(".automacoes-catalogo").all_inner_texts().__str__())
    pg.get_by_text("E-mail, SAP (leitura)", exact=False).scroll_into_view_if_needed()
    titulos = pg.locator(".automacoes-catalogo h3").all_inner_texts()
    e.confere("18i P3-8: o catálogo não usa nome técnico como título", not any(t.strip() in ("decisoes", "servicos", "recall", "timers", "quadro", "motor", "arquivo", "logs") for t in titulos) and "systemd" not in " ".join(pg.locator(".automacoes-catalogo").all_inner_texts()), titulos)
    e.foto("automacoes_catalogo")
    pg.unroute("**/api/k/f/pedir", agente)
T.fim()
