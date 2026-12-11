import { mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createMarineApp } from './app.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dbPath = process.env.MARINEFRAME_DB || resolve(root, '../data', 'marineframe.sqlite')
mkdirSync(dirname(dbPath), { recursive: true })
const { app } = createMarineApp(dbPath)
app.get('/favicon.svg', (_req, res) => res.sendFile(resolve(root, 'public', 'favicon.svg')))
for (const directory of ['models', 'wasm']) {
  app.use('/' + directory, express.static(resolve(root, 'public', directory)))
}
app.get('/embeddings.json', (_req, res, next) => {
  res.sendFile(resolve(root, 'public', 'marine-embeddings.json'), (error) => {
    if (error && !res.headersSent) next()
  })
})
app.get('/sample-map.json', (_req, res) => res.download(resolve(root, 'server', 'shipbuilding.json'), 'marineframe-sample.json'))

if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite')
  const vite = await createServer({ root, server: { middlewareMode: true, hmr: false }, appType: 'spa' })
  app.use(vite.middlewares)
} else {
  app.use(express.static(resolve(root, 'dist')))
}

const port = Number(process.env.PORT || 5173)
app.listen(port, '127.0.0.1', () => console.log('MarineFrame · http://127.0.0.1:' + port))
