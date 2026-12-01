# Onda núcleo 2 · item 4 (três apertos), NA TELA e pela ponte de ensaio. A régua do servidor está em mcp_cliente_teste.mjs e memoria_continua_teste.mjs.
#   N2.4.1 conversa comum: a ferramenta de conexão marcada "só leitura" lê sem cartão (controle do teste)
#   N2.4.2 conversa CONFIDENCIAL: `mcp_ler` é recusada e `mcp_chamar` é recusada SEM cartão (não só avisada)
#   N2.4.3 sessão de automação (ou de bot da Sala): `mcp_ler` é recusada
#   N2.4.4 Conversa › Memória: a linha "lembrança de outra conversa não é entregue com fonte de fora"; liberar pede o texto do servidor; barrar de novo
# Uso: R10_DIR=<rascunho> python3 teste/nucleo2_4.py
import os, sys, json, shutil
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_nucleo2")
NODE = shutil.which("node") or sys.exit("node não encontrado")
def antes(e):
    json.dump({"notas-sim": {"pedido": {"nome": "notas-sim", "tipo": "local", "comando": NODE, "args": [f"{T.RAIZ}/teste/mcp_simulado.mjs"], "variaveis": []}, "em": 1}}, open(f"{e.DADOS}/mcp_desligadas.json", "w"))
    json.dump({"entregaAtiva": True, "entreConversas": True}, open(f"{e.DADOS}/memoria_continua.json", "w"))
with T.ensaio("n2_4", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    st, r = api("mcpc/ligar", {"nome": "notas-sim"}); st, r = api("mcpc/ligar", {"nome": "notas-sim", "confirmacao": r.get("resumo")})
    st2, r2 = api("mcpc/so-leitura", {"nome": "notas-sim", "ferramenta": "nota_ler", "so_leitura": True}); st2, r2 = api("mcpc/so-leitura", {"nome": "notas-sim", "ferramenta": "nota_ler", "so_leitura": True, "confirmacao": r2.get("resumo")})
    confere("N2.4 (preparo): conexão simulada ligada e 'nota_ler' marcada só leitura", st == 200 and st2 == 200, (st, st2))
    def fala(S, texto, n):
        e.campo().fill(texto); pg.keyboard.press("Enter")
        return espera(lambda: (lambda p: p["status"] in ("idle", "waiting_approval") and len(p["turnos"]) == n and (p["status"] == "waiting_approval" or p["turnos"][-1]["estado"] != "rodando"))(e.proj(S)), 30)
    S1 = e.conversa_nova(); api("h/modo", {"sessao": S1, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    fala(S1, "leia nota_ler da conexão notas-sim", 1)
    confere("N2.4.1: conversa comum lê pela ferramenta marcada, sem cartão", "NOTA-SINTETICA-MCP" in e.proj(S1)["chamadas"][-1]["saida"] and not e.proj(S1)["aprovacoes"], e.proj(S1)["chamadas"][-1]["saida"][:160])
    # conversa confidencial: a marca durável é a do arquivo de marcas da ponte (só tipos, nunca texto)
    S2 = e.conversa_nova(); api("h/modo", {"sessao": S2, "modo": "escrita_aprovada"})
    json.dump({S2: ["confidencial"]}, open(f"{e.DADOS}/assinaturas_marcas.json", "w")); pg.reload(); e.campo().wait_for(timeout=15000)
    fala(S2, "leia nota_ler da conexão notas-sim", 1); c = e.proj(S2)["chamadas"][-1]
    confere("N2.4.2: conversa confidencial: a leitura por conexão MCP é RECUSADA (nada do programa na saída)", "conversa confidencial não chama servidor MCP" in c["saida"] and "NOTA-SINTETICA" not in c["saida"], c["saida"][:200])
    fala(S2, "chame eco da conexão notas-sim", 2); c = e.proj(S2)["chamadas"][-1]
    confere("N2.4.2: conversa confidencial: a chamada com cartão é RECUSADA antes do cartão (não só avisada)", e.proj(S2)["status"] == "idle" and cartao().count() == 0 and not e.proj(S2)["aprovacoes"] and "conversa confidencial não chama servidor MCP" in (c.get("recusada") or ""), c.get("recusada") or c.get("saida"))
    confere("N2.4.2: a tela mostra a recusa na linha da chamada", espera(lambda: "recusada pelo servidor" in pg.locator("main").inner_text(), 10))
    e.foto("confidencial_recusa_mcp")
    # sessão de automação: o arquivo que a ponte usa para as sessões abertas por automação e por bot da Sala
    S3 = e.conversa_nova(); json.dump([S3], open(f"{e.DADOS}/harness_sessoes_fluxo.json", "w"))
    api("h/enviar", {"sessao": S3, "texto": "leia nota_ler da conexão notas-sim"}); espera(lambda: e.proj(S3)["status"] == "idle" and len(e.proj(S3)["turnos"]) == 1, 30); c = e.proj(S3)["chamadas"][-1]
    confere("N2.4.3: sessão de automação ou de bot da Sala: a ferramenta marcada 'só leitura' NÃO roda", "sessão de automação ou de bot da Sala não usa conexão MCP" in c["saida"] and "NOTA-SINTETICA" not in c["saida"], c["saida"][:200])
    json.dump([], open(f"{e.DADOS}/harness_sessoes_fluxo.json", "w"))
    # memória entre conversas: a liberação por conversa
    pg.goto(f"{e.B}/#/conversa/{S1}"); e.campo().wait_for(timeout=15000)
    botao = pg.locator("[data-abre-memoria]"); espera(lambda: botao.count() == 1, 10); botao.click(); P = pg.locator("[data-memoria-vista]"); P.wait_for(timeout=8000); L = P.locator("[data-cruzar]")
    confere("N2.4.4: o painel diz que, com fonte de fora, lembrança de outra conversa não é entregue; o servidor confirma o padrão", espera(lambda: L.count() == 1, 8) and "não é entregue" in L.inner_text() and api(f"h/memoria/lembrancas?id={S1}")[1]["entre_conversas_com_fora"] is False, L.inner_text() if L.count() else None)
    st, r = api("h/memoria/entre-conversas", {"sessao": S1, "ligado": True})
    confere("N2.4.4: pela rota, liberar sem o texto exato é recusado (428) e nada muda", st == 428 and "fonte de fora" in r.get("resumo", "") and api(f"h/memoria/lembrancas?id={S1}")[1]["entre_conversas_com_fora"] is False, st)
    e.foto("memoria_entre_conversas")
    L.locator("[data-cruzar-botao]").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("N2.4.4: liberar mostra o texto do servidor (o trecho vai para a fonte; confidencial continua sem sair; só esta conversa)", all(x in txt for x in ("fonte de fora", "confidencial continua sem sair", "só para esta conversa")), txt[:300].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Liberar").click()
    confere("N2.4.4: liberado só para esta conversa (a outra continua barrada)", espera(lambda: api(f"h/memoria/lembrancas?id={S1}")[1]["entre_conversas_com_fora"] is True and "Você liberou" in L.inner_text(), 10) and api(f"h/memoria/lembrancas?id={S2}")[1]["entre_conversas_com_fora"] is False)
    L.locator("[data-cruzar-botao]").click()
    confere("N2.4.4: 'Barrar de novo' não pede texto e volta ao padrão", espera(lambda: api(f"h/memoria/lembrancas?id={S1}")[1]["entre_conversas_com_fora"] is False and "não é entregue" in L.inner_text(), 10))
T.fim()
