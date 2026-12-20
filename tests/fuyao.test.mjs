import test from 'node:test';
import assert from 'node:assert/strict';
import { verifySnapshot } from '../scripts/fuyao.mjs';

// Synthetic prices and identifiers in the responses. No live calls in this suite.
const dates = Array.from({ length: 29 }, (_, i) => new Date(Date.UTC(2026, 10, 20 + i)))
  .filter(d => ![0, 6].includes(d.getUTCDay())).map(d => d.toISOString().slice(0, 10));
const asOf = dates.at(-1);
const row = { code: '600519', price: 10, vol: 0, drawdown: 0 };
const snapshot = { dates, asOf, rows: [row, { ...row, code: '000001' }] };
const apiKey = 'dummy-test-only';
const group = thscode => ({
  thscode, timestamp: Date.parse(asOf + 'T00:00:00+08:00'),
  item: dates.map(d => ({ date_ms: Date.parse(d + 'T00:00:00+08:00'), close_price: 10 })),
});
const success = (item = [group('600519.SH')]) => ({
  code: 0, request_id: 'id-123', data: { interval: '1d', adjust: 'none', item },
});
const mock = body => async () => Response.json(body);
const run = async (fetcher, source = snapshot) =>
  (await verifySnapshot(source, { apiKey, fetcher, code: '600519' }))[0];

test('按指定代码取北京时间自然日边界，不复权、无 URL 密钥、禁重定向', async () => {
  let request;
  const result = await run(async (url, options) => {
    request = { url: new URL(url), options };
    return Response.json(success());
  });
  const { url, options } = request;
  assert.equal(url.origin + url.pathname, 'https://fuyao.aicubes.cn/api/a-share/prices/historical-batch');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    thscodes: '600519.SH', adjust: 'none', interval: '1d',
    start: String(Date.parse('2026-11-19T16:00:00Z')), end: String(Date.parse('2026-12-18T15:59:59.999Z')),
  });
  assert.equal(options.headers['X-api-key'], apiKey);
  assert.equal(options.redirect, 'error');
  assert.deepEqual(result, { code: row.code, requestId: 'id-123', status: 'match', differences: [] });
});

test('每批不超过十只，按证券代码关联，保留快照顺序，包括被接口省略的证券', async () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({ ...row, code: String(i + 1).padStart(6, '0') }));
  const sizes = [];
  const results = await verifySnapshot({ ...snapshot, rows }, { apiKey, fetcher: async url => {
    const symbols = new URL(url).searchParams.get('thscodes').split(',');
    sizes.push(symbols.length);
    return Response.json(success(symbols.reverse().filter(s => s !== '000001.SZ').map(group)));
  }});
  assert.deepEqual(sizes, [10, 10, 4]);
  assert.deepEqual(results.map(r => r.code), rows.map(r => r.code));
  assert.match(results[0].reason, /未返回/);
  assert.ok(results.slice(1).every(r => r.status === 'match'));
});

test('1e-6 绝对容差与三项差异，禁止回传逐日原始序列', async () => {
  const closeEnough = await run(mock(success()), { ...snapshot, rows: [{ ...row, vol: 1e-6 }] });
  assert.equal(closeEnough.status, 'match');
  const g = group('600519.SH');
  g.item.at(-1).close_price = 9;
  const r = await run(mock(success([g])));
  assert.equal(r.status, 'mismatch');
  assert.deepEqual(r.differences.map(d => d.field), ['price', 'vol', 'drawdown']);
  assert.equal(r.differences[0].delta, -1);
  assert.equal(r.differences[2].computed, 10);
  assert.ok(Math.abs(r.differences[1].computed - 10 * Math.sqrt(252 / 20)) < 1e-10);
  assert.doesNotMatch(JSON.stringify(r), /close_price|date_ms|closes/);
});

test('输入异常和密钥缺失在请求前中止', async () => {
  let calls = 0;
  const options = { apiKey, fetcher: () => { calls++; } };
  await assert.rejects(verifySnapshot(snapshot, { ...options, apiKey: '' }), /FUYAO_API_KEY/);
  await assert.rejects(verifySnapshot(snapshot, { ...options, code: '000333' }), /不在/);
  await assert.rejects(verifySnapshot({ ...snapshot, rows: [row, row] }, options), /重复/);
  await assert.rejects(verifySnapshot({ ...snapshot, dates: dates.slice(1) }, options), /日期/);
  assert.equal(calls, 0);
});

test('HTTP 错误、业务拒绝、非 JSON、超时均保留未核验状态，禁止打印密钥', async () => {
  const failures = [
    [async () => Response.json({ request_id: 'id-429', message: apiKey }, { status: 429 }), 'HTTP 429', 'id-429'],
    [mock({ code: 2001, request_id: 'id-bad', message: apiKey }), '扶摇业务错误 code=2001', 'id-bad'],
    [async () => new Response(apiKey), '返回格式异常', null],
    [async () => { throw new Error(apiKey); }, '请求失败或超时', null],
    [mock({ ...success(), request_id: apiKey }), '缺少有效 request_id，无法追溯', null],
  ];
  for (const [fetcher, reason, requestId] of failures) {
    const result = await run(fetcher);
    assert.deepEqual(result, { code: row.code, status: 'error', requestId, reason });
    assert.ok(!JSON.stringify(result).includes(apiKey));
  }
});

test('响应周期错误、复权错配、行情缺失或冲突、数据过期均不得报一致', async () => {
  for (const mutate of [
    d => { d.interval = '1w'; }, d => { d.adjust = 'forward'; },
    d => { d.item.push(d.item[0]); }, d => { d.item[0].item = []; },
    d => { d.item[0].timestamp -= 86400000; },
    d => { d.item[0].item[1].date_ms = d.item[0].item[0].date_ms; },
    d => { d.item[0].item[2].close_price = null; },
    d => { d.item[0].item[2].close_price = '10'; },
  ]) {
    const response = success();
    mutate(response.data);
    const result = await run(mock(response));
    assert.equal(result.status, 'error');
    assert.equal(result.requestId, 'id-123');
  }
  const incomplete = await run(mock(success()), { ...snapshot, rows: [{ ...row, vol: null }] });
  assert.equal(incomplete.status, 'error');
});
