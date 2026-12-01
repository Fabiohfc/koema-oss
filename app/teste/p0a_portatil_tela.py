"""P0a: Chromium real + ponte real, somente dentro da bancada bwrap documentada."""
import os
from pathlib import Path
import json
# Guardas precedem imports que criam pastas/processos. Não há opt-out.
assert os.environ.get('HOME') == '/fixture/home', 'exige HOME sintético da bancada'
assert Path('/fixture').is_dir() and not Path('/home').exists(), 'não monte perfis reais'
interfaces = {l.split(':')[0].strip() for l in Path('/proc/net/dev').read_text().splitlines() if ':' in l}
assert interfaces == {'lo'}, 'exige namespace de rede com somente loopback'
import ensaio_tela as T
T.PONTE, T.MOTOR, T.CDP = 43621, 43622, 9463
T.B = f'http://127.0.0.1:{T.PONTE}'
with T.ensaio('p0a', portatil=True, inspeciona_casa=False, amb={
 'KOEMA_PRIMEIRA_MOTORES': json.dumps([{'id':'p0a','nome':'Motor sintético P0a','base':f'http://127.0.0.1:{T.MOTOR}/v1'}]),
}) as e:
 pg=e.pg
 def post(rota, corpo=None):
  status, dado=e.api(rota, {} if corpo is None else corpo)
  assert status == 200, (rota,status,dado)
  return dado
 def estado(s): return e.api(f'h/sessao?id={s}&desde=0')[1]['projecoes']
 raiz=Path(e.AREA)
 assert not raiz.exists(), 'partida não cria raiz'
 post('o2/primeira/motor/local', {'id':'p0a'})
 assert post('o2/primeira/testar')['teste']['ok']
 post('o2/primeira/padroes/aplicar')
 assert not raiz.exists(), 'onboarding não cria raiz'
 post('o2/primeira/concluir',{'papel':'operacoes'})
 s=e.conversa_nova()
 campo=pg.get_by_role('textbox',name='Mensagem',exact=True)
 campo.fill('RASCUNHO P0a preservado')
 # Falha de transporte: seletor permanece visível e a escrita fica indisponível.
 pg.route('**/api/k/h/estado*', lambda r: r.abort())
 pg.locator('[data-compositor]').get_by_role('button',name='Só leitura',exact=True).click()
 pg.get_by_text('O serviço local não respondeu. A escrita permanece indisponível.',exact=True).wait_for()
 assert pg.get_by_role('radio',name='Escreve com aprovação',exact=False).is_disabled()
 assert pg.get_by_role('button',name='Preparar pasta de trabalho',exact=True).count() == 0
 pg.get_by_role('dialog',name='Permissão desta conversa').press('Escape')
 pg.unroute('**/api/k/h/estado*')
 pg.locator('[data-compositor]').get_by_role('button',name='Só leitura',exact=True).click()
 pg.get_by_role('button',name='Preparar pasta de trabalho',exact=True).click()
 pg.locator('[data-preparo-resultado]').wait_for()
 assert 'Reabra o app' in pg.locator('[data-preparo-resultado]').inner_text()
 assert campo.input_value() == 'RASCUNHO P0a preservado'
 assert raiz.is_dir() and e.api('h/area')[1]['raiz'] == str(raiz)
 assert not e.api('h/estado')[1]['escrita'], 'preparar não habilita serviço antigo'
 assert estado(s)['modo'] == 'leitura'
 e.foto('preparada_rascunho')
 # Reabertura controlada SOMENTE do filho criado pela bancada; o produto não mata a ponte.
 assert e.reinicia_ponte()
 assert campo.input_value() == 'RASCUNHO P0a preservado'
 pg.reload()
 assert T.espera(lambda:e.api('h/estado')[1].get('escrita'))
 assert estado(s)['modo'] == 'leitura'
 campo=pg.get_by_role('textbox',name='Mensagem',exact=True)
 campo.fill('grave uma anotação'); campo.press('Enter')
 assert T.espera(lambda:estado(s)['status']=='idle' and len(estado(s).get('mensagens',[]))>=2)
 assert not (raiz/'notas/ata.md').exists(), 'leitura não grava'
 pg.locator('[data-compositor]').get_by_role('button',name='Só leitura',exact=True).click()
 pg.get_by_role('radio',name='Escreve com aprovação',exact=False).click()
 assert T.espera(lambda:estado(s)['modo']=='escrita_aprovada')
 campo.fill('grave uma anotação'); campo.press('Enter')
 pg.get_by_role('group',name='Pedido de aprovação',exact=True).wait_for(timeout=20000)
 assert not (raiz/'notas/ata.md').exists(), 'cartão ainda não grava'
 e.foto('cartao_sem_gravacao')
 pg.get_by_role('button',name='Uma vez',exact=True).click()
 assert T.espera(lambda:(raiz/'notas/ata.md').exists())
 assert 'Texto de ensaio' in (raiz/'notas/ata.md').read_text()
 e.foto('gravacao_aprovada')
T.fim()
