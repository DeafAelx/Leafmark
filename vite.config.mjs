import {defineConfig} from 'vite'

// Stable and the standalone HTML have no AI client. Rust exposes AI IPC only
// in the corresponding --features ai build.
export default defineConfig(({mode})=>({
  define:{__LEAF_AI__:mode==='ai'}
}))
