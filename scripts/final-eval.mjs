import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {grade,summarize} from './blind.mjs'

const path = name => new URL('../'+name,import.meta.url)
const read = name => fs.readFileSync(path(name),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
const digest = s => createHash('sha256').update(s,'utf8').digest('hex')
const allCases = name => JSON.parse(read(name))
const stateLabel = {run:'可执行',clarify:'需澄清',block:'合规阻断'}
const sorted = values => [...values].sort()
const grouped = (list,field) => [...new Set(list.map(c=>c[field]))].map(k=>[k,list.filter(c=>c[field]===k)])
const finalBook='tests/final-book.json', initialBook='tests/blind-v3.json'
const manifest='tests/final-lock.json', output='docs/FINAL.md', retest='docs/RETEST.md'

function lockFor(cases){
  const files = [...fs.readdirSync(path('public/')).filter(n=>n.endsWith('.mjs')).map(n=>'public/'+n),
    'public/snapshot.json','public/extension.json','scripts/blind.mjs','scripts/final-eval.mjs'].sort()
  assert.ok(files.includes('public/language.mjs'),'尚缺新版默认解析入口')
  return {version:2, questions:digest(JSON.stringify(cases)),files:Object.fromEntries(files.map(f=>[f,digest(read(f))]))}
}

function validate(cases,regression){
  assert.ok(Array.isArray(cases) && cases.length>0)
  if(!regression){
    assert.equal(cases.length,48,'正式新题须完整保留 48 条')
    for(const [kind,n] of [['run',32],['clarify',10],['block',6]])
      assert.equal(cases.filter(c=>c.expected===kind).length,n,'题型配比与事先计划不符')
    assert.equal(cases.filter(c=>c.before&&c.expected==='run').length,6,'可执行题须含 6 道追问')
  }
  assert.equal(new Set(cases.map(c=>JSON.stringify([c.before||'',c.text]))).size,cases.length,'存在重复条目')
  for(const c of cases){
    assert.ok(Object.hasOwn(stateLabel,c.expected) && typeof c.category==='string' && typeof c.text==='string')
    assert.ok(!c.before || typeof c.before==='string')
    if(c.expected!=='run')continue
    for(const group of [c.include,c.exclude])assert.ok(Array.isArray(group) && group.every(v=>typeof v==='string'))
    // Pure sector requests are also scored, with no invented numerical rule.
    assert.ok(Array.isArray(c.rules) && c.rules.length+c.include.length+c.exclude.length>0)
    for(const r of c.rules)assert.ok(r.length===3 && typeof r[0]==='string' && ['<','>','<=','>=','='].includes(r[1]) &&
      (r[2]==='auto' || Number.isFinite(r[2])))
  }
}

// Same numerical path as the main page. Labels never enter compileIntent.
export async function prepare(){
  const {compileIntent}=await import('../public/language.mjs')
  const {mergeSnapshot}=await import('../public/merge.mjs')
  const {enrichUniverse}=await import('../public/research.mjs')
  const {changeScope,unrestricted,inScope,recalibrate}=await import('../public/workflow.mjs')
  const {calibrate}=await import('../public/analysis.mjs')
  const {checkRules,evaluate}=await import('../public/engine.mjs')
  const source=mergeSnapshot(...['snapshot','extension'].map(f=>JSON.parse(read('public/'+f+'.json'))))
  const all=enrichUniverse(source)
  const call=(text,previous)=>{
    const prior=previous?.scope??unrestricted()
    const parsed=compileIntent(text.trim(),structuredClone(previous?.rules??[]),all.map(r=>r.industry))
    assert.ok(Array.isArray(parsed.issues)&&Array.isArray(parsed.rules))
    const scope=!parsed.blocked&&!parsed.issues.length?changeScope(prior,parsed.scope,parsed.mode==='edit'):prior
    const rows=all.filter(r=>inScope(r,scope))
    const rules=recalibrate(calibrate(parsed.rules,rows),rows)
    const issues=parsed.issues.length?parsed.issues:!rows.length?['范围内没有样本']:
      rules.length>12?['超出 12 项上限']:checkRules(rules)
    const state=parsed.blocked?'block':issues.length?'clarify':'run'
    const results=state==='run'?evaluate(rows,rules):[]
    const codes=state==='run'?Object.fromEntries(['in','out','unknown'].map(s=>
      [s,sorted(results.filter(r=>r.status===s).map(r=>r.code))])):null
    return {state,mode:parsed.mode,scope,rules,issues,codes}
  }
  return {call,asOf:source.asOf,n:all.length}
}

const pct=(a,b)=>b?a+'/'+b+'（'+(100*a/b).toFixed(1)+'%）':'—'
const cell=x=>String(x??'').replaceAll('&','&amp;').replaceAll('|','&#124;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replace(/[\r\n]+/g,' ')
const table=(header,lines)=>[header,header.map(()=>'---'),...lines]
  .map(line=>'| '+line.map(cell).join(' | ')+' |').join('\n')
const ids=list=>list.filter(r=>!r.ok).map(r=>r.id).join('、')||'无'
function markdown({regression,book,lock,asOf,n,stats:s,rows}){
  const aggregate=list=>{
    const a=summarize(list)
    return [pct(a.hits,a.n),a.wrong,a.refused,a.leaks,a.context,a.other,a.errors,ids(list)]
  }
  const metrics=[
    ['整句命中率',pct(s.hits,s.n),'所有题目均计入分母'],
    ['可执行题覆盖率',pct(s.covered,s.eligible),'可执行请求中产出草稿的比例，含错译'],
    ['输出精确率',pct(s.correct,s.emitted),'所有草稿中完全命中的比例，分母含错译与误放'],
    ['应拦题误放率',pct(s.leaks,s.guarded),'已送达且返回状态的应澄清或合规题中，仍给出可执行草稿的比例'],
    ...grouped(rows,'expected').map(([key,list])=>[stateLabel[key]+'题命中率',pct(list.filter(x=>x.ok).length,list.length),'失分编号 '+ids(list)])
  ]
  return [
    regression?'# 原 72 题 · 修复后同卷回归':'# 发布版 · 新题首次盲测',
    regression?'本轮使用已见过的 72 条原始输入与标签，按原编号复测。开发过程已接触首轮结果，分数仅用于检查修复和回退。原始结果请查阅 [初版盲测](BLIND.md)，新题见 [发布版首测](FINAL.md)。':
      '本轮使用新编合成题，保留每道题及标签。评测前核验出题方提供的题本指纹，并锁定网页模块、评分脚本与两份快照。原有 72 题的修复后成绩另列在 [同卷回归](RETEST.md)。',
    '评测调用网页默认入口 compileIntent，复用初版 grade 和 summarize。样本为截至 '+asOf+' 的 '+n+' 家公司。本轮不调用可选生成模型。测试语料不代表实际用户分布，不能从结果推导收益或市场表现。',
    '## 结果',
    table(['指标','实测','解释'],metrics),
    table(['题组','严格命中率','错译','拒识','误放','上文失败','阻断类别不符','异常','失分题号'],
      [['全部',...aggregate(rows)],...grouped(rows,'category').map(([g,list])=>[g,...aggregate(list)])]),
    '## 计分规则',
    '每题从空策略开始。追问先执行上文，传递已生成的规则与范围。上文无法执行时整题失分，不跳过前提直接给下一问计分。可执行题需完成范围处理、阈值校准、冲突校验及确定性筛选，合法空名单也算已生成草稿。',
    '按字段、运算符与数值精确核对完整条件集，保留重复和端点差异，忽略顺序。auto 只接受待确认的隐含分位建议。行业纳入及排除集合、编辑模式均须符合预期。澄清与合规阻断分开判分，异常计错。哈希用于复核文本一致性，不能单独证明实验隔离。',
    '## 逐题记录',
    table(['编号','类别','原话','期望','实际','判分','原因或标注依据'],rows.map(r=>[r.id,r.category,
      r.before?'上文「'+r.before+'」 追问「'+r.text+'」':r.text,r.target,r.actual,r.kind,r.reason||r.why])),
    '## 复核',
    '在仓库根目录使用 Node.js 22 或更高版本。输入题本按 JSON.stringify 紧凑序列化。源码及快照按 UTF-8 读取，移除起始 BOM，换行统一 LF。原始首测通过临时目录恢复旧版模块和旧版评分器。',
    '    node scripts/verify-first.mjs\n    node scripts/final-eval.mjs '+(regression?'--regression ':'')+'--check\n    node scripts/final-eval.mjs '+(regression?'--regression ':'')+'--json',
    table(['文件','SHA-256'],[[book,lock.questions],...Object.entries(lock.files)])
  ].join('\n\n')+'\n'
}

async function main(argv){
  const regression=argv[0]==='--regression'
  const [cmd,...args]=regression?argv.slice(1):argv
  assert.ok(regression?[undefined,'--check','--json'].includes(cmd):['--freeze','--first','--check','--json'].includes(cmd),
    '支持 --regression [--check|--json]、--freeze HASH、--first、--check、--json')
  const book=regression?initialBook:finalBook, file=regression?retest:output
  if(cmd==='--freeze'){
    assert.ok(args.length===1 && /^[a-f0-9]{64}$/i.test(args[0]),'请提供出题方的 SHA-256')
    assert.ok(!fs.existsSync(path(manifest))&&!fs.existsSync(path(file)),'冻结记录或首测报告已存在')
  }else assert.equal(args.length,0)
  const cases=allCases(book),lock=lockFor(cases)
  if(regression){
    const initial=allCases('tests/blind-lock.json')
    assert.equal(cases.length,72)
    assert.equal(lock.questions,initial.questions,'原始 72 题输入或标签发生变化')
    for(const f of ['scripts/blind.mjs','public/snapshot.json','public/extension.json'])
      assert.equal(lock.files[f],initial.files[f],'原始评分器或样本已变更 '+f)
  }else if(cmd==='--freeze'){
    assert.equal(lock.questions,args[0].toLowerCase(),'出题人提供的题本指纹不一致')
    validate(cases,regression)
    fs.writeFileSync(path(manifest),JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
    console.log('未运行任何问句。冻结 '+cases.length+' 题与 '+Object.keys(lock.files).length+' 份文件。题本 SHA-256 '+lock.questions)
    return
  }else{
    assert.deepEqual(lock,allCases(manifest),'正式题本、评分器、快照或网页模块与冻结版本不符')
    assert.equal(fs.existsSync(path(file)),cmd!=='--first','未首测时先用 --first，首测已存在时请用 --check')
  }
  validate(cases,regression)
  const {call,asOf,n}=await prepare()
  const rows=cases.map((c,i)=>({...c,id:(regression?'B':'F')+String(i+1).padStart(2,'0'),...grade(c,call)}))
  const result={regression,book,lock,asOf,n,rows,stats:summarize(rows)}
  const md=markdown(result)
  assert.deepEqual(lockFor(allCases(book)),lock,'评估中输入发生变更，停止写入')
  if(regression&&!cmd)fs.writeFileSync(path(file),md)
  else if(cmd==='--first')fs.writeFileSync(path(file),md,{flag:'wx'})
  else assert.ok(md===read(file),'当前计算结果与报告不一致')
  console.log(cmd==='--json'?JSON.stringify(result,null,2):md.split('## 计分规则')[0])
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main(process.argv.slice(2))
