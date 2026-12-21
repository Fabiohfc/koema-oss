import importlib.util
import pathlib
import json
import tempfile
import unittest


FONTE = pathlib.Path(__file__).with_name("estudio_real_lote_e014.py")
SPEC = importlib.util.spec_from_file_location("estudio_real_lote_e014", FONTE)
MODULO = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULO)


class TestExtracaoEscritaEstudio(unittest.TestCase):
    def test_reconhece_somente_escrita_aninhada_no_gate_do_estudio(self):
        chamada = {
            "nome": "mcp_chamar",
            "args": {"servidor": "estudio", "ferramenta": "escrever_arquivo"},
        }
        self.assertEqual(MODULO._nome_escrita_estudio(chamada), "escrever_arquivo")

    def test_nao_confunde_escrita_generica_com_writer_do_estudio(self):
        chamada = {"nome": "gravar_arquivo", "args": {"caminho": "index.html"}}
        self.assertIsNone(MODULO._nome_escrita_estudio(chamada))

    def test_rejeita_mcp_de_outro_servidor_e_ferramenta_nao_writer(self):
        casos = [
            {"nome": "mcp_chamar", "args": {"servidor": "outro", "ferramenta": "escrever_arquivo"}},
            {"nome": "mcp_chamar", "args": {"servidor": "estudio", "ferramenta": "criar_artefato"}},
        ]
        for chamada in casos:
            with self.subTest(chamada=chamada):
                self.assertIsNone(MODULO._nome_escrita_estudio(chamada))

    def test_le_recibos_reais_por_turno_e_fase(self):
        with tempfile.TemporaryDirectory(prefix="e014d-pedidos-") as pasta:
            pedido = {"sessao": "s_sintetica", "turno": 2, "passo": 1,
                      "fase": "production", "texto": '[{"role":"system"}]'}
            caminho = pathlib.Path(pasta) / "s_sintetica_turno2.request.json"
            caminho.write_text(json.dumps(pedido), encoding="utf-8")
            lidos = MODULO._pedidos_od(pasta)
            self.assertEqual(len(lidos), 1)
            self.assertEqual((lidos[0]["turno"], lidos[0]["fase"]), (2, "production"))
            self.assertEqual(MODULO._pedidos_od(pasta, 1), [])

    def test_nao_toma_markdown_ou_json_invalido_por_recibo(self):
        with tempfile.TemporaryDirectory(prefix="e014d-pedidos-invalidos-") as pasta:
            (pathlib.Path(pasta) / "00001.md").write_text("FASE PRODUÇÃO", encoding="utf-8")
            (pathlib.Path(pasta) / "ruim.request.json").write_text("{", encoding="utf-8")
            self.assertEqual(MODULO._pedidos_od(pasta), [])

    def test_recibo_da_chamada_exige_sessao_turno_passo_e_call_id(self):
        pedidos = [
            {"sessao": "s1", "turno": 2, "passo": 2, "tag": "pre"},
            {"sessao": "s1", "turno": 2, "passo": 3, "tag": "post"},
            {"sessao": "s2", "turno": 2, "passo": 2},
        ]
        self.assertEqual(MODULO._recibo_anterior_chamada(pedidos, "s1", 2, "c_2_2_1")["tag"], "pre")
        evidencia = {"sessao": "s1", "turno": 2, "call_id": "c_2_2_1"}
        self.assertEqual(MODULO._recibo_anterior_chamada(
            [pedidos[0], pedidos[1]], evidencia["sessao"], evidencia["turno"],
            evidencia["call_id"])["tag"], "pre")
        self.assertIsNone(MODULO._recibo_anterior_chamada(
            [pedidos[1]], evidencia["sessao"], evidencia["turno"], evidencia["call_id"]))
        self.assertIsNone(MODULO._recibo_anterior_chamada(pedidos, "s3", 2, "c_2_2_1"))
        self.assertIsNone(MODULO._recibo_anterior_chamada(pedidos, "s1", 3, "c_2_2_1"))

    def test_politica_integral_reprova_recibo_adulterado(self):
        fonte = MODULO._politica_ship_on_write()
        recibo = {"texto": json.dumps([{"role": "system", "content": fonte}])}
        self.assertTrue(MODULO._recibo_tem_politica_integral(recibo))
        alterado = fonte.replace("Writing the requested deliverables", "Review the requested deliverables")
        recibo["texto"] = json.dumps([{"role": "system", "content": alterado}])
        self.assertFalse(MODULO._recibo_tem_politica_integral(recibo))
        self.assertFalse(MODULO._recibo_tem_politica_integral({"texto": "not-json"}))

    def test_catalogo_capturado_reprova_catalogo_ausente_ou_adulterado(self):
        valido = {"ferramentas": [{"type": "function", "function": {"name": "ler"}}]}
        self.assertTrue(MODULO._catalogo_capturado(valido))
        self.assertFalse(MODULO._catalogo_capturado({"ferramentas": []}))
        self.assertFalse(MODULO._catalogo_capturado({"ferramentas": [{"name": "ler"}]}))

    def test_cada_check_da_corrida_reprova_transcricao_ou_recibo_adulterado(self):
        nome = "Ensaio Sintético OD014 123"
        pedido = "pedido sintético original"
        escrita = {"turno": 2, "ok": True, "call_id": "c_2_2_1", "nome": "mcp_chamar"}
        catalogo = [{"type": "function", "function": {"name": "mcp_chamar"}}]
        recibo = {"sessao": "s1", "turno": 2, "passo": 2, "fase": "production",
                  "texto": json.dumps([{"role": "system", "content": nome + "\n"
                      + MODULO._politica_ship_on_write()}]), "ferramentas": catalogo}
        base = {
            "sessao": "s1", "nome": nome, "turno_escrita": 2, "turnos": [
                {"turno": 1, "estado": "completed"},
                {"turno": 2, "estado": "completed"}],
            "mensagens": [{"papel": "user", "texto": pedido}],
            "chamadas": [escrita], "pedidos": [recibo], "escrita": escrita,
            "aprovada": {"call_id": "c_2_2_1"}, "pedido": pedido,
            "resultado": {"ok": True}, "estado": {"fase": "producao",
                "arquivos": ["index.html"]}, "html": "Jardim de Ensaio", "aprov_count": 1,
        }
        self.assertTrue(all(MODULO._validar_checks_corrida(base).values()))
        casos = {
            "turnos_sem_erro": lambda e: e.update(resultado={"ok": False}),
            "pedido_original_unico": lambda e: e.update(mensagens=[]),
            "marcador_abriu_producao": lambda e: e.update(estado={"fase": "plano"}),
            "arquivo_sintetico_presente": lambda e: e.update(html="vazio"),
            "escrita_aprovada": lambda e: e.update(aprovada=None),
            "escrita_ultima_chamada": lambda e: e.update(chamadas=[]),
            "recibo_projeto_turno": lambda e: e["pedidos"][0].update(sessao="falsa"),
            "recibo_fase_producao": lambda e: e["pedidos"][0].update(fase="request"),
            "politica_integral": lambda e: e["pedidos"][0].update(texto="{}"),
            "catalogo_real": lambda e: e["pedidos"][0].update(ferramentas=[]),
        }
        for chave, adulterar in casos.items():
            with self.subTest(check=chave):
                evidencia = json.loads(json.dumps(base))
                adulterar(evidencia)
                self.assertFalse(MODULO._validar_checks_corrida(evidencia)[chave])


if __name__ == "__main__":
    unittest.main()
