import io
import socket
import zipfile

def porta_livre():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


# Isola a ponte/Chrome do arnês porque as portas padrão estão ocupadas por outros processos.
T.PONTE, T.MOTOR, T.CDP = porta_livre(), porta_livre(), porta_livre()
T.B = f'http://127.0.0.1:{T.PONTE}'


def b03a(reg):
    reg['sem_sessao'] = True
    nome = 'Sistema Fictício B03'
    uid = 'sistema-fict-cio-b03'
    md = ('# Sistema Fictício B03\n\n'
          'Resumo sintético que deve aparecer inteiro no guia.\n\n'
          'Parágrafo adicional que não deve entrar no resumo.\n'
          '> Category: Categoria de Ensaio\n'
          '> Surface: video\n\n'
          '## Paleta\n'
          '- Background: `#fafafa`\n'
          '- Border: `#dedede`\n'
          '- Foreground: `#202020`\n'
          '- Accent: `#d84a32`\n')
    ck(reg, 'pré-condição: sistema sintético ausente antes da criação',
       'user:' + uid not in catalogo_ds(e_ref) and not os.path.exists(dir_usuario(e_ref, uid)))
    entrada_fresca(e_ref)
    sec = secao_ds(e_ref)
    viu = cria_ds_tela(e_ref, nome, 'Categoria de Ensaio', md)
    SHOT(e_ref, f'{CARPETA_ATUAL}/tela_sistema_criado.png')
    li = item_ds(e_ref, 'user:' + uid)
    ck(reg, 'tela: sistema sintético criado e visível no catálogo',
       viu and li.count() == 1 and ler(f'{dir_usuario(e_ref, uid)}/DESIGN.md') == md,
       alerta(sec))
    zbytes = baixa_pela_tela(e_ref, li.get_by_role('button', name=re.compile(r'^Baixar ')))
    try:
        zf = zipfile.ZipFile(io.BytesIO(zbytes))
        nomes = zf.namelist()
    except Exception as ex:
        zf, nomes = None, [f'ZIP inválido ({len(zbytes)} bytes): {ex}']
    ck(reg, "tela: botão 'Baixar' entrega ZIP legível com DESIGN.md e SKILLS.md",
       bool(zf) and {'DESIGN.md', 'SKILLS.md'} <= set(nomes), nomes)
    skills = zf.read('SKILLS.md').decode() if zf and 'SKILLS.md' in nomes else ''
    ck(reg, 'OD052 resumo usa só o primeiro parágrafo após H1 e remove metadados',
       'Resumo sintético que deve aparecer inteiro no guia.' in skills
       and 'Parágrafo adicional que não deve entrar no resumo.' not in skills
       and 'Category: Categoria de Ensaio' not in skills
       and 'Surface: video' not in skills, skills[:240])
    ck(reg, 'OD052 paleta do guia mantém os quatro papéis e valores do DESIGN.md',
       all(hex in skills for hex in ('#fafafa', '#dedede', '#202020', '#d84a32')), skills[:400])
    ck(reg, 'OD052 guia gerado usa categoria e superfície do DESIGN.md',
       'portable **Categoria de Ensaio**' in skills and 'video, motion, and animated creative' in skills,
       skills[:400])
    ck(reg, 'OD052 ZIP preserva DESIGN.md do disco e omite metadados internos',
       bool(zf) and zf.read('DESIGN.md').decode() == ler(f'{dir_usuario(e_ref, uid)}/DESIGN.md')
       and not {'.od-generated.json', 'metadata.json'} & set(nomes), nomes)
    SHOT(e_ref, f'{CARPETA_ATUAL}/tela_download_zip.png')
    if zf:
        zf.close()


CORRIDAS_LOTE = [('b03a', b03a)]
