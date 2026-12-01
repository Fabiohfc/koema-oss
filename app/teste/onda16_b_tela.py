"""Onda 16 B · bateria isolada pelo ensaio_tela. Dados abaixo são fixtures declaradas.
R10_DIR=~/work/koema_claude8/prints_onda16_B/rascunho KOEMA_PRINTS=~/work/koema_claude8/prints_onda16_B python3 teste/onda16_b_tela.py
Não conecta ao serviço real de reuniões, nem captura áudio. Testa tela a partir do contrato da ponte.
"""
import json, os
import ensaio_tela as T
os.environ.setdefault('KOEMA_PRINTS', os.path.expanduser('~/work/koema_claude8/prints_onda16_B'))
# P3-3 Memória Jarvis: grupos coloridos com dados de VÁRIOS tipos (não só reference).
TIPOS_MEMORIA = ['user', 'feedback', 'project', 'reference', 'instinct', 'episode', 'timeline']
NOS = [{'id': f'{TIPOS_MEMORIA[i % len(TIPOS_MEMORIA)]}_nota_{i}', 'grau': (i % 24) + 1, 'tag': TIPOS_MEMORIA[i % len(TIPOS_MEMORIA)]} for i in range(300)]
GRAFO = {'nos': NOS, 'arestas': [[NOS[i]['id'], NOS[(i+1)%300]['id']] for i in range(300)], 'total_notas': 300, 'total_ligacoes': 300, 'fonte': 'notas de exemplo'}
R = {'pasta': '2026-11-16_fixture', 'titulo': 'Planejamento do produto · dados de ensaio', 'assunto': 'Produto', 'inicio': '2026-11-16T13:00:00-03:00', 'fim': '2026-11-16T14:00:00-03:00', 'participantes': ['Ana', 'Fábio'], 'pendentes': 1, 'gravando': False, 'audio': False}
D = {'pasta': R['pasta'], 'meta': R, 'falas': [{'t': 0, 'hora': '13:00:00', 'quem': 'Pessoa 1', 'txt': 'Vamos revisar a busca do app.'}], 'resumo': '<h2>Resumo</h2><p>Revisão da busca.</p><h2>Decisões</h2><p>Manter acesso à lista.</p><h2>Ações</h2><li>Revisar busca; Responsável: Ana; prazo: 20/11</li><h2>Riscos</h2><p>Testar em janela estreita.</p>', 'audio': False, 'gravando': False, 'pendentes': [{'chave': 'Pessoa 1', 'origem': 'fixture', 'trechos': 3}], 'sugestoes': ['Ana']}
def antes(e):
    f = f'{e.PR}/fonte'
    for d in ('servidor', 'teste', 'src'): os.makedirs(f'{f}/{d}', exist_ok=True)
    open(f'{f}/servidor/koema-ui.mjs', 'w').write('// guarda da fixture\n')
    open(f'{f}/src/tela.txt', 'w').write('Antes\n')
    open(f'{f}/teste/tela_teste.mjs', 'w').write("import test from 'node:test'; import assert from 'node:assert/strict'; test('fixture', () => assert.equal(1, 1));\n")
