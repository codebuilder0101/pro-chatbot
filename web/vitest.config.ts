import { defineConfig } from 'vitest/config'

/**
 * Configuracao propria para os testes, separada do vite.config.ts porque os
 * testes nao usam o proxy de desenvolvimento e nao deveriam carregar a
 * variavel com a chave do token server nem por acidente.
 *
 * jsdom e o que permite testar as telas de verdade: elas montam DOM, e um
 * `document` de mentira escrito a mao nao pegaria o que precisa ser pego,
 * como `closest('label')` ou o evento de submit do formulario.
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
})
