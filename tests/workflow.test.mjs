import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {mergeSnapshot} from '../public/merge.mjs'
import {enrichUniverse, replay} from '../public/research.mjs'
import {evaluate,checkRules,diff} from '../public/engine.mjs'
import {calibrate,leaveOneOut,explainExclusions,stress} from '../public/analysis.mjs'
import {changeScope,unrestricted,inScope,recalibrate,cleanScope} from '../public/workflow.mjs'
import {understand} from '../public/refine.mjs'
import {playbackBody} from '../public/playback.mjs'

const read=n=>JSON.parse(readFileSync(new URL('../public/'+n+'.json',import.meta.url)))
const source=mergeSnapshot(read('snapshot'),read('extension'))
const rows=enrichUniverse(source)
const rules=calibrate(understand('经营改善、估值合理、走势相对稳定').rules,rows)
const results=evaluate(rows,rules)
test('48 家发布样本，完整名单与三种归因交叉检验',()=>{
  assert.deepEqual(rules.map(r=>r.value),[0,21.02,24.34])
  assert.deepEqual(results.filter(r=>r.status==='in').map(r=>r.code).sort(),
    '000333 600019 600036 600104 600660 600886 601166 601318 601398 600011 600585'.split(' ').sort())
  const s=stress(rows,rules)
  assert.deepEqual([s.total,s.core.length],[27,11])
  assert.deepEqual(leaveOneOut(rows,rules).map(d=>d.added.length),[8,2,8])
  assert.deepEqual(explainExclusions(results).map(c=>+c.credit.toFixed(4)),[15,6.5,15.5])
  const changed=evaluate(rows,rules.with(0,{...rules[0],field:'growth2'}))
  assert.deepEqual(diff(results,changed).removed.sort(),['600019','600104','600585','600886'])
})
test('复合口语经过范围解析、同业与缺失检查',()=>{
  const out=understand('帮我找一些最近两年盈利质量持续改善、现金流充裕、估值低于行业中位数，而且最近一个月没有明显放量下跌的公司，排除银行和地产',rules,rows)
  assert.deepEqual(out.issues,[])
  const scope=changeScope(unrestricted(),out.scope,out.mode==='edit')
  const subset=rows.filter(r=>inScope(r,scope))
  const run=evaluate(subset,calibrate(out.rules,subset))
  assert.equal(subset.length,44)
  assert.deepEqual(run.filter(r=>r.status==='in').map(r=>r.code),['600660'])
  assert.deepEqual(run.filter(r=>r.status==='unknown').map(r=>r.code),['600030'])
})
test('交互式范围语义保留或替换，显式值固定，分位数跟随样本',()=>{
  const scope=changeScope(unrestricted(),{operation:'replace',include:['家电'],exclude:[]},true)
  const enlarged=changeScope(scope,{operation:'add',include:['白酒'],exclude:[]},true)
  assert.equal(rows.filter(r=>inScope(r,enlarged)).length,9)
  assert.deepEqual(changeScope(enlarged,{operation:'keep'},false),unrestricted())
  assert.deepEqual(changeScope(enlarged,{operation:'keep'},true),enlarged)
  assert.throws(()=>cleanScope({include:'银行',exclude:[]}))
  const fixed=rules.with(2,{...rules[2],value:16,basis:'手动调整'})
  assert.deepEqual(recalibrate(fixed,rows.slice(0,24)).map(r=>r.value),[0,21.6,16])
})
test('回放先征求缩小范围同意，遇原始数据断档严格停止',()=>{
  const ctx={source,rules,rows}
  assert.match(playbackBody(ctx),/同意用 47 只可比样本回放/)
  assert.doesNotMatch(playbackBody(ctx),/策略净收益率/)
  assert.match(playbackBody(ctx,10,true),/策略净收益率 -2\.88%/)
  const faulty=structuredClone(source)
  faulty.rows[1].prior.open23=null
  assert.match(playbackBody({...ctx,source:faulty},10,true),/回放暂停/)
  const r=replay(source,rules,rows.filter(r=>r.eps>0).map(r=>r.code),10)
  assert.deepEqual([r.trades.length,...r.rules.map(x=>x.value)],[13,0,22.14,24.73])
  assert.deepEqual([r.gross,r.net,r.benchmarkNet,r.excess].map(v=>+v.toFixed(6)),[-2.685304,-2.879739,-0.522201,-2.357538])
})
test('离散次数、分位和同行溢价的物理边界',()=>{
  for(const [field,op,value] of [['events','>',20],['events','=',1.1],['events','<',0],['hist','>',100],['hist','=',0],['peer','<=',-100]])
    assert.ok(checkRules([{field,op,value}]).length)
  assert.ok(checkRules([{field:'events',op:'>',value:0},{field:'events',op:'<',value:1}]).length)
})
