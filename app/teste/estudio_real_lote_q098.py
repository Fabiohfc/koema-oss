import atexit, hashlib, json, os, shutil, time

Q098_BYTES = b"conteudo sintetico do snapshot OD098"
Q098_ID = "snapshot-q098-recovery"

def semeia_lote(e):
    raiz = f"{e.DADOS}/estudio/chat-artifacts"
    atexit.register(lambda: shutil.rmtree(raiz, ignore_errors=True))
    tmp_key = "tmp/00000000-0000-4000-8000-000000000098.part"
    digest_hex = hashlib.sha256(Q098_BYTES).hexdigest()
    temp_path = f"{raiz}/chat-artifact-blobs/{tmp_key}"
    os.makedirs(os.path.dirname(temp_path), exist_ok=True)
    with open(temp_path, "wb") as arquivo:
        arquivo.write(Q098_BYTES)
    registro = {
        "workspaces": {}, "messages": {}, "blobRows": {},
        "snapshots": {
            Q098_ID: {
                "id": Q098_ID, "projectId": "projeto-sintetico-q098",
                "sourcePathAtCapture": "q098_fixture.png", "kind": "image",
                "mime": "image/png", "runId": "corrida-sintetica-q098",
                "expectedSize": len(Q098_BYTES),
                "expectedDigest": f"sha256:{digest_hex}", "tempKey": tmp_key,
                "contentDigest": None, "captureState": "pending", "failureCode": None,
                "createdAt": "2026-12-10T00:00:00.000Z",
            },
        },
    }
    os.makedirs(raiz, exist_ok=True)
    with open(f"{raiz}/runs.json", "w", encoding="utf-8") as arquivo:
        json.dump(registro, arquivo)

def corrida_q098a(reg):
    raiz = f"{e_ref.DADOS}/estudio/chat-artifacts"
    runs_path = f"{raiz}/runs.json"
    digest = f"sha256:{hashlib.sha256(Q098_BYTES).hexdigest()}"
    try:
        ir_entrada(e_ref)
        ck(reg, "tela nativa do Estúdio abriu", True, e_ref.pg.url)
        pid, sess = cria_projeto(e_ref, reg, "Projeto sintético q098", "marketing")
        estado = None
        for _ in range(40):
            try:
                with open(runs_path, encoding="utf-8") as arquivo:
                    estado = json.load(arquivo)
                snap = estado.get("snapshots", {}).get(Q098_ID)
                if snap and snap.get("captureState") != "pending":
                    break
            except (FileNotFoundError, json.JSONDecodeError):
                pass
            time.sleep(0.25)
        snap = (estado or {}).get("snapshots", {}).get(Q098_ID, {})
        blob_path = f"{raiz}/chat-artifact-blobs/objects/{digest[7:9]}/{digest[9:11]}/{digest[7:]}"
        blob_ok = os.path.isfile(blob_path)
        if blob_ok:
            with open(blob_path, "rb") as arquivo:
                blob_ok = arquivo.read() == Q098_BYTES
        ck(reg, "OD098 runtime recuperou o intent no boot do app", snap.get("captureState") == "ready", snap)
        ck(reg, "OD098 runtime preservou exatamente os bytes sintéticos", blob_ok, digest)
        ck(reg, "OD098 runtime gravou a referência ao blob recuperado",
           digest in (estado or {}).get("blobRows", {}), (estado or {}).get("blobRows", {}).keys())
        e_ref.pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=15000)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_estudio_q098.png")
        captura(e_ref, reg, pid, sess)
        with open(f"{CARPETA_ATUAL}/recuperacao_runtime_q098.json", "w", encoding="utf-8") as arquivo:
            json.dump({"snapshot": snap, "blobDigest": digest, "blobBytesMatch": blob_ok},
                      arquivo, ensure_ascii=False, indent=2)
    finally:
        shutil.rmtree(raiz, ignore_errors=True)

CORRIDAS_LOTE = [("q098a", corrida_q098a)]
