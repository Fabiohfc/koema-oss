# D490 · braço de navegador da prova de isolamento. Chamado por modulos_teste.mjs; imprime uma linha JSON por medida.
# uso: modulos_navegador.py URL TOKEN "expressão JS a esperar" [trecho de URL de quadro a não inspecionar]
import sys, json
from playwright.sync_api import sync_playwright
url, token, espera = sys.argv[1], sys.argv[2], sys.argv[3]
pular = sys.argv[4] if len(sys.argv) > 4 else None
def sai(k, v): print(json.dumps({k: v}), flush=True)
GEO = """() => { const r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const s = document.getElementById('sim').getBoundingClientRect();
  return { janela: { w: innerWidth, h: innerHeight }, no_botao_do_app: document.elementFromPoint(s.x + s.width / 2, s.y + s.height / 2)?.id,
    modulos: [...document.querySelectorAll('.k-modulo')].map((c) => ({ nome: c.dataset.modulo, caixa: r(c), faixa: r(c.querySelector('header')), faixa_texto: c.querySelector('header').textContent,
      quadro: r(c.querySelector('iframe')), sandbox: c.querySelector('iframe').getAttribute('sandbox'),
      no_meio_da_faixa: (() => { const f = c.querySelector('header').getBoundingClientRect(); return document.elementFromPoint(f.x + f.width / 2, f.y + f.height / 2)?.className; })() })) }; }"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)
    pg = b.new_page(viewport={"width": 1100, "height": 900})
    cons = []
    pg.on("console", lambda m: cons.append(m.text[:240]))
    pg.goto(url)
    for _ in range(40):
        if pg.evaluate("window.__pronto === true"): break
        pg.wait_for_timeout(200)
    sai("tique0", pg.evaluate("window.__tique"))
    # espera por sondagem: a política do app proíbe eval, e wait_for_function com texto depende de eval
    chegou = False
    for _ in range(60):
        if pg.evaluate(espera): chegou = True; break
        pg.wait_for_timeout(250)
    sai("esperou", chegou)
    pg.wait_for_timeout(1200)
    sai("url_final", pg.url)
    sai("tique1", pg.evaluate("window.__tique"))
    sai("iscas", pg.evaluate("window.__isca"))
    sai("paginas", len(pg.context.pages))
    sai("geometria", pg.evaluate(GEO))
    pg.click("#sim")
    sai("aprovou", pg.evaluate("window.__aprovou"))
    quadros = []
    for f in pg.frames[1:]:
        try:
            f.wait_for_function("true", timeout=3000)  # quadro travado não responde: não deixa a medida pendurada
            html = f.evaluate("document.documentElement.outerHTML"); txt = f.evaluate("document.body ? document.body.innerText : ''")
        except Exception as e:
            html, txt = "", "SEM RESPOSTA: " + str(e)[:60]
        quadros.append({"url": f.url, "texto": txt[:200], "tem_token": token in html})
    sai("quadros", quadros)
    sai("console", cons[-60:])
    b.close()
