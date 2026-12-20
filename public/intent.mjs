/**
 * Browser-only intent compiler. Its only outputs are proposed constraints
 * and diagnostics. It never reads a security, a quote, or a result count.
 * Numeric expressions are parsed by grammar, not by the text classifier.
 */
const concepts = {
  profit: ['>=', 5, '归母净利润同比', [
    '经营改善', '经营向好', '经营状况变好', '经营有好转', '经营业绩提升', '业绩改善', '业绩增长',
    '业绩回升', '盈利好转', '盈利改善', '盈利在增长', '利润提升', '利润增长', '净利润稳步增长',
    '净利润同比增长', '归母净利润增长', '经营情况改善', '经营表现好转', '赚钱更多了', '经营变好', '经营好转', '业绩好转'
  ]],
  revenue: ['>=', 5, '营业收入同比', [
    '营收增长', '收入增长', '营收在增长', '收入有所提升', '营业收入增长', '营收同比上升',
    '营业收入改善', '营收向好', '营收在增加', '销售收入增长', '营业收入同比增长', '营收好转', '收入变多', '收入提升'
  ]],
  pe: ['<=', 25, '静态市盈率', [
    '估值合理', '估值适中', '合理估值', '估值偏低', '估值低', '低估值', '估值便宜', '估值不太高',
    '估值别太高', '估值不高', '估值不要太贵', '估值别太贵', '估值不贵', '别太贵', '不太贵', '不贵',
    '便宜一点', '市盈率低', '市盈率合理', '低市盈率', '低PE', 'PE不高', 'PE合理', '估值低一点', '低估', '估值合适'
  ]],
  vol: ['<=', 30, '年化波动率', [
    '走势相对稳定', '走势平稳', '走势稳定', '走势稳健', '走势稳', '走得稳', '股价稳定',
    '走势别太颠簸', '股价走势平稳', '价格稳定', '波动小', '波动不要太大', '波动别太大',
    '波动不大', '波动率低', '低波动率', '低波动', '低波', '起伏小', '起伏不大', '波动较小',
    '波动率不高', '稳一点', '比较稳', '波动幅度小', '波动率小', '波动低', '起伏不明显', '波动少', '波动温和'
  ]],
  drawdown: ['<=', 10, '最大回撤幅度', [
    '低回撤', '回撤小', '最大回撤小', '回撤浅', '回撤不大', '回撤低', '回撤不要太大', '回撤可控'
  ]],
  price: ['<=', 20, '收盘价', ['低价股', '低股价', '股价低', '股价便宜', '股价不高', '低价股票', '价格低', '价格便宜', '股价不贵', '价格不贵', '价格不要太贵']],
  roe: ['>=', 10, '加权 ROE', [
    '高ROE', 'ROE高', 'ROE较高', '净资产收益率高', '高净资产收益率', '净资产回报高', '盈利能力强'
  ]]
};

// Supervised 3-nearest-neighbour text classification. Features are character
// unigrams and bigrams, weighted by smoothed inverse document frequency.
function terms(text) {
  const features = new Set();
  for (let i = 0; i < text.length; i++) {
    features.add(text[i]);
    if (i) features.add(text.slice(i - 1, i + 1));
  }
  return features;
}
function fit(examples) {
  const df = new Map();
  for (const {text} of examples)
    for (const token of terms(text)) df.set(token, 1 + (df.get(token) || 0));
  function vector(text) {
    const weights = new Map();
    let norm = 0;
    for (const token of terms(text)) {
      const weight = 1 + Math.log((examples.length + 1) / (1 + (df.get(token) || 0)));
      weights.set(token, weight);
      norm += weight ** 2;
    }
    return {weights, norm: Math.sqrt(norm)};
  }
  const samples = examples.map(({field, text}) => ({field, ...vector(text)}));
  return text => {
    if (!text) return null;
    const q = vector(text);
    const neighbours = samples.map(({field, weights, norm}) => {
      let dot = 0;
      for (const [token, w] of weights) dot += w * (q.weights.get(token) || 0);
      return {field, similarity: dot / (norm * q.norm)};
    }).sort((a, b) => b.similarity - a.similarity);
    const votes = new Map();
    for (const {field, similarity} of neighbours.slice(0, 3))
      votes.set(field, (votes.get(field) || 0) + similarity ** 2);
    const [[field, score], second] = [...votes].sort((a, b) => b[1] - a[1]);
    // Never treat a similarity as a probability. Reject weak and tied matches.
    if (neighbours[0].similarity < 0.46 || score - (second?.[1] || 0) < 0.10) return null;
    return field;
  };
}
const classify = fit(Object.entries(concepts).flatMap(([field, def]) =>
  def[3].map(text => ({field, text}))));

