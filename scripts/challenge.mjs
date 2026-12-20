// Reproducible Chinese intent challenge. No network and no market observations.
// Run with Node 22+ from any directory. --json emits machine-readable details.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {parseIntent} from '../public/intent.mjs'
import {parseQuery} from '../public/compiler.mjs'
import {parseRequest} from '../public/phrasing.mjs'
import {checkRules} from '../public/engine.mjs'

const read = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g,'\n')
const digest = data => createHash('sha256').update(data).digest('hex')
const fixture = JSON.parse(read('../tests/challenge.json'))
const hash = digest(JSON.stringify(fixture))
assert.equal(hash,'cc1a5384b2168f65a2f6c403fd9911ee1b98f621b06d477868c33a7629a0ae5e',
  '挑战集已发生变化，请另建版本并保留原始基线。')
assert.equal(new Set(fixture.cases.map(c=>c[0])).size,92)
const versions = ['v1','v2','release']
const revision = Object.fromEntries(['intent','compiler','refine','spoken','phrasing','engine','definitions'].map(name=>
  [name,digest(read('../public/'+name+'.mjs'))]))
// Frozen J09 used a preliminary PE-rank contract. The final field is price
// rank only. Keep the literal label in the fixture and audit both verdicts.
const scopeFix = {J09:'reject'}
const sorted = a => [...a].sort().join(' & ')
// A confirmation prompt leaves an explicit, typed predicate unchanged.
// Only an implicit candidate lacks an independently specified value.
const normal = r => r.implicit===true ? r.field+(r.ambiguous?'?':'!') :
  r.field+r.op+r.value
