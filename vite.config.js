import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

function offlineShell() {
  let output
  return {
    name: 'wrkt-offline-shell',
    apply: 'build',
    configResolved(config) { output = resolve(config.root, config.build.outDir) },
    closeBundle() {
      const files = readdirSync(output, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name !== 'sw.js' && !entry.name.endsWith('.map'))
        .map(entry => '/' + resolve(entry.parentPath, entry.name).slice(output.length + 1).replaceAll('\\', '/'))
      const source = readFileSync(new URL('./scripts/sw.js', import.meta.url), 'utf8')
      writeFileSync(resolve(output, 'sw.js'), `const CACHE = 'wrkt-${Date.now()}';\nconst SHELL = ${JSON.stringify(files)};\n${source}`)
    },
  }
}
export default defineConfig({
  plugins: [react(), tailwind(), offlineShell()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'firebase-firestore', test: /node_modules[\\/]@firebase[\\/]firestore/ },
            { name: 'firebase-auth', test: /node_modules[\\/]@firebase[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
})
