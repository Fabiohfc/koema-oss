"""Captura a PRÉVIA JÁ CONSTRUÍDA de uma proposta com o harness isolado.
Não roda código de build fora da caixa. Usa <copia>/../previa, produzido por verificarCopia.
Exemplo:
 R10_DIR=~/work/koema_claude8/prints_onda16_B/proposta_X KOEMA_PRINTS=~/work/koema_claude8/prints_onda16_B/proposta_X python3 teste/onda16_b_previa_proposta.py --copia /.../copia --rota memoria
Acrescente --registrar --ponte http://127.0.0.1:3061 --id m-... para anexar os quatro PNG ao pacote.
A revisão continua sendo ação explícita do dono na tela. A captura não aprova nem publica.
"""
import argparse, base64, json, os, re, shutil, urllib.request
import ensaio_tela as T
p = argparse.ArgumentParser(); p.add_argument('--copia', required=True); p.add_argument('--rota', default='memoria'); p.add_argument('--registrar', action='store_true'); p.add_argument('--ponte'); p.add_argument('--id'); a = p.parse_args()
if not os.environ.get('R10_DIR') or not os.environ.get('KOEMA_PRINTS'): p.error('defina R10_DIR e KOEMA_PRINTS em uma pasta nova')
if a.registrar and (not a.ponte or not a.id): p.error('--registrar exige --ponte e --id explícitos')
previa = os.path.join(os.path.dirname(os.path.realpath(a.copia)), 'previa')
if not os.path.isfile(os.path.join(previa, 'index.html')): p.error('não há build isolado em ../previa; construa e teste a proposta primeiro')
os.makedirs(os.environ['R10_DIR'], exist_ok=True)
shutil.copytree(previa, os.path.join(os.environ['R10_DIR'], 'dist-web'), dirs_exist_ok=True); os.environ['R10_SEM_BUILD'] = '1'
with T.ensaio('previa_proposta_b') as e:
    e.pg.goto(f'{e.B}/#/{a.rota}'); e.pg.locator('main').wait_for(); e.pg.wait_for_timeout(1200)
    e.foto('proposta')
T.fim() if T.falhas else None
if a.registrar:
    if not re.fullmatch(r'http://127\.0\.0\.1:\d{2,5}', a.ponte): p.error('a ponte deve ser um endereço local explícito')
    html = urllib.request.urlopen(a.ponte + '/index.html', timeout=10).read().decode()
    m = re.search(r'<meta name="koema-token" content="([0-9a-f]{64})"', html)
    if not m: p.error('a ponte não forneceu o token da página')
    def api(rota, corpo=None):
        req = urllib.request.Request(a.ponte + '/api/k/' + rota, data=json.dumps(corpo).encode() if corpo else None, headers={'Content-Type': 'application/json', 'Origin': a.ponte, 'x-koema-token': m[1]})
        return json.loads(urllib.request.urlopen(req, timeout=20).read())
    pacote = api('melhorias/proposta?id=' + a.id)['pacote']; pacote_sha = pacote['sha']
    for largura in (390, 1280):
        for tema in ('claro', 'escuro'):
            arq = os.path.join(os.environ['KOEMA_PRINTS'], f'previa_proposta_b_proposta_{largura}_{tema}.png')
            with open(arq, 'rb') as f: png = base64.b64encode(f.read()).decode()
            api('melhorias/proposta/registrar-print', {'id': a.id, 'pacote_sha': pacote_sha, 'largura': largura, 'tema': tema, 'png': png})
    print('Quatro prints anexados. Abra a proposta, confira os prints e registre sua revisão visual. Nada publicado.')
T.fim()
