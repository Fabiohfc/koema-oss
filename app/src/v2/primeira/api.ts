// Onda 19e · contrato da primeira conversa, da Saúde e da procura de atualização (rotas /api/k/o2/primeira, /saude e /atualizacao da ponte).
import { useCallback, useEffect, useState } from 'react';
import { pega } from '../api';

export type Passo = 'boas-vindas' | 'computador' | 'memorias' | 'motor' | 'teste' | 'padroes' | 'tarefa' | 'pronto';
export interface MotorEscolhido { tipo: 'fonte' | 'conta'; nome: string; modelo: string; local: boolean }
export interface Teste { ok: boolean; frase: string; ms: number }
export interface EstadoPrimeira {
    precisa: boolean; passo: Passo; passos: Passo[]; motor: MotorEscolhido | null; teste: Teste | null; papel: string | null; concluida: boolean; nome: string | null;
    papeis: { id: string; nome: string; tarefas: string[] }[]; passeio: { titulo: string; texto: string }[]; provedores: { id: string; nome: string; pede_endereco: boolean }[];
}
export interface OpcaoModelo { id: string; nome: string; gb: number; para: string; cabe: boolean; onde: string | null; minutos: number; recomendado: boolean; precisa_gib: number }
export interface FonteMemoria { id: string; programa: string; tipo: string; caminho: string; existe: boolean | null; formato: 'conferido' | 'nao_conferido'; notas_estimadas: number; parou_no_teto?: boolean }
export interface MemoriaParaModelos { gib: number | null; medido: boolean; motivo: string | null }
export interface PropostaComputador { motor: { tipo: 'local' | 'conta'; id: string; nome: string; razao: string } | null; pastas_leitura: string[] }
export interface Computador {
    sistema: string; versao_sistema?: string | null;
    maquina: { memoria_gib: number | null; memoria_livre_gib: number | null; processador: string | null; nucleos: number | null; placa: string | null; placa_gib: number | null; placa_incerta: boolean } | null;
    instalados: { id: string; nome_tecnico: string; capacidade: string; achado: boolean }[];
    terminal: { nome: string; completo: boolean; limite: string | null } | null;
    motores: { locais: { id: string; nome: string; base: string; modelos: string[] }[]; contas: { id: string; nome: string; logado: boolean; estado: string; local: boolean }[] };
    cofre: string | null; modelos: { opcoes: OpcaoModelo[]; mbps: number; por: string }; ollama: boolean;
    // Onda 29b: mapeamento ampliado (opcionais para não quebrar uma ponte antiga sem este campo).
    pastas_trabalho?: { id: string; caminho: string; existe: boolean }[];
    suite_escritorio?: { id: string; nome: string; achado: boolean }[];
    fontes_memoria?: FonteMemoria[];
    modelos_locais_baixados?: { ollama: { caminho: string; existe: boolean; modelos: number }; lmstudio: { caminho: string | null; existe: boolean; modelos: number }; gguf_avulsos: { caminho: string; modelos: number }[] };
    memoria_para_modelos?: MemoriaParaModelos;
    proposta?: PropostaComputador;
}
export interface PreviaMemoria { fontes: string[]; aceitas: number; quarentena: number; recusadas_credencial: number; exemplos_aceitas: { programa: string; titulo: string }[]; exemplos_quarentena: { programa: string; titulo: string; motivo: string }[] }
export interface ImportacaoMemoria { importadas: number; quarentena: number; recusadas_credencial: number; lote: string | null }
export interface PacoteHabilidades { vazio: boolean; total: number; ignorados: string[]; zipBase64: string | null; itens: { tipo: string; nome: string; descricao: string; recusado: boolean; motivo: string | null }[] }
export interface Baixando { modelo: string; estado: 'baixando' | 'pronto' | 'erro'; pct: number | null; linha: string }
/** Defeito 3 (onda26a) · achado da sondagem de um endereço digitado à mão (mesma forma de `Computador.motores.locais[number]`). */
export interface MotorLocalSondado { id: string; nome: string; base: string; modelos: string[] }
export interface SondaEndereco { achado: boolean; motor?: MotorLocalSondado; motivo?: string }
export interface ItemPadrao { id: string; nome: string; valor: string; ok: boolean; frase: string; caminho?: string | null; alterna?: boolean }
export interface ItemSaude { id: string; nome: string; estado: 'ok' | 'atencao' | 'falha'; frase: string; conserto: { id: string; rotulo: string } | null; instrucao: string | null }
export interface Saude { em: string; completo: boolean; estado: 'ok' | 'atencao' | 'falha'; frase: string; itens: ItemSaude[] }
export interface Atualizacao { versao: string | null; ligada: boolean; canal: string | null }

/** O estado da primeira conversa. `precisa` só é verdadeiro em app sem configuração; erro de rede não esconde o app (fica falso). */
export function usePrimeira() {
    const [estado, setEstado] = useState<EstadoPrimeira | null>(null), [carregou, setCarregou] = useState(false);
    const recarrega = useCallback(() => pega<EstadoPrimeira>('o2/primeira/estado').then(setEstado, () => setEstado(null)).finally(() => setCarregou(true)), []);
    useEffect(() => { void recarrega(); }, [recarrega]);
    return { estado, carregou, recarrega, precisa: estado?.precisa === true };
}
