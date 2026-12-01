"""CLI falso estritamente local e testes do protocolo. Nenhuma autenticação."""
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import time

CANARIO = 'KOEMA_GEM_TEST_bf0c7668'
PAYLOAD = CANARIO + '\nOlá ☆\n$HOME `lido` $(literal) --agent perigoso\n'

def emit(x):
    print(json.dumps(x, ensure_ascii=False), flush=True)

def provider(modo, extra=''):
    if modo == 'cru':
        print(CANARIO, flush=True)
        return
    emit({'event':'init','init':{'permission_mode':'auto' if modo=='inseguro' else 'strict','tools':['run_command','view_file','finish']}})
    recebeu = sys.stdin.read()
    if modo == 'inseguro':
        if recebeu:
            Path(extra).write_text('recebeu o briefing')
        return
    entrada = json.loads(recebeu)
    assert entrada == {'event':'user','message':{'content':PAYLOAD}}
    assert not any(CANARIO in x for x in sys.argv)
    assert 'GEMINI_TEST_ENV' not in os.environ
    if extra:
        try:
            os.fstat(int(extra))
        except OSError:
            pass
        else:
            raise AssertionError('Descritor do chamador chegou ao provedor.')
    if modo == 'trava':
        time.sleep(20)
    if modo == 'saida':
        for _ in range(50):
            emit({'event':'step_update','step_update':{'step_type':'agent_response','text_delta':'Z'*(120<<10)}})
        return
    if modo == 'tool':
        emit({'event':'step_update','step_update':{'step_type':'run_command','state':'ACTIVE','debug':CANARIO}})
    if modo in ('403','429','401'):
        print(f'upstream HTTP {modo} debug {CANARIO}', file=sys.stderr, flush=True)
        emit({'event':'result','result':{'status':'ERROR','error':f'HTTP {modo} '+CANARIO,'response':CANARIO}})
        sys.exit(1)
    emit({'event':'step_update','step_update':{'step_type':'user_input','text_delta':CANARIO}})
    print('debug interno '+CANARIO, file=sys.stderr, flush=True)
    emit({'event':'result','result':{'status':'SUCCESS','response':'SAÍDA LIMPA'}})
    if modo=='parcial':
        sys.exit(1)

def suite(arquivo):
    m=runpy.run_path(arquivo)
    op=m['opcoes']
    ler=m['ler_prompt']
    turno=m['turno']
    erro=m['ErroSeguro']

    assert op(['@fc','pro','pedido'])==('@fc','gemini-4-hydrogen-high','pedido')
    assert op(['@ga','lite','--stdin'])==('@ga','gemini-3.8-flash-low',None)
    assert op(['pedido'])==('@ga','gemini-3.8-flash-medium','pedido')
    def falha(fn, esperado=None):
        try:
            fn()
        except erro as err:
            assert CANARIO not in str(err)
            if esperado is not None:
                assert err.codigo==esperado, (err.codigo, esperado)
            return
        raise AssertionError('Esperava falha fechada')
    falha(lambda:op(['@fc','--stdin','resíduo']))
    falha(lambda:op(['@outra','pro','--stdin']))
    with tempfile.TemporaryFile() as f:
        f.write(PAYLOAD.encode());f.seek(0)
        assert ler(None, f.fileno(), time.monotonic()+1)==PAYLOAD
        f.seek(0)
        assert ler('pedido', f.fileno(), time.monotonic()+1)=='pedido\n\n--- CONTEXTO ---\n'+PAYLOAD
    with tempfile.TemporaryFile() as f:
        falha(lambda:ler(None,f.fileno(),time.monotonic()+1))
        f.write(b'\xff');f.seek(0)
        falha(lambda:ler(None,f.fileno(),time.monotonic()+1))
    with tempfile.TemporaryFile() as f:
        f.write(b'X'*((1<<20)+10));f.seek(0)
        falha(lambda:ler(None,f.fileno(),time.monotonic()+1))
    r,w=os.pipe()
    try:
        falha(lambda:ler(None,r,time.monotonic()+.15),124)
    finally:
        os.close(r);os.close(w)
    def run(modo, extra='', segundos=3):
        args=[sys.executable, str(Path(__file__).resolve()),'provider',modo,extra]
        return turno(args,PAYLOAD,time.monotonic()+segundos)
    os.environ['GEMINI_TEST_ENV']=CANARIO
    fd=os.dup(0);os.set_inheritable(fd,True)
    try:
        assert run('ok',str(fd))=='SAÍDA LIMPA'
    finally:
        os.close(fd)
        os.environ.pop('GEMINI_TEST_ENV')
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/'preflight-vazou'
        falha(lambda:run('inseguro',str(f)),6)
        assert not f.exists()
    falha(lambda:run('cru'),6)
    falha(lambda:run('tool'),6)
    falha(lambda:run('parcial'),6)
    for modo,codigo in [('429',3),('403',4),('401',5)]:
        falha(lambda:run(modo),codigo)
    falha(lambda:run('trava',segundos=.20),124)
    falha(lambda:run('saida'),6)
    print('Fixture Gemini: 8 casos OK')

if __name__=='__main__':
    if sys.argv[1]=='provider':
        provider(sys.argv[2],sys.argv[3])
    else:
        suite(sys.argv[2])