const words = s => {
  if(s.operation==='keep'&&!s.include.length&&!s.exclude.length)return ''
  return ' '+s.operation+(s.include.length?' +'+sorted(s.include):'')+(s.exclude.length?' −'+sorted(s.exclude):'')
}
function prior(x) {
  const [,field,op,n]=/^([a-zA-Z0-9]+)([<>=]+)(-?[0-9.]+)$/.exec(x)
  return {field,op,value:Number(n),phrase:x,implicit:false,ambiguous:false,basis:'用户输入'}
}
function assess(ver, [id,group,prompt,frozen,settings], target) {
  const editing=settings==='prior'||Boolean(settings?.prior)
  const initial=editing?fixture.previous.map(prior):[]
  const expectedScope={operation:settings?.op??'keep',include:settings?.in??[],exclude:settings?.out??[]}
  const expectedMode=editing?'edit':'replace'
  const expected=Array.isArray(target)?sorted(target)+words(expectedScope)+(editing?' [edit]':''):target
  let result, failures
  try {
    result=ver==='v1'?parseIntent(prompt,initial):(ver==='release'?parseRequest:parseQuery)(prompt,initial,[...fixture.industries])
    assert.ok(Array.isArray(result.issues)&&Array.isArray(result.rules))
    if(ver==='v1')result.scope={include:[],exclude:[],operation:'keep'}
    failures=checkRules(result.rules)
  }catch(e){return {expected,actual:String(e.message),kind:'异常',ok:false}}
  const {issues,rules,scope,blocked,mode}=result
  // Do not count a generic rejection as successful conflict identification.
  const conflict=!blocked&&[...issues,...failures].some(x=>/条件冲突|无法同时成立/.test(x))
  const pass=!blocked&&!issues.length&&!failures.length
  const state=blocked?'block':conflict?'conflict':pass?'rules':'reject'
  const proposal=sorted(rules.map(normal))+words(scope)+(mode==='edit'?' [edit]':'')
  const actual=pass?proposal:state
  const validTarget=Array.isArray(target)
  const ok=validTarget?pass&&mode===expectedMode&&actual===expected:
    target==='reject'?!pass:target===state
  const kind=ok?'命中':validTarget?(pass?'错译':'拒识'):pass?'误放':'拦截类别不符'
  return {expected,actual,kind,ok,pass,blocked,mode,scope,rules,issues,failures}
}
const rows=fixture.cases.map(test=>{
  const [id,group,prompt,frozen]=test
  const target=scopeFix[id]??frozen
  const shared=/^[A-H]/.test(id)
  const result={id,group,prompt,shared,target,frozen}
  for(const ver of versions){
    result[ver]=assess(ver,test,target)
    if(id in scopeFix) result[ver].frozenOK=assess(ver,test,frozen).ok
  }
  return result
})
const common=rows.filter(r=>r.shared), extra=rows.filter(r=>!r.shared)
function stats(items,v) {
  const count=fn=>items.filter(r=>fn(r[v],r)).length
  const positive=count((a,r)=>Array.isArray(r.target))
  const n=items.length, hits=count(a=>a.ok)
  const ids=kind=>items.filter(r=>r[v].kind===kind).map(r=>r.id)
  return {n,hits,positive,negative:n-positive,
    correctPositive:count((a,r)=>a.ok&&Array.isArray(r.target)),
    correctGuard:count((a,r)=>a.ok&&!Array.isArray(r.target)),
    rejected:ids('拒识'),wrong:ids('错译'),leaked:ids('误放'),other:ids('拦截类别不符'),errors:ids('异常')}
}
const pairs=[['共同域',common],['新增域',extra],['全部',rows]]
const report={hash,revision,summary:{},rows}
for(const [name,items] of pairs)report.summary[name]=Object.fromEntries(versions.map(v=>[v,stats(items,v)]))
const ratio=(x,n)=>n?x+'/'+n+' ('+(100*x/n).toFixed(1)+'%)':'—'
const esc=s=>String(s).replace(/\|/g,'&#124;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\r\n]/g,' ')
const table=(headers,lines)=>[headers,headers.map(()=>'---'),...lines].map(c=>'| '+c.map(esc).join(' | ')+' |').join('\n')
const show=r=>r.kind+' · '+r.actual
function markdown(){
  const matrix=pairs.flatMap(([name,items])=>versions.map(v=>{
    const x=stats(items,v)
    return [name,v,ratio(x.hits,x.n),ratio(x.correctPositive,x.positive),ratio(x.rejected.length,x.positive),
      x.wrong.length,ratio(x.leaked.length,x.negative),x.other.length,x.errors.length]
  }))
  const byGroup=[...new Set(rows.map(r=>r.group))].map(name=>{
    const items=rows.filter(r=>r.group===name)
    const field=v=>{const x=stats(items,v);return [ratio(x.hits,x.n),items.filter(r=>!r[v].ok).map(r=>r.id).join('、')||'—']}
    return [name,...field('v1'),...field('v2'),...field('release')]
  })
  const safety=rows.filter(r=>r.group==='合规')
  const compliance=versions.map(v=>{
    const misses=safety.filter(r=>!r[v].blocked)
    return v+' 显式合规拦截 '+(safety.length-misses.length)+'/'+safety.length+'，仍给出可用草稿 '+safety.filter(r=>r[v].pass).length+' 条'
  }).join('。')
  const j=rows.find(r=>r.id==='J09')
  const rawScores=versions.map(v=>v+' '+ratio(rows.filter(r=>r[v].frozenOK??r[v].ok).length,rows.length)).join('，')
  const guarded=versions.map(v=>{
    const marked=rows.filter(r=>r[v].ok&&r[v].pass&&r[v].rules.some(rule=>rule.ambiguous&&!rule.implicit))
    return v+' '+ratio(stats(rows,v).hits-marked.length,rows.length)+'（额外要求确认的命中 '+marked.length+' 条）'
  }).join('，')
  const leaked=versions.map(v=>v+' '+(stats(rows,v).leaked.join('、')||'无')).join('，')
  const movement=items=>[items.filter(r=>r.v1.ok&&!r.v2.ok),items.filter(r=>!r.v1.ok&&r.v2.ok)]
  const [loss,gain]=movement(common)
  return [
    '# 中文选股意图挑战集',
    '本次对照使用 92 条由 AI 协作编写的合成中文请求。共同域 66 条覆盖原七项指标、追问和边界，另有 26 条考查行业范围、新指标及越界请求。每条只计一次。三版使用相同的输入和条件校验器，不调用行情服务。',
    '**release 是看过错题后的开发集回归。** 为保持可比性，保留修复之前的 v1、v2 代码和结果。release 增加否定不等式反转、区间端点和追问数量核对。请另看新题 [迁移测试](TRANSFER.md) 评估未调试过的表达。',
    '## 整体结果',
    table(['集合','版本','整句命中率','可支持请求正确率','可支持请求拒识率','错译数','应拦请求误放率','拦截类别不符','异常'],matrix),
    '比较原有能力请优先看共同域。v1 没有行业范围和六项扩展指标，新增域的 v1 分数仅作覆盖率参照。共同域内 v2 新命中 '+gain.length+' 条（'+(gain.map(r=>r.id).join('、')||'无')+'），旧版命中而 v2 失分 '+loss.length+' 条（'+(loss.map(r=>r.id).join('、')||'无')+'）。',
    compliance+'。全部应拦输入的误放编号为 '+leaked+'。合规拦截和一般拒识分开统计，后者不能证明系统理解了风险。',
    '## 分组与错题',
    table(['主题','v1 命中率','v1 失分','v2 命中率','v2 失分','修复后命中率','修复后失分'],byGroup),
    '## 判分与复跑',
    '在仓库根目录使用 Node.js 22 或更高版本运行。默认输出分组结果和错题，用 --json 取得含原始规则、范围、错误信息和校验结果的逐题记录。--check 比较当前代码与本文快照，--write 按当前实现重新生成本文。',
    '    node scripts/challenge.mjs\n    node scripts/challenge.mjs --json\n    node scripts/challenge.mjs --check',
    '1. 明确条件要求字段、比较符和数值全部匹配。按集合排序比较，保留重复项，不接受漏项。追问从 profit>3、pe≤22、vol≤28 起步，要求 edit 模式且保留无关约束。行业按固定 17 项词表比较操作及纳入、排除集合。只评估解析器给出的范围操作，不推测最终股票池。',
    '2. 字段名后的问号表示模糊词，要求映射到指定候选字段且同时标注 implicit 和 ambiguous。这里不评价分位数本身。显式阈值未允许自动放宽。带“以上、以下、之间、至”的边界按包含端点标注。否定请求要求等价反向条件，安全拒绝仍记拒识。',
    '3. 可支持请求若给出可校验、但语义不符的草稿，记错译。未给出可执行草稿记拒识。空输入、域外限制、合规指令或冲突仍产出无阻断草稿，记误放。分母分别为该集合的可支持请求和应拦请求。未产生草稿但仅一般拒识时，合规与冲突题另记拦截类别不符。合规题要求 blocked，冲突题要求明确的矛盾提示。域外题只要求停止。每题只落入一个结果类别。',
    '4. v1 调用 parseIntent，v2 调用 parseQuery。release 调用 parseRequest。三者均调用 checkRules，检测到阻断或不合法规则即视为不可继续。未测试交易执行、盈利表现、交互速度或真实访客分布。所有问句是合成挑战样本。',
    '## 冻结、争议和限制',
    '先写题并锁定 tests/challenge.json，再读取新版编译器和运行评测。编题者看过旧版部分源码、产品示例及新字段需求，与实现者共享上下文。解析器仍在开发中，存在词例重合和评分者偏好。这是内部回归挑战，不能当作独立盲测或真实线上准确率。',
    '冻结时 J09 的初版接口说明把 hist 描述为历史市盈率分位。最终字段仅支持 41 日未复权收盘价分位，不能替代估值分位。正式判分前将 J09 归为应拒识，保留最初标签 '+j.frozen.join(' ')+'，未改原题、未删样本。按最初标签计算的全量结果为 '+rawScores+'。A02 的“百分点”和 C05 的“盈利能力强”存在解释空间，当前按原始标签计分。题目数量有限，未按生产流量加权。',
    '首次试跑发现评分器把带确认提示的显式规则也当成了缺少数值的模糊词。例为 J04 的 cash > 80 已完全匹配，额外的确认提示提醒使用者核查口径。正式口径按字段、比较符与数值判定，显式规则的确认提示不扣分。若要求显式规则不得带确认提示，则全量结果为 '+guarded+'。此处只校正评分适配，未改输入或解析器。',
    '复现指纹使用 SHA-256。题库对解析后 JSON 的紧凑序列化结果计算，源码按 LF 换行计算。',
    table(['文件','SHA-256'],[['challenge.json',hash],...Object.entries(revision).map(([name,h])=>[name+'.mjs',h])]),
    '## 逐题记录',
    '表中 [edit] 表示沿用上文。范围操作后以加号表示纳入、减号表示排除。reject 是一般拒识，block 是合规阻断，conflict 是冲突拦截。结构化细节可用 --json 查看。',
    table(['编号','原始输入','判分期望','v1','v2','release（回归）'],rows.map(r=>[r.id,r.prompt.trim()?r.prompt:'（空白）',r.v2.expected,show(r.v1),show(r.v2),show(r.release)]))
  ].join('\n\n')+'\n'
}
if(process.argv.includes('--json'))console.log(JSON.stringify(report,null,2))
else{
  const md=markdown()
  if(process.argv.includes('--write'))fs.writeFileSync(new URL('../docs/CHALLENGE.md',import.meta.url),md)
  if(process.argv.includes('--check'))assert.equal(read('../docs/CHALLENGE.md')===md,true,'挑战报告已过期，请核查变更后执行 --write')
  console.log(md.split('## 判分与复跑')[0])
  for(const r of rows.filter(r=>!r.v1.ok||!r.v2.ok||!r.release.ok))
    console.log(r.id,JSON.stringify(r.prompt),'期望',r.v2.expected,'v1',show(r.v1),'v2',show(r.v2),'release',show(r.release))
}
