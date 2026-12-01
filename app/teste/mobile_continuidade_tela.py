"""Ponte empacotada e tela móveis reais; CLI e quadro de teste sintéticos.
O modelo Claude real foi verificado separadamente no laço com uma leitura medida.
"""
import os, json, re
from pathlib import Path
from playwright.sync_api import expect
import ensaio_tela as T

FALSO = '''#!/usr/bin/node
if(process.argv.includes('auth')){console.log(JSON.stringify({loggedIn:true}));process.exit(0)}
let txt='';process.stdin.on('data',b=>txt+=b);process.stdin.on('end',()=>{
 const estrutura=process.argv.includes('--json-schema');
 if(!estrutura)throw Error('O turno caiu no texto puro!');
 const entrada=JSON.parse(txt.slice(txt.indexOf('\\n')+1));const dados=Array.isArray(entrada)?entrada:entrada.historico;
 const leuNesteTurno=dados.findLastIndex(m=>m.role==='tool')>dados.findLastIndex(m=>m.role==='user');
 const resultado=leuNesteTurno ? {texto:'Quadro lido pelo executor e resultado conferido.',chamadas:[]}
 : {texto:'',chamadas:[{nome:'quadro',args:'{}'}]};
 console.log(JSON.stringify({type:'result',is_error:false,structured_output:resultado}));
});
'''
def antes(e):
    pasta=Path(e.PR)/'falsos';pasta.mkdir()
    arquivo=pasta/'claude-8';arquivo.write_text(FALSO);arquivo.chmod(0o755)

with T.ensaio('assinatura_agente', amb={'KOEMA_ASSINATURAS_BIN':'{PR}/falsos','KOEMA_ASSINATURAS_BASE':'{PR}/assinaturas'}, antes=antes) as e:
    sessao=e.conversa_nova()
    pg=e.pg
    pg.set_viewport_size({'width':390,'height':844})
    pg.get_by_title('Modelo desta conversa.',exact=False).click()
    pg.get_by_role('radio',name=re.compile('claude-8')).click()
    assert e.espera(lambda:e.api('a/escolha?conversa='+sessao)[1].get('escolha',{}).get('id')=='claude-8',10)
    for n in range(1,3):
        e.campo().fill('Confira o quadro agora' if n==1 else 'Leia o quadro novamente')
        e.campo().press('Enter')
        assert e.espera(lambda: len(e.proj(sessao)['turnos'])==n and e.proj(sessao)['status']=='idle',20)
        proj=e.proj(sessao)
        assert proj['turnos'][-1]['estado']=='completed',proj['turnos'][-1]
        expect(pg.locator('main')).to_contain_text('Quadro lido pelo executor e resultado conferido.')
    eventos=[json.loads(l) for l in (Path(e.DADOS)/'harness/sessoes'/f'{sessao}.jsonl').read_text().splitlines()]
    leituras=[x for x in eventos if x['type']=='tool.end' and x['payload'].get('ok')]
    assert len(leituras)==2,leituras
    assert not [x for x in eventos if x['type']=='ui.assinatura'],'não duplicar resposta de texto puro'
    assert len([x for x in eventos if x['type']=='ui.motor_assinatura'])==2
    pg.reload()
    expect(pg.get_by_title('Modelo desta conversa.',exact=False)).to_contain_text('claude-8',timeout=15000)
    # Outro contexto de navegador não compartilha localStorage: a escolha vem do servidor.
    contexto2=pg.context.browser.new_context(viewport={'width':412,'height':915},is_mobile=True,has_touch=True)
    pg2=contexto2.new_page()
    pg2.goto(e.B+'/#/conversa/'+sessao)
    expect(pg2.get_by_title('Modelo desta conversa.',exact=False)).to_contain_text('claude-8',timeout=15000)
    for largura,altura in [(390,844),(412,915),(1280,820),(390,420)]:
        pg2.set_viewport_size({'width':largura,'height':altura})
        campo=pg2.locator('textarea[aria-label="Mensagem"]')
        expect(campo).to_be_visible()
        caixa=campo.bounding_box()
        assert caixa['y']>=0 and caixa['y']+caixa['height']<=altura,(largura,altura,caixa)
        botao=pg2.get_by_role('button',name='Enviar',exact=True).bounding_box()
        assert botao['y']+botao['height']<=altura,(largura,altura,botao)
        assert pg2.evaluate('document.documentElement.scrollWidth')<=largura
        pg2.screenshot(path=str(Path(e.PR)/f'mobile-{largura}x{altura}.png'),full_page=True)
    pg2.get_by_title('Modelo desta conversa.',exact=False).click()
    pg2.get_by_role('radio',name=re.compile('^Automático')).click()
    assert e.espera(lambda:e.api('a/escolha?conversa='+sessao)[1].get('escolha') is None,10)
    expect(pg.get_by_title('Modelo desta conversa.',exact=False)).not_to_contain_text('claude-8',timeout=15000)
    pg.reload()
    expect(pg.get_by_title('Modelo desta conversa.',exact=False)).not_to_contain_text('claude-8',timeout=15000)
    contexto2.close()
    pg.screenshot(path=str(Path(e.PR)/'celular-execucao.png'),full_page=True)
    assert pg.evaluate('document.documentElement.scrollWidth')==390
    print(json.dumps({'turnos':2,'leituras_reais_do_quadro_sintetico':len(leituras),'mobile_sem_rolagem':True,'cli':'sintética','pacote':'protegido'},ensure_ascii=False),flush=True)
T.fim()
