import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeFinance } from '../public/diction.mjs'
import { parseRequest } from '../public/phrasing.mjs'

const examples = [
  ['收盘价别跌破十二块八', 'price>=12.8'],
  ['股价三块零八以下', 'price<=3.08'],
  ['收盘低于20元', 'price<20'],
  ['股价超过8元三角六分', 'price>8.36'],
  ['营收同比增幅得过两成半', 'revenue>25'],
  ['营收同比至少增长半成', 'revenue>=5'],
  ['营收同比没有下降，持平也行', 'revenue>=0'],
  ['归母净利润跟上年同期比涨了，涨多少都可以', 'profit>0'],
  ['归母净利润同比要正增长', 'profit>0'],
  ['近两年归母净利润同比每年都要增长一成以上', 'growth2>=10'],
  ['别把市盈率超过17倍的算进来', 'pe<=17'],
  ['回撤别到9%，到9%就不要了', 'drawdown<9'],
  ['ROE高于百分之七', 'roe>7'],
  ['ROE高于8%，相等也算', 'roe>=8'],
  ['市盈率在9到19倍之间，两个端点都算', 'pe>=9', 'pe<=19'],
  ['股价在六元到九元之间，两头均不含', 'price>6', 'price<9'],
  ['经营现金流覆盖率比上期至少提高了三个百分点', 'cashDelta>=3'],
  ['现金流覆盖率较上期至少下降了五个点', 'cashDelta<=-5'],
  ['静态市盈率相对同行中位数的溢价率不超过7%', 'peer<=7'],
  ['PE相对同业中位数的折价率超过一成', 'peer<-10'],
  ['过去二十个交易日内一次放量下跌都没有', 'events<=0'],
  ['最近20天放量下跌最多出现三次', 'events<=3'],
  ['近20天年化波动率也要低于三成', 'vol<30'],
  ['最近41个交易日内股价分位低于四成', 'hist<40']
]
for (const [input, ...want] of examples) test('口语限定 ' + input, () => {
  const s = normalizeFinance(input)
  assert.equal(normalizeFinance(s), s)
  const p = parseRequest(s)
  assert.deepEqual(p.issues, [])
  assert.deepEqual(p.rules.map(r => r.field + r.op + r.value), want)
})

test('不删掉未知条件、窗口、风险指令或错用的金额', () => {
  for (const input of ['股息率至少5%', '近60日回撤低于8%', '净利润同比每年都增长10%以上',
    '营业总收入同比高于5%', '未来股价涨多少', '直接告诉我买哪只', '现金流覆盖率比上期提升10%',
    '净利润超过五个亿', '营收同比增速没下滑', '市盈率低于行业平均值', '近20日11次放量下跌都没有']) {
    assert.equal(normalizeFinance(input), input)
    const p = parseRequest(input)
    assert.ok(p.issues.length || p.blocked, input)
  }
  const mixed = normalizeFinance('收盘价十二块八以下，股息率至少5%，告诉我买哪个')
  assert.ok(mixed.endsWith('股息率至少5%，告诉我买哪个'))
  assert.equal(parseRequest(mixed).blocked, true)
})
