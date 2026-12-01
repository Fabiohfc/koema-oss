#!/usr/bin/env python3
"""gera_tabelas.py <skills_codep_graph.py> <saida.mjs> · extrai as TABELAS CURADAS do gerador Python (FAMILIES, BRANCHES, UTILITY, MCP_AURA, STOP e constantes) para um módulo JS, SEM as trilhas (que vêm do koema_routing.json em tempo de execução). Mecânico: nada é digitado à mão."""
import sys, importlib.util, json
caminho, saida = sys.argv[1], sys.argv[2]
spec = importlib.util.spec_from_file_location('g', caminho); g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
fam = [[k, list(v)] for k, v in g.FAMILIES.items() if not k.startswith('trilha-')]
br = [[b, [f for f in fs if f != 'trilha-' + b]] for b, fs in g.BRANCHES.items()]
dado = {'FAMILIAS': fam, 'RAMOS': br, 'UTILITARIAS': sorted(g.UTILITY), 'MCP_AURA': [[k, list(v)] for k, v in g.MCP_AURA.items()], 'STOP': sorted(g.STOP),
        'DATA': g.DATE, 'TOP_K': g.TOP_K, 'MIN_SCORE': g.MIN_SCORE, 'PREFIX_BONUS': g.PREFIX_BONUS, 'MAX_POSTING': g.MAX_POSTING}
with open(saida, 'w', encoding='utf-8') as f:
    f.write('// GERADO por evidencias/retomada-maquina-a/d905/gera_tabelas.py a partir de skills_codep_graph.py (tabelas curadas do gerador Python). Não editar à mão: regerar.\n')
    for k, v in dado.items(): f.write(f'export const {k} = {json.dumps(v, ensure_ascii=False)};\n')
print('tabelas:', {k: (len(v) if hasattr(v, '__len__') else v) for k, v in dado.items()})
