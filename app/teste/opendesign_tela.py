from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"

with T.ensaio("opendesign_hospedeiro", inspeciona_casa=False) as ensaio:
    pagina = ensaio.pg
    pagina.goto(ensaio.B + "/#/criar")
    pagina.evaluate("""() => {
        window.odChamadas = [];
        window.koemaOpenDesign = {
            abrir: async id => { window.odChamadas.push({tipo:'abrir',id}); return {}; },
            fechar: async id => { window.odChamadas.push({tipo:'fechar',id}); },
            inicio: async () => { window.odChamadas.push({tipo:'inicio'}); },
            posicionar: area => { window.odChamadas.push({tipo:'posicionar',...area}); },
            tema: async tema => { window.odChamadas.push({tipo:'tema',...tema}); },
        };
    }""")
    grupo = pagina.get_by_role("region", name="Criação", exact=True)
    botoes = grupo.locator("button.k-item")
    expect(botoes).to_have_count(3, timeout=15000)
    assert botoes.all_text_contents()[0:2] == ["Criarem construção", "OpenDesign"]
    grupo.get_by_role("button", name="OpenDesign", exact=True).click()
    try:
        expect(pagina.get_by_role("button", name="Início", exact=True)).to_be_enabled()
    except AssertionError:
        print({"chamadas": pagina.evaluate("window.odChamadas"), "erros": ensaio.erros,
               "tela": pagina.get_by_role("region", name="OpenDesign integrado").inner_text()}, flush=True)
        raise
    pagina.wait_for_function("window.odChamadas.some(item => item.tipo === 'posicionar' && item.width > 500 && item.height > 300)")
    for largura in (1280, 2048):
        pagina.set_viewport_size({"width": largura, "height": 1000})
        pagina.wait_for_function("""() => {
            const area = [...window.odChamadas].reverse().find(item => item.tipo === 'posicionar');
            const conteudo = document.querySelector('#conteudo').getBoundingClientRect();
            return area && Math.abs(area.width - conteudo.width) <= 2;
        }""")
    pagina.get_by_role("button", name="Início", exact=True).click()
    pagina.evaluate("document.documentElement.classList.add('dark')")
    pagina.wait_for_function("window.odChamadas.some(item => item.tipo === 'tema' && item.escuro && item.cores.fundo === '25 26 29')")
    pagina.evaluate("document.documentElement.classList.remove('dark')")
    pagina.wait_for_function("window.odChamadas.some(item => item.tipo === 'tema' && !item.escuro && item.cores.fundo === '255 255 255')")
    assert pagina.evaluate("window.odChamadas.some(item => item.tipo === 'inicio')")
    grupo.get_by_role("button", name="Criar", exact=False).click()
    pagina.wait_for_function("window.odChamadas.some(item => item.tipo === 'fechar')")
    grupo.get_by_role("button", name="OpenDesign", exact=True).click()
    expect(pagina.get_by_role("button", name="Início", exact=True)).to_be_enabled()
    pagina.screenshot(path=ensaio.PR + "/opendesign-lateral.png", full_page=True)
    print("PASSOU: OpenDesign diretamente abaixo de Criar; monta, mede, início, oculta e reabre pelo contrato nativo.", flush=True)

T.fim()
