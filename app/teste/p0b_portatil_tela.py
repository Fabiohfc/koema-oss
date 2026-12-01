"""P0b: negativa de privacidade na ponte real e tarefa somente pelo compositor."""
import os, json
from pathlib import Path
assert os.environ.get('HOME') == '/fixture/home'
assert Path('/fixture').is_dir() and not Path('/home').exists()
interfaces = {l.split(':')[0].strip() for l in Path('/proc/net/dev').read_text().splitlines() if ':' in l}
assert interfaces == {'lo'}
import ensaio_tela as T
T.PONTE, T.MOTOR, T.CDP = 43621, 43622, 9463
T.B = f'http://127.0.0.1:{T.PONTE}'
def preparar(e):
 p=Path(e.AREA)/'Financas/Fechamento'
 p.mkdir(parents=True)
 (p/'valores.csv').write_text('descricao,realizado,orcado\nfrete,16500,15600\n')
with T.ensaio('p0b', portatil=True, inspeciona_casa=False, antes=preparar, amb={
 'KOEMA_PRIMEIRA_MOTORES': json.dumps([{'id':'p0b','nome':'Motor sintético P0b','base':f'http://127.0.0.1:{T.MOTOR}/v1'}]),
}) as e:
 def post(rota,corpo=None):
  status,dado=e.api(rota,{} if corpo is None else corpo)
  assert status==200,(rota,status,dado)
  return dado
 post('o2/primeira/motor/local',{'id':'p0b'})
 assert post('o2/primeira/testar')['teste']['ok']
 post('o2/primeira/padroes/aplicar');post('o2/primeira/concluir',{'papel':'operacoes'})
 s=e.conversa_nova()
 campo=e.campo();campo.fill('Liste Financas/Fechamento, leia valores.csv e busque a linha de frete.');campo.press('Enter')
 assert T.espera(lambda:e.proj(s)['status']=='idle' and len(e.proj(s).get('turnos',[]))>0)
 # A escolha local do onboarding não comprova não encaminhamento/tool calling.
 e.pg.get_by_text('Leitura da área indisponível:',exact=False).first.wait_for(timeout=15000)
 eventos=e.api(f'h/sessao?id={s}&desde=0')[1]['eventos']
 assert not any(x['type']=='tool.invoked' and x['payload']['name'].startswith('area_') for x in eventos)
 assert e.proj(s)['modo']=='leitura'
 assert '16500' not in e.pg.locator('main').inner_text()
 assert (Path(e.AREA)/'Financas/Fechamento/valores.csv').read_text().endswith('frete,16500,15600\n')
 e.foto('negativa_local_sem_evidencia')
 print('P0b: ponte real recusou antes da leitura; GREEN com motor real NÃO atestado')
T.fim()
