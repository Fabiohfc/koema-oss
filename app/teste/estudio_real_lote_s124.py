import base64, re, time


def s124a(reg):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "S124 Menu Sintético", "marketing")
    envia_pedido(
        e_ref,
        sess,
        "Crie uma página HTML simples para o Café Grão de Ensaio, com título Menu Sintético e dois itens fictícios.",
        reg,
    )
    rodada = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "projeto sintético terminou a produção", rodada["ok"], rodada)
    html = le_principal(e_ref, pid) or ""
    if not html:
        envia_pedido(e_ref, sess, "Finalize e grave a página HTML sintética do menu.", reg)
        rodada = espera_turno(e_ref, reg, sess, fim, "turno-producao")
        ck(reg, "produção de recuperação terminou", rodada["ok"], rodada)
        html = le_principal(e_ref, pid) or ""
    ck(reg, "projeto tem HTML sintético com o título pedido", "Menu Sintético" in html, len(html))
    try:
        shot_previa(e_ref, "s124a")
    except Exception as erro:
        nota(reg, f"print da prévia indisponível: {erro}")

    pg = e_ref.pg
    pg.evaluate("""() => {
      window.__s124Download = null;
      window.__s124Nome = null;
      window.__s124Url = null;
      const originalUrl = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        if (blob instanceof Blob) blob.arrayBuffer().then((buffer) => {
          const bytes = new Uint8Array(buffer);
          let raw = '';
          for (const byte of bytes) raw += String.fromCharCode(byte);
          window.__s124Download = btoa(raw);
        });
        return originalUrl(blob);
      };
      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        window.__s124Url = String(input);
        return originalFetch(input, init);
      };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() {
        window.__s124Nome = this.download;
        return click.call(this);
      };
    }""")
    pg.on("request", lambda req: G.setdefault("s124_urls", []).append(req.url))
    botao = pg.get_by_role("button", name="HTML", exact=True)
    ck(reg, "gatilho HTML está na barra da prévia", botao.count() == 1)
    if botao.count():
        botao.click()
        T.espera(lambda: pg.evaluate("() => window.__s124Download") is not None, 30)
    dados = pg.evaluate("() => window.__s124Download")
    arquivo = base64.b64decode(dados) if dados else b""
    try:
        texto = arquivo.decode("utf-8")
    except UnicodeDecodeError:
        texto = ""
    ck(
        reg,
        "clique da tela chama a rota standalone do OD124",
        any("/api/k/estudio/export/html" in url for url in G.get("s124_urls", [])),
        G.get("s124_urls", [])[-5:],
    )
    ck(reg, "download da tela tem nome HTML", pg.evaluate("() => window.__s124Nome") == "index.html")
    html_valido = "<!doctype html" in texto.lower() and "Menu Sintético" in texto
    ck(reg, "HTML baixado é standalone e mantém o conteúdo sintético", html_valido, len(arquivo))
    ck(
        reg,
        "HTML baixado não mantém links locais de CSS ou script",
        not re.search(r"(?:href|src)=['\"](?:\.\.?/|/)(?:assets|styles|scripts)/", texto),
        texto[:250],
    )
    captura(e_ref, reg, pid, sess, fases=("producao",))


CORRIDAS_LOTE = [("s124a", s124a)]