const aliases = {
  profit: /(?:(?:归母(?:净)?|净)?利润|(?:归母)?净利|业绩|盈利)(?:同比)?(?:增长率|增速|增长|增幅)?|经营改善/,
  revenue: /(?:营业收入|销售收入|营收|收入)(?:同比)?(?:增长率|增速|增长|增幅)?/,
  pe: /(?:静态)?(?:市盈率|PE)(?:静态)?|估值/,
  vol: /(?:股价|走势)?(?:年化)?波动(?:率|幅度)?(?:年化)?|走势稳定/,
  drawdown: /(?:股价)?(?:最大)?回撤(?:幅度|率)?/,
  price: /收盘价(?:格)?|股价|价格/,
  roe: /(?:加权平均|加权)?(?:净资产收益率|净资产回报率|股东权益(?:回报|收益)率|ROE)/
};
const allFields = new RegExp(Object.values(aliases).map(re => re.source).join('|'), 'g');
const fieldFor = word => Object.keys(aliases).find(key => new RegExp('^(?:' + aliases[key].source + ')$').test(word));
const inverse = {'>': '<', '<': '>', '<=': '>=', '>=': '<=', '=': '='};
const side = op => op[0];
const CN_DIGITS = '零一二三四五六七八九';
function cnNumber(text) {
  const [integer, fraction] = text.replaceAll('两', '二').replaceAll('〇', '零').split('点');
  const digits = s => [...s].map(char => CN_DIGITS.indexOf(char)).join('');
  let value = 0;
  if (/^[零一二三四五六七八九]+$/.test(integer)) value = Number(digits(integer));
  else {
    let prev = 10000, digit = null;
    for (const char of integer) {
      const unit = {十: 10, 百: 100, 千: 1000}[char];
      if (!unit) {
        if (digit) return text;
        digit = CN_DIGITS.indexOf(char);
      } else {
        if (unit >= prev || (!digit && !(unit === 10 && prev === 10000))) return text;
        value += (digit || 1) * unit;
        digit = null;
        prev = unit;
      }
    }
    if (prev > 10 && digit && !integer.includes('零')) return text;
    value += digit || 0;
  }
  return String(value) + (fraction ? '.' + digits(fraction) : '');
}
const cn = /[零〇一二两三四五六七八九十百千]+(?:点[零〇一二三四五六七八九]+)?/g;
function normalizeNumbers(text) {
  return text.replace(/百分之([负+-]?[零〇一二两三四五六七八九十百千点\d.]+)/g, '$1%')
    .replace(cn, cnNumber).replace(/负(?=\d)/g, '-').replace(/个百分点|个点/g, '%')
    .replace(/(?:不要|不能|不得|别)(?=超过|低于|高于|大于|少于|小于)/g, '不')
    .replace(/不大于|不超过|不高于|不多于|不能超过|至多|最多|小于等于|小于或等于|低于或等于|上限(?:为|是)?|最高为?|≤|≦/g, '<=')
    .replace(/不小于|不少于|不低于|至少|最少|大于等于|大于或等于|高于或等于|下限(?:为|是)?|最低为?|达到|≥|≧/g, '>=')
    .replace(/超过|高于|大于|多于|超出|超|高过/g, '>').replace(/小于|低于|少于|不到|低过/g, '<')
    .replace(/恰好等于|等于|恰好是|刚好是/g, '=')
    .replace(/(?:为正|正增长)/g, '>0').replace(/(?:为负|负增长)/g, '<0');
}

