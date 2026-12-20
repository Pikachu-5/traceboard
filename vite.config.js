import {createRequire} from 'node:module'
import {defineConfig} from 'vite'

const require=createRequire(import.meta.url)
const entityDecoder=createRequire(require.resolve('parse-entities')).resolve('decode-named-character-reference')

export default defineConfig({
  worker:{
    plugins:()=>[{
      name:'traceboard-worker-entity-decoder',
      enforce:'pre',
      // The browser build uses document.createElement; a worker has no DOM.
      // Use the same package's portable export only inside worker bundles.
      resolveId(id){if(id==='decode-named-character-reference')return entityDecoder}
    }]
  }
})
