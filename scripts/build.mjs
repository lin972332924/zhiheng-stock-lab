// Produce a self-contained review copy. This small packer handles only this project's
// named imports and exports. The normal dev path uses the native ES modules unchanged.
import fs from 'node:fs'
import {validateSnapshot} from '../public/engine.mjs'
const read = name=>fs.readFileSync(new URL('../public/'+name,import.meta.url),'utf8')
import {mergeSnapshot} from '../public/merge.mjs'
const snap = JSON.parse(read('snapshot.json'))
const extension=JSON.parse(read('extension.json'))
const combined=mergeSnapshot(snap,extension)
const errors=validateSnapshot(snap)
if(errors.length) throw new Error(errors.join('\n'))
const dist=new URL('../dist/',import.meta.url)
fs.mkdirSync(dist,{recursive:true})
const order=['definitions','engine','merge','analysis','research','intent','compiler','refine','spoken','phrasing','diction','dialogue','language','localai','icons','explain','evidence','workflow','playback','app']
let js = `'use strict';\nconst modules = Object.create(null);\nconst EMBEDDED_SNAPSHOT=${JSON.stringify(snap).replaceAll('<','\\u003c')};\n`
js+=`const EMBEDDED_EXTENSION=${JSON.stringify(extension).replaceAll('<','\\u003c')};\n`
for(const name of order){
  const src=read(name+'.mjs')
  const keys=[...src.matchAll(/^export (?:async )?(?:function|const|let|class) (\w+)/gm)].map(m=>m[1])
  const code=src.replace(/^export /gm,'').replace(/^import\s+\{([\w,\s]+)\}\s+from\s+['"]\.\/(\w+)\.mjs['"];?/gm,'const {$1}=modules.$2;')
  js+=`modules.${name}=(()=>{\n${code}\nreturn {${keys.join(',')}};\n})();\n`
}
new Function(js) // syntax validation only, no untrusted input
const html=read('index.html').replace('<link rel="stylesheet" href="./style.css">',()=>`<style>${read('style.css')}</style>`)
 .replace('<script type="module" src="./app.mjs"></script>',()=>`<script>${js.replace(/<\/script/gi,'<\\/script')}</script>`)
 .replace('</body>',()=>`<!--\n${read('LICENSE-icons.txt').replaceAll('--','–')}\n-->\n</body>`)
fs.writeFileSync(new URL('index.html',dist),html)
console.log(`Built ${Buffer.byteLength(html)} bytes • ${combined.rows.length} companies • ${snap.asOf}`)