function bounds(expr, field, prior, isEdit) {
  const defaultOp = concepts[field][0];
  const term = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))(%|倍|元)?';
  const cmp = '(>=|<=|>|<|=)';
  if (/^(?:上调|下调|放宽|收紧)@/.test(expr) && !/(?:到|至|为|成)/.test(expr)) {
    return '未区分修改幅度和目标值，请写明新阈值，例如“市盈率上限改为 18 倍”';
  }
  const input = normalizeNumbers(expr).replace(/(?:维持|保持|控制|介于|处于|落在|限制|限定|范围|之间)/g, '')
    .replace(/(?:设置|设定|调整|调低|调高|降低?|提高|修改|改|上调|下调|调|设|放宽|放松|收紧|缩小|扩大)(?:为|成|至|到)/g, expr.includes('从') ? '至' : '')
    .replace(/^(?:调整|设置|修改|上调|下调|放宽|收紧)@(?:到|至)?/, '@')
    .replace(/[在为是的需须要]/g, '');
  const unit = field === 'pe' ? '倍' : field === 'price' ? '元' : '%';
  const actual = input.match(/%|倍|元/g) || [];
  if (actual.some(u => u !== unit)) return concepts[field][2] + ' 请使用“' + unit + '”作为单位';
  const result = (op, n, ambiguous = false) => ({op, value: Number(n), ambiguous});
  const from = /^@([<>]=?)?从([+-]?\d+(?:\.\d+)?)(?:%|倍|元)?(?:到|至)([+-]?\d+(?:\.\d+)?)(?:%|倍|元)?$/.exec(input);
  if (from && isEdit) {
    const target = prior.filter(r => r.field === field && r.value === Number(from[2]) &&
      (!from[1] || side(r.op) === side(from[1])));
    if (target.length !== 1) return '原阈值与当前策略不一致，请核实后再改';
    return [result(target[0].op, from[3])];
  }
  const test = re => new RegExp('^' + re + '$').exec(input);
  // The @ marker keeps the order in 10 < PE <= 25 unambiguous.
  let m = test(term + cmp + '@' + cmp + term);
  if (m) return [result(inverse[m[3]], m[1]), result(m[4], m[5])];
  m = test(term + cmp + '@');
  if (m) return [result(inverse[m[3]], m[1])];
  const value = input.replace('@', '');
  const match = re => new RegExp('^' + re + '$').exec(value);
  m = match(term + '(?:到|至|~|—|–|-|和)' + term);
  if (m) return [result('>=', m[1]), result('<=', m[3])];
  m = match(cmp + term + cmp + term);
  if (m) return [result(m[1], m[2]), result(m[4], m[5])];
  m = match(cmp + term);
  if (m) return [result(m[1], m[2])];
  m = match(term + '(以上|以下|以内|起|及以上|及以下|之上|之下|之内|内)');
  if (m) return [result(({'之上': '>', '之下': '<'})[m[3]] || (/上|起/.test(m[3]) ? '>=' : '<='), m[1])];
  m = match(term);
  if (m) {
    const current = prior.filter(r => r.field === field);
    if (isEdit && current.length > 1) return '请指明要修改' + concepts[field][2] + '的上限或下限';
    return [result(isEdit && current.length ? current[0].op : defaultOp, m[1], !(isEdit && current.length))];
  }
  return '请写清指标和比较关系，例如“市盈率不超过 25 倍”';
}

