// Onda 19a · Design system: cores (tokens), fonte, tamanhos, raio e logo da marca, com prévia viva em componentes de amostra.
// Salvo em <design>/_sistemas/<id>/ no formato que o Design já lê: aparece na hora como tema de Lâmina e Deck.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, Trash2 } from 'lucide-react';
import { comToken } from '../api';
import { cliente } from './cliente';
import { contraste, CORES_EDITAVEIS, CORES_PADRAO, TAMANHOS_PADRAO } from './formatos';
import { limparPreenchimento, mensagemErro, pegarPreenchimento } from './modelo';

const api = cliente(comToken);
const FONTES = ['Inter', 'Noto Sans', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Source Serif 4', 'Georgia', 'Liberation Sans'];
const ROTULO_TAMANHO: Record<string, string> = { display: 'Destaque', titulo: 'Título', subtitulo: 'Subtítulo', corpo: 'Corpo', numero: 'Número grande' };
type Def = { nome: string; cores: Record<string, string>; fonte: string; raio: number; tamanhos: Record<string, number>; logo: string | null };

export default function SistemaDesign({ id }: { id: string | null }) {
    const pre = useRef(pegarPreenchimento('sistema'));
    const [d, setD] = useState<Def>({ nome: pre.current?.assunto || '', cores: { ...CORES_PADRAO }, fonte: 'Inter', raio: 8, tamanhos: { ...TAMANHOS_PADRAO }, logo: null });
    const [logoNovo, setLogoNovo] = useState<string | null | undefined>(undefined); // undefined = não mexeu; null = tirar
    const [erro, setErro] = useState(''), [aviso, setAviso] = useState(''), [ocupado, setOcupado] = useState(false), [carregando, setCarregando] = useState(!!id);
    useEffect(() => {
        limparPreenchimento('sistema');
        if (!id) return;
        api.ler<Def>(`d/criar/sistema?id=${encodeURIComponent(id)}`).then((s) => setD({ ...s, cores: { ...CORES_PADRAO, ...s.cores }, tamanhos: { ...TAMANHOS_PADRAO, ...s.tamanhos } }))
            .catch((e) => setErro(mensagemErro(e))).finally(() => setCarregando(false));
    }, [id]);
    const muda = (p: Partial<Def>) => { setD((a) => ({ ...a, ...p })); setAviso(''); };
    const logo = logoNovo === undefined ? d.logo : logoNovo;
    const escolherLogo = (f: File | undefined) => {
        if (!f) return; if (f.size > 200e3) { setErro('Logo com até 200 kB (PNG, JPG ou WebP).'); return; }
        const r = new FileReader(); r.onload = () => { setLogoNovo(String(r.result)); setErro(''); setAviso(''); }; r.readAsDataURL(f);
    };
    const salvar = async () => {
        setOcupado(true); setErro('');
        try {
            const corpo = { ...(id ? { id } : {}), nome: d.nome, cores: d.cores, fonte: d.fonte, raio: d.raio, tamanhos: d.tamanhos,
                ...(logoNovo === null ? { logo: null } : logoNovo ? { logo: { base64: logoNovo.split(',')[1] } } : {}) };
            const r = await api.enviar<{ id: string }>('d/criar/sistema', corpo);
            setAviso('Salvo. Já aparece como tema em Lâmina e Deck.'); setLogoNovo(undefined);
            if (!id) window.location.hash = `#/criar/sistema/${encodeURIComponent(r.id)}`; else setD((a) => ({ ...a, logo }));
        } catch (e) { setErro(mensagemErro(e)); } finally { setOcupado(false); }
    };
    const c = d.cores, ct = contraste(c.texto, c.fundo), ca = contraste(c.sobre_acento, c.acento);
    const px = (t: string, k = 0.5) => `${Math.round(d.tamanhos[t] * k)}px`; // a escala é a do quadro de 1920; a prévia mostra pela metade
    return <section className="criar criar-modulo" aria-label="Design system">
        <header className="cm-topo"><a className="k-icone" href="#/criar" aria-label="Voltar ao Criar"><ArrowLeft size={18} /></a><div className="min-w-0"><span className="criar-sobretitulo">Design system</span><h2 className="cm-titulo">{d.nome || 'Nova marca'}</h2></div>
            <button className="k-btn k-btn-primary k-btn-sm ml-auto" disabled={ocupado || carregando || !d.nome.trim()} onClick={() => void salvar()}>{ocupado ? 'Salvando…' : 'Salvar sistema'}</button></header>
        {erro && <p role="alert" className="criar-erro cm-faixa">{erro}</p>}
        {aviso && <p role="status" className="cm-aviso cm-faixa">{aviso}</p>}
        <div className="cm-sistema">
            <form className="cm-coluna cm-form" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
                <label className="cm-campo">Nome da marca<input value={d.nome} maxLength={120} required onChange={(e) => muda({ nome: e.target.value })} placeholder="Ex.: Aurora" /></label>
                <fieldset className="cm-grupo"><legend>Cores</legend><div className="cm-cores">
                    {CORES_EDITAVEIS.map((t) => <label key={t.id} className="cm-cor"><input type="color" value={c[t.id]} onChange={(e) => muda({ cores: { ...c, [t.id]: e.target.value, ...(t.id === 'acento' ? { serie1: e.target.value } : {}) } })} /><span>{t.rotulo}<code>{c[t.id]}</code></span></label>)}
                </div></fieldset>
                <label className="cm-campo">Fonte<input list="cm-fontes" value={d.fonte} maxLength={80} onChange={(e) => muda({ fonte: e.target.value })} /><datalist id="cm-fontes">{FONTES.map((f) => <option key={f} value={f} />)}</datalist></label>
                <p className="criar-suave">A fonte vale pelo nome: precisa estar instalada na máquina; se não estiver, entra a reserva (Inter/Arial).</p>
                <fieldset className="cm-grupo"><legend>Tamanhos (no quadro de 1920 px)</legend>
                    {Object.keys(TAMANHOS_PADRAO).map((t) => <label key={t} className="cm-faixa-num"><span>{ROTULO_TAMANHO[t]}</span><input type="range" min={10} max={200} value={d.tamanhos[t]} onChange={(e) => muda({ tamanhos: { ...d.tamanhos, [t]: Number(e.target.value) } })} /><output>{d.tamanhos[t]}</output></label>)}
                    <label className="cm-faixa-num"><span>Raio dos cantos</span><input type="range" min={0} max={40} value={d.raio} onChange={(e) => muda({ raio: Number(e.target.value) })} /><output>{d.raio}</output></label>
                </fieldset>
                <fieldset className="cm-grupo"><legend>Logo</legend>
                    <div className="cm-linha">{logo ? <img src={logo} alt="Logo da marca" className="cm-logo" /> : <span className="criar-suave">Sem logo</span>}
                        <label className="k-btn k-btn-sm cursor-pointer"><ImagePlus size={14} />Enviar logo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => escolherLogo(e.target.files?.[0])} /></label>
                        {logo && <button type="button" className="k-btn k-btn-sm" onClick={() => setLogoNovo(null)}><Trash2 size={14} />Tirar</button>}</div>
                </fieldset>
            </form>
            <div className="cm-previa" aria-label="Prévia do sistema" style={{ background: c.fundo, color: c.texto, fontFamily: `${d.fonte}, Inter, Arial, sans-serif` }}>
                <div className="cm-previa-topo">{logo ? <img src={logo} alt="" className="cm-logo" /> : <strong style={{ color: c.acento }}>{d.nome || 'Marca'}</strong>}<span style={{ color: c.texto_suave }}>Prévia</span></div>
                <p style={{ fontSize: px('display'), fontWeight: 700, lineHeight: 1.08, margin: 0 }}>Título de destaque</p>
                <p style={{ fontSize: px('subtitulo'), color: c.texto_suave, margin: 0 }}>Subtítulo com o texto suave da marca</p>
                <p style={{ fontSize: px('corpo', 0.7), margin: 0 }}>Corpo de texto: é aqui que a mensagem é lida. O contraste entre texto e fundo é {ct.toFixed(1)}:1{ct < 4.5 ? ' (abaixo de 4,5: difícil de ler)' : ''}.</p>
                <div className="cm-amostras">
                    <div className="cm-cartao" style={{ background: c.superficie, borderColor: c.linha, borderRadius: d.raio }}>
                        <span style={{ color: c.texto_suave, fontSize: 12 }}>Receita</span><strong style={{ fontSize: px('numero', 0.3), color: c.acento_forte }}>+12%</strong><span style={{ color: c.positivo, fontSize: 13 }}>▲ acima do plano</span></div>
                    <div className="cm-cartao" style={{ background: c.superficie, borderColor: c.linha, borderRadius: d.raio }}>
                        <span style={{ color: c.texto_suave, fontSize: 12 }}>Custos</span><div className="cm-barras">{[60, 85, 45, 70].map((h, i) => <i key={i} style={{ height: `${h}%`, background: i === 1 ? c.acento : c.linha, borderRadius: Math.min(d.raio, 6) }} />)}</div><span style={{ color: c.negativo, fontSize: 13 }}>▼ 3% no mês</span></div>
                </div>
                <div className="cm-linha"><span className="cm-botao" style={{ background: c.acento, color: c.sobre_acento, borderRadius: d.raio }}>Botão principal</span><span className="cm-botao" style={{ border: `1px solid ${c.linha}`, borderRadius: d.raio }}>Secundário</span>{ca < 4.5 && <span style={{ color: c.negativo, fontSize: 12 }}>Texto do botão com contraste {ca.toFixed(1)}:1</span>}</div>
            </div>
        </div>
    </section>;
}
