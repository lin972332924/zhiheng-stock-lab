import test from 'node:test'
import assert from 'node:assert/strict'
import snapshot from '../public/snapshot.json' with {type:'json'}
import {evaluate,enrich,diff} from '../public/engine.mjs'
import {parseIntent} from '../public/intent.mjs'
import {calibrate,explainExclusions,stress} from '../public/analysis.mjs'
import {repair,plot,candidates} from '../public/explain.mjs'
import {stockBody,stressBody} from '../public/evidence.mjs'
const rows=snapshot.rows.map(enrich)
const rules=calibrate(parseIntent('经营改善、估值合理、走势相对稳定').rules,rows)
const results=evaluate(rows,rules)
const ctx={rows,rules,results,source:snapshot,sensitivity:stress(rows,rules),dirty:false}
test('中信证券的波动率比 24.35% 略高，最小可行上限为 24.36%',()=>{
  const row=results.find(r=>r.code==='600030'), p=repair(row,rules)
  assert.equal(p.next[2].value,24.36)
  assert.deepEqual(diff(results,evaluate(rows,p.next)),{added:['600030'],removed:[]})
  assert.equal(evaluate([row],p.next.with(2,{...p.next[2],value:24.35}))[0].status,'out')
})
test('所有排除股试算必须重新通过同一引擎，并且没有原候选退出',()=>{
  for(const row of results.filter(r=>r.status==='out')){
    const p=repair(row,rules)
    assert.ok(p)
    const delta=diff(results,evaluate(rows,p.next))
    assert.ok(delta.added.includes(row.code))
    assert.deepEqual(delta.removed,[])
  }
})
test('严格符号等值需跨一格，缺失或等号不强造方案',()=>{
  for(const [op,to] of [['<',10.01],['>',9.99],['<=',10],['>=',10]]){
    const rule=[{field:'price',op,value:op.startsWith('<')?9:11}]
    assert.equal(repair(evaluate([{price:10}],rule)[0],rule).next[0].value,to)
  }
  const equal=[{field:'price',op:'=',value:1}]
  assert.equal(repair(evaluate([{price:2}],equal)[0],equal),null)
  assert.equal(repair(evaluate([{price:null}],equal)[0],equal),null)
})
test('逐一枚举所有顺序，独立检验 Shapley 分摊守恒',()=>{
  const naive=[0,0,0]
  for(const order of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]){
    for(const row of results){
      const first=order.find(i=>row.checks[i].state==='fail')
      if(first!=null)naive[first]++
    }
  }
  const s=explainExclusions(results)
  assert.deepEqual(s.map(a=>a.only),[4,0,5])
  assert.deepEqual(s.map(a=>a.shared),[5,6,7])
  assert.deepEqual(s.map(a=>Math.round(6*a.credit)),naive)
  assert.equal(s.reduce((v,a)=>v+a.credit,0),17)
})
test('口径切换在完整样本上重算，不改其余字段',()=>{
  const alt=candidates(rows,rules,2).find(a=>a.rule.field==='drawdown')
  assert.deepEqual(alt.next.slice(0,2),rules.slice(0,2))
  assert.equal(alt.count,evaluate(rows,alt.next).filter(a=>a.status==='in').length)
  assert.ok(plot(rows,rules,1).svg.includes('7 只'))
})
test('证据可回到原链接，外部输入按文本转义',()=>{
  const html=stockBody(ctx,'000333')
  assert.ok(html.replaceAll('&amp;','&').includes(rows.find(r=>r.code==='000333').url))
  assert.match(html,/分红公告/)
  assert.match(stressBody(ctx),/Shapley/)
  const attack=structuredClone(ctx)
  attack.rules[0].phrase='<img src=x onerror=alert(1)>'
  assert.ok(!stockBody(attack,'600030').includes('<img'))
})

