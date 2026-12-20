import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mergeSnapshot } from '../public/merge.mjs'
import { enrichUniverse, replay } from '../public/research.mjs'
import { dividendScenario, playbackBody } from '../public/playback.mjs'

const source = mergeSnapshot(...['snapshot', 'extension'].map(name =>
  JSON.parse(readFileSync(new URL('../public/' + name + '.json', import.meta.url)))))
const rows = enrichUniverse(source)
const rules = [
  { field:'profit', op:'>', value:0 },
  { field:'pe', op:'<=', value:21.02, basis:'P75' },
  { field:'vol', op:'<=', value:24.34, basis:'P50' }
]
const sample = rows.filter(r => r.eps > 0).map(r => r.code)
const run = bps => replay(source, rules, sample, bps)
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-10, a + ' vs ' + b)

test('四笔登记与派息，两组独立等权，保留未复权主结果', () => {
  const r = run(10), original = structuredClone(r)
  const s = dividendScenario(r)
  assert.deepEqual(r, original)
  assert.deepEqual(s.events.map(e=>e.code), ['000333','600801','600887','600519'])
  assert.deepEqual(s.events.filter(e=>e.strategy).map(e=>e.code), ['000333','600887'])
  near(s.net, -2.7412396817381833)
  near(s.benchmarkNet, -0.4078661517149698)
  near(s.excess, -2.3333735300232135)
  near(s.strategyDelta, (0.5/94.28 + 0.42/33.02)*100/1.001/13)
})

test('登记日建仓计入，登记日后建仓与发放前退出不计，退出日发放计入', () => {
  const r=run(0)
  assert.equal(dividendScenario({...r,entryDate:'2026-11-27'}).events.length,4)
  assert.equal(dividendScenario({...r,entryDate:'2026-11-30'}).events.length,3)
  assert.equal(dividendScenario({...r,exitDate:'2026-12-17'}).events.length,3)
  near(dividendScenario(r).events.at(-1).points, 25.6/1475.35*100)
  near(dividendScenario(run(50)).events[0].points, 0.5/94.28*100/1.005)
})

test('股息证据丢失、冲突、越界或未知时不把缺项算成零', () => {
  for(const patch of [null, {cash:0.49}, {date:'2026-11-28'}, {url:'https://example.org'}]) {
    const r=run(10), t=r.universe.find(x=>x.code==='000333')
    t.dividend=patch ? {...t.dividend,...patch} : null
    assert.equal(dividendScenario(r).net,null)
  }
  const r=run(10)
  r.universe.find(t=>!t.dividend).dividend={cash:1}
  assert.equal(dividendScenario(r).benchmarkNet,null)
  const s=run(10)
  s.trades=s.trades.filter(t=>!t.dividend)
  assert.equal(dividendScenario(s).excess,null)
  s.universe=s.universe.filter(t=>!t.dividend)
  assert.equal(dividendScenario(s).net,null)
})

test('回放同时显示两种口径，下载附四笔股息、登记、派发日与公告', () => {
  const html=playbackBody({source, rows, rules},10,true)
  assert.match(html,/税前股息/)
  assert.match(html,/-2\.7412%/)
  assert.match(html,/-2\.88%/)
  const csv=decodeURIComponent(html.match(/href="data:text\/csv;[^,]+,([^"]+)"/)[1])
  for(const e of dividendScenario(run(10)).events) {
    assert.ok(html.includes(e.url.replaceAll('&','&amp;')))
    assert.ok(csv.includes(e.record)&&csv.includes(e.paid)&&csv.includes(e.url))
  }
})
