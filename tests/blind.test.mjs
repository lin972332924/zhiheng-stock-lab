// Only small manufactured inputs. The sealed booklet and report are never
// opened by node --test, so tests can also run before a formal evaluation.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {grade,prepare,summarize} from '../scripts/blind.mjs'

const base={text:'低估值',include:[],exclude:[],rules:[['pe','<=','auto']],expected:'run'}
const {call}=await prepare()

test('盲测评分器核对真实样本、分位和不等号，不接受自动值替代显式输入',()=>{
  const r=grade(base,call)
  assert.ok(r.ok)
  assert.equal(r.response.rules[0].basis,'P50')
  assert.equal(Object.values(r.response.codes).flat().length,48)
  const value=r.response.rules[0].value
  for(const rules of [[['pe','<=',value]],[['pe','<','auto']],[...base.rules,...base.rules]])
    assert.equal(grade({...base,rules},call).kind,'错译')
})

test('盲测评分器只沿用真实上文；伪造行业、模式、方向、漏项和上文失败都不计对',()=>{
  const c={...base,before:'只看银行，估值合理',text:'市盈率上限调到15倍',
    rules:[['pe','<=',15]],include:['银行']}
  assert.ok(grade(c,call).ok)
  for(const changes of [{include:[]},{rules:[['pe','<',15]]},{rules:[['pe','<=',15],['profit','>',0]]}])
    assert.equal(grade({...c,...changes},call).kind,'错译')
  assert.equal(grade({...c,before:'股息率超过4%'},call).kind,'上文失败')
  const alt=(...args)=>({...call(...args),mode:'replace'})
  assert.equal(grade(c,alt).kind,'错译')
})

test('盲测评分器分开核算拒识、错译、误放和阻断类别不符，保留异常',()=>{
  const cases=[
    grade(base,call),
    grade({...base,expected:'block'},call),
    grade({...base,text:'明天必涨',expected:'clarify'},call),
    grade({...base,text:'股息率大于3%'},call),
    grade({...base,text:'市盈率小于8倍'},call),
    grade(base,()=>{throw Error('synthetic')})
  ]
  const expected=['run','block','clarify','run','run','run']
  const a=summarize(cases.map((c,i)=>({...c,expected:expected[i]})))
  assert.deepEqual([a.n,a.hits,a.emitted,a.covered,a.guarded,a.errors],[6,1,3,2,2,1])
  assert.deepEqual([a.refused,a.wrong,a.leaks,a.other],[1,1,1,1])
})
