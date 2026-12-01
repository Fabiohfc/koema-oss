import os
import subprocess
from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"
assert T.livre(3564)
motor = subprocess.Popen(["node", "teste/_opendesign_fixture.mjs"], cwd=T.RAIZ, env={**os.environ, "PORT": "3564"}, stdout=subprocess.DEVNULL)
try:
    assert T.espera(lambda: not T.livre(3564), 5)
    with T.ensaio("guia_opendesign", inspeciona_casa=False, amb={"KOEMA_OPENDESIGN_URL": "http://127.0.0.1:3564"}) as ensaio:
        pagina = ensaio.pg
        pagina.goto(ensaio.B + "/#/criar")
        pagina.evaluate("""() => {
            window.koemaOpenDesign = {
                abrir: async (id, projeto) => { window.projetoNativo = projeto; return {}; },
                posicionar: () => {}, fechar: async () => {}, inicio: async () => {}, tema: async () => {}
            };
        }""")
        pagina.get_by_placeholder("Ex.: deck de resultados para a diretoria").fill("Crie um deck sobre o projeto fictício Aurora para a diretoria")
        pagina.get_by_role("button", name="Enviar", exact=True).click()
        pagina.get_by_role("button", name="Confirmar", exact=True).click(timeout=20000)
        dialogo = pagina.get_by_role("alertdialog")
        expect(dialogo).to_contain_text("koema")
        dialogo.get_by_role("button", name="Iniciar criação", exact=True).click()
        expect(pagina.get_by_role("region", name="OpenDesign integrado")).to_be_visible(timeout=20000)
        pagina.wait_for_function("typeof window.projetoNativo === 'string' && window.projetoNativo.startsWith('kp-')")
        assert "#/opendesign?projeto=kp-" in pagina.url
        estado = pagina.evaluate("""async () => {
            const resposta = await fetch('/api/k/d/projetos/estado?id=' + window.projetoNativo, {headers:{'x-koema-token':document.querySelector('meta[name="koema-token"]').content}});
            return resposta.json();
        }""")
        assert estado["projeto"]["execucoes"][0]["agente"] == "koema"
        assert estado["projeto"]["execucoes"][0]["modelo"] == "koema-atual"
        print("PASSOU: cartão Criar inicia o runtime Koema e abre o projeto no OpenDesign nativo.", flush=True)
finally:
    motor.terminate()
    motor.wait(timeout=10)
T.fim()
