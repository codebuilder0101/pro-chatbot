import { defineConfig } from 'vite'

/**
 * Build estatico do aplicativo so' de voz.
 *
 * Produto separado do avatar de video: pasta propria, build proprio, bundle
 * proprio, endereco proprio. O que os dois compartilham e' o servidor, e so'
 * isso: o token server, o registro de codigos de acesso e o fluxo do n8n.
 *
 * A porta de desenvolvimento e' 5181, e nao 5180, de proposito: os dois
 * aplicativos precisam rodar lado a lado na mesma maquina para comparar.
 *
 * O proxy do `server` so' vale em desenvolvimento. Em producao quem poe o
 * header `x-api-key` no caminho /api e' o nginx, porque um site nao tem onde
 * guardar segredo.
 */
export default defineConfig({
  build: {
    outDir: 'dist',
    // Sem sourcemap: nao ha segredo no bundle, mas tambem nao ha motivo para
    // publicar o codigo-fonte do cliente de graca.
    sourcemap: false,
    target: 'es2022',
    // O pedaco grande e' o SDK do LiveKit, carregado so' quando a pessoa
    // comeca a conversa. O limite sobe para o aviso nao virar ruido que a
    // gente aprende a ignorar.
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 5181,
    proxy: {
      '/api': {
        target: process.env.IARA_TOKEN_SERVER ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
        rewrite: (caminho) => caminho.replace(/^\/api/, ''),
        // Em desenvolvimento a chave vem do ambiente de quem roda o `npm run
        // dev`, imitando o que o nginx faz em producao. Assim o codigo do
        // cliente e' identico nos dois lugares, e o navegador nunca a ve.
        headers: process.env.IARA_TOKEN_SERVER_KEY
          ? { 'x-api-key': process.env.IARA_TOKEN_SERVER_KEY }
          : {},
      },
    },
  },
})
