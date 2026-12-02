import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { resolve } from 'node:path'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import VueI18n from '@intlify/unplugin-vue-i18n/vite'
import viteCompression from 'vite-plugin-compression'

function localHanziStrokeData(): Plugin {
  const dataDirectory = resolve(__dirname, 'node_modules/hanzi-writer-data')

  return {
    name: 'local-hanzi-stroke-data',
    configureServer(server) {
      server.middlewares.use('/hanzi-strokes', async (request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return next()

        let filename: string
        try {
          filename = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname.slice(1))
        } catch {
          response.statusCode = 400
          response.end()
          return
        }

        const character = filename.endsWith('.json') ? filename.slice(0, -5) : ''
        if (filename !== 'ARPHICPL.TXT' && !(Array.from(character).length === 1 && /\p{Script=Han}/u.test(character))) {
          response.statusCode = 404
          response.end()
          return
        }

        const file = resolve(dataDirectory, filename)
        try {
          const info = await stat(file)
          if (!info.isFile()) throw new Error('Not a file')
          response.setHeader('Content-Type', filename.endsWith('.json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8')
          response.setHeader('Content-Length', info.size)
          if (request.method === 'HEAD') response.end()
          else createReadStream(file).pipe(response)
        } catch {
          response.statusCode = 404
          response.end()
          return
        }
      })
    },
  }
}

export default defineConfig({
  optimizeDeps: {
    include: [
      'pkijs',
      'asn1js',
      'sm-crypto',
      'ipaddr.js',
      'jsbn',
      '@lapo/asn1js',
      '@lapo/asn1js/base64.js',
      '@lapo/asn1js/hex.js',
      '@lapo/asn1js/defs.js',
    ],
  },
  plugins: [
    vue(),
    VueI18n({
      runtimeOnly: true,
      compositionOnly: true,
      fullInstall: true,
      strictMessage: false,
      include: [resolve(__dirname, 'locales/**')],
    }),
    viteCompression({
      algorithm: 'gzip',
      ext: '.gz',
      threshold: 1024,
    }),
    localHanziStrokeData(),
  ],
  define: {
    global: 'globalThis',
  },
  resolve: {
    alias: [
      {
        find: '@guolao/vue-monaco-editor-raw',
        replacement: resolve(__dirname, 'node_modules/@guolao/vue-monaco-editor/lib/es/index.js'),
      },
      {
        find: /^@guolao\/vue-monaco-editor$/,
        replacement: fileURLToPath(new URL('./src/lib/monaco-setup.ts', import.meta.url)),
      },
      {
        find: '@',
        replacement: fileURLToPath(new URL('./src', import.meta.url)),
      },
    ],
  },
  esbuild: {
    pure: ['console.log', 'console.debug'],
    drop: ['debugger'],
  },
  build: {
    copyPublicDir: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('?worker')) {
            return undefined
          }
          if (
            id === '\0commonjsHelpers.js' ||
            id.startsWith('\0vite/') ||
            id.startsWith('\0plugin-vue:')
          ) {
            return 'runtime-helpers'
          }
          const normalized = id.replace(/\\/g, '/')
          if (normalized.includes('node_modules/monaco-editor') || normalized.includes('monaco-editor/esm/')) {
            return 'monaco'
          }
          if (normalized.includes('node_modules/echarts') || normalized.includes('node_modules/zrender')) {
            return 'echarts'
          }
          if (normalized.includes('node_modules/node-forge')) {
            return 'pki'
          }
          if (normalized.includes('node_modules/qr-code-styling')) {
            return 'qrcode'
          }
        },
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          if (/\.(png|jpe?g|gif|svg|webp|ico)$/i.test(assetInfo.name || '')) {
            return 'assets/images/[name]-[hash].[ext]'
          }
          if (/\.(woff2?|eot|ttf|otf)$/i.test(assetInfo.name || '')) {
            return 'assets/fonts/[name]-[hash].[ext]'
          }
          if (/\.css$/i.test(assetInfo.name || '')) {
            return 'assets/css/[name]-[hash].[ext]'
          }
          return 'assets/[name]-[hash].[ext]'
        },
      },
    },
  },
  server: {
    port: 3000,
    open: true,
  },
})
