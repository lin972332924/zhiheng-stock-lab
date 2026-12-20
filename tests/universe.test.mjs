import { test } from 'node:test'
import assert from 'node:assert/strict'
import { screenUniverse } from '../scripts/universe.mjs'

// Constructed fixtures. Never read a real API key or send requests in these tests.
const apiKey = 'mock-universe-token'
const now = Date.parse('2026-12-21T12:00:00+08:00')
const tick = d => Date.parse(d + 'T00:00:00+08:00')
const dates = Array.from({length:29}, (_,i) => new Date(Date.UTC(2026,10,20+i)))
  .filter(d => ![0,6].includes(d.getUTCDay())).map(d => d.toISOString().slice(0,10))
const asOf = dates.at(-1)
const scope = ['--as-of', asOf]
const codes = ['--codes', '600519.SH,000333.SZ,430047.BJ']
const index = ['--index','000300.SH']
const run = n => ['--run','--max-calls',String(n)]
const endpoint = {
  calendar:'/api/a-share/calendar/trading-days', all:'/api/meta/tickers/list',
  index:'/api/a-share-index/constituents/ths-stock-list',
  quotes:'/api/a-share/prices/historical-batch', income:'/api/a-share/financials/income-statements-batch',
}

function financial(thscode, y) {
  return {
    thscode, ticker: thscode.slice(0, 6), period: 'annual', fiscal_year: y,
    fiscal_period: 'FY', currency: 'CNY', report_date_ms: tick(y+1 + '-03-01'), period_end_ms: tick(y + '-12-31'),
    operating_income: y === 2025 ? 1100 : 1000, net_profit: 999,
    parent_holder_net_profit: y === 2024 ? 100 : thscode.startsWith('000333') ? 80 : 120,
    basic_eps: thscode.endsWith('BJ') ? null : 2,
  }
}

function fixture({ n = 3, mutate = () => {} } = {}) {
  const calls = []
  async function fetcher(url, opt) {
    const u = new URL(url)
    assert.equal(u.origin, 'https://fuyao.aicubes.cn')
    assert.equal(opt.headers['X-api-key'], apiKey)
    assert.equal(opt.redirect, 'error')
    assert.ok(!url.includes(apiKey))
    const kind = Object.keys(endpoint).find(k => endpoint[k] === u.pathname)
    const params = Object.fromEntries(u.searchParams)
    calls.push({ kind, params })
    const symbols = params.thscodes?.split(',') ?? []
    assert.ok(symbols.length <= 10)
    const data = {}
    if (kind === 'calendar') {
      data.timestamp = tick(asOf)
      data.item = dates.map(date => ({ date: date.replaceAll('-', ''), date_ms: tick(date) }))
    } else if (kind === 'all' || kind === 'index') {
      data.timestamp = tick('2026-12-21')
      data.item = Array.from({length:n}, (_,i) => {
        const ticker = String(i+1).padStart(6,'0')
        return { ticker, thscode: ticker + '.SZ', name: '构造样本' + i, asset_type:'a-share', currency:'CNY' }
      })
    } else if (kind === 'quotes') {
      data.interval = '1d'
      data.adjust = 'none'
      data.item = symbols.reverse().map(thscode => ({ thscode, timestamp: tick(asOf),
        item: dates.map(d => ({date_ms: tick(d), close_price: 20})) }))
    } else if (kind === 'income') {
      data.item = symbols.map(thscode => ({ thscode, timestamp: tick('2025-12-31'),
        item: [2025, 2024].map(y => financial(thscode, y)) }))
    } else assert.fail('未知接口')
    const body = { code:0, request_id:'req-' + calls.length, data }
    const status = mutate(kind, body) ?? 200
    return Response.json(body, {status})
  }
  return { calls, screen: args => screenUniverse([...scope,...args], { apiKey, fetcher, now }) }
}

test('仅预览，调用预算不可省略，冲突与敏感意图不消耗请求', async () => {
  const {screen,calls} = fixture()
  assert.equal((await screen(codes)).maximum, 3)
  assert.equal((await screen([...index, '--limit', '300'])).maximum, 62)
  assert.equal((await screen(['--all'])).maximum, 2002)
  for (const flags of [
    ['--run'], run(2), [...run(3),'--limit','1'], [...run(3),'--all'],
    [...run(3),'--intent','市盈率大于30倍且小于15倍'], [...run(3),'--intent','明天必涨的股票'],
    [...run(3),'--intent','市盈率TTM低于25倍'], [...run(3),'--intent','高ROE'],
  ]) await assert.rejects(screen([...codes,...flags]))
  await assert.rejects(screenUniverse([...scope,...codes,...run(3)], {apiKey:'',now,fetcher:assert.fail}), /未配置/)
  await assert.rejects(screenUniverse(['--as-of','2026-12-21',...codes,...run(3)], {apiKey,now,fetcher:assert.fail}), /今天之前/)
  assert.equal(calls.length, 0)
})

