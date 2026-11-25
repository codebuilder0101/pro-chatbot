import { defineConfig } from 'vitest/config'

/**
 * Configuracao propria dos testes, separada do vite.config.ts porque os
 * testes nao usam o proxy de desenvolvimento e nao deveriam carregar a
 * variavel com a chave do token server nem por acidente.
 *
 * jsdom e' o que permite testar as telas de verdade: elas montam DOM, e um
 * `document` de mentira escrito a mao nao pegaria o que precisa ser pego,
 * como o evento de submit do formulario.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],

    // `vmThreads`, e nao o padrao `forks`.
    //
    // Nesta maquina os pools `forks` e `threads` sobem o worker mas nao
    // entregam o estado global do vitest para dentro dele. O sintoma engana
    // muito: o erro e' `Cannot read properties of undefined (reading
    // 'config')` apontando para a linha do `describe`, que parece defeito no
    // teste. Nao e'. Um teste de uma linha so' falha igual, e falha tambem no
    // outro aplicativo deste repositorio, com outra instalacao.
    //
    // Para confirmar em dez segundos, em vez de repetir a investigacao:
    //
    //     npx vitest run <qualquer teste> --pool=forks      # quebra
    //     npx vitest run <qualquer teste> --pool=vmThreads  # passa
    //
    // `vmThreads` roda cada arquivo num contexto de VM dentro de uma thread.
    // Para testes de DOM com jsdom, que e' tudo o que ha aqui, nao muda nada
    // no que esta sendo testado.
    pool: 'vmThreads',
  },
})
