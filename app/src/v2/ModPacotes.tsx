import { useState } from 'react';
import { manda, doisTempos, erroLegivel } from './api';
import { avisa, confirma } from './kit';
import { CartaoVerificacao } from './ConexoesFluxo';
import type { CartaoConexao } from './ConexoesFluxo';
import EscolherPacote from './EscolherPacote';

interface Previa { id: string; sha: string; arquivos: { nome: string; bytes: number }[]; verificacao: { veredito: string; cartao: CartaoConexao } }
const campo = 'w-full min-w-0 px-3 py-2 rounded-k-sm bg-koema-line/[0.07] text-koema-text';
const confirmar = (resumo: string) => confirma({ titulo: 'Conferir a instalação', linhas: resumo.split('\n'), rotulo: 'Confirmar instalação', perigo: true });

export default function ModPacotes({ mudou }: { mudou: () => void }) {
    const [tipo, setTipo] = useState('pasta'), [origem, setOrigem] = useState(''), [git, setGit] = useState('');
    const [previa, setPrevia] = useState<Previa | null>(null), [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('');
    const age = async (fn: () => Promise<void>) => { setOcupado(true); setErro(''); try { await fn(); } catch (e) { setErro(erroLegivel(e)); } finally { setOcupado(false); } };
    const descartar = async () => { if (previa) await manda('mods/pacotes/descartar', { id: previa.id }); setPrevia(null); };
    return <section aria-label="Importar um pacote local" data-mod-pacotes className="space-y-3">
        <h3 className="k-label">Importar do computador</h3>
        <p className="text-koema-muted">Traga lembretes, comandos e painéis. O app separa e confere os arquivos antes de pedir sua confirmação.</p>
        {!previa && <><EscolherPacote<Previa> formato="mod" recebeu={setPrevia} ocupado={ocupado} /><details className="k-detalhe" data-colar-caminho><summary>Colar caminho</summary><form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void age(async () => setPrevia(await manda<Previa>('mods/pacotes/previa', { [tipo]: origem }))); }}>
            <label className="block">Origem<select aria-label="Tipo de pacote" value={tipo} onChange={(e) => setTipo(e.target.value)} className={campo}><option value="pasta">Pasta local</option><option value="zip">Arquivo .zip local</option></select></label>
            <label className="block">Caminho do pacote<input aria-label="Caminho do pacote" value={origem} onChange={(e) => setOrigem(e.target.value)} className={campo} spellCheck={false} maxLength={500} /></label>
            <button className="k-btn" disabled={ocupado || !origem.trim()}>Conferir pacote</button>
            <button type="button" className="k-btn k-btn-ghost" disabled={ocupado} onClick={() => void age(async () => {
                const r = await doisTempos<{ feito: string }>('mods/pacotes/limpar', {}, (resumo) => confirma({ titulo: 'Descartar conferências anteriores?', linhas: resumo.split('\n'), rotulo: 'Descartar conferências' }));
                if (r) avisa(r.feito);
            })}>Descartar conferências anteriores…</button>
        </form></details></>}
        {previa && <div className="space-y-2" data-pacote-revisao>
            <CartaoVerificacao cartao={previa.verificacao.cartao} />
            <details className="k-detalhe"><summary>Detalhe técnico</summary><p>Arquivos conferidos ({previa.arquivos.length})</p><ul>{previa.arquivos.map((a) => <li key={a.nome} className="break-words">{a.nome} · {a.bytes} bytes</li>)}</ul></details>
            <div className="flex flex-wrap gap-2">
                {previa.verificacao.veredito !== 'nao_ligo' && <button className="k-btn k-btn-primary" disabled={ocupado} onClick={() => void age(async () => {
                    const r = await doisTempos<{ feito: string }>('mods/pacotes/instalar', { id: previa.id, sha: previa.sha }, confirmar);
                    if (r) { avisa(r.feito); setPrevia(null); setOrigem(''); mudou(); }
                })}>Instalar pacote…</button>}
                <button className="k-btn" disabled={ocupado} onClick={() => void age(descartar)}>Descartar conferência</button>
            </div>
        </div>}
        {erro && <p role="alert" className="text-koema-danger break-words">{erro}</p>}
        <details className="k-detalhe"><summary>Pedir um mod de um repositório Git</summary>
            <p>Para baixar e instalar agora, use “Trazer de um repositório”. Aqui você pode guardar apenas o pedido.</p>
            <label>Endereço Git do mod<input className={campo} value={git} onChange={(e) => setGit(e.target.value)} maxLength={500} /></label>
            <button className="k-btn" disabled={ocupado || !git.trim()} onClick={() => void age(async () => {
                const r = await doisTempos<{ feito: string }>('mods/pacotes/pedirGit', { url: git }, (resumo) => confirma({ titulo: 'Registrar pedido?', linhas: resumo.split('\n'), rotulo: 'Registrar pedido' }));
                if (r) { setGit(''); avisa(r.feito); }
            })}>Registrar pedido…</button>
        </details>
        <details className="k-detalhe"><summary>Detalhe técnico</summary><p>Pacote declarativo com mod.json na raiz. Sem código próprio. Usa a mesma quarentena e limites da importação por pasta.</p></details>
    </section>;
}