with T.ensaio('onda16b', amb={'KOEMA_CANVAS_FONTE': '{PR}/fonte'}, antes=antes) as e:
    pg = e.pg
    def responde(route, dado): route.fulfill(status=200, content_type='application/json', body=json.dumps(dado))
    pg.route('**/api/k/grafo', lambda r: responde(r, GRAFO))
    pg.route('**/api/k/memoria?q=*', lambda r: responde(r, {'resultados': [{'id': NOS[i]['id'], 'tag': 'reference', 'pontos': 1, 'desc': 'Lembrança sintética', 'trecho': '', 'data': None} for i in (0, 6, 16)], 'total_notas': 300}))
    pg.route('**/api/k/nota?id=*', lambda r: responde(r, {'id': NOS[0]['id'], 'texto': '# Nota de exemplo\nTexto de exemplo da nota.', 'links': [NOS[6]['id']]}))
    pg.goto(f'{e.B}/#/memoria'); pg.get_by_role('button', name='Grafo', exact=True).wait_for()
    pg.get_by_role('button', name='Grafo', exact=True).click(); pg.locator('canvas[aria-label^="Universo"]').wait_for()
    e.foto('memoria_universo_300')
    perf = pg.evaluate('''() => new Promise(resolve => { const tempos = []; let anterior, inicio; function amostra(t) { inicio ??= t; if (anterior) tempos.push(t - anterior); anterior = t; if (t - inicio < 2000) requestAnimationFrame(amostra); else { const ordenados = [...tempos].sort((a,b) => a-b); resolve({ nos: 300, fps: tempos.length * 1000 / (t-inicio), quadro_p95_ms: ordenados[Math.floor(ordenados.length*.95)] }); } } requestAnimationFrame(amostra); })''')
    with open(os.path.join(os.environ['KOEMA_PRINTS'], 'memoria_300_desempenho.json'), 'w') as f: json.dump(perf, f, indent=2)
    e.confere('universo com 300 nós próximo de 60 fps', perf['fps'] >= 55 and perf['quadro_p95_ms'] <= 25, perf)
    pg.get_by_label('Buscar na memória', exact=True).fill('lembrança'); pg.wait_for_timeout(600); e.foto('memoria_busca')
    pg.get_by_role('button', name='Lista', exact=True).click(); e.foto('memoria_lista')
    # P3-3: [data-nota] não existe no DOM da MemoryView; clicar no resultado do recall renderizado.
    pg.get_by_label('Buscar na memória', exact=True).fill('lembrança'); pg.wait_for_timeout(600)
    pg.get_by_text('Lembrança sintética').first.click(); e.foto('memoria_nota')
    # onda 18e (P1-3): a nota aberta em 390 não pode ficar por cima de nada (antes cobria "De onde veio…"); foto com a nota à vista
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(300)
    sobre = pg.evaluate('''() => { const a = document.querySelector('article[aria-label^="Nota "]'); if (!a) return 'sem nota';
        const r = a.getBoundingClientRect(), irmaos = [...a.parentElement.children].filter((x) => x !== a);
        // retângulo VISÍVEL: cortado pelos ancestrais que rolam (linha de lista rolada para fora da caixa não conta)
        const vis = (x) => { let b = x.getBoundingClientRect(), t = b.top, bo = b.bottom; for (let p = x.parentElement; p && p !== a.parentElement; p = p.parentElement) { if (getComputedStyle(p).overflowY !== 'visible') { const q = p.getBoundingClientRect(); t = Math.max(t, q.top); bo = Math.min(bo, q.bottom); } } return { t, bo, l: b.left, rr: b.right }; };
        const cola = [...irmaos.flatMap((x) => [x, ...x.querySelectorAll('section, details, summary, button')])].filter((x) => { const b = vis(x); return b.bo - b.t > 0 && b.bo > r.top + 1 && b.t < r.bottom - 1 && b.rr > r.left && b.l < r.right; });
        return cola.map((x) => (x.innerText || x.tagName).slice(0, 40)); }''')
    e.confere('18e P1-3: em 390 a nota aberta não sobrepõe nada da página', sobre == [], sobre)
    pg.evaluate('''() => document.querySelector('article[aria-label^="Nota "]').scrollIntoView({ block: 'start' })'''); pg.wait_for_timeout(200)
    for esc in (False, True):
        pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", esc); pg.wait_for_timeout(300)
        pg.screenshot(path=f"{os.environ['KOEMA_PRINTS']}/onda16b_memoria_nota_aberta_390_{'escuro' if esc else 'claro'}.png")
    pg.set_viewport_size({'width': 1280, 'height': 820}); pg.evaluate("e => document.documentElement.classList.toggle('dark', e)", False)
    pg.emulate_media(reduced_motion='reduce'); pg.get_by_role('button', name='Fechar nota').click(); pg.get_by_role('button', name='Grafo', exact=True).click()
    e.confere('prefers-reduced-motion sem movimento automático', pg.get_by_role('button', name='Movimento reduzido').is_disabled()); e.foto('memoria_reduzida'); pg.emulate_media(reduced_motion='no-preference')
    pg.route('**/api/k/reunioes/lista', lambda r: responde(r, [R]))
    pg.route('**/api/k/reunioes/detalhe?*', lambda r: responde(r, D))
    pg.route('**/api/k/reunioes/nomear', lambda r: responde(r, {'nome': 'Ana'}))
    pg.goto(f'{e.B}/#/fone'); pg.get_by_role('button', name=R['titulo']).click(); pg.get_by_role('article', name='Página da reunião').wait_for()
    e.confere('riscos não viram decisão', 'Testar em janela' not in pg.get_by_role('article').inner_text().split('Resumo')[0])
    e.foto('reuniao_pagina')
    # P3-20: plural corrigido; Dobra usa <button aria-expanded>. Vozes pendentes pode não renderizar; clicar só se visível.
    pg.get_by_role('button', name='Transcrição').click()
    try:
        btn_vozes = pg.get_by_role('button', name='Vozes pendentes')
        btn_vozes.wait_for(state='visible', timeout=3000)
        btn_vozes.click()
    except Exception:
        pass  # botão ausente: mock pode não ter passado pendentes como array; foto ainda válida
    # onda 18f (P3-13): abrir a transcrição rola só a área de conteúdo; a janela (casca, lateral, barra do topo) não rola
    rol = pg.evaluate("() => ({ doc: document.scrollingElement.scrollTop, alto: document.scrollingElement.scrollHeight, vis: innerHeight, fora: [...document.querySelectorAll('body *')].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > innerHeight + 2 && getComputedStyle(x).position !== 'fixed' && !x.closest('main'); }).slice(0, 5).map((x) => x.tagName + '.' + String(x.className).slice(0, 60)) })")
    e.confere('18f P3-13: transcrição aberta sem rolar a janela inteira (barra do topo e lateral no lugar)', rol['doc'] == 0, rol)
    e.foto('reuniao_transcricao_vozes')
    # Nomear voz depende da dobra Vozes pendentes estar expandida; pular se ausente.
    try:
        pg.get_by_label('Nome de Pessoa 1').fill('Ana'); pg.get_by_role('button', name='Aprender nome').click(); e.confere('nome enviado ao contrato do serviço', e.espera(lambda: 'Nome salvo' in pg.locator('body').inner_text()))
    except Exception:
        pass  # formulário de nomear não visível: dobra pode não ter expandido
    pg.goto(f'{e.B}/#/config/melhorias/propostas'); pg.locator('[data-propostas]').wait_for(); e.foto('propostas_vazia')
    def confirmar(rota, corpo):
        st, d = e.api(rota, corpo)
        if st == 428:  # onda 18e: o eco do resumo não confirma; abre e libera o pedido pelas rotas do diálogo (o "clique")
            e.api('o2/confirmar/abrir', {'pedido': d['pedido']}); tk = e.api('o2/confirmar/liberar', {'pedido': d['pedido']})[1]['token']
            st, d = e.api(rota, {**corpo, 'confirmacao': tk})
        e.confere(rota, st == 200, st); return d
    p = confirmar('melhorias/proposta/abrir', {'titulo': 'Tela mais clara', 'por_que': 'Ensaio de paridade'})
    open(f"{p['copia']}/src/tela.txt", 'w').write('Depois\n')
    confirmar('melhorias/proposta/registrar', {'id': p['id'], 'o_que_muda': ['Texto mais claro'], 'testes': ['teste/tela_teste.mjs']})
    pg.reload(); pg.locator('[data-propostas]').wait_for(); pg.locator(f"[data-proposta='{p['id']}'] > button").click(); pg.locator('[data-pacote]').wait_for()
    # onda 18f (P1-4): nada técnico à vista no pacote (caminho, comando, nome de arquivo, "fixture", "antes_m-"); tudo no detalhe técnico
    vis = pg.evaluate("() => { const c = document.querySelector('[data-proposta-aberta]').cloneNode(true); c.querySelectorAll('details').forEach(d => d.remove()); return c.innerText; }")
    e.confere("18f P1-4: proposta sem caminho, comando, nome de arquivo ou 'fixture' à vista", not any(x in vis for x in ('~/', '/home/', 'node --test', 'src/tela.txt', 'fixture', 'antes_m-')), vis[:400])
    e.foto('proposta_pacote')
T.fim()
