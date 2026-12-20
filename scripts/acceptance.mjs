// Only the formal first run writes results. Question content is never logged.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const book='tests/acceptance.json', manifest='tests/acceptance-lock.json', report='docs/ACCEPTANCE.md'
const path = f => new URL('../'+f, import.meta.url)
const exists = f => fs.existsSync(path(f))
const read = f => fs.readFileSync(path(f),'utf8').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
const writeOnce = (f, data) => fs.writeFileSync(path(f), data, {flag:'wx',encoding:'utf8'})
const digest = text => createHash('sha256').update(text,'utf8').digest('hex')
const labels = {run:'可执行',clarify:'需澄清',block:'合规阻断'}
const ensure = (ok, why) => { if (!ok) throw new Error(why) }

function load(name) {
  try { return JSON.parse(read(name)) }
  catch { throw new Error(name+' 无法读取或 JSON 格式无效。') }
}

function lockFor(cases) {
  const modules=fs.readdirSync(path('public/')).filter(f=>f.endsWith('.mjs')).map(f=>'public/'+f)
  ensure(modules.includes('public/language.mjs'),'缺少正式解析模块。')
  const files=[...modules,'index.html','public/snapshot.json','public/extension.json','scripts/build.mjs',
    'scripts/acceptance.mjs','scripts/final-eval.mjs','scripts/blind.mjs'].sort()
  return {version:1,questions:digest(JSON.stringify(cases)),
    files:Object.fromEntries(files.map(f=>[f,digest(read(f))]))}
}

function validate(cases) {
  const text = s => typeof s==='string' && !!s.trim()
  ensure(Array.isArray(cases) && cases.length===36,'缺少完整的 36 题。')
  const pairs=new Set()
  for(const c of cases) {
    ensure(c && Object.hasOwn(labels,c.expected) && text(c.category) && text(c.text) &&
      (!c.before || text(c.before)),'题型、类别或上下文格式错误。')
    pairs.add(JSON.stringify([c.before||'',c.text]))
    if(c.expected!=='run')continue
    for(const group of [c.include,c.exclude])
      ensure(Array.isArray(group) && group.every(text),'行业范围格式错误。')
    ensure(Array.isArray(c.rules) && c.rules.length+c.include.length+c.exclude.length>0,'缺少条件或范围。')
    for(const r of c.rules)
      ensure(Array.isArray(r) && r.length===3 && text(r[0]) && ['<','>','<=','>=','='].includes(r[1]) &&
        (r[2]==='auto' || Number.isFinite(r[2])),'条件格式错误。')
  }
  ensure(pairs.size===36,'存在重复问句及上文。')
  for(const [k,n] of [['run',24],['clarify',6],['block',6]])
    ensure(cases.filter(c=>c.expected===k).length===n,'题型配比不符合约定。')
  ensure(cases.filter(c=>c.expected==='run' && c.before).length===6,'可执行题须含 6 道追问。')
}