test('按交易所完整代码关联两期利润表和未复权日线，区分通过、失败及待核实', async () => {
  const {screen,calls} = fixture()
  const result = await screen([...codes,...run(3)])
  assert.deepEqual(calls.map(c=>c.kind), ['calendar','quotes','income'])
  assert.deepEqual(calls[0].params, { start_date:'20260919', end_date:'20261218' })
  assert.deepEqual(calls[1].params, { thscodes:codes[1], interval:'1d', adjust:'none',
    start:String(tick(dates[0])), end:String(tick(asOf)+86399999) })
  assert.deepEqual(calls[2].params, { thscodes:codes[1], period:'annual',
    start:String(tick('2024-12-31')), end:String(tick('2025-12-31')+86399999) })
  assert.deepEqual(result.rules.map(r=>r.value), [0,10,0])
  assert.deepEqual(result.counts,{ in:1,out:1,unknown:1 })
  assert.deepEqual(result.results.map(r=>r.status),['in','out','unknown'])
  assert.equal(result.results[0].profit,20)
  assert.equal(result.results[0].revenue,10)
  assert.equal(result.results[1].checks[0].state,'fail')
  assert.match(result.results[2].checks[1].reason,/每股收益缺失/)
  assert.deepEqual(result.results[2].requests,{quotes:'req-2',income:'req-3'})
  assert.ok(!JSON.stringify(result).includes(apiKey))
  assert.ok(!JSON.stringify(result).includes('close_price'))
})

test('当前成分按上限截取，超过 10 只分批，预算不足只取一次清单', async () => {
  const {screen,calls} = fixture({n:12})
  const result = await screen([...index,'--limit','11',...run(6)])
  assert.equal(result.results.length,11)
  assert.equal(result.universe.total,12)
  assert.match(result.universe.warning,/非历史成分/)
  assert.deepEqual(calls[0].params,{thscode:'000300.SH'})
  assert.deepEqual(calls.slice(2).map(c=>c.params.thscodes.split(',').length),[10,10,1,1])
  const other = fixture({n:12})
  await assert.rejects(other.screen(['--all',...run(4)]),/超过上限/)
  assert.equal(other.calls.length,1)
  assert.deepEqual(other.calls[0].params,{asset_type:'a-share',limit:'10000',offset:'0'})
})

test('仅请求需要的批量接口，营业收入同比与价格可单独筛选', async () => {
  const x = fixture()
  const selected = await x.screen(['--all','--intent','营收同比至少10%',...run(3)])
  assert.equal(selected.counts.in,3)
  assert.deepEqual(x.calls.map(c=>c.kind),['all','calendar','income'])
  const y = fixture()
  const price = await y.screen([...codes,'--intent','收盘价低于21元',...run(2)])
  assert.equal(price.counts.in,3)
  assert.deepEqual(y.calls.map(c=>c.kind),['calendar','quotes'])
})

test('单日行情缺口、缺组、当日未确认披露和不可比基数保留缺失原因', async () => {
  const {screen} = fixture({mutate(kind,{data}) {
    if (kind === 'quotes') {
      data.item.find(g=>g.thscode==='600519.SH').item.splice(6,1)
      data.item = data.item.filter(g=>!g.thscode.endsWith('BJ'))
    }
    if (kind === 'income') {
      data.item[1].item[0].report_date_ms = tick(asOf)
      data.item[2].item[1].parent_holder_net_profit = 0
    }
  }})
  const {results} = await screen([...codes,...run(3)])
  assert.ok(results.every(r=>r.status==='unknown'))
  assert.equal(results[0].price,20)
  assert.equal(results[0].vol,null)
  assert.ok(results[0].notes[0].includes(dates[6]))
  assert.equal(results[1].eps,null)
  assert.match(results[1].notes.join(' '),/披露日/)
  assert.equal(results[2].price,null)
  assert.equal(results[2].profit,null)
  assert.match(results[2].notes.join(' '),/基数不可比/)
})

test('日期、分组、币种、复权及年报冲突停止执行，接口非零不回显密钥', async () => {
  for (const [target, change, why] of [
    ['calendar', d=>d.item.pop(), /截止日/],
    ['quotes', d=>{d.adjust='forward'}, /复权/],
    ['quotes', d=>d.item.push(d.item[0]), /重复/],
    ['quotes', d=>d.item[0].item.push(d.item[0].item[0]), /日期冲突/],
    ['income', d=>{d.item[0].item[0].currency='USD'}, /币种/],
    ['income', d=>{d.item[0].item.push(d.item[0].item[0])}, /年报年份/],
  ]) {
    const x = fixture({mutate(kind,body){if(kind===target)change(body.data)}})
    await assert.rejects(x.screen([...codes,...run(3)]),why)
  }
  for (const status of [200,429]) {
    const x = fixture({mutate(k,body){ body.message=apiKey; body.code=2003; return status }})
    await assert.rejects(x.screen([...codes,...run(3)]), e=>!e.message.includes(apiKey) && /2003|429/.test(e.message))
    assert.equal(x.calls.length,1)
  }
})
