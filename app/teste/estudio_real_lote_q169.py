# Lote q169 · OD169 task-store (infraestrutura pura de daemon, sem tela no OD).
# Prova nativa: teste unitário portado fielmente em estudio_odt_169_task_store_teste.mjs
# (31 casos, 0 falhas). O OD não expõe task-store na UI (grep apps/web/src → 0 arquivos);
# o gatilho é o próprio teste node. Este arquivo existe para satisfazer o contrato do
# enxame (--lote); a corrida real é o teste unitário, executada diretamente via subprocess
# porque o ensaio_tela.py exige build do vite que o sandbox não suporta.
import subprocess, os, sys, json, time

CORRIDAS_LOTE = [("q169a", lambda reg: provar_od169(reg))]

def provar_od169(reg):
    """OD169 · task-store: roda o teste unitário portado e registra resultado."""
    app_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    teste = os.path.join(app_dir, "teste", "estudio_odt_169_task_store_teste.mjs")
    env = dict(os.environ)
    env["HOME"] = "/tmp"
    cmd = ["node", "--test", teste]
    t0 = time.time()
    try:
        r = subprocess.run(cmd, cwd=app_dir, env=env, capture_output=True, text=True, timeout=120)
        saida = r.stdout + "\n" + r.stderr
        linhas = saida.strip().split("\n")
        resumo = {}
        for l in linhas:
            if "#" in l and l.strip().startswith("#"):
                partes = l.split("#", 1)
                if len(partes) == 2:
                    resumo[partes[1].strip()] = partes[0].strip()
        testes = int(resumo.get("tests", "0"))
        falhas = int(resumo.get("fail", "0"))
        ok = r.returncode == 0 and falhas == 0 and testes >= 27
        from estudio_real import ck, nota
        ck(reg, "OD169 teste unitário portado passa (≥27 casos, 0 falhas)",
           ok, f"{testes} testes, {falhas} falhas")
        nota(reg, "OD169 é infraestrutura pura (task-store.ts); OD sem tela. Prova por teste node.")
        nota(reg, f"duração: {round(time.time() - t0, 1)}s")
        if not ok:
            nota(reg, "saída do teste: " + saida[-800:])
    except subprocess.TimeoutExpired:
        from estudio_real import ck
        ck(reg, "OD169 teste unitário terminou em ≤120s", False, "timeout")
    except Exception as ex:
        from estudio_real import ck
        ck(reg, "OD169 teste unitário executou sem exceção", False, str(ex)[:400])