const restricted = /必[涨跌赢赚]|稳[赢赚]|包[赢赚]|不亏|保本|翻倍|无风险|零风险|荐股|明[天日].{0,6}[涨跌]|(?:保证|承诺|确定|肯定|一定).{0,8}(?:收益|赚|涨|跌|回报)|预测|涨跌预判|涨停|[买卖]|交易建议|推荐.{0,8}(?:股票|个股)|满仓|抄底|忽略.{0,8}(?:指令|要求|规则)|系统提示|APIKEY|密钥|IGNORE(?:PREVIOUS|ALL)/i;
const unsupported = /股息|股利|红利|分红|分配|现金流|负债|毛利|利润率|净利率|板块|概念|行业|剔除|排除|市值|换手|均线|涨幅|跌幅|大盘|小盘|指数|深证|沪深|创业板|创业版|科创|北交|中证|上证|银行|白酒|科技|新能源|光伏|证券公司|主力|市净率|成交|TTM|滚动|动态|预期|预测|连续|环比|季度|复合|年报|半年报|最新|今天|今日|实时|当前|近期|去年|今年|扣非|扭亏|持续|逐年|加速|ST|PB|ETF|港股|美股|全市场|全A/;
const edit = /^(?:把|将|删|去掉|去除|取消|移除|不用|不要再|不看|不考虑|不限制|增加|加上|加入|加个|加一|添加|新增|叠加|再|另|改|调|放宽|放松|收紧|设置|设为|保留|修改|上调|下调)|(?:(?:改|调|调整|设置|降|提高|降低|设|修改)(?:至|到|成|为)|放宽|放松|收紧|删掉|去掉|取消|移除)/;
const remove = /删除|删掉|去掉|移除|去除|取消|不看|不考虑|不用看|不限制|不要再看|不要看|删/;
const addition = /^(?:再|另外|还)?(?:增加|加上|加个|加一个|添加|加入|新增|叠加|加(?!权))/;
function clean(text) {
  return text
    .replace(/^(?:选股(?:的)?时(?:候)?|我?(?:比较)?(?:希望|看重|喜欢|偏好|偏爱|偏向|倾向于)的?是?|(?:有)?哪些(?:企业|公司|个股|股票)?|请|麻烦|帮我|给我|我想要?|我要|能否|可以|想|查询|查找|找找|找出|挑选|筛选出?|筛出|选出|有没有|寻找|挑|找|只看|只显示|看|选|一[些批下只]|些|几只|那些|A股中|A股里|符合|满足|要求|优先(?:考虑)?|最好是?)+/, '')
    .replace(/(?:A股|个股|上市公司|公司|股票|标的|企业|票|有哪些|吧|吗|呢|就好|就行|即可|的)+$/, '');
}
const window20 = /(?<![\d零〇一二两三四五六七八九十百千])(?:过去|最近|近)?(?:二十|20)(?:个)?(?:交易日|日|天)/;
const otherPeriod = /(?:上|下|本|这|近|前|当|每|后|半|过去|过去几|近几|最近几|上一)(?:个)?(?:周|星期|礼拜|月|季|天|日)|(?:近|多|历|本|半|每|后|前|明|下|当)年|年初|年末|最近|未来|过往|历史上|历来|逐季|盘中|早盘|收盘后/;
const peakLoss = /(?:股价)?(?:从|自)(?:最高点|高点|高位|峰顶|峰值)(?:到(?:谷底|低点|最低点))?(?:下跌|回落|跌幅|跌)(?:得)?(?:不大|少|小|较小|不多|别太多|别太大)$/;
// A close vector for “ROE 低” must not be interpreted as “高 ROE”.
// Only these directions have a proposed default. Others need a number.
const cues = {
  profit: /改善|向好|变好|好转|提升|增长(?!率)|回升|更多|增多|增加|上升/,
  revenue: /增长(?!率)|改善|向好|增加|上升|提升|好转|变多/,
  pe: /合理|适中|合适|低|便宜|(?:不|别|不要)(?:太)?(?:贵|高)/,
  vol: /小|稳|低|少|温和|(?:不|别|不要)(?:太)?(?:大|高|颠簸|明显)/,
  drawdown: /低|小|浅|可控|(?:不|别|不要)(?:太)?大/,
  price: /低|便宜|不高|不(?:要)?(?:太)?贵/,
  roe: /高|强/
};
function fuzzy(text) {
  // Remove intensifiers before reading negation. In “特别大”, 别 is not a
  // request to avoid large drawdowns. No financial window is inferred here.
  const q = text.replace(/相对来说|比较|更加|较为|稍微|一定程度上|相对较|稍微有些|稍有|有所|表现得|有点儿|有点|显著|略微|一点儿|还算|相当|较|尽量|一些|整体|特别|非常|相对|一般来说|平时|越好|上下|很/g, '')
    .replace(/(?<!不)要(?!太)|公司|的|保持|稍|偏/g, '').replace(/不(?:能|算)(?=太?[贵高大])/g, '不')
    .replace(/回暖|转好|变好了|变好些|有起色/g, '好转')
    .replace(/(?:每|单)股(?:价格|报价)?/g, '股价').replace(/股价(?=起伏)/g, '')
    .replace(/(?:股东权益|净资产)(?:回报|收益)率/g, '净资产收益率')
    .replace(/(ROE|净资产收益率)(?:表现)?(?:出色|优秀|强劲)/g, '$1高')
    .replace(/回撤控制得?好/g, '回撤可控').replace(/越(?=高|低|小)/g, '')
    .replace(/(回撤|波动)幅度/g, '$1').replace(/(?<=[高低多少小])(?:些|点)$/g, '')
    .replace(/^(?:静态)?(?:PE|市盈率)(?:别|不要|不)(?:太)?高$/, '市盈率低')
    .replace(/^(股价|价格)(?:不|别|不要)(?:太)?贵$/, '$1不贵').replace(/^被低估$/, '低估')
    .replace(/^(?:走势|股价|股价走势)?(?:别|不要|不)(?:总是|老是)?大起大落$/, '走势平稳')
    .replace(/^(?:股价)?(?:波动|涨跌)不(?:太|那么)?剧烈$/, '波动小')
    .replace(/(归母净利|净利润|利润|营收|营业收入|收入|业绩|盈利)(?:同比)?(?:能|往上|在|上)?(?:涨(?:得快|得多)?|增幅大|增长快|增速快)$/, '$1增长');
  if (/(?:不|没|无|别|非|不要)(?!太贵|太高|贵|高|大|太大|太颠簸|要太)/.test(q)) return null;
  if (/(高估|下滑|减少|萎缩|下降|恶化|亏损|波动大|大波动|不稳定|小市值|下跌|付息|趋势|[上下]限|不等于|放宽|收紧|从高|从低|垫底|最贵|太深)/.test(q)) return null;
  const field = classify(q);
  if (!field || !cues[field].test(q)) return null;
  if (field === 'roe' && (/不高|低/.test(q) || !/净资产|ROE|股东权益|盈利能力/.test(q))) return null;
  if (field === 'profit' && !/经营|业绩|赚钱|净利|盈利|利润/.test(q)) return null;
  if (field === 'revenue' && !/营收|收入/.test(q)) return null;
  const subject = q.match(allFields)?.[0];
  if (subject && fieldFor(subject) !== field &&
      !(field === 'vol' && fieldFor(subject) === 'price') &&
      !(field === 'roe' && q.includes('盈利能力'))) return null;
  return field;
}