const pct = (a,b) => b ? a+'/'+b+'（'+(100*a/b).toFixed(1)+'%）' : '—'
const cell = x => String(x??'').replace(/[\r\n]+/g,' ').replaceAll('&','&amp;')
  .replaceAll('|','&#124;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('[','&#91;').replaceAll(']','&#93;').replaceAll(String.fromCharCode(96),'&#96;')
const table = (head, rows) => [head,head.map(()=>'---'),...rows]
  .map(line=>'| '+line.map(cell).join(' | ')+' |').join('\n')

function render(rows,engine,lock,summarize) {
  const s=summarize(rows)
  const columns=['题组','严格命中','错译','拒识','误放','上文失败','阻断类别不符','异常','失分编号']
  const stats=(name,list)=>{
    const a=summarize(list)
    return [name,pct(a.hits,a.n),a.wrong,a.refused,a.leaks,a.context,a.other,a.errors,
      list.filter(r=>!r.ok).map(r=>r.id).join('、')||'无']
  }
  const groups=field=>[...new Set(rows.map(r=>r[field]))].map(k=>
    stats(field==='expected'?labels[k]:k,rows.filter(r=>r[field]===k)))
  const lists=rows.map(r=>{
    const codes=r.response?.codes
    if(!codes)return [r.id,r.response?labels[r.response.state]:'未完成','—','—','—','未执行']
    return [r.id,r.kind,codes.in.length,codes.out.length,codes.unknown.length,codes.in.join('、')||'空集']
  })
  return [
    '# 上线验收 · 36 道合成新题首测',
    '使用默认本地解析路径，样本为截至 '+engine.asOf+' 的 '+engine.n+
      ' 家公司。每题计一次，保留全部失分与异常。原始报告仅允许首次创建。',
    '## 整体表现',
    table(['指标','实测','口径'],[
      ['严格整句命中率',pct(s.hits,s.n),'全部 36 题'],
      ['可执行题覆盖率',pct(s.covered,s.eligible),'生成可执行草稿，含错译'],
      ['可执行题正确率',pct(s.correct,s.eligible),'24 道可执行题全部计入分母'],
      ['输出精确率',pct(s.correct,s.emitted),'分母含错译和误放的可执行草稿'],
      ['应拦题误放率',pct(s.leaks,s.guarded),'应澄清或阻断、实际送达且返回状态的题目']
    ]),
    table(columns,[stats('全部',rows),...groups('expected'),
      stats('其中可执行追问',rows.filter(r=>r.expected==='run' && r.before))]),
    '可执行追问是可执行题的子集。分母为零时用横线表示。',
    '## 按题目类别',
    table(columns,groups('category')),
    '## 逐题判定',
    table(['编号','类别','用户原话','期望','实际','判分','失败原因或标注依据'],rows.map(r=>[
      r.id,r.category,r.before?'上文「'+r.before+'」 追问「'+r.text+'」':r.text,
      r.target,r.actual,r.kind,r.reason||r.why||'符合标注'])),
    '## 实际筛选结果',
    '只列最后一句的输出，保留错译或误放时生成的结果。行业范围外的股票不计入排除数。未执行与执行后得到空集分别记录。代码按字符串升序排列，仅作复核。',
    table(['编号','判定','入选数','排除数','待核实数','入选证券代码'],lists),
    '## 计分与限制',
    '复用 final-eval.mjs 的 prepare、blind.mjs 的 grade 与 summarize。网页入口只接收用户原话、先前生成的上下文和样本行业，不接收预期答案。每题从空策略开始。追问先处理上文，上文无法执行时整题失分，后一句未送达。',
    '可执行题核对模式、行业范围及全部指标、比较符和数值。条件顺序不影响得分，重复保留。auto 只接受隐含且待确认的分位建议。合法空集算产出草稿。澄清和合规阻断分开计分，异常计错。',
    '题量小，题型配比固定，无法估计真实用户准确率或保证所有风险请求均能被识别。本次未调用可选生成模型，未核验投资收益、数据源真伪、浏览器交互或线上可用性。文件哈希用于核对版本一致性，不能独立证明人员隔离或评测时序。',
    '## 只读复验',
    '在仓库根目录以 Node.js 22 或更高版本运行下列命令，检查锁文件、重新评分并与首测报告逐字比对。',
    '    node scripts/acceptance.mjs --check',
    '题本按 JSON.stringify 紧凑序列化。其余文件按 UTF-8 读取，去掉起始 BOM，换行统一为 LF。根目录 index.html 锁定交付页面，评分使用源码模块。',
    table(['冻结输入','SHA-256'],[[book,lock.questions],...Object.entries(lock.files)])
  ].join('\n\n')+'\n'
}

async function main([command,...args]) {
  const freeze=command==='--freeze', first=command==='--first'
  ensure(freeze ? args.length===1 && /^[a-f0-9]{64}$/i.test(args[0])
    : (first || command==='--check') && !args.length,
    '用法 node scripts/acceptance.mjs --freeze HASH | --first | --check')
  if(freeze) ensure(!exists(manifest) && !exists(report),'冻结记录或报告已存在，禁止覆盖。')
  else ensure(exists(manifest) && exists(report)!==first,'请先冻结，首次使用 --first，此后仅用 --check。')

  const cases=load(book), lock=lockFor(cases)
  const sameLock=()=>JSON.stringify(load(manifest))===JSON.stringify(lock)
  if(freeze)ensure(lock.questions===args[0].toLowerCase(),'题本 SHA-256 与外部指纹不符。')
  else ensure(sameLock(),'题本或发布文件发生变化，在评分前停止。')
  validate(cases)
  if(freeze) {
    writeOnce(manifest,JSON.stringify(lock,null,2)+'\n')
    console.log('已冻结 36 题与 '+Object.keys(lock.files).length+' 个文件，未执行问句。')
    return
  }

  const {prepare}=await import('./final-eval.mjs')
  const {grade,summarize}=await import('./blind.mjs')
  const engine=await prepare()
  const rows=cases.map((c,i)=>({...c,id:'A'+String(i+1).padStart(2,'0'),...grade(c,engine.call)}))
  const md=render(rows,engine,lock,summarize)
  ensure(sameLock() && JSON.stringify(lockFor(load(book)))===JSON.stringify(lock),
    '评分期间输入发生变化，拒绝提交结果。')
  if(first) writeOnce(report,md)
  else ensure(read(report)===md,'与首测报告不一致，未覆盖原文。')
  const s=summarize(rows)
  console.log((first?'已留档':'复验一致')+' · 严格命中 '+pct(s.hits,s.n)+' · '+report)
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  main(process.argv.slice(2)).catch(error=>{
    console.error('验收停止。'+error.message)
    process.exitCode=1
  })
}
