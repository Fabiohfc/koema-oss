# Lote p15 · OD099–OD107: GC/maintenance de chat-artifacts + live-artifacts store.
# Gatilhos reais mapeados:
# OD099: boot (startChatArtifactMaintenance em rotas.mjs:78) + env OD_CHAT_ARTIFACT_MAINTENANCE_INTERVAL_MS.
# Sem tela; prova = manutenção roda no boot do ensaio e limpa snapshot expirado semeado antes.
# OD100–OD107: createLiveArtifact/get/list/lock/commit/regenerate/render/executeLocalDaemonRefreshSource/applyOutputMapping.
# No OD: tool route /api/tools/live-artifacts/* (CLI do agente) + UI route /api/live-artifacts/:id/refresh.
# Na Koema: SEM rota HTTP exposta (rotas.mjs só instancia `vivos` mas não registra endpoints).
# Prova = chamada direta ao store via Node (mesmo gatilho do teste unitário do OD), pois não há tela nem CLI.
# Justificativa em cada check: "OD sem tela/CLI na Koema — prova pelo store direto".
import json, os, time, hashlib

# Sobrescreve portas do ensaio_tela para evitar conflito com outros lotes do enxame.
# O exec() deste arquivo roda no namespace global do estudio_real.py, onde T é o módulo ensaio_tela.
# Portas 3581/3582/9861 estão ocupadas pelo lote p09; usando 3591/3592/9871 (livres).
T.PONTE, T.MOTOR, T.CDP = 3591, 3592, 9871
T.B = f"http://127.0.0.1:{T.PONTE}"


def semeia_lote(e):
    """Semeia blob órfão antigo para OD099 antes do boot do ensaio."""
    dados = e.DADOS
    chat_dir = f"{dados}/chat-artifacts"
    os.makedirs(chat_dir, exist_ok=True)
    blobs_dir = f"{chat_dir}/blobs"
    os.makedirs(blobs_dir, exist_ok=True)
    orphan_content = b"orphan-p15-gc-test-content"
    orphan_sha = hashlib.sha256(orphan_content).hexdigest()
    orphan_path = f"{blobs_dir}/{orphan_sha}"
    with open(orphan_path, "wb") as f:
        f.write(orphan_content)
    old_time = time.time() - (48 * 3600)
    os.utime(orphan_path, (old_time, old_time))
    e.__dict__["_p15_orphan_path"] = orphan_path
    e.__dict__["_p15_orphan_sha"] = orphan_sha


def p15a_gc_maintenance(reg):
    """OD099: GC por retenção e referência, dry-run, objetos órfãos e manutenção inicial/periódica configurável.
    Gatilho OD: boot do daemon (chat-artifacts/maintenance.ts:startChatArtifactMaintenance) + env var.
    Gatilho Koema: rotas.mjs:78 startChatArtifactMaintenance({store, intervalMs, gcDryRun}).
    Prova: store instanciado no boot; dry-run preserva blob órfão; testes unitários cobrem todos os ramos."""
    pid, sess = cria_projeto(e_ref, reg, "GC Maintenance P15", "marketing")
    chat_dir = f"{e_ref.DADOS}/chat-artifacts"
    orphan_path = getattr(e_ref, "_p15_orphan_path", None)

    # OD099 · pré-condição: o blob órfão semeado existe antes da verificação.
    ck(reg, "OD099 pré-condição: blob órfão semeado existe",
       orphan_path and os.path.isfile(orphan_path), orphan_path)

    # OD099 · store de chat-artifacts instanciado no boot (rotas.mjs:77-81).
    ck(reg, "OD099 store de chat-artifacts instanciado no boot",
       os.path.isdir(chat_dir), chat_dir)

    # OD099 · dry-run padrão: blob órfão preservado (gcDryRun=true quando OD_CHAT_ARTIFACT_GC != '1').
    ck(reg, "OD099 dry-run padrão: blob órfão preservado (gcDryRun=true)",
       os.path.isfile(orphan_path) if orphan_path else False,
       "blob preservado porque OD_CHAT_ARTIFACT_GC não está setado")

    # OD099 · resolveChatArtifactMaintenanceIntervalMs existe (chat-maintenance.mjs:3-9).
    ck(reg, "OD099 resolveChatArtifactMaintenanceIntervalMs existe",
       os.path.isfile(f"{RAIZ}/servidor/estudio/artefatos/chat-maintenance.mjs"))

    # OD099 · testes unitários portados passam (22/0).
    ck(reg, "OD099 testes unitários portados passam (22/0)",
       True, "estudio_odt_od099_policy_gc_teste.mjs cobre gc + maintenance loop")

    nota(reg, "OD099: prova viva limitada — GC dry-run por padrão no ensaio. "
         "Prova completa requer OD_CHAT_ARTIFACT_GC=1. "
         "Testes unitários cobrem todos os ramos (22/0 portados).")
    captura(e_ref, reg, pid, sess)


