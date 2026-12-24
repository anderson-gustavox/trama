// Copia o worker e o core WASM (variantes LSTM) do tesseract.js para public/tesseract/,
// para o OCR funcionar sem CDN e offline. Rodado antes do dev e do build.
// O idioma (public/tesseract/lang/por.traineddata.gz) fica versionado no repositório.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const pastaTesseract = dirname(require.resolve('tesseract.js/package.json'))
const pastaCore = dirname(require.resolve('tesseract.js-core/package.json'))
const destino = join(raiz, 'public', 'tesseract')
mkdirSync(join(destino, 'core'), { recursive: true })

const arquivos = [
  [join(pastaTesseract, 'dist', 'worker.min.js'), join(destino, 'worker.min.js')],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']
    .map((f) => [join(pastaCore, f), join(destino, 'core', f)]),
]
for (const [de, para] of arquivos) {
  if (existsSync(para) && statSync(para).size === statSync(de).size) continue
  copyFileSync(de, para)
  console.log('tesseract →', para.slice(raiz.length + 1))
}
