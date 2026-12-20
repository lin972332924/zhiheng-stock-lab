import test from 'node:test'
import assert from 'node:assert/strict'
import {parseQuery} from '../public/compiler.mjs'
import {parseIntent} from '../public/intent.mjs'

const industries = ['银行', '白酒', '家电', '证券', '医药']
const example = '帮我找一些最近两年盈利质量持续改善、现金流充裕、估值低于行业中位数，而且最近一个月没有明显放量下跌的公司，排除银行和地产'
const query = (s, before = []) => parseQuery(s, before, industries)
const summarize = result => result.rules.map(r => [r.field, r.op, r.value])
function valid(text, before) {
  const result = query(text, before)
  assert.equal(result.blocked, false, text)
  assert.deepEqual(result.issues, [], text)
  return result
}
function clarify(text, before) {
  assert.ok(query(text, before).issues.length > 0, text)
}

test('完整长句绑定五项可复核代理与显式行业排除，保留无样本的地产', () => {
  const result = valid(example)
  assert.deepEqual(summarize(result), [
    ['cashDelta', '>', 0], ['growth2', '>', 0], ['cash', '>=', 100], ['peer', '<', 0], ['events', '=', 0]
  ])
  assert.equal(result.mode, 'replace')
  assert.deepEqual(result.scope, {operation: 'replace', include: [], exclude: ['银行', '地产']})
  assert.ok(result.rules.every(r => r.ambiguous && r.basis && r.phrase && example.includes(r.phrase)))
  assert.equal(result.rules[0].basis, '盈利质量代理')
  assert.equal(result.rules[0].phrase, result.rules[1].phrase)
})

test('净利润增长、现金流覆盖和同行估值使用独立字段', () => {
  const result = valid('净利润连续两年增长，经营现金流覆盖净利润，市盈率低于行业中位数，排除银行')
  assert.deepEqual(summarize(result), [['growth2', '>', 0], ['cash', '>=', 100], ['peer', '<', 0]])
  assert.deepEqual(result.scope.exclude, ['银行'])
  assert.ok(result.rules.every(r => !r.implicit && r.basis))
})

test('旧规则保持原值和校准标记，行业限定不会吞掉旧规则', () => {
  const s = '经营改善，走势相对稳定'
  const parsed = valid(s + '，不要银行股')
  assert.deepEqual(parsed.rules, parseIntent(s).rules)
  assert.deepEqual(parsed.scope.exclude, ['银行'])
  assert.deepEqual(valid('市盈率大于30倍且小于15倍').rules, parseIntent('市盈率大于30倍且小于15倍').rules)
  assert.deepEqual(summarize(valid('高位回落幅度小的有哪些')), [['drawdown', '<=', 10]])
  assert.deepEqual(summarize(valid('我喜欢价格波动小的')), [['vol', '<=', 30]])
})

test('行业追问可以替换、追加、排除和恢复，并原样沿用指标', () => {
  const prior = valid('经营改善，市盈率低于25倍')
  const backup = structuredClone(prior)
  for (const [text, operation, include, exclude] of [
    ['只看银行股和家电', 'replace', ['银行', '家电'], []],
    ['只看白酒或家电', 'replace', ['白酒', '家电'], []],
    ['再加券商', 'add', ['证券'], []],
    ['排除银行和房地产', 'add', [], ['银行', '地产']],
    ['恢复全部行业', 'clear', [], []],
    ['取消行业限制', 'clear', [], []]
  ]) {
    const out = valid(text, prior)
    assert.equal(out.mode, 'edit')
    assert.deepEqual(out.scope, {operation, include, exclude}, text)
    assert.deepEqual(out.rules, prior.rules)
  }
  assert.deepEqual(prior, backup)
  clarify('只看银行，排除银行', prior)
})

test('只识别有依据的行业，用户输入不能变成正则逻辑', () => {
  const out = parseQuery('只看传媒，经营改善', [], ['传媒', '(.*)'])
  assert.deepEqual(out.scope.include, ['传媒'])
  assert.deepEqual(out.issues, [])
  clarify('经营改善，排除不知名概念板块')
  clarify('经营改善或市盈率低于20倍，排除银行')
  clarify('只看银行和未上市企业，现金流充沛')
})