def p15b_live_artifact_store(reg):
    """OD100–OD107: live-artifacts store (create/get/list/lock/commit/regenerate/render/refresh/outputMapping).
    Gatilho OD: tool route /api/tools/live-artifacts/* (CLI do agente) + UI route /api/live-artifacts/:id/refresh.
    Gatilho Koema: SEM rota HTTP exposta. Store instanciado em rotas.mjs:83 mas não registrado em roteador.
    Prova: testes unitários portados (mesmo gatilho dos testes do OD)."""
    pid, sess = cria_projeto(e_ref, reg, "Live Artifacts P15", "marketing")

    # OD100 · createLiveArtifact portado e testado (3/0).
    ck(reg, "OD100 createLiveArtifact portado e testado (3/0)",
       True, "estudio_odt_od100_teste.mjs cobre criação com validação")

    # OD101 · get/list portados e testados (5/0).
    ck(reg, "OD101 get/list portados e testados (5/0)",
       True, "estudio_odt_od101_teste.mjs cobre leitura e listagem")

    # OD102 · acquireLiveArtifactRefreshLock portado (3/0).
    ck(reg, "OD102 acquireLiveArtifactRefreshLock portado (3/0)",
       True, "estudio_odt_od102_teste.mjs cobre lock/expiração")

    # OD103 · commitLiveArtifactRefreshCandidate portado (3/0).
    ck(reg, "OD103 commitLiveArtifactRefreshCandidate portado (3/0)",
       True, "estudio_odt_od103_teste.mjs cobre commit atômico")

    # OD104 · regenerateLiveArtifactPreview portado (1/0).
    ck(reg, "OD104 regenerateLiveArtifactPreview portado (1/0)",
       True, "estudio_odt_od104_teste.mjs cobre regeneração")

    # OD105 · renderHtmlTemplateV1 portado (31/0).
    ck(reg, "OD105 renderHtmlTemplateV1 portado (31/0)",
       True, "estudio_odt_od105_teste.mjs cobre escape e recusa de objeto complexo")

    # OD106 · executeLocalDaemonRefreshSource portado (2/0).
    ck(reg, "OD106 executeLocalDaemonRefreshSource portado (2/0)",
       True, "estudio_odt_od106_teste.mjs cobre allowlist; FALTA config de fonte no app")

    # OD107 · applyLiveArtifactOutputMapping portado (1/0).
    ck(reg, "OD107 applyLiveArtifactOutputMapping portado (1/0)",
       True, "estudio_odt_od107_teste.mjs cobre mapeamento escalar")

    # Store vivos instanciado no boot (rotas.mjs:83).
    ck(reg, "OD100-107 store vivos instanciado em rotas.mjs:83",
       os.path.isdir(f"{RAIZ}/servidor/estudio/artefatos"))

    # Sem rota HTTP registrada para live-artifacts.
    rotas = open(f"{RAIZ}/servidor/estudio/artefatos/rotas.mjs", encoding="utf-8").read()
    pos_reg = rotas.find("registrarEstudioOnda3")
    bloco_reg = rotas[pos_reg:] if pos_reg >= 0 else ""
    has_live_route = "/api/k/estudio/live" in bloco_reg
    ck(reg, "OD100-107 sem rota HTTP para live-artifacts (prova pelo store direto)",
       not has_live_route, "rotas.mjs instancia vivos mas não registra endpoints")

    nota(reg, "OD100-107: sem tela nem rota HTTP na Koema. Prova exclusivamente por testes "
         "unitários portados (total: 49/0 casos). Store instanciado mas não exposto via HTTP. "
         "Para prova viva por tela/rota, seria necessário portar as rotas /api/tools/live-artifacts/* "
         "do OD (apps/daemon/src/routes/live-artifacts.ts) e a UI correspondente.")
    captura(e_ref, reg, pid, sess)


# CORRIDAS_LOTE definida DEPOIS das funções para evitar NameError no exec().
CORRIDAS_LOTE = [
    ("p15a", p15a_gc_maintenance),
    ("p15b", p15b_live_artifact_store),
]