// Onda 18e (P1-4) · servidor SMTP falso com STARTTLS opcional, para os testes. Registra cada linha recebida com a fase ("texto" ou "tls").
import net from 'node:net';
import tls from 'node:tls';

export function smtpFalso({ oferece = true, key, cert } = {}) {
  const linhas = [];
  const srv = net.createServer((cru) => {
    let s = cru, fase = 'texto', b = '', estado = '';
    const escreve = (t) => s.write(t + '\r\n');
    const trata = (l) => {
      linhas.push(`${fase}:${l}`);
      if (estado === 'data') { if (l === '.') { estado = ''; escreve('250 aceito'); } return; }
      if (/^EHLO/i.test(l)) { escreve('250-smtp.falso'); if (oferece && fase === 'texto') escreve('250-STARTTLS'); escreve('250 AUTH LOGIN'); }
      else if (/^STARTTLS/i.test(l)) {
        escreve('220 pronto para TLS'); cru.removeAllListeners('data'); fase = 'tls'; b = '';
        s = new tls.TLSSocket(cru, { isServer: true, key, cert }); s.on('data', le); s.on('error', () => {});
      } else if (/^AUTH LOGIN/i.test(l)) { estado = 'u'; escreve('334 VXNlcm5hbWU6'); }
      else if (estado === 'u') { estado = 'p'; escreve('334 UGFzc3dvcmQ6'); }
      else if (estado === 'p') { estado = ''; escreve('235 ok'); }
      else if (/^(MAIL FROM|RCPT TO)/i.test(l)) escreve('250 OK');
      else if (/^DATA/i.test(l)) { estado = 'data'; escreve('354 manda'); }
      else if (/^QUIT/i.test(l)) { escreve('221 tchau'); s.end(); }
      else escreve('500 ?');
    };
    function le(c) { b += c.toString('utf8'); let i; while ((i = b.indexOf('\r\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 2); trata(l); } }
    cru.on('data', le); cru.on('error', () => {});
    escreve('220 smtp.falso ESMTP');
  });
  return { srv, linhas, sobe: () => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port))) };
}
