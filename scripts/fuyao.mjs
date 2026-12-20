// Local, read-only verifier. No credentials, financial payloads or raw series go to disk.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { enrich } from '../public/engine.mjs';

const ENDPOINT = 'https://fuyao.aicubes.cn/api/a-share/prices/historical-batch';
const TOLERANCE = 1e-6;
const measures = { price: '收盘价（元）', vol: '年化波动率（%）', drawdown: '回撤幅度（%）' };
const chinaDate = ms => {
  if (!Number.isSafeInteger(ms)) return null;
  const local = new Date(ms + 8 * 3600_000);
  return Number.isFinite(local.valueOf()) ? local.toISOString().slice(0, 10) : null;
};
function thscode(code) {
  if (typeof code !== 'string' || !/^[603]\d{5}$/.test(code)) {
    throw new Error('仅支持样本中的沪深 A 股六位代码。');
  }
  return code + (code.startsWith('6') ? '.SH' : '.SZ');
}
function validateInput({ dates, asOf, rows }, code) {
  if (!Array.isArray(dates) || dates.length !== 21 || asOf !== dates.at(-1)
    || dates.some((d, i) => typeof d !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(d)
      || chinaDate(Date.parse(d + 'T00:00:00+08:00')) !== d || (i && d <= dates[i-1]))) {
    throw new Error('快照交易日须为 21 个升序日期且与截至日一致。');
  }
  if (!Array.isArray(rows) || !rows.length
    || new Set(rows.map(r => thscode(r?.code))).size !== rows.length) {
    throw new Error('快照缺少有效证券或含重复代码。');
  }
  const selected = code === undefined ? rows : rows.filter(r => r.code === code);
  if (!selected.length) throw new Error('指定代码不在当前快照内，请输入六位代码。');
  return selected;
}

function verifyOne(row, group, dates, requestId) {
  const base = { code: row.code, requestId };
  const error = reason => ({ ...base, status: 'error', reason });
  if (!group) return error('响应未返回该证券');
  if (!Array.isArray(group.item) || group.item.length !== dates.length) {
    return error('行情缺失或数量异常，要求 21 个交易日');
  }
  if (chinaDate(group.timestamp) !== dates.at(-1)) return error('行情数据时间与快照截至日不一致');
  for (const [i, bar] of group.item.entries()) {
    if (chinaDate(bar?.date_ms) !== dates[i]) return error('日期缺漏、乱序或重复，预期 ' + dates[i]);
    if (!Number.isFinite(bar.close_price) || bar.close_price <= 0) return error(dates[i] + ' 收盘价缺失或无效');
  }
  const actual = enrich({ closes: group.item.map(bar => bar.close_price) });
  const differences = [];
  for (const [field, label] of Object.entries(measures)) {
    if (!Number.isFinite(row[field]) || !Number.isFinite(actual[field])) {
      return error(label + '缺少可比值');
    }
    const delta = actual[field] - row[field];
    if (Math.abs(delta) > TOLERANCE) {
      differences.push({ field, expected: row[field], computed: actual[field], delta });
    }
  }
  return { ...base, status: differences.length ? 'mismatch' : 'match', differences };
}

async function verifyBatch(rows, dates, apiKey, fetcher) {
  const symbols = rows.map(r => thscode(r.code));
  const params = new URLSearchParams({
    thscodes: symbols.join(','), interval: '1d', adjust: 'none',
    start: String(Date.parse(dates[0] + 'T00:00:00+08:00')),
    end: String(Date.parse(dates.at(-1) + 'T23:59:59.999+08:00')),
  });
  let requestId = null;
  const error = reason => rows.map(({ code }) => ({ code, requestId, status: 'error', reason }));
  let response;
  try {
    response = await fetcher(ENDPOINT + '?' + params, {
      headers: { 'X-api-key': apiKey }, redirect: 'error', signal: AbortSignal.timeout(15000),
    });
  } catch {
    return error('请求失败或超时');
  }
  // Never echo an error body, upstream message, headers or thrown transport error.
  let body;
  try { body = await response.json(); } catch { /* report HTTP status or invalid JSON below */ }
  if (typeof body?.request_id === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(body.request_id)
      && !body.request_id.includes(apiKey)) requestId = body.request_id;
  if (!response?.ok) return error('HTTP ' + (Number.isInteger(response?.status) ? response.status : '异常'));
  if (!Number.isInteger(body?.code)) return error('返回格式异常');
  if (body.code !== 0) return error('扶摇业务错误 code=' + body.code);
  if (!requestId) return error('缺少有效 request_id，无法追溯');
  const data = body.data;
  if (data?.interval !== '1d' || data?.adjust !== 'none' || !Array.isArray(data.item)) {
    return error('返回周期、复权方式或数据结构与请求不符');
  }
  const groups = new Map();
  for (const group of data.item) {
    if (!symbols.includes(group?.thscode) || groups.has(group.thscode)) return error('响应证券重复或超出请求范围');
    groups.set(group.thscode, group);
  }
  return rows.map(row => verifyOne(row, groups.get(thscode(row.code)), dates, requestId));
}

export async function verifySnapshot(snapshot, { apiKey = process.env.FUYAO_API_KEY, code, fetcher = fetch } = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('未配置 FUYAO_API_KEY，未发起请求。');
  const rows = validateInput(snapshot, code);
  const results = [];
  for (let i = 0; i < rows.length; i += 10) {
    results.push(...await verifyBatch(rows.slice(i, i + 10), snapshot.dates, apiKey.trim(), fetcher));
  }
  return results;
}

function formatResult({ code, status, reason, requestId, differences }) {
  const head = code + '  request_id=' + (requestId ?? '无法获取') + '  ';
  if (status === 'error') return head + '未核验 · ' + reason;
  if (status === 'match') return head + '三项指标一致';
  return head + '存在差异\n' + differences.map(d =>
    '  ' + measures[d.field] + '  快照 ' + d.expected.toFixed(8) + '  扶摇重算 '
    + d.computed.toFixed(8) + '  差值 ' + d.delta.toFixed(8)).join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length > 3) throw new Error('用法 node scripts/fuyao.mjs [六位代码]');
    if (!process.env.FUYAO_API_KEY?.trim()) throw new Error('未配置 FUYAO_API_KEY，未发起请求。');
    const snapshot = await readFile(new URL('../public/snapshot.json', import.meta.url), 'utf8')
      .then(JSON.parse).catch(() => { throw new Error('读取快照失败，请检查 public/snapshot.json。'); });
    const results = await verifySnapshot(snapshot, { code: process.argv[2] });
    console.log(snapshot.dates[0] + ' 至 ' + snapshot.asOf + '  不复权日线 · 绝对容差 ' + TOLERANCE);
    results.forEach(r => console.log(formatResult(r)));
    const count = status => results.filter(r => r.status === status).length;
    console.log('一致 ' + count('match') + '，差异 ' + count('mismatch') + '，未核验 ' + count('error'));
    process.exitCode = count('error') ? 2 : count('mismatch') ? 1 : 0;
  } catch (error) {
    console.error('未核验 · ' + error.message);
    process.exitCode = 2;
  }
}
