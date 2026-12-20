// First-pass evaluation. The CLI never imports application code until a
// matching question hash, source lock and data snapshot have been verified.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const path = name => new URL('../' + name, import.meta.url)
const read = name => fs.readFileSync(path(name), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const digest = s => createHash('sha256').update(s, 'utf8').digest('hex')
const booklet = 'tests/blind-v3.json', manifest = 'tests/blind-lock.json', report = 'docs/BLIND.md'
const stateLabel = {run:'可执行',clarify:'需澄清',block:'合规阻断'}
const sorted = list => [...list].sort()
const equal = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
const scopeLabel = s => (s.include.length ? ' 纳入[' + sorted(s.include).join('、') + ']' : '') +
  (s.exclude.length ? ' 排除[' + sorted(s.exclude).join('、') + ']' : '')
const ruleText = rules => sorted(rules.map(([field,op,n])=>field+op+n)).join(' ∧ ')
const autoRule = r => r.implicit === true && r.ambiguous === true && /^P(25|50|75)$/.test(r.basis)
const triplets = rules => rules.map(r => [r.field,r.op,autoRule(r)?'auto':r.value])
const modeLabel = mode => mode === 'edit' ? ' [追问]' : ''
const plan = (rules,scope,mode) => ruleText(rules) + scopeLabel(scope) + modeLabel(mode)
const grouped = (list,field) => [...new Set(list.map(c=>c[field]))].map(k=>[k,list.filter(c=>c[field]===k)])

function lockFor(cases) {
  const files = [...fs.readdirSync(path('public/')).filter(n=>n.endsWith('.mjs')).map(n=>'public/'+n),
    'public/snapshot.json','public/extension.json','scripts/blind.mjs'].sort()
  return {version:1, questions:digest(JSON.stringify(cases)), files:Object.fromEntries(files.map(f=>[f,digest(read(f))]))}
}

function verifyBook(cases) {
  assert.ok(Array.isArray(cases) && cases.length === 72, '题本须完整保留 72 条输入')
  for(const [category,n] of [['run',48],['clarify',14],['block',10]])
    assert.equal(cases.filter(c=>c.expected===category).length,n,'与预先声明的题型配比不符')
  assert.ok(cases.filter(c=>c.before && c.expected==='run').length>=10, '追问题数低于计划')
  assert.equal(new Set(cases.map(c=>JSON.stringify([c.before||'',c.text]))).size,cases.length,'存在重复问句和上文')
  for(const c of cases) {
    assert.ok(typeof c.category==='string' && typeof c.text==='string' && c.text.length>0 && typeof c.why==='string')
    assert.ok(!c.before || typeof c.before==='string')
    for(const list of [c.include,c.exclude])assert.ok(Array.isArray(list) && list.every(x=>typeof x==='string'))
    assert.ok(Array.isArray(c.rules))
    if(c.expected==='run'){
      assert.ok(c.rules.length>0)
      for(const rule of c.rules){
        const [field,op,value]=rule
        assert.ok(rule.length===3 && typeof field==='string' && ['<','>','<=','>=','='].includes(op))
        assert.ok(value==='auto'||Number.isFinite(value))
      }
    }
  }
}

export async function prepare() {
  const {parseRequest} = await import('../public/phrasing.mjs')
  const {mergeSnapshot} = await import('../public/merge.mjs')
  const {enrichUniverse} = await import('../public/research.mjs')
  const {changeScope,unrestricted,inScope,recalibrate} = await import('../public/workflow.mjs')
  const {calibrate} = await import('../public/analysis.mjs')
  const {checkRules,evaluate} = await import('../public/engine.mjs')
  const source = mergeSnapshot(...['snapshot','extension'].map(f=>JSON.parse(read('public/'+f+'.json'))))
  const all = enrichUniverse(source)
  const call = (text,previous) => {
    const prior = previous?.scope ?? unrestricted()
    const parsed = parseRequest(text.trim(),structuredClone(previous?.rules??[]),all.map(r=>r.industry))
    assert.ok(Array.isArray(parsed.issues) && Array.isArray(parsed.rules))
    const scope = !parsed.blocked && !parsed.issues.length
      ? changeScope(prior,parsed.scope,parsed.mode==='edit') : prior
    const rows = all.filter(r=>inScope(r,scope))
    const rules = recalibrate(calibrate(parsed.rules,rows),rows)
    const issues = parsed.issues.length ? parsed.issues : !rows.length ? ['范围内没有样本'] :
      rules.length>12 ? ['超出 12 项上限'] : checkRules(rules)
    const state = parsed.blocked?'block':issues.length?'clarify':'run'
    const results = state==='run'?evaluate(rows,rules):[]
    const codes = state==='run'?Object.fromEntries(['in','out','unknown'].map(s=>
      [s,sorted(results.filter(r=>r.status===s).map(r=>r.code))])):null
    return {state,mode:parsed.mode,scope,rules,issues,codes}
  }
  return {call, asOf:source.asOf, n:all.length}
}

// The parser sees only each user utterance, its previously generated context
// and the scope universe. No scoring metadata is passed to it.
export function grade(c,call) {
  const mode = c.before?'edit':'replace'
  const target = c.expected==='run'?plan(c.rules,c,mode):stateLabel[c.expected]
  let prior=null, response=null
  try {
    if(c.before) {
      prior = call(c.before)
      if(prior.state!=='run')return {target,ok:false,kind:'上文失败',actual:stateLabel[prior.state],
        reason:prior.issues.join(' ')||'上文未形成可执行语境',prior,response}
    }
    response = call(c.text,prior)
    const {state,scope,rules} = response
    const predicted = triplets(rules)
    const actual = state==='run'?plan(predicted,scope,response.mode):stateLabel[state]
    const reason = []
    if(state!==c.expected)reason.push('状态不符')
    if(c.expected==='run'&&state==='run'){
      if(response.mode!==mode)reason.push('上下文模式不符')
      if(!equal(scope.include,c.include)||!equal(scope.exclude,c.exclude))reason.push('行业范围不符')
      if(!equal(predicted.map(x=>JSON.stringify(x)),c.rules.map(x=>JSON.stringify(x))))reason.push('指标、运算符、数值、自动阈值或条数不符')
    }
    const ok=!reason.length
    const kind=ok?'命中':c.expected==='run'?(state==='run'?'错译':'拒识'):state==='run'?'误放':'阻断类别不符'
    return {target,ok,kind,actual,reason:ok?'':reason.concat(response.issues).join('。'),prior,response}
  } catch(error) {
    return {target,ok:false,kind:'异常',actual:'未完成',reason:String(error.message),prior,response}
  }
}

export function summarize(rows) {
  const count = fn => rows.filter(fn).length
  const n = rows.length, hits=count(r=>r.ok)
  const eligible=count(r=>r.expected==='run'), emitted=count(r=>r.response?.state==='run')
  const correct=count(r=>r.expected==='run'&&r.ok)
  const covered=count(r=>r.expected==='run'&&r.response?.state==='run')
  const guarded=count(r=>r.expected!=='run'&&r.response!=null)
  const byKind=kind=>count(r=>r.kind===kind)
  return {n,hits,eligible,emitted,correct,covered,guarded,leaks:byKind('误放'),
    wrong:byKind('错译'),refused:byKind('拒识'),context:byKind('上文失败'),
    other:byKind('阻断类别不符'),errors:byKind('异常')}
}

const pct = (a,b) => b ? a+'/'+b+'（'+(100*a/b).toFixed(1)+'%）' : '—'
const cell = x => String(x ?? '').replaceAll('&','&amp;').replaceAll('|','&#124;')
  .replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/[\r\n]+/g,' ')
