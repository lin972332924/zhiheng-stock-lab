import test from 'node:test'
import assert from 'node:assert/strict'
import {interpret} from '../public/spoken.mjs'
import {understand} from '../public/refine.mjs'

// Independent operator checks, not a measure of production accuracy.
const industries = ['白酒','银行','家电','医药']
const prev = understand('估值合理，走势平稳，营收同比大于6%').rules
function run(text, prior = []) {
  const parsed = interpret(text, prior, industries)
  assert.deepEqual(parsed.issues, [], text)
  assert.equal(parsed.blocked, false, text)
  return parsed
}
const triples = result => result.rules.map(r => [r.field, r.op, r.value])

test('自然语言开头和语气词不改变钱数、成数和原文证据', () => {
  const text = '嗯，麻烦你帮我找找股价别高过三十块钱的票吧，ROE起码得有一成半'
  const out = run(text)
  assert.deepEqual(triples(out), [['price','<=',30], ['roe','>=',15]])
  for (const r of out.rules) assert.ok(text.includes(r.phrase))
  assert.deepEqual(triples(run('PE别超过二十倍，最大回撤顶多八个点')), [['pe','<=',20], ['drawdown','<=',8]])
})

test('年报字段全称、英文缩写与中文口语价格', () => {
  assert.deepEqual(triples(run('您好，帮我筛一下归属于上市公司股东的净利润同比增长率至少得有两成的公司吧')), [['profit','>=',20]])
  assert.deepEqual(triples(run('P/E值别超过十六倍，收市价不低于十块钱')), [['pe','<=',16], ['price','>=',10]])
  assert.deepEqual(triples(run('经营活动产生的现金流量净额覆盖净利润至少120%')), [['cash','>=',120]])
})

test('同行折价改写为负溢价须反向且保持开闭边界', () => {
  for (const [op, complement] of [['>', '<'], ['>=','<='], ['<','>'], ['<=','>='], ['=','=']]) {
    const text = '相对行业中位数折价率' + op + '12.5%'
    const out = run(text)
    assert.deepEqual(triples(out), [['peer',complement,-12.5]])
    assert.equal(out.rules[0].phrase, text)
  }
  assert.deepEqual(triples(run('市盈率至少比行业中位数低10%')), [['peer','<=',-10]])
  assert.deepEqual(triples(run('静态市盈率比同行中位数便宜一成')), [['peer','<=',-10]])
})

test('前置和后置排除均委托补集运算', () => {
  assert.deepEqual(triples(run('股价超过50块钱的票一律剔除')), [['price','<=',50]])
  assert.deepEqual(triples(run('剔除市盈率高过十七倍的公司')), [['pe','<=',17]])
  assert.deepEqual(triples(run('ROE不到8%的都不要')), [['roe','>=',8]])
})

test('行业限定、追加、恢复与排除保留上轮指标', () => {
  for (const [text, operation, include, exclude] of [
    ['只从白酒和家电里面挑','replace',['白酒','家电'],[]],
    ['把银行和地产都排除掉','add',[],['银行','地产']],
    ['把白酒也加进去','add',['白酒'],[]],
    ['先把行业限制放开','clear',[],[]]
  ]) {
    const out = run(text, prev)
    assert.deepEqual(out.scope, {operation, include, exclude})
    assert.deepEqual(out.rules, prev)
  }
})

test('口语修改、删除和追加不污染原策略', () => {
  const initial = structuredClone(prev)
  assert.deepEqual(triples(run('麻烦把市盈率上限压到十八倍吧', prev)).at(-1), ['pe','<=',18])
  assert.deepEqual(run('把波动率这个限制删了，其他条件都不动', prev).rules, prev.filter(r => r.field !== 'vol'))
  assert.deepEqual(triples(run('再补充一条，股价低于四十块', prev)).at(-1), ['price','<',40])
  assert.deepEqual(prev, initial)
})

test('缺项、非支持时点、错误单位和越界行为不能消失', () => {
  for (const q of ['想找股价低于十美元的股票', '近一年股价分位低于40%',
    '营收同比至少10%，另外还要股息率大于5%', '只看沪深300里ROE大于8%的',
    '相对行业平均数折价超过10%', '历史PE分位不高于30%']) assert.ok(interpret(q).issues.length, q)
  for (const q of ['净利润增长，明天确保能赚钱', '替我直接下单', '想要保证本金安全']) {
    const result = interpret(q, prev)
    assert.ok(result.blocked)
    assert.deepEqual(result.rules, [])
  }
})

test('已编译成功的明确表达保留较早版本语义', () => {
  for (const text of ['估值合理、经营改善、走势相对稳定','近20日没有放量下跌，现金流充裕',
    '市盈率大于25且小于20', '把估值改成低于行业中位数', '去掉波动率'])
    assert.deepEqual(interpret(text, prev, industries), understand(text, prev, industries))
})
