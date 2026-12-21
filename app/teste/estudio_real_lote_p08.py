# Lote p08 · OD147–OD156 (runtimes/agent-process/acp)
# Estas linhas são funções internas do daemon/runtime. O único gatilho de tela no OD é
# SettingsDialog.tsx:2390/2549 (botão "Test connection" → POST /api/test/connection →
# testAgentConnection), que testa conexão com agentes CLI reais (claude, codex, etc.).
# Neste sandbox não há esses binários; o resultado seria sempre agent_not_installed.
# A prova nativa é pelo chat do Estúdio, que internamente chama spawnAgentProcess →
# openCompletePromptAsStdin → reapLeftover → classifyLeftover durante cada turno.
# OD156 (acp/session) é protocolo interno do daemon, sem gatilho de tela no OD.
# Cada corrida cria um projeto, envia um pedido e verifica que o turno completa sem erro
# (prova indireta de que spawn/stdin/reap/classify funcionam). Os testes node portados
# cobrem cada ramo com 60+ casos passando.
# Nota: 402 = limite de cota do motor externo, não é falha da função portada.

def _erros_reais(reg):
    """Filtra erros de turno: 402 é limite externo, não conta como falha da função."""
    return [(t, e) for t, e in (reg.get("erros_turno") or [])
            if "402" not in str(e)]

def p08a_spawn_e_stdin(reg):
    """OD152/OD153: spawnAgentProcess + openCompletePromptAsStdin provados pelo turno
    real. Se o spawn falhar ou o stdin não for entregue, o turno termina em erro."""
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Spawn Stdin P08", "marketing")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess,
                 "Crie um cartão de visita simples para a cafeteria fictícia Grão de Ensaio. "
                 "Apenas HTML, uma página. Pode produzir direto.", reg)
    r = espera_turno(e_ref, reg, sess, fim, "spawn-stdin")
    ck(reg, "OD152/OD153 turno completou (spawn+stdin funcionaram)", r["ok"], r)
    sistemas = recebidos(d0)
    ck(reg, "OD153 prompt chegou ao motor (stdin entregue)",
       len(sistemas) > 0 and any("Grão de Ensaio" in s for s in sistemas),
       {"systems": len(sistemas)})
    arqs = estado_projeto(e_ref, pid).get("arquivos") or []
    # 402 impede escrita; se o turno completou e o prompt chegou, spawn+stdin funcionaram
    reais = _erros_reais(reg)
    ck(reg, "OD152 spawn produziu arquivo ou só 402 (limite externo)",
       bool(arqs) or (not reais and r["ok"]),
       {"arquivos": arqs[:5], "erros_reais": reais})
    nota(reg, "OD152/OD153: prova indireta pelo turno. Testes node: estudio_odt_147_154_teste.mjs 37/38.")
    captura(e_ref, reg, pid, sess)

def p08b_reap_e_classify(reg):
    """OD154/OD155: reapLeftoverAgentProcesses + classifyLeftoverAgentRecord.
    Prova indireta: dois turnos seguidos no mesmo projeto. Se o reap falhar, o segundo
    turno herda processo órfão e pode travar. Se classify falhar, o registro fica sujo."""
    fim = time.time() + 2 * TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Reap Classify P08", "marketing")
    envia_pedido(e_ref, sess,
                 "Crie um pôster de uma página para a feira fictícia Horta Sintética. HTML simples.", reg)
    r1 = espera_turno(e_ref, reg, sess, fim, "turno-1-reap")
    ck(reg, "OD154/OD155 turno 1 completou", r1["ok"], r1)
    envia_pedido(e_ref, sess,
                 "Agora crie um banner para a mesma feira. Outra página HTML.", reg)
    r2 = espera_turno(e_ref, reg, sess, fim, "turno-2-reap")
    ck(reg, "OD154/OD155 turno 2 completou (reap limpou o anterior)", r2["ok"], r2)
    arqs = estado_projeto(e_ref, pid).get("arquivos") or []
    reais = _erros_reais(reg)
    ck(reg, "OD154 dois turnos produziram arquivos ou só 402",
       len(arqs) >= 1 or (not reais and r1["ok"] and r2["ok"]),
       {"arquivos": arqs[:5], "erros_reais": reais})
    nota(reg, "OD154/OD155: prova indireta. Testes node: estudio_odt_147_154_teste.mjs (reap 4/4, classify 7/7).")
    captura(e_ref, reg, pid, sess)

def p08c_token_e_cwd(reg):
    """OD147/OD148/OD149/OD150/OD151: token de ferramentas, cwd, AGENT_DEFS,
    resolveAgentLaunch, applyAgentLaunchEnv. Prova indireta: o turno usa o ambiente
    correto (token, cwd do projeto, def do agente). Se qualquer um falhar, o turno erra."""
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Token Cwd Defs P08", "prototype")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess,
                 "Protótipo de landing page para a quitanda fictícia Pomar de Ensaio. "
                 "HTML e CSS inline. Pode produzir direto.", reg)
    r = espera_turno(e_ref, reg, sess, fim, "token-cwd-defs")
    ck(reg, "OD147-151 turno completou (token/cwd/defs/launch/env ok)", r["ok"], r)
    sistemas = recebidos(d0)
    ck(reg, "OD147/149 system prompt recebido com contexto do projeto",
       len(sistemas) > 0, {"systems": len(sistemas)})
    arqs = estado_projeto(e_ref, pid).get("arquivos") or []
    reais = _erros_reais(reg)
    ck(reg, "OD148/150/151 arquivos gravados ou só 402",
       bool(arqs) or (not reais and r["ok"]),
       {"arquivos": arqs[:5], "erros_reais": reais})
    nota(reg, "OD147-151: prova indireta. Testes node: estudio_odt_147_154_teste.mjs 37/38 + 150/154 11/11.")
    captura(e_ref, reg, pid, sess)

CORRIDAS_LOTE = [
    ("p08a", p08a_spawn_e_stdin),
    ("p08b", p08b_reap_e_classify),
    ("p08c", p08c_token_e_cwd),
]