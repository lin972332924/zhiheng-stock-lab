// Reconstitute only the modules in the original manifest. The current public/
// tree may contain new modules and the historic app may no longer be at HEAD.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'

const normalize = s => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const read = name => normalize(fs.readFileSync(new URL('../'+name,import.meta.url),'utf8'))
const hash = text => createHash('sha256').update(text,'utf8').digest('hex')
const manifest = JSON.parse(read('tests/blind-lock.json'))
const frozen = JSON.parse(read('tests/frozen-v3.json'))
const allowed = /^(?:public\/[A-Za-z0-9_-]+\.mjs|public\/(?:snapshot|extension)\.json|scripts\/blind\.mjs)$/
assert.ok(manifest.version===1 && Object.hasOwn(manifest.files,'scripts/blind.mjs'))
for(const name of Object.keys(frozen)){
  assert.ok(allowed.test(name) && Object.hasOwn(manifest.files,name) && typeof frozen[name]==='string',
    '未获原始锁文件确认的归档项 '+name)
}
const files = new Map()
for(const [name,digest] of Object.entries(manifest.files)){
  assert.ok(allowed.test(name),'原始清单出现不允许的条目')
  const source = Object.hasOwn(frozen,name)?normalize(frozen[name]):read(name)
  assert.equal(hash(source),digest,'原文件内容不符 '+name)
  files.set(name,source)
}
for(const name of ['tests/blind-lock.json','tests/blind-v3.json','docs/BLIND.md'])files.set(name,read(name))
assert.equal(hash(JSON.stringify(JSON.parse(files.get('tests/blind-v3.json')))),manifest.questions,'原始题本已更改')
const root=fs.realpathSync(os.tmpdir())
const temp=fs.mkdtempSync(path.join(root,'zhiheng-first-'))
try {
  for(const item of ['public','scripts','docs','tests'])fs.mkdirSync(path.join(temp,item))
  for(const [name,data] of files)fs.writeFileSync(path.join(temp,name),data,{flag:'wx'})
  execFileSync(process.execPath,['scripts/blind.mjs','--check'],{cwd:temp,stdio:'inherit'})
  console.log('原版源码、题本、快照及首轮逐题报告复核一致。')
} finally {
  const resolved=fs.realpathSync(temp)
  assert.ok(path.dirname(resolved)===root && resolved===temp && /^zhiheng-first-[a-zA-Z0-9]+$/.test(path.basename(resolved)))
  fs.rmSync(resolved,{recursive:true,force:true})
}
