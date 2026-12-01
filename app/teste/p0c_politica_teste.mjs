import test from 'node:test';
import assert from 'node:assert/strict';
import { trava } from '../servidor/assinaturas/assinaturas.mjs';
import { detectar } from '../servidor/modelos/escolher.mjs';
import { pedeArea } from '../servidor/harness/area.mjs';
test('08:55: marcadores artificiais corporativos retêm contexto; explicação pública não vira pedido de área',()=>{
 assert.ok(detectar({fala:'BP sintético para teste sem valores reais'}).length);
 const t=trava({mensagens:[{role:'user',content:'BP sintético para teste sem valores reais'}]});
 assert.equal(t.confidencial,true);
 assert.equal(pedeArea('Explique o que é CSV'),false);
 assert.equal(pedeArea('Mostre exemplo de um texto público em CSV'),false);
 assert.equal(pedeArea('Leia minha planilha local'),true);
});
