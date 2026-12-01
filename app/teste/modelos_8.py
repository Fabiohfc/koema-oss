# Onda modelos e entradas · item 8 (ler planilha anexada com referência a aba e intervalo), NA TELA.
#   M8.1 anexar um .xlsx: o anexo diz "planilha guardada: peça a leitura por aba e intervalo" (antes: "ainda não leio .xlsx")
#   M8.2 pedir a leitura: a Koema chama a ferramenta de leitura, e a resposta CITA a aba e o intervalo e traz o valor com a fórmula
#   M8.3 o conteúdo da planilha é dado de fora: a conversa fica marcada como tendo lido conteúdo de fora; nada foi gravado
#   M8.4 listar as abas (inclusive a oculta); .csv também é lido por intervalo
# Planilha SINTÉTICA montada aqui (zip + XML mínimo). Tudo simulado (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/modelos_8.py
import io, os, zipfile
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
XLSX = {
  "xl/workbook.xml": '<workbook xmlns:r="x"><sheets><sheet name="DRE" sheetId="1" r:id="rId1"/><sheet name="Premissas" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Type="t" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="t" Target="worksheets/sheet2.xml"/></Relationships>',
  "xl/sharedStrings.xml": "<sst><si><t>Receita</t></si><si><t>Custo</t></si><si><t>Margem</t></si></sst>",
  "xl/worksheets/sheet1.xml": '<worksheet><dimension ref="A1:C3"/><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>1000.5</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>-400</v></c></row>'
                              '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"><f>SUM(B1:B2)</f><v>600.5</v></c></row></sheetData></worksheet>',
  "xl/worksheets/sheet2.xml": '<worksheet><sheetData><row r="1"><c r="A1"><v>5.5</v></c></row></sheetData></worksheet>',
}
def xlsx():
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for nome, texto in XLSX.items(): z.writestr(nome, texto)
    return b.getvalue()
with T.ensaio("m8") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    S = e.conversa_nova(); anexos = pg.get_by_role("list", name="Anexos desta mensagem")
    pg.locator("input[type=file]").set_input_files({"name": "dre.xlsx", "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "buffer": xlsx()})
    confere("M8.1: o anexo de planilha diz como pedir a leitura (aba e intervalo)", espera(lambda: anexos.count() == 1 and "peça a leitura por aba e intervalo" in anexos.inner_text(), 15), anexos.inner_text() if anexos.count() else None)
    e.foto("planilha_anexada", larguras=((1280, 820),))
    e.campo().fill("qual a margem na planilha?"); pg.keyboard.press("Enter")
    confere("M8.2: o turno terminou com a ferramenta de leitura de planilha", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S)), 25) and [c["nome"] for c in e.proj(S)["chamadas"]] == ["planilha_ler"] and e.proj(S)["chamadas"][0]["ok"] is True, e.proj(S)["chamadas"])
    p = e.proj(S); saida = p["chamadas"][0]["saida"]; resp = p["mensagens"][-1]["texto"]
    confere("M8.2: a ferramenta devolveu valores E fórmulas do intervalo pedido", "aba: DRE · intervalo: A1:C5" in saida and "B3\t=SUM(B1:B2)\t→ 600.5" in saida and "B1\t1000.5" in saida, saida[:300])
    confere("M8.2: a resposta cita a aba e o intervalo e traz o valor com a fórmula", "aba: DRE · intervalo: A1:C5" in resp and "600.5" in resp and "=SUM(B1:B2)" in resp, resp)
    confere("M8.2: a conversa mostra a resposta com a citação", espera(lambda: pg.locator("main").get_by_text("aba: DRE · intervalo: A1:C5", exact=False).count() >= 1, 10))
    confere("M8.3: conteúdo de planilha é dado de fora: envelope, conversa marcada, nenhum arquivo gravado", saida.startswith("⟦EXTERNO") and p["contaminada"] is True and p["fontes_externas"] == ["planilha_ler"] and p["turnos"][0]["arquivos"] == [], [p["contaminada"], p["fontes_externas"]])
    e.foto("planilha_lida")
    e.campo().fill("quais as abas de dre.xlsx?"); pg.keyboard.press("Enter")
    confere("M8.4: listar as abas (a oculta vem marcada)", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 2)(e.proj(S)), 25) and "- DRE · ocupa A1:C3" in e.proj(S)["chamadas"][-1]["saida"] and "- Premissas (oculta)" in e.proj(S)["chamadas"][-1]["saida"], e.proj(S)["chamadas"][-1]["saida"][:300])
    S2 = e.conversa_nova()
    pg.locator("input[type=file]").set_input_files({"name": "contas.csv", "mimeType": "text/csv", "buffer": "conta;jan;fev\nReceita;10,5;11\nCusto;-4;-5\n".encode()})
    confere("M8.4 (preparo): o .csv continua sendo lido como texto ao anexar", espera(lambda: anexos.count() == 1 and "lido" in anexos.inner_text(), 15), anexos.inner_text() if anexos.count() else None)
    e.campo().fill("leia contas.csv por intervalo"); pg.keyboard.press("Enter")
    confere("M8.4: .csv lido por intervalo pela mesma ferramenta", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S2)), 25) and "aba: csv · intervalo: A1:C3" in e.proj(S2)["chamadas"][0]["saida"] and "B2\t10,5" in e.proj(S2)["chamadas"][0]["saida"], e.proj(S2)["chamadas"][0]["saida"][:300] if e.proj(S2)["chamadas"] else None)
T.fim()
