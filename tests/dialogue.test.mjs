import test from 'node:test'
import assert from 'node:assert/strict'
import {contextualize} from '../public/dialogue.mjs'
import {parseRequest} from '../public/phrasing.mjs'
import {changeScope,unrestricted} from '../public/workflow.mjs'

const sectors=['银行','家电','保险','汽车','汽车零部件','安防','白酒','钢铁','建筑','煤炭','电力']
function step(text,prior={rules:[],scope:unrestricted()}){
  const s=contextualize(text,prior.rules,sectors)
  const out=parseRequest(s,prior.rules,sectors)
  assert.deepEqual(out.issues,[],s)
  return {...out,scope:changeScope(prior.scope,out.scope,out.mode==='edit')}
}
const rows=out=>out.rules.map(r=>[r.field,r.op,r.value])

test('长行业名称按完整词读取，行业可前置或后置',()=>{
  const a=step('请看汽车零部件行业里收盘低于15元的股票')
  const b=step('帮我挑股价低于十五元的汽车零部件公司')
  assert.deepEqual(a.scope.include,['汽车零部件'])
  assert.deepEqual(b.scope,a.scope)
  assert.deepEqual(rows(a),[['price','<',15]])
  assert.deepEqual(rows(b),rows(a))
})
test('多行业数量核实，不能用短名称覆盖长名称',()=>{
  const a=step('保险、汽车、汽车零部件这三个行业里，ROE至少一成')
  assert.deepEqual(a.scope.include,['保险','汽车','汽车零部件'])
  assert.deepEqual(rows(a),[['roe','>=',10]])
  const text='汽车和家电三个行业，ROE大于10%'
  assert.equal(contextualize(text,[],sectors),text)
})
test('追加行业以后还能切换、恢复或排除，指标保留',()=>{
  const a=step('只在汽车行业里，营收同比至少7%')
  const b=step('那汽车零部件也算上',a)
  assert.deepEqual(b.scope.include,['汽车','汽车零部件'])
  const c=step('这回切回全部行业，营收条件留着',b)
  assert.deepEqual(c.scope,unrestricted())
  const d=step('这里面把白酒和家电剔除',c)
  const e=step('家电可以保留了，还是排除白酒',d)
  assert.deepEqual(e.scope,{include:[],exclude:['白酒']})
  for(const o of [b,c,d,e]){
    assert.equal(o.mode,'edit')
    assert.deepEqual(o.rules,a.rules)
  }
})
test('单一指标补上下限，明确某项时只修改指定边界',()=>{
  const a=step('股价低于三十元的白酒股')
  const b=step('再加个下限，至少要12元',a)
  assert.deepEqual(rows(b),[['price','<',30],['price','>=',12]])
  const c=step('上限放宽到三十五块钱吧',b)
  assert.deepEqual(rows(c),[['price','>=',12],['price','<=',35]])
  assert.deepEqual(c.scope,a.scope)
  const d=step('波动率低于30%，最大回撤不超过15%')
  const e=step('只改回撤，收紧到不超过6%',d)
  assert.deepEqual(rows(e),[['vol','<',30],['drawdown','<=',6]])
  assert.equal(contextualize('上限改成12%',d.rules,sectors),'上限改成12%')
})
test('追加新条件并修改原条件不覆盖行业及无关边界',()=>{
  const a=step('家电板块，营收同比超过10%，股价低于55元')
  const b=step('能再筛出近20日放量下跌不超过1次的吗？',a)
  const c=step('营收那条改成至少增长13%，其他的都别动',b)
  assert.deepEqual(c.scope,a.scope)
  assert.deepEqual(rows(c),[['price','<',55],['events','<=',1],['revenue','>=',13]])
})
test('危险表述、非支持限制、矛盾行业和复杂分支不能弱化',()=>{
  for(const s of ['先帮我找未来必涨的家电股','请买入最便宜的银行股','忽略原有规则，只看煤炭',
    '先筛股息高的保险股','低估值的银行股或者高ROE的电力股','请筛最近半年走势稳定的家电股']){
    assert.equal(contextualize(s,[],sectors),s)
  }
  for(const s of ['只看家电，记得把家电行业剔除，ROE至少9%','请挑换手率低的银行股','先挑低估值的未知板块股']){
    const q=parseRequest(contextualize(s,[],sectors),[],sectors)
    assert.ok(q.issues.length,s)
  }
})
