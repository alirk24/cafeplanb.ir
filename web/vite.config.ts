import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

/**
 * Versioning. VERSION is the app's version from the root package.json (raise it for each release people should
 * know about); BUILD names this one build of it. Both are compiled into the page, and the build also writes
 * dist/version.json, which the server reads and sends with every API answer (X-App-Build). A page whose BUILD
 * differs from the server's is an older copy: it offers the person a reload (see src/appVersion.ts).
 */
const VERSION: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const BUILD = `${VERSION}+${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}`

function versionFile(): Plugin {
  return {
    name: 'planb-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION, build: BUILD }) })
    },
  }
}

export default defineConfig({
  plugins: [react(), versionFile()],
  define: {
    __APP_VERSION__: JSON.stringify(VERSION),
    __APP_BUILD__: JSON.stringify(BUILD),
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    // allow phone / LAN access by IP (Vite 8 blocks unknown hosts by default)
    allowedHosts: true,
    // The football physics is shared with the server (../shared/soccer.js): the dev server may serve it too.
    fs: { allow: ['..'] },
    proxy: {
      // `xfwd` passes the browser's own address on (X-Forwarded-For); the server uses it to tell whether a
      // member's device is still on the local network.
      '/api': { target: 'http://localhost:8787', xfwd: true },
      '/ws': { target: 'ws://localhost:8787', ws: true, xfwd: true },
    },
  },
})
