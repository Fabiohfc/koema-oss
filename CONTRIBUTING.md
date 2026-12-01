# Contribuindo com a Koema

Obrigada pelo interesse! Algumas regras da casa:

1. **Abra uma issue antes** de mudança grande, para combinarmos o caminho.
2. **Teste em mundo sintético.** Todo teste roda com `HOME` e `TMPDIR` isolados e nunca toca dado real:
   `HOME=/tmp/koema-teste/home TMPDIR=/tmp/koema-teste node --test teste/<arquivo>_teste.mjs`
3. **Nada de afirmação sem evidência.** Na descrição do PR, diga o comando que você rodou e o resultado (passa/falha).
4. **Toda escrita passa por cartão.** Ferramenta nova que escreve, apaga ou envia precisa do portão de aprovação do harness.
5. **Sem segredos e sem dado pessoal** em código, teste ou fixture. Use valores falsos e óbvios.
6. **Mudança mínima.** Siga o estilo do arquivo que você toca; código e comentários em português.

Licença: ao contribuir, você concorda em licenciar sua contribuição sob a [MIT](LICENSE).