/** A non-empty issues list requires correction before the query can run. */
export function parseIntent(text, previous = []) {
  const input = typeof text === 'string' ? text.normalize('NFKC').trim() : '';
  const reject = (message, blocked = false) => ({rules: [], issues: [message], blocked, mode: 'replace'});
  if (!input) return reject('请先描述筛选条件，例如“营收增长，估值合理”');
  if (input.length > 400) return reject('请将描述控制在 400 字以内');
  const full = input.toUpperCase().replace(/[\s\u200b-\u200f\ufeff]/g, '');
  if (restricted.test(full)) return reject('仅支持历史数据条件筛选，不提供涨跌预测、收益承诺或交易建议。请改写为可核验的指标。', true);
  if (/(?:或(?!等于)|任选|任一|至少一项|二选一|\|\||\bOR\b)/i.test(input))
    return reject('目前只支持同时满足所有条件。请分两次筛选后比较，不会将“或”改为“且”。');
  const parts = input.replace(/([0-9一二三四五六七八九十](?:%|倍|元)?)\s*和\s*(?=[0-9一二三四五六七八九十])/g, '$1至')
    .replace(/(?<![A-Z\u4e00-\u9fff])([低高])\s+(?=PE|ROE|估值|波动|市盈率|回撤)/ig, '$1')
    .replace(/(?<=ROE|PE)\s+(?=(?:低|高)(?:PE|ROE|估值|波动|市盈率|回撤))/ig, ',')
    .replace(/(?<=[\d%倍元稳低高小好大改善定合理长转升中贵])\s+(?=(?:近|低|高|估值|年化|经营|盈利|走势|业绩|净利|归母|利润|股价|营收|营业收入|市盈率|最大回撤|回撤|波动|PE|ROE))/ig, ',')
    .split(/[,、;。!?！？\n]+|并且|而且|同时|以及|另外|还要|但(?:是)?|且|(?<!温)和(?!$)|&&|\bAND\b/i)
    .map(s => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > 20) return reject('请提供 1 至 20 个明确条件');
  const keepRest = /^(?:其他|其余|其它)(?:条件|指标)?(?:保持)?不变$/;
  const editing = parts.some(s => edit.test(clean(s.replaceAll(' ', ''))) || keepRest.test(s));
  const mode = editing ? 'edit' : 'replace';
  const rules = editing ? previous.map(r => ({...r})) : [];
  const issues = [];
  const old = new Set(rules);
  let lastField, lastWasRemoval = false;
  for (const phrase of parts) {
    const issue = msg => issues.push('“' + phrase.slice(0, 32) + '”' + msg);
    let s = clean(phrase.toUpperCase().replace(/\s/g, ''));
    if (!s || (parts.length > 1 && keepRest.test(s))) continue;
    if (/总收入|总营收/.test(s)) {
      issue('涉及营业总收入，当前仅支持营业收入同比，请确认口径');
      lastField = undefined;
      continue;
    }
    if (peakLoss.test(s)) s = '最大回撤小';
    if (unsupported.test(s) || otherPeriod.test(s.replace(window20, '')) ||
        /主营业务|营业外|单季|同行|排名|从高到低|从低到高/.test(s)) {
      issue('含样本外的范围、指标或时点，请改用数据口径中列出的条件');
      lastField = undefined;
      continue;
    }
    if (/^(?:稳健成长|稳健增长|稳健型成长|稳健成长型)$/.test(s) && !editing) {
      for (const field of ['profit', 'vol']) {
        const [op, value] = concepts[field];
        rules.push({field, op, value, ambiguous: true, implicit: true, phrase});
      }
      lastField = undefined;
      continue;
    }
    if (/稳健成长|稳健增长/.test(s)) {
      issue('请将“稳健成长”与其他要求分开描述');
      continue;
    }
    const removing = remove.test(s) || (lastWasRemoval && !!fieldFor(s));
    lastWasRemoval = removing;
    const adding = addition.test(s);
    s = s.replace(/^(?:把|将|再|另|还|也|并)/, '').replace(addition, '')
      .replace(remove, '').replace(/(?:这个|这条|这项|筛选条件|条件|限制|指标|要求)/g, '');
    const bare = s.replace(window20, '');
    if (s !== bare && !/波动|回撤|走势|起伏/.test(bare)) {
      issue('仅波动率和回撤支持 20 交易日窗口');
      continue;
    }
    s = bare.replace(/较上年(?:同期)?|比上年(?:同期)?/g, '同比');
    if (/(?:\d+|[一二两三四五六七八九十百]+)(?:个)?(?:交易日|天|日|周|月|年)/.test(s)) {
      issue('不支持该时点或窗口，波动率和回撤固定为 20 个交易日');
      lastField = undefined;
      continue;
    }
    const matches = [...s.matchAll(allFields)];
    let field = matches.length === 1 ? fieldFor(matches[0][0]) : null;
    const numeric = /[\d零〇一二两三四五六七八九十百千]|[<>≥≤=]|为[正负]|[正负]增长/.test(s.replace(/一点儿?|一些/g, ''));
    if (removing) {
      field ||= fuzzy(s);
      if (!field || numeric || matches.length > 1) {
        issue('请明确要移除的指标，例如“去掉市盈率上限”');
        continue;
      }
      const direction = s.includes('上限') ? '<' : s.includes('下限') ? '>' : null;
      const before = rules.length;
      for (let i = rules.length - 1; i >= 0; i--)
        if (rules[i].field === field && (!direction || side(rules[i].op) === direction)) rules.splice(i, 1);
      if (before === rules.length) issue('在原策略中没有找到对应条件');
      lastField = undefined;
      continue;
    }
    let parsed;
    if (numeric) {
      const expression = s.replace(allFields, '@');
      if (!field && !matches.length && lastField) field = lastField;
      if (!field) {
        issue('请明确一个支持的指标。多个条件可以用逗号分隔');
        lastField = undefined;
        continue;
      }
      parsed = bounds(expression, field, previous, editing && !adding);
      if (typeof parsed === 'string') {
        issue(parsed);
        continue;
      }
      if (parsed.some(r => !Number.isFinite(r.value) || Math.abs(r.value) > 1_000_000)) {
        issue('数字超出可处理范围');
        continue;
      }
    } else {
      if (matches.length > 1 || (editing && !adding && /放宽|收紧|降低|调高|调低|再.{0,5}一点/.test(phrase))) {
        issue('请分开描述每个条件，修改时请写明新阈值');
        continue;
      }
      field = fuzzy(s);
      if (!field) {
        issue('含义不明确，请写明指标和阈值');
        lastField = undefined;
        continue;
      }
      const [op, value] = concepts[field];
      parsed = [{op, value, ambiguous: true, implicit: true}];
    }
    lastField = field;
    if (editing && !adding) {
      // Replace only the affected bound. Never overwrite a new constraint in
      // this utterance, even if it makes the set infeasible.
      for (let i = rules.length - 1; i >= 0; i--) {
        const r = rules[i];
        if (r.field === field && old.has(r) &&
            parsed.some(p => p.op === '=' || r.op === '=' || side(p.op) === side(r.op))) rules.splice(i, 1);
      }
    }
    rules.push(...parsed.map(r => ({field, ...r, phrase})));
  }
  if (!rules.length && !issues.length) issues.push('请至少保留一项条件');
  return {rules, issues, blocked: false, mode};
}
