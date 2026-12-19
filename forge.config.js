const { VitePlugin } = require('@electron-forge/plugin-vite')
module.exports = {
  outDir: 'out/windows',
  makers: [{name:'@electron-forge/maker-squirrel', config:{name:'FloorBoard',setupExe:'FloorBoard-0.2.1-x64-Setup.exe',setupIcon:'assets/floorboard.ico',noMsi:true,noDelta:true}}],
  packagerConfig: { icon:'assets/floorboard.ico',
    asar: { unpackDir: 'node_modules' },
    // PDF.js is dynamically loaded from a Node worker, outside Vite's bundle.
    ignore(file) {
      if (/\.map$/.test(file)) return true
      if (!file || file.startsWith('/.vite/') || file === '/.vite') return false
      return file !== '/node_modules' && !/^\/node_modules\/(pdfjs-dist|@napi-rs)(\/|$)/.test(file)
    }
  },
  plugins: [new VitePlugin({
    build: ['main','preload'].map(target => ({
      entry: target+'.ts', config:'vite.config.ts', target
    })),
    renderer: [{ name:'main_window', config:'vite.config.ts' }]
  })]
}