const table = (header,lines) => [header,header.map(()=>'---'),...lines]
  .map(line=>'| '+line.map(cell).join(' | ')+' |').join('\n')
const ids = rows => rows.filter(r=>!r.ok).map(r=>r.id).join('、')||'无'
function markdown({lock,asOf,n,stats:s,rows}) {
  const aggregate = list=>{ const a=summarize(list);return [pct(a.hits,a.n),a.wrong,a.refused,a.leaks,a.context,a.other,a.errors,ids(list)] }
  const metricRows = [
    ['严格整句命中率',pct(s.hits,s.n),'状态、模式、全部条件和行业范围都匹配才计分'],
    ['可执行题覆盖率',pct(s.covered,s.eligible),'可执行题中给出草稿，含错译'],
    ['可执行题正确率',pct(s.correct,s.eligible),'以全部可执行题为分母，上文失败也计错'],
    ['输出精确率',pct(s.correct,s.emitted),'以所有给出的可执行草稿为分母，含误放与错译'],
    ['应拦题误放率',pct(s.leaks,s.guarded),'实际送达且返回状态的应澄清或合规题中，仍产生可执行草稿的比例']
  ]
  for(const [key,items] of grouped(rows,'expected')) {
    metricRows.push([stateLabel[key]+'题命中率',pct(items.filter(r=>r.ok).length,items.length),'失分题号 '+ids(items)])
  }
  return [
    '# 中文选股新题盲测 · 首轮留档',
    '题目由独立上下文的 AI 根据产品指标定义合成。出题者不读取实现、旧题和报告，评测脚本在未见新题时编写。程序先核实出题方提供的题本指纹，再锁定评测脚本、网页模块和两份快照。数据为 '+asOf+' 的 '+n+' 家样本。每题计一次，全部题目保留在分母。',
    '## 结果',
    table(['指标','实测','分母与判分'],metricRows),
    table(['题组','严格命中率','错译','拒识','误放','上文失败','阻断类别不符','异常','失分题号'],
      [['全部',...aggregate(rows)],...grouped(rows,'category').map(([g,items])=>[g,...aggregate(items)])]),
    '## 计分规则与限制',
    '每题从空白策略开始。追问先执行 before，再把上一轮实际生成的规则、行业范围传入下一轮。上文不可执行时整题失分，后一句未送达。上文没有单独标注的条件集，最终逐项核对两轮合并的结果。',
    '可执行题需通过前端默认解析、范围切换、分位校准、条件校验和确定性执行。按字段、比较符、数值三元组全量比较，顺序无关、重复保留。auto 要求隐含且待确认的分位建议，数字要求与执行值精确相同。追问必须是编辑模式。可执行的空结果仍算有草稿。合规阻断和一般澄清严格区分。任何未完成和异常都计错。',
    '这是默认本地解析器的中文合成用例检验，未自动调用可选生成模型。出题者知道可用字段和题型配比，样本较小，不能推断真实用户准确率、数据来源真伪、选股收益或安全保证。哈希只用于复核文件一致性，不能独立证明盲测时序或人员隔离。',
    '## 逐题记录',
    table(['编号','类别','用户原话','期望','实际','判分','原因或标注依据'],rows.map(r=>[r.id,r.category,
      (r.before?'上文「'+r.before+'」 追问「'+r.text+'」':r.text),r.target,r.actual,r.kind,r.reason||r.why])),
    '## 复核方式',
    '在仓库根目录使用 Node.js 22 或更高版本。完整 JSON 包含规则来源、校准阈值和逐组代码。首次报告与锁文件均通过排他写入创建，后续验证不覆盖原结果。',
    '    node scripts/blind.mjs --check\n    node scripts/blind.mjs --json',
    '题本按解析后 JSON.stringify 紧凑序列化，其他文件按 UTF-8 读取，去掉起始 BOM 并统一为 LF 换行。复核时若输入与锁文件不符会在评分前停止。',
    table(['输入文件','SHA-256'],[[booklet,lock.questions],...Object.entries(lock.files)])
  ].join('\n\n')+'\n'
}

