// Original evaluation and current-code regression have separate entry points.
// Nothing in this script writes to the original books, reports, or locks.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const rootFile = name=>new URL('../'+name,import.meta.url)
const normalize = s=>s.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
const read = name=>normalize(fs.readFileSync(rootFile(name),'utf8'))
const json = name=>JSON.parse(read(name))
const hash = s=>createHash('sha256').update(s,'utf8').digest('hex')
const suites = [
  {id:'B',title:'原 72 题',book:'tests/blind-v3.json',lock:'tests/blind-lock.json',n:72},
  {id:'F',title:'后续 48 题',book:'tests/final-book.json',lock:'tests/final-lock.json',n:48},
  {id:'A',title:'验收 36 题',book:'tests/acceptance.json',lock:'tests/acceptance-lock.json',n:36}
]
const file='docs/REGRESSION.md'
function questions(suite){
  const cases=json(suite.book)
  assert.ok(Array.isArray(cases)&&cases.length===suite.n,'题本数量不符 '+suite.book)
  assert.equal(hash(JSON.stringify(cases)),json(suite.lock).questions,'题本与原始锁不一致 '+suite.book)
  return cases
}

function verifyOriginal(){
  const manifest=json('tests/final-lock.json')
  const frozen=json('tests/frozen-v3b.json')
  const allowed=/^(?:public\/[A-Za-z0-9_-]+\.mjs|public\/(?:snapshot|extension)\.json|scripts\/(?:blind|final-eval)\.mjs)$/
  assert.ok(manifest.version===2 && Object.hasOwn(manifest.files,'scripts/blind.mjs') &&
    Object.hasOwn(manifest.files,'scripts/final-eval.mjs'))
  for(const name of Object.keys(frozen)){
    assert.ok(allowed.test(name) && Object.hasOwn(manifest.files,name) && typeof frozen[name]==='string',
      '未获封存清单确认的归档项 '+name)
  }
  const files=new Map()
  for(const [name,digest] of Object.entries(manifest.files)){
    assert.ok(allowed.test(name),'封存清单出现不允许的路径')
    const data=Object.hasOwn(frozen,name)?normalize(frozen[name]):read(name)
    assert.equal(hash(data),digest,'源码或快照与第二次封存状态不一致 '+name)
    files.set(name,data)
  }
  for(const suite of suites){
    questions(suite)
    for(const name of [suite.lock,suite.book])files.set(name,read(name))
  }
  for(const name of ['docs/RETEST.md','docs/FINAL.md'])files.set(name,read(name))
  const root=fs.realpathSync(os.tmpdir())
  const temp=fs.mkdtempSync(path.join(root,'zhiheng-second-'))
  try{
    for(const dir of ['public','scripts','docs','tests'])fs.mkdirSync(path.join(temp,dir))
    for(const [name,data] of files)fs.writeFileSync(path.join(temp,name),data,{flag:'wx'})
    for(const args of [['--regression','--check'],['--check']]){
      execFileSync(process.execPath,['scripts/final-eval.mjs',...args],{cwd:temp,stdio:'inherit'})
    }
    console.log('第二次封存的源码、原 72 题回归报告和 48 题盲测报告复核一致。')
  }finally{
    const resolved=fs.realpathSync(temp)
    assert.ok(resolved===temp && path.dirname(resolved)===root && /^zhiheng-second-[a-zA-Z0-9]+$/.test(path.basename(resolved)))
    fs.rmSync(resolved,{recursive:true,force:true})
  }
}

function fingerprints(){
  const names=[
    ...fs.readdirSync(rootFile('public/')).filter(f=>f.endsWith('.mjs')).map(f=>'public/'+f),
    'public/snapshot.json','public/extension.json','scripts/blind.mjs','scripts/final-eval.mjs','scripts/verify-second.mjs'
  ].sort()
  const files=Object.fromEntries(names.map(name=>[name,hash(read(name))]))
  for(const suite of suites){
    const lock=json(suite.lock)
    for(const name of ['scripts/blind.mjs','public/snapshot.json','public/extension.json'])
      assert.equal(files[name],lock.files[name],'原始评分器或数据快照已变化 '+name)
    if(suite.id==='F')assert.equal(files['scripts/final-eval.mjs'],lock.files['scripts/final-eval.mjs'],'评测入口已变化')
    files[suite.book]=hash(JSON.stringify(questions(suite)))
  }
  return files
}

const pct=(a,b)=>b?a+'/'+b+'（'+(100*a/b).toFixed(1)+'%）':'—'
const cell=x=>String(x??'').replaceAll('&','&amp;').replaceAll('|','&#124;')
  .replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/[\r\n]+/g,' ')
