# Rodada 8 · passada de acessibilidade básica nas telas novas das rodadas 6 e 7 (conversa com cartão, Precisa de você, Regras, Sessões,
# Modelos, Automações, Terminal), nos dois temas e em 1280 e 768 px: rótulo em todo controle, contraste do texto (AA: 4,5 ou 3 para texto
# grande), foco visível ao andar com Tab, sem rolagem horizontal. Ponte de ensaio da rodada 7 (motor simulado, pasta temporária); Chrome sem janela.
# Só mede e lista: não muda nada. Uso: python3 teste/acessibilidade_r8.py
import os, re, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = "http://127.0.0.1:3045"; achados = []
E = tempfile.mkdtemp(prefix="koema_ensaio_a11y_r8_")
subprocess.run(["bash", "teste/ensaio_rodada7.sh"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL, check=True)
MEDE = """() => {
  const vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none' && !e.closest('[aria-hidden=true]'); };
  const nome = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || e.getAttribute('placeholder') || (e.id && document.querySelector(`label[for="${e.id}"]`)?.textContent) || e.closest('label')?.textContent || '').trim();
  const semNome = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=radio], [role=switch]')].filter(vis).filter((e) => !nome(e)).map((e) => e.outerHTML.slice(0, 90));
  const rgb = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const sobre = (a, b) => ({ r: a.r * a.a + b.r * (1 - a.a), g: a.g * a.a + b.g * (1 - a.a), b: a.b * a.a + b.b * (1 - a.a), a: 1 });
  const fundo = (e) => { const pilha = []; for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.a > 0) { pilha.push(c); if (c.a === 1) break; } }
    let f = { r: 255, g: 255, b: 255, a: 1 }; if (pilha.length && pilha.at(-1).a === 1) f = pilha.pop(); else f = rgb(getComputedStyle(document.body).backgroundColor); for (const c of pilha.reverse()) f = sobre(c, f); return f; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const baixos = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const t = n.textContent.trim(), e = n.parentElement; if (!t || !e || !vis(e) || e.closest('[disabled], [aria-disabled=true]')) continue;
    const c = getComputedStyle(e), bg = fundo(e), fg = sobre(rgb(c.color), bg); if (Number(c.opacity) < 1) continue;
    const a = lum(fg), b = lum(bg), razao = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), grande = parseFloat(c.fontSize) >= 24 || (parseFloat(c.fontSize) >= 18.66 && Number(c.fontWeight) >= 700);
    if (razao < (grande ? 3 : 4.5)) baixos.push(`${razao.toFixed(2)} "${t.slice(0, 40)}" <${e.tagName.toLowerCase()} class="${(e.className || '').toString().slice(0, 60)}">`);
  }
  return { semNome, baixos: [...new Set(baixos)], rolagem: document.documentElement.scrollWidth > document.documentElement.clientWidth };
}"""
try:
  with sync_playwright() as p:
    nav = p.chromium.launch(channel="chrome", headless=True); pg = nav.new_page(viewport={"width": 1280, "height": 820})
    def vai(h, espera=1100): pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(espera)
    def mede(nome):
        for larg in (1280, 768):
            pg.set_viewport_size({"width": larg, "height": 860})
            for esc in (True, False):
                pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(250)
                r = pg.evaluate(MEDE); onde = f"{nome} · {larg} · {'escuro' if esc else 'claro'}"
                for x in r["semNome"]: achados.append(f"SEM RÓTULO  {onde}: {x}")
                for x in r["baixos"]: achados.append(f"CONTRASTE   {onde}: {x}")
                if r["rolagem"]: achados.append(f"ROLAGEM     {onde}")
        pg.set_viewport_size({"width": 1280, "height": 820}); pg.evaluate("document.documentElement.classList.add('dark')")
    def foco(nome, n=18):  # anda com Tab e confere que cada parada mostra o foco (contorno) e está à vista
        pg.locator("body").click(position={"x": 2, "y": 2}); ruins = []
        for _ in range(n):
            pg.keyboard.press("Tab")
            r = pg.evaluate("() => { const e = document.activeElement; if (!e || e === document.body) return null; const c = getComputedStyle(e), b = e.getBoundingClientRect(); return { ok: (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== 'none', visto: b.width > 0 && b.height > 0, quem: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40) }; }")
            if r and (not r["ok"] or not r["visto"]): ruins.append(r["quem"])
        for x in dict.fromkeys(ruins): achados.append(f"FOCO        {nome}: sem contorno ou fora da vista em \"{x}\"")
    pg.goto(f"{B}/#/conversa"); pg.evaluate("() => { localStorage.clear() }"); pg.reload(); pg.wait_for_selector("textarea:not([disabled])", timeout=20000)
    mede("conversa vazia"); foco("conversa vazia")
    pg.get_by_role("button", name=re.compile("^(Só leitura|Escreve com aprovação)")).click(); pg.wait_for_timeout(250); pg.get_by_role("radio", name=re.compile("^Escreve com aprovação")).click(); pg.wait_for_timeout(500)
    pg.fill("textarea", "Grave a ata com regra"); pg.locator("textarea").press("Enter"); pg.locator("section[aria-label='Pedido de aprovação']").wait_for(state="visible", timeout=20000)
    mede("cartão de aprovação"); foco("cartão de aprovação", 8)
    pg.get_by_role("button", name="Sempre…").click(); pg.wait_for_timeout(1000); mede("cartão: regra Sempre")
    pg.get_by_role("button", name="Criar a regra e aprovar").click(); pg.wait_for_selector("button[aria-label=Enviar]", timeout=30000); pg.wait_for_timeout(600)
    mede("conversa com resposta e regra criada")
    pg.fill("textarea", "O que está comigo no quadro?"); pg.locator("textarea").press("Enter"); pg.wait_for_selector("button[aria-label=Enviar]", timeout=30000); pg.wait_for_timeout(600); mede("conversa: árvore com falha")
    for h, nome in [("#/hoje", "Precisa de você"), ("#/config/regras", "Configurações › Regras"), ("#/config/sessoes", "Configurações › Sessões"), ("#/config/modelos", "Configurações › Modelos"), ("#/automacoes", "Automações"), ("#/terminal", "Terminal")]:
        vai(h, 1500); mede(nome); foco(nome)
    vai("#/automacoes"); pg.locator("main").get_by_role("link", name="Nova automação").click(); pg.wait_for_timeout(900); pg.get_by_label("Acrescentar um passo").select_option("ler_fonte"); pg.wait_for_timeout(400)
    mede("Automações: editor"); foco("Automações: editor", 24)
    # rodada 9: o editor com campo marcado (salvar sem nome: o servidor recusa e a tela marca) e a pergunta de saída
    pg.get_by_label("Acrescentar um passo").select_option("aviso_app"); pg.locator("main").get_by_role("button", name="Salvar", exact=True).click(); pg.wait_for_timeout(900)
    mede("Automações: editor com campos marcados"); foco("Automações: editor com campos marcados", 24)
    pg.evaluate("() => { location.hash = '#/automacoes' }"); pg.wait_for_timeout(600); mede("Automações: pergunta ao sair sem salvar")
    nav.close()
finally:
    subprocess.run(["bash", "teste/ensaio_rodada7.sh", "parar"], cwd=RAIZ, env={**os.environ, "ENSAIO_DIR": E}, stdout=subprocess.DEVNULL)
unicos = list(dict.fromkeys(achados))
print("\n".join(unicos) or "nenhum achado"); print(f"\n{len(unicos)} achados · pasta temporária deixada em disco: {E}")
