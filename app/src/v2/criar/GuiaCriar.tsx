import { useRef, useState } from 'react';
import BotConversa from '../BotConversa';
import type { Classificacao, Escopo } from '../BotConversa';
import { comToken, doisTempos, useRota } from '../api';
import { confirma } from '../kit';
import { cliente } from './cliente';
import { comModelo, novoRascunho, proximo, responder } from './guia';
import type { Rascunho } from './guia';

const api = cliente(comToken);

function criarClassificador() {
    let r: Rascunho | null = null;
    return async (texto: string): Promise<Classificacao> => {
        const resposta = /^(formato|para)=(\w+)$/.exec(texto);
        if (resposta && r) r = responder(r, resposta[1], resposta[2]);
        else {
            r = novoRascunho(texto);
            try { const m = await api.enviar<{ fonte: string; formato?: string; para?: string | null; assunto?: string }>('d/criar/intencao', { texto }); if (m.fonte === 'modelo') r = comModelo(r, m); } catch { /* fica a leitura das regras */ }
        }
        return proximo(r) as Classificacao;
    };
}

export default function GuiaCriar() {
    const [classificar] = useState(criarClassificador);
    const [modelo, setModelo] = useState('koema-atual');
    const modelos = useRota<{ modelos: { id: string; nome: string }[] }>('d/opendesign/agente/modelos', 30000);
    const envio = useRef<{ pedido: string; modelo: string; chave: string; execucao: string; projeto?: string } | null>(null);
    const abrir = async (e: Escopo) => {
        const pedido = `${e.extra?.bruto || e.alvo}\nFormato: ${e.extra?.formato || e.intencao}. Público: ${e.extra?.para || 'uso pessoal'}.\nUse os arquivos e fontes fornecidos; se faltarem dados reais, peça-os. Não invente números ou resultados.`;
        if (!envio.current || envio.current.pedido !== pedido || envio.current.modelo !== modelo) envio.current = { pedido, modelo, chave: crypto.randomUUID(), execucao: crypto.randomUUID() };
        const atual = envio.current;
        await api.enviar('d/projetos/ligar', {});
        if (!atual.projeto) {
            const projeto = await api.enviar<{ id: string; estado: string; erro?: string }>('d/projetos/criar', {
                chave: atual.chave, nome: (e.alvo || 'Criação da Koema').slice(0, 100),
                perfil: e.intencao === 'deck' ? 'ppt' : e.intencao === 'animacao' ? 'motion-design' : e.intencao === 'artefato' ? 'prototype' : 'marketing',
                confidencial: false,
            });
            if (projeto.estado !== 'pronto') throw new Error(projeto.erro || 'O OpenDesign ainda não confirmou o projeto.');
            atual.projeto = projeto.id;
        }
        const resultado = await doisTempos('d/projetos/executar', { id: atual.projeto, chave: atual.execucao, pedido, agente: 'koema', modelo },
            resumo => confirma({ titulo: 'Criar com a Koema no OpenDesign?', linhas: resumo.split('\n'), rotulo: 'Iniciar criação' }));
        if (!resultado) throw new Error('Execução cancelada. O projeto vazio foi preservado.');
        window.location.hash = window.koemaOpenDesign ? `#/opendesign?projeto=${atual.projeto}` : `#/criar/projeto/${atual.projeto}`;
    };
    return <><label className="flex items-center gap-2 text-k-sm mb-3">Modelo executor da Koema
        <select className="k-input" value={modelo} onChange={evento => setModelo(evento.target.value)}>
            {(modelos.dado?.modelos || [{ id: 'koema-atual', nome: 'Koema · modelo padrão do harness' }]).map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
        </select>
    </label><BotConversa botId="criar" nome="Criar" tituloOculto maxPerguntas={3} placeholder="Ex.: deck de resultados para a diretoria"
        saudacao="Oi! Me conte o que você quer criar e para quem. Vou trabalhar no projeto pelo OpenDesign, usando o harness, a memória e as ferramentas da Koema."
        classificar={classificar} onConfirmar={abrir}
        renderizarResumo={(e) => <p className="text-k-sm text-koema-muted">Crio <strong className="text-koema-text">{e.extra?.formato}</strong> com a Koema no OpenDesign. Você confirma o início; edições e ações que exigirem aprovação aparecem na conversa da Koema.</p>} /></>;
}
