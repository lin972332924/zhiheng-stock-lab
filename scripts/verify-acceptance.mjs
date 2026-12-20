// Rebuild the pre-fix page, including the one changed application module.
// The original program, report and lock are verified against each other.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
const lock=JSON.parse(read('tests/acceptance-lock.json'))
const base=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(base,'zhiheng-eval-'))
const run=(...cmd)=>execFileSync(process.execPath,cmd,{cwd:dir,stdio:'inherit'})
try{
  for(const name of ['scripts','public','docs','tests'])fs.mkdirSync(path.join(dir,name))
  for(const [n,hash] of Object.entries(lock.files)){
    if(n==='index.html')continue
    assert.match(n,/^(?:public|scripts)\/[\w-]+\.(?:json|mjs)$/)
    const s=read(n==='public/language.mjs'?'tests/acceptance-source.txt':n)
    assert.equal(createHash('sha256').update(s).digest('hex'),hash,n)
    fs.writeFileSync(path.join(dir,n),s)
  }
  for(const file of ['public/index.html','public/style.css','public/LICENSE-icons.txt','tests/acceptance-lock.json','tests/acceptance.json','docs/ACCEPTANCE.md'])
    fs.writeFileSync(path.join(dir,file),read(file))
  run('scripts/build.mjs')
  fs.copyFileSync(path.join(dir,'dist/index.html'),path.join(dir,'index.html'))
  run('scripts/acceptance.mjs','--check')
}finally{
  assert.equal(fs.realpathSync(dir),dir)
  assert.equal(path.dirname(dir),base)
  assert.ok(path.basename(dir).startsWith('zhiheng-eval-'))
  fs.rmSync(dir,{recursive:true})
}
