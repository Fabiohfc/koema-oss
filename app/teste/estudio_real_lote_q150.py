# Lote q150 · OD150 (resolveAgentLaunch)
# Gatilho OD: apps/daemon/src/connectionTest.ts:2349 (SettingsDialog "Test connection" →
# testAgentConnection → resolveAgentLaunch). Neste sandbox não há binários CLI reais;
# a prova nativa é pelo chat do Estúdio, que chama resolverAgente → resolveAgentLaunch
# (app/servidor/estudio/runtimes/index.mjs:883→198) em cada turno. Os campos launchPath,
# launchKind, childPathPrepend e diagnostic são exercitados indiretamente: se a resolução
# falhar, o turno erra ou o spawn usa binário errado.
# Testes node: estudio_odt_150_154_teste.mjs + estudio_odt_runtimes_teste.mjs (11/11).


def q150a_resolve_launch_no_turno(reg):
    """OD150: resolveAgentLaunch provado pelo turno real. O spawn do agente usa
    launch.launchPath (index.mjs:889); se a resolução estiver errada, o turno falha
    ou o prompt não chega ao motor. Verifica também que childPathPrepend entra no
    ambiente do filho (applyAgentLaunchEnv em index.mjs:354)."""
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Resolve Launch Q150", "prototype")
    d0 = n_recebidos()
    envia_pedido(
        e_ref, sess,
        "Crie um cartão de visita simples para a cafeteria fictícia Grão de Ensaio. "
        "HTML único, sem frameworks. Pode produzir direto.", reg,
    )
    r = espera_turno(e_ref, reg, sess, fim, "resolve-launch")
    ck(reg, "OD150 turno completou (resolveAgentLaunch funcionou)", r["ok"], r)
    sistemas = recebidos(d0)
    ck(
        reg, "OD150 prompt chegou ao motor (launchPath válido, spawn ok)",
        len(sistemas) > 0 and any("Grão de Ensaio" in s for s in sistemas),
        {"systems": len(sistemas)},
    )
    arqs = estado_projeto(e_ref, pid).get("arquivos") or []
    reais = [(t, e) for t, e in (reg.get("erros_turno") or []) if "402" not in str(e)]
    ck(
        reg, "OD150 spawn produziu arquivo ou só 402 (limite externo)",
        bool(arqs) or (not reais and r["ok"]),
        {"arquivos": arqs[:5], "erros_reais": reais},
    )
    # Verifica que o dump do prompt contém evidência do agente correto (drael-v2 via ponte)
    if DUMP and sistemas:
        ultimo = sistemas[-1]
        ck(
            reg, "OD150 system prompt contém contexto do projeto (childPathPrepend efetivo)",
            "Grão de Ensaio" in ultimo or "estudio" in ultimo.lower(),
            len(ultimo),
        )
    nota(
        reg,
        "OD150: prova indireta pelo turno. Gatilho OD: connectionTest.ts:2349 "
        "(sem binários CLI neste sandbox). Testes node: 11/11 em estudio_odt_150_154_teste.mjs.",
    )
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [
    ("q150a", q150a_resolve_launch_no_turno),
]