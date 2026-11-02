import { defineConfig } from 'vite'

/**
 * Build estatico. O resultado e um punhado de arquivos que o nginx serve
 * direto, sem Node em producao: um processo a menos para cair de madrugada.
 *
 * O proxy do `server` so vale em desenvolvimento. Em producao quem poe o
 * header `x-api-key` no caminho /api e o nginx, porque um site nao tem onde
 * guardar segredo. Ver web/README.md e deploy/steps/09_web.sh.
 */
export default defineConfig({
  build: {
    outDir: 'dist',
    // Sem sourcemap: nao ha segredo no bundle, mas tambem nao ha motivo para
    // publicar o codigo-fonte do cliente de graca.
    sourcemap: false,
    target: 'es2022',
    // O chunk grande e o SDK do LiveKit, carregado so quando a pessoa
    // comeca a conversa (ver o import tardio em src/main.ts). Nao da
    // para fatiar mais: para conectar, ele e necessario inteiro. O
    // limite sobe para o aviso nao virar ruido que a gente aprende a
    // ignorar; o que importa e o primeiro carregamento, que tem 12 KB.
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 5180,
    proxy: {
      '/api': {
        target: process.env.IARA_TOKEN_SERVER ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
        rewrite: (caminho) => caminho.replace(/^\/api/, ''),
        // Em desenvolvimento a chave vem do ambiente de quem roda o `npm run
        // dev`, imitando o que o nginx faz em producao. Assim o codigo do
        // cliente e identico nos dois lugares, e o navegador nunca a ve.
        headers: process.env.IARA_TOKEN_SERVER_KEY
          ? { 'x-api-key': process.env.IARA_TOKEN_SERVER_KEY }
          : {},
      },
    },
  },
})
