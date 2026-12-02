import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';

const SO_LINUX = process.platform === 'win32' && 'o canal Gemini do enxame só existe no Linux (wrapper koema-gemini em Python com bwrap; lancadoresDoEnxame não o oferece fora do Linux)';

test('Gemini: notification error_message é seguida de diagnóstico terminal seguro, nunca sucesso parcial', {timeout: 8000, skip: SO_LINUX}, () => {
  const wrapper = path.join(import.meta.dirname, '..', 'servidor', 'assinaturas', 'koema-gemini');
  const runner = String.raw`
from time import monotonic
import runpy,sys
f=runpy.run_path(sys.argv[1])
probe = '''import json,sys
def e(x): print(json.dumps(x),flush=True)
e({"event":"init","init":{"permission_mode":"strict"}})
sys.stdin.read()
e({"event":"step_update","step_update":{"step_type":"error_message","code":"KOEMA_GEM_TEST_ERRO"}})
if sys.argv[1]=="quota":
 e({"event":"result","result":{"status":"ERROR","error":"HTTP 429 KOEMA_GEM_TEST_ERRO"}})
 sys.exit(3)
e({"event":"result","result":{"status":"SUCCESS","response":"PARCIAL"}})
'''
for caso,code in (("quota",3),("parcial",6)):
 try:
  f["turno"]([sys.executable,"-c",probe,caso],"sintético",monotonic()+2)
 except f["ErroSeguro"] as e:
  assert e.codigo==code,(caso,e.codigo,code)
  assert "KOEMA_GEM_TEST_ERRO" not in str(e)
 else:
  raise RuntimeError("Transferiu resultado após erro")
print("dois estados terminais verificados")
`;
  const out = execFileSync('/usr/bin/python3',['-I','-',wrapper],{
    input:runner,encoding:'utf8',timeout:6500,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}
  });
  assert.match(out,/dois estados terminais/);
});