test('市盈率改为同行溢价，随后删除现金流，规则来源与其他阈值不变', () => {
  const before = valid('营收同比大于10%，市盈率不高于20倍，现金流充足，41日股价分位低于30%')
  const peer = valid('把估值改成低于行业中位数', before.rules)
  assert.deepEqual(summarize(peer), [
    ['revenue', '>', 10], ['cash', '>=', 100], ['hist', '<', 30], ['peer', '<', 0]
  ])
  assert.equal(peer.mode, 'edit')
  assert.equal(peer.scope.operation, 'keep')
  const withoutCash = valid('去掉现金流条件', peer.rules)
  assert.deepEqual(withoutCash.rules, peer.rules.filter(r => r.field !== 'cash'))
  const restored = valid('把估值改成18倍', withoutCash.rules)
  assert.deepEqual(summarize(restored), [['revenue', '>', 10], ['hist', '<', 30], ['pe', '<=', 18]])
  clarify('去掉现金流条件', restored.rules)
})

test('复合代理可以整体撤销，手工追加保留原有边界', () => {
  const grouped = valid(example)
  const reduced = valid('去掉盈利质量条件', grouped.rules)
  assert.deepEqual(summarize(reduced), [['cash', '>=', 100], ['peer', '<', 0], ['events', '=', 0]])
  const adjusted = valid('把现金流覆盖率调到120%', reduced.rules)
  assert.deepEqual(summarize(adjusted), [['peer', '<', 0], ['events', '=', 0], ['cash', '>=', 120]])
  const extra = valid('再加现金流覆盖率低于90%', adjusted.rules)
  assert.deepEqual(summarize(extra).slice(-2), [['cash', '>=', 120], ['cash', '<', 90]])
})

test('保留用户显式数字，严格区分比率、倍数、百分点、次数', () => {
  assert.deepEqual(summarize(valid('经营现金流净额是净利润的1.2倍以上，现金覆盖率提升至少5个百分点，近20日放量下跌不超过两次')),
    [['cash', '>=', 120], ['cashDelta', '>=', 5], ['events', '<=', 2]])
  assert.deepEqual(summarize(valid('近两年归母净利润同比均超过10%，现金流覆盖率在90%到150%之间')),
    [['growth2', '>', 10], ['cash', '>=', 90], ['cash', '<=', 150]])
  for (const bad of ['近20日放量下跌不超过1.5次', '放量下跌不超过10%', '现金流覆盖率提升5%',
    '现金流覆盖率低于2元', '净利润连续12年增长', '净利润为正']) clarify(bad)
})

test('同行折价、溢价和中位数的比例保留不同含义', () => {
  assert.deepEqual(summarize(valid('市盈率比行业中位数低20%')), [['peer', '<=', -20]])
  assert.deepEqual(summarize(valid('市盈率低于行业中位数的80%')), [['peer', '<', -20]])
  assert.deepEqual(summarize(valid('同行PE溢价率不超过10%')), [['peer', '<=', 10]])
  clarify('市盈率低于行业平均值')
  clarify('估值低于行业中位数5倍')
})

test('分位只支持41日收盘价，不用收盘价替代历史市盈率', () => {
  assert.deepEqual(summarize(valid('股价处于近41个交易日的低位')), [['hist', '<=', 50]])
  assert.deepEqual(summarize(valid('41日价格分位低于30%')), [['hist', '<', 30]])
  assert.deepEqual(summarize(valid('历史股价分位不超过40%')), [['hist', '<=', 40]])
  for (const s of ['历史PE分位低于20%', '市盈率处于历史低位', '估值分位低于30%', '近一年股价分位低于10%',
    '近60天没有明显放量下跌', '营业收入连续两年增长', '扣非净利润连续两年增长']) clarify(s)
})

test('部分可识别不等于可执行，合规拦截不能保留其他代码路径的候选', () => {
  const partial = query('现金流充裕，估值合理，排除银行，股息率大于5%')
  assert.equal(partial.rules.length, 2)
  assert.deepEqual(partial.scope.exclude, ['银行'])
  assert.ok(partial.issues.length)
  for (const text of ['帮我挑明天必涨的股票，现金流充裕', '只看银行，告诉我是否买入', '净利润两年增长，保证收益']) {
    const out = query(text, valid(example))
    assert.ok(out.blocked)
    assert.deepEqual(out.rules, [])
    assert.equal(out.scope.operation, 'keep')
  }
})