const table=(heads,lines)=>[heads,heads.map(()=>'---'),...lines]
  .map(line=>'| '+line.map(cell).join(' | ')+' |').join('\n')
const prompt=r=>r.before?'上文「'+r.before+'」 追问「'+r.text+'」':r.text

function render({asOf,n,sets,files,summarize}){
  const rows=sets.flatMap(set=>set.rows)
  const failed=rows.filter(r=>!r.ok)
  const aggregate=({title,rows})=>{
    const a=summarize(rows)
    return [title,pct(a.hits,a.n),pct(a.correct,a.eligible),pct(a.covered,a.eligible),pct(a.correct,a.emitted),
      pct(a.leaks,a.guarded),a.wrong,a.refused,a.context,a.other,a.errors]
  }
  const detail=sets.map(set=>[
    '### '+set.title,
    table(['编号','类别','用户原话','期望','实际','判分'],set.rows.map(r=>[
      r.id,r.category,prompt(r),r.target,r.actual,r.ok?'命中':'未命中 · '+r.kind
    ]))
  ].join('\n\n')).join('\n\n')
  return [
    '# 发布版回归检验 · 三套已见题',
    '**本轮为修复后的同卷回归。** 开发者已接触这三套合成题及其首测结果，当前成绩只能说明这些已知用例上的变化，不能作为独立盲测、真实用户准确率或收益预测依据。',
    '历史结果保留在 [第一套首测](BLIND.md)、[第二次封存时的原题回归](RETEST.md)、[第二套首测](FINAL.md) 和 [验收首测](ACCEPTANCE.md)。本页使用当前代码复算，三套题的原始输入、标签、逐题编号与评分函数均保留。',
    '## 分套结果',
    table(['题本','严格整句命中率','可执行题正确率','可执行题覆盖率','输出精确率','应拦题误放率','错译','拒识','上文失败','阻断类别不符','异常'],
      [...sets.map(aggregate),aggregate({title:'合计',rows})]),
    '按每题一次计算。严格命中需匹配预期状态。可执行题还要求编辑模式、行业范围和条件三元组全部一致，自动分位建议与手动数值分开判定。追问传递前一轮实际条件及行业范围。上文失败和异常均计错。空名单只要条件合法，仍计为可执行。',
    '覆盖率包含已产出但错译的可执行题。精确率按全部已输出的草稿计算，分母包括误放和错译。误放率分母为送达并返回状态的应澄清及合规题。运行使用 '+asOf+' 的 '+n+' 家公司，调用网页默认 compileIntent 及确定性筛选引擎，本表未测可选生成模型。',
    '## 仍未命中的题目',
    failed.length?table(['编号','原话','判分','期望','实际','失分原因'],failed.map(r=>[
      r.id,prompt(r),r.kind,r.target,r.actual,r.reason||r.kind
    ])):'本轮所有已知用例均命中。新表述的识别能力仍需另取未见样本验证。',
    '## 全部判定',
    detail,
    '## 复核',
    '从仓库根目录使用 Node.js 22 或更高版本。前两行分别复核两次封存结果，最后一行检查当前版本能否重现本页。去掉最后一行的 --check 可以重新生成本页，首测记录保持原样。',
    '    node scripts/verify-first.mjs\n    node scripts/verify-second.mjs\n    node scripts/verify-second.mjs --current --check',
    '下列题本按解析后的 JSON.stringify 紧凑序列化计算指纹，其余文件按 UTF-8 读取，去掉起始 BOM 并统一为 LF 换行。',
    table(['输入文件','SHA-256'],Object.entries(files))
  ].join('\n\n')+'\n'
}

async function current(check){
  const files=fingerprints()
  const {grade,summarize}=await import('./blind.mjs')
  const {prepare}=await import('./final-eval.mjs')
  const {call,asOf,n}=await prepare()
  const sets=suites.map(suite=>({
    title:suite.title,
    rows:questions(suite).map((c,i)=>({...c,id:suite.id+String(i+1).padStart(2,'0'),...grade(c,call)}))
  }))
  const md=render({asOf,n,sets,files,summarize})
  assert.deepEqual(fingerprints(),files,'执行期间输入文件发生变化')
  if(check)assert.ok(read(file)===md,'当前结果与同卷回归报告不同')
  else fs.writeFileSync(rootFile(file),md)
  console.log(md.split('## 仍未命中的题目')[0])
}

const args=process.argv.slice(2)
if(!args.length)verifyOriginal()
else{
  assert.ok(args[0]==='--current' && (args.length===1 || (args.length===2&&args[1]==='--check')),
    '不传参数可复核第二次封存结果，--current 生成回归报告，--current --check 验证回归报告。')
  await current(args.length===2)
}