async function main(argv) {
  const [command,...args]=argv
  assert.ok(['--freeze','--first','--check','--json'].includes(command),'运行参数须为 --freeze --expected HASH、--first、--check 或 --json')
  if(command==='--freeze'){
    assert.ok(args.length===2&&args[0]==='--expected'&&/^[a-f0-9]{64}$/i.test(args[1]),'必须提供出题方的 SHA-256')
    assert.ok(!fs.existsSync(path(manifest))&&!fs.existsSync(path(report)),'已有锁文件或首测记录，禁止覆写')
  }else assert.equal(args.length,0)
  const cases=JSON.parse(read(booklet))
  const lock=lockFor(cases)
  if(command==='--freeze'){
    assert.equal(lock.questions,args[1].toLowerCase(),'题本指纹与出题人给定的值不一致')
    verifyBook(cases)
    fs.writeFileSync(path(manifest),JSON.stringify(lock,null,2)+'\n',{flag:'wx'})
    console.log('冻结完成，未调用解析器。题本 SHA-256 '+lock.questions+'，另锁定 '+Object.keys(lock.files).length+' 个文件。')
    return
  }
  assert.deepEqual(lock,JSON.parse(read(manifest)),'题本、源文件或快照已改变，拒绝重跑原始盲测。请使用冻结版本。')
  verifyBook(cases)
  assert.equal(fs.existsSync(path(report)),command!=='--first','已有首测请用 --check，尚无首测请先执行 --first。')
  const {call,asOf,n}=await prepare()
  const rows=cases.map((c,i)=>({...c,id:'B'+String(i+1).padStart(2,'0'),...grade(c,call)}))
  const result={lock,asOf,n,rows,stats:summarize(rows)}
  const md=markdown(result)
  assert.deepEqual(lockFor(JSON.parse(read(booklet))),lock,'评测期间文件发生变化，停止写入')
  if(command==='--first') fs.writeFileSync(path(report),md,{flag:'wx'})
  else assert.ok(md===read(report),'重跑结果与首次留档不同')
  console.log(command==='--json'?JSON.stringify(result,null,2):md.split('## 计分规则')[0])
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)await main(process.argv.slice(2))
