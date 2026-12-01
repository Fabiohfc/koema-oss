import json
import re
from pathlib import Path
from playwright.sync_api import expect
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"
FALSO = '''#!/usr/bin/node
const fs=require('fs'), path=require('path');
if(process.argv.includes('auth')){console.log(JSON.stringify({loggedIn:true}));process.exit(0)}
let texto='';process.stdin.on('data',parte=>texto+=parte);process.stdin.on('end',()=>{
 const arquivo=path.join(process.env.HOME,'pedidos-contexto.jsonl');
 const anteriores=fs.existsSync(arquivo)?fs.readFileSync(arquivo,'utf8').trim().split('\\n').length:0;
 fs.appendFileSync(arquivo,JSON.stringify({bytes:Buffer.byteLength(texto),objetivo:texto.includes('suíte Boreal')})+'\\n');
 if(!texto.includes('suíte Boreal'))throw Error('objetivo ausente');
 const resposta=anteriores<2?'Resultado sintético guardado. '+ 'diagnóstico preservado '.repeat(2500):'Retomada da suíte Boreal com histórico preservado.';
 console.log(JSON.stringify({type:'result',is_error:false,structured_output:{texto:resposta,chamadas:[]}}));
});
'''

def antes(ensaio):
    pasta = Path(ensaio.PR) / "falsos"
    pasta.mkdir()
    arquivo = pasta / "claude-8"
    arquivo.write_text(FALSO)
    arquivo.chmod(0o755)

with T.ensaio("contexto_continuo", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/falsos", "KOEMA_ASSINATURAS_BASE": "{PR}/assinaturas"}) as ensaio:
    pagina = ensaio.pg
    sessao = ensaio.conversa_nova()
    pagina.get_by_title("Modelo desta conversa.", exact=False).click()
    pagina.get_by_role("radio", name=re.compile("claude-8")).click()
    assert ensaio.espera(lambda: ensaio.api("a/escolha?conversa=" + sessao)[1].get("escolha", {}).get("id") == "claude-8")
    for numero, pedido in enumerate(["Objetivo: conferir a suíte Boreal, sem publicar.", "Continue a inspeção.", "Retome do ponto preservado."], start=1):
        ensaio.campo().fill(pedido)
        ensaio.campo().press("Enter")
        assert ensaio.espera(lambda: len(ensaio.proj(sessao)["turnos"]) == numero and ensaio.proj(sessao)["status"] == "idle", 30)
        turno = ensaio.proj(sessao)["turnos"][-1]
        assert turno["estado"] == "completed", turno
    expect(pagina.locator("[data-contexto-preventivo]").last).to_be_visible()
    expect(pagina.locator("main")).to_contain_text("Retomada da suíte Boreal com histórico preservado.")
    eventos = [json.loads(linha) for linha in (Path(ensaio.DADOS) / "harness/sessoes" / f"{sessao}.jsonl").read_text().splitlines()]
    respostas = [evento["payload"]["text"] for evento in eventos if evento["type"] == "message.end"]
    assert len([texto for texto in respostas if len(texto) > 50000]) == 2
    pedidos = [json.loads(linha) for linha in (Path(ensaio.PR) / "casa/pedidos-contexto.jsonl").read_text().splitlines()]
    assert len(pedidos) == 3 and all(pedido["objetivo"] and pedido["bytes"] < 96 * 1024 for pedido in pedidos), pedidos
    pagina.reload()
    expect(pagina.locator("[data-contexto-preventivo]").last).to_be_visible(timeout=15000)
    pagina.set_viewport_size({"width": 390, "height": 844})
    assert pagina.evaluate("document.documentElement.scrollWidth") <= 390
    pagina.locator("[data-contexto-preventivo]").last.scroll_into_view_if_needed()
    pagina.screenshot(path=ensaio.PR + "/contexto-mobile.png", full_page=True)
    print(json.dumps({"pedidos_sem_telemetria": pedidos, "respostas_originais_preservadas": 2, "turnos": 3}), flush=True)

T.fim()
