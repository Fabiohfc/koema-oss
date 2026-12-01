// Onda 31s (D619) · B1: um arquivo só, dado puro — cada área do app e o estado dela. Mudar o estado de uma área é editar a
// linha dela aqui, nada mais. "em_construcao": na versão do time (instalação sem o kernel do dono — o mesmo fato que
// src/v2/koema/portatil.ts já lê de /api/k/versao, campo `portatil`) a área some do menu lateral, da busca (Ctrl K) e dos
// atalhos, e a rota direta mostra uma tela honesta em vez de fingir que funciona. No computador do dono (com kernel) a área
// continua visível, só com a marca discreta "em construção" ao lado do nome.
// O dado puro mora em construcaoDados.ts (teste/onda31s_construcao_teste.mjs importa de lá direto, sem puxar React/DOM);
// aqui ficam o reexport (quem já importava `emConstrucao`/`escondidaNoTime` daqui não muda nada) e o hook de tela.
import { useEffect, useState } from 'react';
import { pega } from '../api';
import { portatilConhecido, garantePortatil } from '../koema/portatil';
import { NAV } from '../../nav';

export * from './construcaoDados';
import { escondidaNoTime } from './construcaoDados';

// B1 (D619): busca (CommandPalette, Ctrl K) lê `NAV` direto de src/nav.ts, sem passar por hook nem por `estadoDaArea`. Assim
// que se souber que esta instalação é a versão do time, a área em construção sai do array — mesma referência, então quem já
// importou `NAV` lê a lista podada na próxima vez que a percorrer, sem precisar de um import novo.
garantePortatil(pega, (portatil) => { if (portatil) for (let i = NAV.length - 1; i >= 0; i--) if (escondidaNoTime(NAV[i].slug, true)) NAV.splice(i, 1); });

/** true (versão do time) / false (computador do dono) assim que se sabe; undefined antes disso — nada decide com base
 *  nisso enquanto for undefined (mesma régua de src/v2/koema/Presenca.tsx). */
export function usePortatil(): boolean | undefined {
    const [v, setV] = useState(portatilConhecido());
    useEffect(() => { garantePortatil(pega, setV); }, []);
    return v;
}
