import os
import signal
import shutil
import socket


def z190a(reg):
    """Roda o gatilho padrão do CLI no perfil fictício e visita a UI que ele serve."""
    reg["sem_sessao"] = True
    abrir_dir = os.path.join(e_ref.PR, "z190-bin")
    os.makedirs(abrir_dir, exist_ok=True)
    url_aberta = os.path.join(e_ref.PR, "z190-url-aberta.txt")
    abridor = os.path.join(abrir_dir, "xdg-open")
    with open(abridor, "w", encoding="utf-8") as arquivo:
        arquivo.write('#!/bin/sh\nprintf "%s" "$1" > "$KOEMA_TESTE_URL_ABERTA"\n')
    os.chmod(abridor, 0o755)

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        porta = s.getsockname()[1]
    if porta == 3030:
        ck(reg, "porta efêmera não usa a porta reservada", False, porta)
        return

    env = {
        **e_ref.AMB,
        "OD_PORT": str(porta),
        "KOEMA_TESTE_URL_ABERTA": url_aberta,
        "PATH": f"{abrir_dir}:{os.environ.get('PATH', '')}",
    }
    cli = e_ref.sobe(
        ["node", os.path.join(RAIZ, "scripts", "koema-estudio.mjs")],
        env,
        "z190-cli.log",
    )
    filho_pid = None
    url = f"http://127.0.0.1:{porta}"
    try:
        abriu = T.espera(lambda: os.path.isfile(url_aberta), 15)
        valor = ""
        if abriu:
            with open(url_aberta, encoding="utf-8") as arquivo:
                valor = arquivo.read()
        ck(reg, "CLI sem argumentos acionou o abridor com a URL do Estúdio", abriu and valor == url, valor)

        log = os.path.join(e_ref.PR, "z190-cli.log")
        def tem_url_no_log():
            if not os.path.isfile(log):
                return False
            with open(log, encoding="utf-8") as arquivo:
                return "Estúdio em " + url in arquivo.read()

        iniciou = T.espera(tem_url_no_log, 15)
        ck(reg, "CLI padrão iniciou a ponte filha na porta de ensaio", iniciou)
        if not iniciou:
            return

        def pid_filho_cli():
            caminho = f"/proc/{cli.pid}/task/{cli.pid}/children"
            try:
                conteudo = open(caminho, encoding="utf-8").read().strip()
                return int(conteudo.split()[0]) if conteudo else None
            except (FileNotFoundError, ProcessLookupError, ValueError):
                return None

        filho_pid = T.espera(pid_filho_cli, 5) and pid_filho_cli()
        ck(reg, "CLI iniciou uma ponte filha identificável", filho_pid is not None, filho_pid or "ausente")

        e_ref.pg.goto(url + "/#/criar")
        ir_entrada(e_ref)
        e_ref.pg.wait_for_selector("[data-estudio] [data-entrada]", timeout=20_000)
        status, projetos = e_ref.api("estudio/projetos")
        ck(
            reg,
            "tela do CLI serve a lista de projetos do Estúdio",
            status == 200 and isinstance(projetos.get("projetos"), list),
            {"status": status, "quantidade": len(projetos.get("projetos", []))},
        )
        SHOT(e_ref, f"{CARPETA_ATUAL}/z190a_cli_padrao.png")
    finally:
        if cli.poll() is None:
            os.kill(cli.pid, signal.SIGTERM)
        try:
            codigo = cli.wait(timeout=10)
        except Exception:
            codigo = cli.poll()
        ck(reg, "SIGTERM só na CLI encerrou com código 0", codigo == 0, codigo)
        filho_saiu = filho_pid is not None and T.espera(lambda: not os.path.exists(f"/proc/{filho_pid}"), 5)
        ck(reg, "PID da ponte filha ausente após SIGTERM na CLI", filho_saiu, filho_pid or "PID não capturado")
        for caminho in (url_aberta, abridor):
            try:
                os.remove(caminho)
            except FileNotFoundError:
                pass
        shutil.rmtree(abrir_dir, ignore_errors=True)
        try:
            e_ref.pg.goto(e_ref.B + "/#/hoje")
            e_ref.pg.wait_for_selector("main", timeout=15_000)
        except Exception:
            pass


CORRIDAS_LOTE = [("z190a", z190a)]
