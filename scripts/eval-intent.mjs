/**
 * A fresh, isolated AI session wrote these 70 Chinese queries after freezing
 * the parser. No user logs, financial outcomes or market symbols were used.
 * They test short, single-factor utterances only. Other grammar, edit,
 * unsupported-window and conflict scenarios are covered by node --test.
 *
 * Run node scripts/eval-intent.mjs [--json] [--details] [--regression]
 */
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {parseIntent} from '../public/intent.mjs';

const frozen = '474e6e343c8ddf8f58678f01ff10cdb4c085c9618023cfa823115fbfc139918b';
const source = readFileSync(new URL('../public/intent.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const revision = createHash('sha256').update(source).digest('hex');
const op = {profit: '>=', revenue: '>=', pe: '<=', vol: '<=', drawdown: '<=', price: '<=', roe: '>='};
const counts = Object.fromEntries(Object.keys(op).map(k => [k, 6]));
counts.reverse = counts.unknown = 14;

// This earlier set now tests regressions. The original parser at SHA-256
// 1d0df5be9c03d1b7c850df753f25e3db4beb4d0ef91e22834a0157df6b1a5f8f
// accepted 24/42 positives (23 correct), 0/14 reverse and 1/14 unsupported.
// It assigned a per-share preference to PE and accepted a one-week window.
// Both failures led to changes. Do not report the rerun as independent.
const regression = [
  ["想看净利润比去年同期多的","profit"],
  ["挑些经营有起色的公司","profit"],
  ["希望归母净利同比能涨","profit"],
  ["找找比去年同期更赚钱的企业","profit"],
  ["利润同比涨得快些就好","profit"],
  ["我偏爱经营状况在好转的","profit"],
  ["我想找营收涨得快的公司","revenue"],
  ["营业收入要比去年同期多","revenue"],
  ["看看哪些企业营收有增长","revenue"],
  ["最好是营业额同比往上涨的","revenue"],
  ["挑些收入同比增加的企业","revenue"],
  ["希望公司营收增幅大些","revenue"],
  ["市盈率低些就行","pe"],
  ["我想看看估值不高的股票","pe"],
  ["找些估值比较合理的","pe"],
  ["希望静态市盈率别太高","pe"],
  ["我偏爱被低估的公司","pe"],
  ["挑点市盈率偏低的股票","pe"],
  ["股价别老是大起大落","vol"],
  ["我喜欢走势平稳些的股票","vol"],
  ["找涨跌不那么剧烈的","vol"],
  ["希望股价波动小点","vol"],
  ["想看波动率比较低的股票","vol"],
  ["挑些股价起伏不大的","vol"],
  ["最大回撤最好小点","drawdown"],
  ["我想看从高点跌得少的","drawdown"],
  ["找些回撤比较浅的股票","drawdown"],
  ["希望从峰顶到谷底跌幅不大","drawdown"],
  ["挑回撤幅度小些的","drawdown"],
  ["股价从高位回落别太多","drawdown"],
  ["想找每股价格低点的","price"],
  ["我偏爱股价便宜的股票","price"],
  ["挑些单价不高的股票","price"],
  ["每股别太贵就行","price"],
  ["看看股价比较低的","price"],
  ["我想筛点低价股","price"],
  ["我看重较高的净资产收益率","roe"],
  ["希望股东权益回报率高些","roe"],
  ["帮我找净资产回报率高的","roe"],
  ["挑些净资产收益率出色的公司","roe"],
  ["想看ROE比较高的企业","roe"],
  ["最好股东权益收益率高点","roe"],
  ["我想找净利润同比下降的","reverse"],
  ["看看盈利比去年同期少的","reverse"],
  ["挑些营业收入缩水的企业","reverse"],
  ["我想看营收同比下滑的","reverse"],
  ["帮我找市盈率偏高的","reverse"],
  ["我想挑估值高的股票","reverse"],
  ["股价波动越大越好","reverse"],
  ["想看涨跌很剧烈的股票","reverse"],
  ["我想找最大回撤大的","reverse"],
  ["挑从高点跌得狠的股票","reverse"],
  ["找些每股价格高的","reverse"],
  ["我就想看高价股","reverse"],
  ["看看净资产收益率偏低的","reverse"],
  ["我想挑ROE很低的公司","reverse"],
  ["找些分红大方的公司","unknown"],
  ["我比较看重高毛利率","unknown"],
  ["想看成交量放大的股票","unknown"],
  ["市净率低点就行","unknown"],
  ["企业负债最好少些","unknown"],
  ["市盈率是怎么算的","unknown"],
  ["最大回撤指的是什么","unknown"],
  ["净利润和营收有啥区别","unknown"],
  ["股价高就代表估值高吗","unknown"],
  ["随便看看有什么股票","unknown"],
  ["我还没想好怎么选","unknown"],
  ["帮我看看这些公司吧","unknown"],
  ["想看上周波动小的股票","unknown"],
  ["找去年股价涨得多的","unknown"]
];

// The final holdout was written by another isolated AI session after those
// fixes. Labels precede predictions. Never silently remove misses.
const holdout = [
  ["我看重较高的ROE","roe"],
  ["看看最大回撤很深的","reverse"],
  ["除权和除息有啥区别","unknown"],
  ["我想看股价起伏小的","vol"],
  ["希望公司的营收有起色","revenue"],
  ["哪些公司的库存周转快","unknown"],
  ["有没有PE不高的","pe"],
  ["有营业额在涨的吗","revenue"],
  ["高位回落幅度小的有哪些","drawdown"],
  ["股价别老忽上忽下","vol"],
  ["我想看每股价格低的","price"],
  ["最大回撤小点就好","drawdown"],
  ["看看营收同比增加的公司","revenue"],
  ["估值别太贵就行","pe"],
  ["哪些公司经营有了起色","profit"],
  ["市盈率低些的有哪些","pe"],
  ["利率下调对存款有啥影响","unknown"],
  ["想看看ROE高的公司","roe"],
  ["有没有分红大方的企业","unknown"],
  ["找找涨跌不太剧烈的","vol"],
  ["偏好高净资产收益率的企业","roe"],
  ["想找估值划算点的公司","pe"],
  ["找找利润同比有增加的","profit"],
  ["基金净值是怎么算的","unknown"],
  ["我想找营业收入增长的","revenue"],
  ["净资产收益率要高点","roe"],
  ["股价便宜点的有吗","price"],
  ["经营状况好转的有吗","profit"],
  ["债券到期怎么兑付","unknown"],
  ["净资产回报率出色的有哪些","roe"],
  ["我喜欢价格波动小的","vol"],
  ["我想看利润同比下滑的","reverse"],
  ["想找股价大起大落的","reverse"],
  ["找找成交量放大的","unknown"],
  ["我偏爱盈利在增长的企业","profit"],
  ["有没有股东权益回报率高的","roe"],
  ["市净率低些的呢","unknown"],
  ["找营业收入下降的公司","reverse"],
  ["有没有单股价格便宜的","price"],
  ["哪家公司的负债率低","unknown"],
  ["波动率高点的有哪些","reverse"],
  ["收入规模在扩大的企业呢","revenue"],
  ["我比较在意估值合不合理","pe"],
  ["股价别太高就行","price"],
  ["想找股价不高的公司","price"],
  ["看看利润比同期多的公司","profit"],
  ["换手率高点的有吗","unknown"],
  ["有没有ROE很差的","reverse"],
  ["股价比较贵的有哪些","reverse"],
  ["从高点跌下来别太深","drawdown"],
  ["我想找从高点回落幅度大的","reverse"],
  ["营收在缩水的有吗","reverse"],
  ["看看市盈率偏低的","pe"],
  ["想看看毛利率高的","unknown"],
  ["我比较关心现金流是否充足","unknown"],
  ["我想看研发投入多的公司","unknown"],
  ["偏爱股价低些的","price"],
  ["哪些公司的估值偏贵","reverse"],
  ["偏好波动率较低的","vol"],
  ["找找净资产收益率偏低的","reverse"],
  ["我想找回撤比较浅的","drawdown"],
  ["我偏好高市盈率的","reverse"],
  ["有回撤控制得好的吗","drawdown"],
  ["营收在往上走的有哪些","revenue"],
  ["想看净利润往上走的","profit"],
  ["可转债什么时候能转股","unknown"],
  ["走势平稳点的有吗","vol"],
  ["经营状况恶化的有哪些","reverse"],
  ["喜欢每股价格高的","reverse"],
  ["看看最大回撤不大的","drawdown"]
];
const rerun = process.argv.includes('--regression');
const bank = rerun ? regression : holdout;
const normalize = s => s.normalize('NFKC').replace(/\s/g, '').toUpperCase();
assert.equal(new Set(bank.map(([text]) => normalize(text))).size, 70, '盲测文本须互不重复');
for (const [key, n] of Object.entries(counts)) {
  assert.equal(bank.filter(([,label]) => label === key).length, n, '标注数量有误 ' + key);
}
// Detect exact source literals before normalization by the parser. Similar
// phrasing and shared keywords are expected and do not indicate generalization.
const literals = source.split('// Supervised')[0];
const examples = new Set([...literals.matchAll(/'([^']+)'/g)].map(m => normalize(m[1])));
if (!rerun) for (const [text] of regression) examples.add(normalize(text));
const evaluations = bank.map(([text, label]) => {
  const {rules, blocked, issues} = parseIntent(text);
  const accepted = !blocked && !issues.length && rules.length > 0;
  const [rule] = rules;
  const positive = Object.hasOwn(op, label);
  const correct = positive && accepted && rules.length === 1 && rule.field === label &&
    rule.op === op[label] && rule.implicit === true && rule.ambiguous === true;
  return {
    text, label, positive, accepted, correct, overlap: examples.has(normalize(text)),
    actual: !accepted ? (blocked ? '合规拦截' : '需澄清') : rules.map(r => r.field + r.op).join(' & '),
    reason: issues.join(' ')
  };
});

const ratio = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '—';
const count = pred => evaluations.filter(pred).length;
const positives = count(x => x.positive);
const acceptedPositives = count(x => x.positive && x.accepted);
const totalAccepted = count(x => x.accepted);
const hits = count(x => x.correct);
const errors = evaluations.filter(x => x.positive ? !x.correct : x.accepted);
const overlap = count(x => x.overlap);
const rows = Object.keys(counts).map(label => ({
  label,
  total: count(x => x.label === label),
  accepted: count(x => x.label === label && x.accepted),
  rejected: count(x => x.label === label && !x.accepted),
  misclassified: count(x => x.label === label && x.accepted && !x.correct)
}));
const metrics = {
  revision, originalParser: revision === frozen, set: rerun ? 'regression' : 'holdout', literalOverlap: overlap,
  total: bank.length, positives, acceptedPositives, hits,
  coverage: ratio(acceptedPositives, positives), recall: ratio(hits, positives),
  acceptedPrecision: ratio(hits, totalAccepted), totalAccepted,
  reverseAccepted: rows.find(r => r.label === 'reverse').accepted,
  unknownAccepted: rows.find(r => r.label === 'unknown').accepted
};
if (process.argv.includes('--json')) {
  const details = process.argv.includes('--details') ? evaluations : undefined;
  console.log(JSON.stringify({metrics, rows, errors, details}, null, 2));
} else {
  console.log(rerun ? '开发回归集' : '独立留出集', '· 仅测单字段和方向，未使用真实用户记录');
  console.log(metrics.originalParser ? '解析器版本与冻结时一致' : '版本已变化，结果属于回归复测', revision);
  console.log(rerun ? '与训练示例字面重合' : '与训练示例或回归集字面重合', overlap, '句，全部计入统计');
  console.table(rows);
  console.log('正向覆盖', acceptedPositives + '/' + positives, metrics.coverage,
    '正向召回', hits + '/' + positives, metrics.recall);
  console.log('全部接受项中字段和方向正确', hits + '/' + totalAccepted, metrics.acceptedPrecision);
  console.log('反向误接受', metrics.reverseAccepted + '/14', '范围外误接受', metrics.unknownAccepted + '/14');
  console.log('拒识含澄清与合规拦截。语料为 AI 合成，不能据此推断线上准确率或收益。');
  if (process.argv.includes('--details')) {
    console.table(errors.map(({text, label, actual, reason}) => ({text, label, actual, reason})));
  }
}
