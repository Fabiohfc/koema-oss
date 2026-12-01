import test from 'node:test';
import assert from 'node:assert/strict';
import {buscarOrigem} from '../servidor/documentos/busca_origem.mjs';

test('HTML fragmentado mantém a seção e descarta estilos, mesmo sem fechar o parágrafo anterior',async()=>{
 const fonte={tipo:'pagina',url:'https://catalogo.example.invalid/materiais'};
 const j=await buscarOrigem({consulta:'sílica',fonte},{
  carregar:async()=>({tipo:'text/html',texto:'<title>Materiais</title><p>Sem referência<h2 id="vidro">Vidro</h2><style>sílica por estilo</style><p>Sílica faz vidro.'})
 });
 assert.equal(j.resultados.length,1);
 assert.deepEqual(j.resultados[0],{trecho:'Sílica faz vidro.',origem:{tipo:'pagina',titulo:'Materiais',rotulo:'Vidro',url:fonte.url+'#vidro'}});
});
