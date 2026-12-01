import { useRota } from '../api';
export interface Destino { tipo: 'assinatura' | 'fonte'; assinatura?: string; fonte?: string; modelo?: string }
interface Opcao extends Destino { nome: string }
const chave = ({ tipo, assinatura, fonte, modelo }: Destino) => JSON.stringify({ tipo, ...(assinatura ? { assinatura } : {}), ...(fonte ? { fonte, modelo } : {}) });
export function ModeloCriar({ valor, mudar, automatico = 'Automático' }: { valor: string; mudar: (s: string) => void; automatico?: string }) {
 const r = useRota<{ opcoes: Opcao[] }>('d/motores', 30000);
 return <label className="cm-campo">Provedor e modelo<select aria-label="Provedor e modelo" value={valor} onChange={(e) => mudar(e.target.value)}>
  <option value="">{automatico}</option>
  {valor && r.dado && !r.dado.opcoes.some((o) => chave(o) === valor) && <option value={valor}>Modelo salvo (indisponível)</option>}
  {r.dado?.opcoes.map((o) => <option key={chave(o)} value={chave(o)}>{o.nome}</option>)}
 </select>{r.erro && <span role="alert">Não consegui consultar os provedores.</span>}</label>;
}
