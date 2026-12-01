"""Onda 22 · primeira pessoa nova, modo portátil REAL, HOME vazia, sem kernel do dono.
Uso: R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda22_portatil_tela.py
Só motor/dados sintéticos. T.ensaio mantém fotos 390/768/1280, claro/escuro, sem rolagem horizontal e limpeza por PID.
"""
import json
import os
from pathlib import Path
import re
import shutil
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3362, 3363, 9643
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820), (768, 1024), (390, 844))


def antes(e):
    # Só utilitários explícitos: descoberta portátil não alcança programas de conta reais no PATH.
    os.makedirs(f"{e.PR}/bin")
    for programa in ("node", "python3", "git", "tmux", "sh", "bash", "uname", "which"):
        real = shutil.which(programa)
        if real: os.symlink(real, f"{e.PR}/bin/{programa}")
    T.confere("preparo: HOME nova vazia, nenhuma nota herdada", os.listdir(f"{e.PR}/casa") == [] and not list(Path(e.HUB).glob("*.md")))


with T.ensaio("onda22_portatil", antes=antes, portatil=True, inspeciona_casa=False, amb={
    "PATH": "{PR}/bin", "KOEMA_ASSINATURAS_BASE": "{PR}/assinaturas",
    "KOEMA_PRIMEIRA_MOTORES": json.dumps([{"id": "ensaio22", "nome": "Motor sintético onda22", "base": f"http://127.0.0.1:{T.MOTOR}/v1"}]),
}, motor_amb={"SIM_PEDIDOS": "{PR}/pedidos.jsonl", "SIM_OCIOSO": "1"}) as e:
    # SIM_OCIOSO (onda26a): o motor embutido fica no ar mas OCIOSO o teste inteiro (como logo depois de abrir o app) — o caso de
    # verdade do defeito 1. Sem o conserto de `servidor/koema-ui.mjs` (função `motor`), a conversa real mais abaixo ficaria bloqueada.
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    raiz = Path(e.PR)
    def computador_sintetico(rota):
        # Conserva descoberta de motores/contas da ponte real; só os dados de hardware da foto são sintéticos.
        resposta = rota.fetch()
        pc = resposta.json()
        pc["sistema"] = "Linux (ensaio sintético)"
        pc["maquina"] = {"memoria_gib": 16, "memoria_livre_gib": 12, "processador": "Processador sintético onda22", "nucleos": 4, "placa": None, "placa_gib": None, "placa_incerta": False}
        rota.fulfill(response=resposta, json=pc)
    pg.route("**/api/k/o2/primeira/computador", computador_sintetico)
    confere("partida: portátil real, sem KOEMA_UI_DADOS", e.AMB["KOEMA_UI_DADOS"] == "" and (Path(e.DADOS) / "instalacao.json").is_file() and not (raiz / "casa/.koema/koema.py").exists())
    pg.wait_for_selector("[data-primeira=boas-vindas]", timeout=15000)
    confere("primeira execução: nome e avatar Koema", "Oi, eu sou a Koema." in pg.locator("[data-fala]").inner_text() and pg.locator("[data-primeira] header").inner_text().startswith("Koema") and pg.locator("[data-primeira] .av-vivo[role=img]").count() == 1)
    confere("primeira execução: ícone carregou", espera(lambda: pg.locator("img[src='/icone-32.png']").evaluate("e => e.complete && e.naturalWidth > 0")))
    foto("boas_vindas")
    pg.get_by_role("button", name="Começar", exact=True).click()
    pg.wait_for_selector("[data-maquina]", timeout=20000); foto("computador")
    pg.get_by_role("button", name="Continuar", exact=True).click()
    pg.wait_for_selector("[data-primeira=motor]")
    confere("pede um motor e oferece os três caminhos", pg.get_by_role("radiogroup", name="Como você quer ligar o motor de IA").get_by_role("radio").count() == 3)
    foto("escolher_motor")
    # Também fotografa os outros caminhos que existem; nenhuma chave ou download real é usado.
    pg.locator("[data-caminho=chave]").click(); foto("caminho_chave")
    pg.locator("[data-caminho=baixar]").click(); foto("caminho_baixar")
    pg.locator("[data-caminho=aqui]").click()
    # Defeito 2 (onda26a): "Procurar de novo" sonda de novo o computador (pelo teclado) e a opção pronta continua na lista depois.
    procurar_de_novo = pg.get_by_role("button", name="Procurar de novo", exact=True)
    procurar_de_novo.press("Enter")
    foto("procurando_de_novo")
    pg.wait_for_selector("text=Procurar de novo", timeout=10000)
    confere("defeito 2: sondar de novo (pelo teclado) mantém a opção pronta na lista", pg.get_by_role("button", name="Usar Motor sintético onda22", exact=True).count() == 1)

    # Defeito 3 (onda26a): endereço de servidor local fora das portas padrão (11434, 1234, 8080) — validado no SERVIDOR.
    campo_endereco = pg.get_by_label("Endereço do servidor local", exact=True)
    campo_endereco.fill("http://8.8.8.8:1234")  # fora desta máquina: tem de ser recusado, com motivo claro, sem nenhum pedido de rede
    pg.get_by_role("button", name="Procurar nesse endereço", exact=True).click()
    pg.wait_for_selector("[role=alert]:has-text('endereço inválido')", timeout=10000)
    foto("endereco_fora_da_maquina_recusado")
    confere("defeito 3: endereço fora desta máquina é recusado com motivo claro", "endereço inválido" in pg.locator("[role=alert]").inner_text())
    campo_endereco.fill(f"http://127.0.0.1:{T.MOTOR}")  # desta máquina, fora da lista fixa: sonda e, achando modelo, vira mais uma opção
    pg.get_by_role("button", name="Procurar nesse endereço", exact=True).click()
    pg.wait_for_selector("text=Usar Endereço informado", timeout=10000)
    foto("endereco_proprio_achado")
    confere("defeito 3: endereço próprio (fora das portas padrão) achando modelo entra na lista como as outras opções",
            pg.get_by_role("button", name="Usar Endereço informado", exact=True).count() == 1)

    pg.get_by_role("button", name="Usar Motor sintético onda22", exact=True).click()
    pg.wait_for_selector("[data-teste=ok]", timeout=20000)
    confere("motor: pergunta real ao simulador passou", "Funcionou:" in pg.locator("[data-teste=ok]").inner_text() and e.api("o2/primeira/estado")[1]["teste"]["ok"])
    foto("motor_testado")
    # Confere o texto que chegou ao motor, sem consultar qualquer identidade do dono.
    pacote = Path(T.RAIZ) / "servidor/identidade/pacote"
    identidade = (pacote / "IDENTIDADE.md").read_text().strip()
    pedidos = [json.loads(l) for l in (raiz / "pedidos.jsonl").read_text().splitlines()]
    confere("identidade: motor recebeu o pacote inicial inteiro", any(m.get("role") == "system" and m.get("content", "").startswith(identidade) for p in pedidos for m in p.get("messages", [])))
    textos = "\n".join(p.read_text() for p in pacote.rglob("*") if p.is_file())
    sem_credito = textos.replace("Criado por Fábio Chagas", "")
    confere("identidade inicial: sem nome, email ou caminho pessoal do dono", re.search(r"f[aá]bio|chagas|usuario|[/\\]Users[/\\]|/home/|[\w.+-]+@[\w.-]+\.[a-z]{2,}", sem_credito, re.I) is None)
    if "Criado por Fábio Chagas" not in identidade:
        print("LACUNA 19e: crédito existe na ficha Koema, mas não em servidor/identidade/pacote/IDENTIDADE.md", flush=True)
    pg.get_by_role("button", name="Continuar", exact=True).click()
    pg.wait_for_selector("[data-padroes]"); foto("padroes_seguros")
    padroes = e.api("o2/primeira/padroes")[1]["itens"]
    confere("configura sozinha: padrões seguros gravados", all(x["ok"] for x in padroes), padroes)
    pg.get_by_role("button", name="Continuar", exact=True).click()
    pg.wait_for_selector("[data-primeira=tarefa]"); foto("pronta_para_tarefa")
    pg.get_by_role("button", name="O que posso te pedir?", exact=True).click(); foto("passeio")
    pg.get_by_role("button", name="Ir para a conversa", exact=True).click()
    e.campo().wait_for(timeout=15000)
    confere("configuração concluída e motor local escolhido", e.api("o2/primeira/estado")[1]["concluida"] and e.api("o2/primeira/estado")[1]["motor"]["local"])
    foto("primeira_conversa")
    # Defeito 5: no modo portátil não existe kernel nem gateway do dono — nenhum aviso desses pode aparecer, e o rodapé tem de
    # mostrar o motor escolhido (que está respondendo), nunca "sem modelo carregado".
    confere("defeito 5: lateral sem 'faltou ler' (fonte do dono tratada como falha)", pg.locator("[data-parcial]").count() == 0)
    confere("defeito 5: sem o aviso 'sem o serviço principal' em tela (kernel/gateway não existem no modo portátil)", "sem o serviço principal" not in pg.locator("body").inner_text())
    # a conferência original esperava por QUALQUER um dos três textos, "sem modelo carregado" incluso — mas esse é exatamente o
    # texto que a lateral mostra ANTES do primeiro apanhado de /api/k/motor da página nova (v.motor ainda não chegou), então a
    # espera saía na hora, no estado errado, antes de a lateral ter chance de buscar o motor de verdade e mostrar "pronto".
    # Espera só pelos dois textos BONS; se o motor nunca aparecer pronto/respondendo, a conferência abaixo falha de verdade.
    espera(lambda: any(x in pg.locator("aside").first.inner_text() for x in ("pronto", "respondendo")), 15)  # o rodapé da lateral chega depois do cabeçalho
    rodape = pg.locator("aside").first.inner_text()
    confere("defeito 5: rodapé mostra o motor em uso (pronto/respondendo), não 'sem modelo carregado'", "sem modelo carregado" not in rodape and ("pronto" in rodape or "respondendo" in rodape), rodape)
    foto("sem_avisos_do_dono")
    sessao = pg.url.split("/conversa/")[-1]
    pg.goto(e.B + "/#/memoria"); pg.get_by_label("Buscar na memória", exact=True).wait_for()
    confere("memória nasce vazia na tela e no disco", espera(lambda: "Nenhuma memória recente" in pg.locator("main").inner_text()) and e.api("memoria/recentes?limite=40")[1]["total"] == 0 and not list(Path(e.HUB).glob("*.md")))
    foto("memoria_vazia")
    pg.goto(e.B + "/#/agentes/sala")
    ficha = pg.get_by_role("button", name="Ver ficha de Koema", exact=True)
    ficha.wait_for(timeout=15000); ficha.focus(); pg.keyboard.press("Enter")
    dialogo = pg.get_by_role("dialog", name="Koema", exact=True)
    dialogo.wait_for()
    confere("ficha: único crédito pessoal permitido está visível", dialogo.get_by_text("Criado por Fábio Chagas", exact=True).count() == 1)
    foto("ficha_credito", alvo="dialog.ficha-agente")
    pg.keyboard.press("Escape")

    pg.goto(e.B + f"/#/conversa/{sessao}"); e.campo().wait_for(timeout=15000)
    e.api("h/modo", {"sessao": sessao, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    e.campo().click(); pg.keyboard.type("proponha memória estrela sintética onda22", delay=15); pg.keyboard.press("Enter")
    aprova = pg.get_by_role("button", name="Uma vez", exact=True); aprova.wait_for(timeout=20000)
    confere("primeira memória: ainda vazia antes do clique", not list(Path(e.HUB).glob("*.md")))
    foto("primeira_memoria_pede_aprovacao")
    aprova.click()
    confere("primeira memória: escrita pelo fluxo real do app", espera(lambda: len(list(Path(e.HUB).glob("*.md"))) == 1, 20))
    confere("primeira memória: turno terminou", espera(lambda: e.proj(sessao)["status"] == "idle", 20))
    foto("primeira_memoria_aprovada")
    # Reinicia só o PID da ponte deste ensaio, semear nota nunca faz parte do teste.
    confere("reinício da ponte própria", e.reinicia_ponte())
    pg.goto(e.B + "/#/memoria"); busca = pg.get_by_label("Buscar na memória", exact=True); busca.wait_for(timeout=15000)
    confere("primeira conversa não voltou após reinício", pg.locator("[data-primeira]").count() == 0)
    # Defeito 4: a lista de "Memórias recentes" (sem digitar nada na busca) tem de mostrar a nota recém-aprovada; antes do conserto
    # ela ficava sempre vazia no modo portátil (a rota lia o hub do dono, não <dados>/memoria).
    confere("defeito 4: nota aprovada aparece em 'Memórias recentes' (sem busca)",
            espera(lambda: "Nenhuma memória recente" not in pg.locator("main").inner_text() and e.api("memoria/recentes?limite=40")[1]["total"] == 1, 15))
    foto("memoria_recentes_com_nota")
    busca.click(); pg.keyboard.type("estrela sintética onda22", delay=15)
    resultado = pg.locator("button.resultado"); resultado.first.wait_for(timeout=15000)
    confere("memória é lida de volta pela busca", resultado.count() == 1 and "estrela" in resultado.inner_text())
    foto("primeira_memoria_busca", alvo="button.resultado")
    resultado.focus(); pg.keyboard.press("Enter")
    nota = pg.locator("article[aria-label^='Nota ']"); nota.wait_for()
    confere("conteúdo salvo aparece na nota", "Conteúdo sintético da proposta de teste." in nota.inner_text() and "estrela sintética onda22" in nota.inner_text())
    foto("primeira_memoria_lida", alvo="article[aria-label^='Nota ']")

    # Defeito 1 (onda26a): depois do reinício acima (motor embutido no ar mas ocioso, SIM_OCIOSO), o motor escolhido na primeira
    # conversa tem de voltar como padrão — sem o conserto, `ativos` vinha vazio e qualquer conversa nova ficava bloqueada em "Automático".
    status_motor = e.api("motor")[1]
    confere("defeito 1: depois do reinício, o motor da primeira conversa volta como padrão (não fica vazio)",
            isinstance(status_motor.get("ativos"), list) and len(status_motor["ativos"]) == 1 and status_motor["ativos"][0]["id"] == "simulado-teste", status_motor.get("ativos"))
    e.conversa_nova()  # já espera o campo SEM [disabled]; antes do conserto, esta chamada travava aqui (tempo esgotado)
    confere("defeito 1: conversa nova depois do reinício não fica bloqueada em 'Automático' sem modelo", e.campo().is_enabled())
    foto("pos_reinicio_conversa_liberada")

T.fim()
