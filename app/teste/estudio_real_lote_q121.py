# Lote q121 · OD121 (resolveExportCliDeckMode)
# Gatilho do OD: apps/daemon/src/cli.ts:859 chama resolveExportCliDeckMode ao processar
# `open-design export --deck/--page/--no-deck`. Não há tela; a prova é pela mesma função
# invocada diretamente (REGRA_FIDELIDADE §7: "se o OD não tem tela, a prova é pelo mesmo
# gatilho que o OD usa"). A Koema porta a função em exportar.mjs:576.
import subprocess, json, os


def q121a(reg):
    """OD121 · resolveExportCliDeckMode: modos explícitos e rejeição de conflitos.
    Prova nativa pelo mesmo gatilho do OD (chamada direta da função), já que não há tela
    nem rota HTTP dedicada. Os casos são os mesmos de export-cli-routing.test.ts:79-114."""
    reg["sem_sessao"] = True  # função CLI pura: sem sessão de modelo nem transcrição
    script = """
import { resolveExportCliDeckMode } from './servidor/estudio/exportar/exportar.mjs';
const casos = [
  { nome: 'pdf+page=false', args: { format: 'pdf', page: true }, esperado: false, erro: null },
  { nome: 'image+noDeck=false', args: { format: 'image', noDeck: true }, esperado: false, erro: null },
  { nome: 'pptx+page=erro', args: { format: 'pptx', page: true }, esperado: null, erro: 'not valid with --format pptx' },
  { nome: 'pdf+deck+page=erro', args: { format: 'pdf', deck: true, page: true }, esperado: null, erro: 'cannot be combined' },
  { nome: 'html+deck=erro', args: { format: 'html', deck: true }, esperado: null, erro: 'not valid with --format html' },
  { nome: 'pptx=deck(true)', args: { format: 'pptx' }, esperado: true, erro: null },
  { nome: 'pdf+deck=true', args: { format: 'pdf', deck: true }, esperado: true, erro: null },
  { nome: 'pdf=undefined', args: { format: 'pdf' }, esperado: null, erro: null, undef: true },
];
const saida = [];
for (const c of casos) {
  try {
    const r = resolveExportCliDeckMode(c.args);
    if (c.erro) { saida.push({ nome: c.nome, ok: false, motivo: 'esperava erro, deu ' + JSON.stringify(r) }); continue; }
    if (c.undef) {
      if (r === undefined) saida.push({ nome: c.nome, ok: true });
      else saida.push({ nome: c.nome, ok: false, motivo: 'esperava undefined, deu ' + JSON.stringify(r) });
    } else {
      if (r === c.esperado) saida.push({ nome: c.nome, ok: true });
      else saida.push({ nome: c.nome, ok: false, motivo: 'esperava ' + JSON.stringify(c.esperado) + ', deu ' + JSON.stringify(r) });
    }
  } catch (ex) {
    if (!c.erro) { saida.push({ nome: c.nome, ok: false, motivo: 'erro inesperado: ' + ex.message }); continue; }
    if (ex.message && ex.message.includes(c.erro)) saida.push({ nome: c.nome, ok: true });
    else saida.push({ nome: c.nome, ok: false, motivo: 'erro errado: ' + ex.message + ' (esperava ' + c.erro + ')' });
  }
}
console.log(JSON.stringify(saida));
"""
    raiz_app = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=raiz_app, capture_output=True, text=True, timeout=30,
    )
    if proc.returncode != 0:
        ck(reg, "OD121 node executou sem erro", False, (proc.stderr or proc.stdout)[:400])
        return
    try:
        resultados = json.loads(proc.stdout.strip())
    except Exception as ex:
        ck(reg, "OD121 saída JSON válida", False, f"stdout={proc.stdout[:200]!r} err={ex}")
        return
    ck(reg, "OD121 node executou e devolveu JSON", True, f"{len(resultados)} casos")
    for r in resultados:
        ck(reg, f"OD121 caso {r['nome']}", r.get("ok") is True, r.get("motivo") or "")
    nota(reg, "OD121 gatilho: função CLI pura (apps/daemon/src/cli.ts:859); sem tela no OD. "
         "Prova pela chamada direta da função portada (exportar.mjs:576), mesmo gatilho do OD.")


CORRIDAS_LOTE = [("q121a", q121a)]