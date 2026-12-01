"""Paridade e captura de Reuniões, com dados sintéticos, usando o ensaio isolado existente.
R10_DIR=$PWD/teste/prints_onda16_R/rascunho KOEMA_PRINTS=$PWD/teste/prints_onda16_R python3 teste/reunioes_onda16_r_tela.py
Exige que a rota Fone reexporte Reunioes. Sem rede externa, sem serviço de voz real.
"""
import json
import ensaio_tela as T

R = {'pasta': '2026-11-16_fixture', 'titulo': 'Busca e navegação do produto', 'assunto': 'Produto', 'inicio': '2026-11-16T13:00:00-03:00', 'fim': '2026-11-16T14:00:00-03:00', 'participantes': ['Ana', 'Fábio'], 'pendentes': 1, 'gravando': False, 'audio': True}
R2 = {**R, 'pasta': '2026-11-23_fixture', 'titulo': 'Próximos passos do produto', 'inicio': '2026-11-23T13:00:00-03:00', 'fim': '2026-11-23T14:00:00-03:00'}
RESUMO = '<h2>Resumo</h2><p>Revisar a busca do app e manter atalhos de navegação.</p><p>Validar o contrato com o cliente.</p><h2>Decisões</h2><p>Manter acesso à lista.</p><h2>Ações</h2><li>Revisar busca; Responsável: Ana; prazo: 20/11</li><h2>Riscos</h2><p>Testar em janela estreita.</p><p><a href="https://example.com/plano">Plano de referência</a></p>'
with T.ensaio('reunioes_onda16r') as e:
    pg = e.pg
    estado = {'nome': None, 'erro_lista': False, 'erro_detalhe': False, 'erro_nome': False, 'vazio': False, 'gravando': False}
    def resposta(route, dado, status=200):
        route.fulfill(status=status, content_type='application/json', body=json.dumps(dado))
    def lista(route):
        if estado['erro_lista']: return resposta(route, {'erro': 'Falha sintética'}, 502)
        resposta(route, [] if estado['vazio'] else [{**r, 'gravando': estado['gravando'], 'pendentes': 0 if estado['nome'] else 1} for r in [R2, R]])
    def detalhe(route):
        if estado['erro_detalhe']: return resposta(route, {'erro': 'Falha sintética'}, 502)
        r = R2 if R2['pasta'] in route.request.url else R
        resposta(route, {'pasta': r['pasta'], 'meta': r, 'falas': [{'t': 0, 'hora': '13:00:00', 'quem': estado['nome'] or 'Pessoa 1', 'txt': 'Vamos revisar a busca do app.'}], 'resumo': RESUMO, 'audio': True, 'gravando': estado['gravando'], 'pendentes': [] if estado['nome'] else [{'chave': 'Pessoa 1', 'origem': 'fixture', 'trechos': 3}], 'sugestoes': ['Ana']})
    def nomear(route):
        if estado['erro_nome']: return resposta(route, {'erro': 'Falha sintética'}, 502)
        estado['nome'] = route.request.post_data_json['nome']
        resposta(route, {'nome': estado['nome']})
    pg.route('**/api/k/reunioes/lista', lista)
    pg.route('**/api/k/reunioes/detalhe?*', detalhe)
    pg.route('**/api/k/reunioes/nomear', nomear)
    pg.goto(f'{e.B}/#/fone')
    pg.locator('.reunioes').wait_for()
    pg.get_by_role('button', name=R['titulo']).wait_for()
    pg.get_by_label('Agrupar por').select_option('semana')
    e.confere('duas semanas distintas', pg.locator('.reunioes-grupo').count() == 2)
    e.foto('lista_semanas', larguras=((1280, 820), (768, 1024), (390, 844)))
    pg.get_by_label('Agrupar por').select_option('assunto')
    e.confere('mesmo assunto agrupado', pg.locator('.reunioes-grupo').count() == 1)
    pg.get_by_label('Buscar nas reuniões').fill(' FABIO ')
    e.confere('busca ignora acentos e espaços', pg.locator('.reunioes-linha').count() == 2)
    pg.get_by_label('Buscar nas reuniões').fill('')
    e.foto('lista_assuntos')
    pg.get_by_role('button', name=R['titulo']).click()
    pg.get_by_role('article', name='Página da reunião').wait_for()
    e.confere('riscos ficam fora das decisões', 'Testar em janela' not in pg.get_by_role('region', name='Decisões', exact=True).inner_text())
    e.confere('resumo organizado por assunto', pg.get_by_role('region', name='Resumo por tópicos').get_by_role('heading', name='Comercial').count() == 1)
    e.foto('pagina', larguras=((1280, 820), (768, 1024), (390, 844)))
    decisoes = pg.get_by_role('region', name='Decisões', exact=True).get_by_role('checkbox')
    acoes = pg.get_by_role('region', name='Ações', exact=True).get_by_role('checkbox')
    decisoes.check(); acoes.check()
    pg.get_by_role('button', name='Fechar reunião').click()
    e.confere('foco retorna para a reunião', pg.get_by_role('button', name=R['titulo']).evaluate('(e) => e === document.activeElement'))
    pg.get_by_role('button', name=R['titulo']).click()
    e.confere('decisões e ações mantêm marcação independente', decisoes.is_checked() and acoes.is_checked())
    pg.get_by_role('button', name='Resumo original', exact=True).click()
    e.confere('referência original alcançável', pg.get_by_role('link', name='Plano de referência').get_attribute('href') == 'https://example.com/plano')
    pg.get_by_role('button', name='Transcrição (1 fala)').click()
    pg.get_by_role('button', name='Vozes pendentes (1)').click()
    pg.get_by_label('Nome de Pessoa 1').fill('Ana')
    estado['erro_nome'] = True
    pg.get_by_role('button', name='Aprender nome').click()
    e.confere('erro de nome não remove pendência', e.espera(lambda: pg.get_by_role('alert').count() == 1) and pg.get_by_label('Nome de Pessoa 1').count() == 1)
    estado['erro_nome'] = False
    pg.get_by_role('button', name='Aprender nome').click()
    e.confere('nome salvo substitui rótulo e remove pedido', e.espera(lambda: 'Nome salvo' in pg.locator('.reunioes').inner_text()) and pg.get_by_label('Nome de Pessoa 1').count() == 0)
    e.confere('transcrição nomeada', pg.locator('.reuniao-falante strong').inner_text() == 'Ana')
    pg.locator('.reuniao-fontes').scroll_into_view_if_needed()
    e.foto('transcricao_nomeada')
    pg.get_by_role('button', name='Áudio', exact=True).click()
    e.confere('áudio usa a ponte', '/api/k/reunioes/audio?' in pg.locator('audio').get_attribute('src'))
    pg.get_by_role('button', name='Fechar reunião').click()
    pg.get_by_role('button', name=R2['titulo']).click()
    pg.get_by_role('button', name='Transcrição (1 fala)').click()
    e.confere('serviço reconhece voz em outra reunião sem repetir confirmação', pg.locator('.reuniao-falante strong').inner_text() == 'Ana' and pg.get_by_role('button', name='Vozes pendentes (1)').count() == 0)
    pg.keyboard.press('Escape')
    estado['erro_detalhe'] = True
    pg.get_by_role('button', name=R['titulo']).click()
    pg.get_by_role('button', name='Tentar novamente').wait_for()
    estado['erro_detalhe'] = False
    pg.get_by_role('button', name='Tentar novamente').click()
    pg.get_by_role('heading', name=R['titulo']).wait_for()
    pg.get_by_role('button', name='Fechar reunião').click()
    estado['erro_lista'] = True
    pg.get_by_role('button', name='Atualizar').click()
    pg.get_by_role('alert').wait_for()
    e.confere('erro de atualização mantém dados anteriores', pg.locator('.reunioes-linha').count() == 2)
    estado['erro_lista'] = False; estado['vazio'] = True
    pg.get_by_role('button', name='Tentar novamente').click()
    pg.get_by_role('heading', name='Nenhuma reunião encontrada').wait_for()
    e.foto('vazio')
T.fim()
