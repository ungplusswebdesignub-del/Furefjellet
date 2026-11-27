import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = import.meta.dirname, pub = path.join(root, 'public');
// Filene som faktisk ligger i public/. Da slipper nettleseren å gjette (ingen 404 i konsollen).
const listAssets = () => fs.readdirSync(pub, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile() && /\.(glb|hdr|jpe?g|png|webp|avif|pdf)$/i.test(f.name))
  .map(f => '/' + path.relative(pub, path.join(f.parentPath, f.name)).replace(/\\/g, '/'));

function project() {
  let server;
  return {
    name: 'furefjellet-project',
    configureServer(s) {
      server = s;
      const changed = f => {
        const r = path.relative(root, f).replace(/\\/g, '/');
        if (!/^(public\/|src\/data\/|src\/render\.js)/.test(r)) return;
        const m = s.moduleGraph.getModuleById('\0virtual:assets'); if (m) s.moduleGraph.invalidateModule(m);
        s.ws.send({ type: 'full-reload' });
      };
      ['add', 'unlink', 'change'].forEach(e => s.watcher.on(e, changed));
    },
    resolveId: id => id === 'virtual:assets' ? '\0virtual:assets' : null,
    load: id => id === '\0virtual:assets' ? 'export default ' + JSON.stringify(listAssets()) : null,
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        const r = server ? await server.ssrLoadModule('/src/render.js') : await import(pathToFileURL(path.join(root, 'src/render.js')).href + '?t=' + Date.now());
        const has = new Set(listAssets());
        return html.replace('<!--head-->', () => r.head(has)).replace('<!--app-->', () => r.page(has));
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [project()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: { target: 'es2022', cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.4'], chunkSizeWarningLimit: 1200 }
});
