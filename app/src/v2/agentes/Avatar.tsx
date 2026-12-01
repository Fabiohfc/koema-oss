// Onda 16 G: AvatarVivo substitui AvatarFolclore com animação WebGL fluida.
// Mesma assinatura (id, nome, estado) → drop-in em todo o app sem quebrar callers.
// Estados vivos expandidos: pensando, concluido adicionados; fallback CSS se sem WebGL.
import './agentes.css'; // estilos da Sala, Agentes e conversa (o import se perdeu na troca para o AvatarVivo, onda 16 G)
export { default } from './AvatarVivo';
