import { useId, useState } from 'react';
import type { TabelaDados } from './TabelaDocumento';

type Props = {
  linhas: TabelaDados['linhas'];
  editavel: boolean;
  datar: (id: string, data: string) => void;
};

const semana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const digitos = (n: number) => String(n).padStart(2, '0');
const titulo = (t: string) => t.trim() || 'Sem título';
const codMes = (ano: number, mes: number) => String(ano).padStart(4, '0') + '-' + digitos(mes);
const mesValido = (s: string) => /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(s);
const diasDoMes = (ano: number, mes: number) => {
  if (mes === 2) return ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
};
function primeiroDia(ano: number, mes: number) {
  // UTC é só para posicionar a grade, sem converter a data civil de um registro.
  const d = new Date(0);
  d.setUTCFullYear(ano, mes - 1, 1);
  return d.getUTCDay();
}

export default function CalendarioTabelaDocumento({ linhas, editavel, datar }: Props) {
  const [mesUsuario, setMesUsuario] = useState<string | null>(null);
  const seletorId = useId();
  const [id, selecionar] = useState('');
  const [aviso, anunciar] = useState('');
  const [mesInicial] = useState(() => {
    const primeiro = linhas.find(l => l.data)?.data;
    const hoje = new Date();
    return primeiro?.slice(0, 7) || codMes(hoje.getFullYear(), hoje.getMonth() + 1);
  });
  const mes = mesUsuario ?? mesInicial;
  const ano = Number(mes.slice(0, 4)), numero = Number(mes.slice(5));
  const selecionada = linhas.find(l => l.linhaId === id);
  const podeDatar = editavel && !!selecionada;
  const semData = linhas.filter(l => !l.data);
  const dias = new Map<string, TabelaDados['linhas']>();
  for (const l of linhas) {
    if (!l.data?.startsWith(mes + '-')) continue;
    const data = l.data;
    if (!dias.has(data)) dias.set(data, []);
    dias.get(data)?.push(l);
  }

  function aplicar(data: string) {
    if (!podeDatar || !selecionada) return;
    datar(selecionada.linhaId, data);
    anunciar(data ? 'Data no rascunho: ' + data : 'Data removida do rascunho.');
  }

  function escolherMes(delta: number) {
    const indice = (ano - 1) * 12 + numero - 1 + delta;
    if (indice >= 0 && indice < 9999 * 12) {
      setMesUsuario(codMes(Math.floor(indice / 12) + 1, indice % 12 + 1));
      anunciar('');
    }
  }

  return <div className="docs-calendario">
    <div className="docs-calendario-controles">
      <button type="button" className="k-btn" aria-label="Mês anterior" disabled={mes === '0001-01'} onClick={() => escolherMes(-1)}>‹</button>
      <label><span>Mês do calendário</span>
        <input type="month" min="0001-01" max="9999-12" value={mes} onChange={e => {
          const valor = e.target.value;
          if (mesValido(valor)) { setMesUsuario(valor); anunciar(''); }
        }} />
      </label>
      <button type="button" className="k-btn" aria-label="Mês seguinte" disabled={mes === '9999-12'} onClick={() => escolherMes(1)}>›</button>
    </div>
    {!linhas.length && <p className="docs-meta">Nenhuma linha. Adicione uma na vista Tabela.</p>}
    {linhas.length > 0 && !dias.size && <p className="docs-meta">Nenhuma linha neste mês.</p>}
    {editavel && linhas.length > 0 && <div className="docs-calendario-controles">
      <div className="docs-calendario-campo">
        <label htmlFor={seletorId}>Linha para datar</label>
        <select id={seletorId} value={selecionada?.linhaId ?? ''} onChange={e => { selecionar(e.target.value); anunciar(''); }}>
          <option value="">Escolha uma linha</option>
          {linhas.map((l, i) => <option key={l.linhaId} value={l.linhaId}>Linha {i + 1} — {titulo(l.titulo)}</option>)}
        </select>
      </div>
      <button type="button" className="k-btn" disabled={!selecionada?.data} onClick={() => aplicar('')}>Limpar data</button>
    </div>}
    <p className="docs-meta" role="status">{aviso || (editavel && linhas.length > 0 ? 'Escolha uma linha e marque um dia. Salve o documento para gravar.' : '')}</p>
    <div className="docs-tabela-scroll">
      <div className="docs-calendario-grade" role="group" aria-label={'Dias de ' + mes}>
        {semana.map(d => <strong className="docs-calendario-semana" key={d}>{d}</strong>)}
        {Array.from({ length: primeiroDia(ano, numero) }, (_, i) => <div key={'v-' + i} aria-hidden="true" />)}
        {Array.from({ length: diasDoMes(ano, numero) }, (_, i) => {
          const dia = i + 1;
          const chave = mes + '-' + digitos(dia);
          return <div className="docs-calendario-dia" key={chave}>
            {editavel ? <button type="button" className="k-btn" aria-label={'Marcar dia ' + dia} disabled={!podeDatar}
              aria-pressed={selecionada?.data === chave} onClick={() => aplicar(chave)}>{dia}</button>
              : <span className="docs-calendario-numero">{dia}</span>}
            {(dias.get(chave) || []).map(l => <span className="docs-calendario-registro" key={l.linhaId}>{titulo(l.titulo)}</span>)}
          </div>;
        })}
      </div>
    </div>
    {semData.length > 0 && <div className="docs-calendario-sem-data" role="group" aria-label="Linhas sem data">
      <strong>Linhas sem data</strong>
      <ul>{semData.map(l => <li key={l.linhaId}>{titulo(l.titulo)}</li>)}</ul>
    </div>}
  </div>;
}
