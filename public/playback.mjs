import { enrichUniverse, replay } from './research.mjs'
import { metrics, checkRules } from './engine.mjs'
import { esc, icon, fmt, label, sym } from './explain.mjs'

const finite = Number.isFinite
const positive = n => finite(n) && n > 0
const percent = n => (n > 0 ? '+' : '') + fmt(n) + '%'
const table = (columns, body) => `<div class="scroll"><table class="mini"><thead><tr>${columns.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
const link = (url, text) => {
  if (!/^https?:\/\//i.test(url)) return esc(text)
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)} ${icon('external-link', 13)}</a>`
}

function controls(costBps, dirty) {
  const choices = [0, 5, 10, 20, 50].map(bps =>
    `<option value="${bps}" ${bps === costBps ? 'selected' : ''}>${bps} bp</option>`).join('')
  return `<div class="row"><b>2026 年</b><span class="muted">11 月 20 日收盘筛选 · 11 月 23 日开盘建仓 · 12 月 18 日收盘退出</span>
    <span class="spacer"></span><label for="replayCost">单边成本</label>
    <span class="select"><select id="replayCost" style="height:34px">${choices}</select>${icon('chevron-down', 14)}</span></div>
    ${dirty ? '<p class="warning">此处按当前草稿试算，尚未确认筛选条件。</p>' : ''}`
}

// Only structural inapplicability can be removed with consent. A missing
// quote, missing filing or incomplete history blocks the entire run, even
// when this same stock is ineligible for an independent reason.
function partition(ctx) {
  const historical = enrichUniverse(ctx.source, true)
  const index = new Map(historical.map(row => [row.code, row]))
  const end = new Map(ctx.source.rows.map(row => [row.code, row]))
  const fields = new Set(ctx.rules.map(rule => rule.field))
  const eligibleCodes = [], excluded = [], blocked = []
  const missingPeerInput = r => !positive(r.price) || !finite(r.eps) ||
    !r.reportDate || r.reportDate >= '2026-11-20'
  for (const { code } of ctx.rows) {
    const row = index.get(code)
    if (!row) throw new Error('当前样本包含快照外代码 ' + code)
    const missing = new Set(), reasons = new Set()
    const { prior, quality, raw, industry } = row
    const financial = /银行|保险|证券/.test(industry)
    if (!positive(row.price)) missing.add('信号日收盘价')
    if (!positive(prior.open23)) missing.add('次日开盘价')
    if (!positive(end.get(code).price)) missing.add('期末收盘价')
    if (!prior.priceUrl || !end.get(code).priceUrl) missing.add('行情出处')
    if (!row.reportDate || row.reportDate >= '2026-11-20') missing.add('信号前已披露的年报')
    if (fields.has('peer') && historical.some(p => p.industry === industry && missingPeerInput(p)))
      missing.add('完整的同行市场与盈利数据')
    for (const field of fields) {
      if (finite(row[field])) continue
      if ((field === 'pe' || field === 'peer') && finite(row.eps) && row.eps <= 0)
        reasons.add(`基本每股收益为 ${row.eps} 元，无法比较正市盈率`)
      else if (field === 'peer' && row.peerN < 3 && industry)
        reasons.add(`${industry}仅 ${row.peerN} 只有效正市盈率，少于 3 只`)
      else if (field === 'cash' || field === 'cashDelta') {
        if (financial) reasons.add(`${industry}不适用经营现金流覆盖率`)
        else {
          const data = [raw?.profit2025, quality.cf25]
          if (field === 'cashDelta') data.push(raw?.profit2024, quality.cf24)
          if (!data.every(finite) || !raw?.unit || !quality.unit) missing.add('经营现金流、净利润或其单位')
          else if (raw.profit2025 <= 0 || (field === 'cashDelta' && raw.profit2024 <= 0))
            reasons.add('覆盖率分母为非正归母净利润')
          else missing.add(metrics[field].label)
        }
      } else if (field === 'growth2' && finite(quality.profit23) && finite(raw?.profit2024) &&
        (quality.profit23 <= 0 || raw.profit2024 <= 0)) {
        reasons.add('两年利润增速存在非正基数')
      } else missing.add(metrics[field].label)
    }
    if (missing.size) blocked.push({ row, reason: [...missing].join('、') })
    else if (reasons.size) excluded.push({ row, reason: [...reasons].join('、') })
    else eligibleCodes.push(code)
  }
  return { eligibleCodes, excluded, blocked }
}

function exclusions(items) {
  return table(['股票', '原因'], items.map(({ row, reason }) =>
    `<tr><td>${esc(row.name)} <small>${esc(row.code)}</small></td><td>${esc(reason)}</td></tr>`).join(''))
}

function thresholdTable(ctx, run) {
  const bound = rule => esc(sym(rule.op) + ' ' + rule.value + metrics[rule.field].unit)
  return table(['指标', '阈值来源', '12 月 18 日条件', '11 月 20 日执行'], run.rules.map((r, i) =>
    `<tr><td>${esc(metrics[r.field].label)}</td><td>${esc(r.basis || '固定阈值')}</td><td>${bound(ctx.rules[i])}</td><td><b>${bound(r)}</b></td></tr>`).join(''))
}

function portfolioTable(run) {
  const line = (title, n, gross, net) =>
    `<tr><td>${title}</td><td>${n} 只</td><td>${percent(gross)}</td><td>${fmt(gross - net, 3)}</td><td><b>${percent(net)}</b></td></tr>`
  return table(['等权组合', '数量', '毛收益率', '成本拖累（百分点）', '净收益率'],
    line('策略', run.trades.length, run.gross, run.net) +
    line('同范围基准', run.universe.length, run.benchmarkGross, run.benchmarkNet))
}

function tradeTable(list) {
  return table(['证券 / 行情', '信号收盘', '次日开盘', '期末收盘', '毛收益率', '净收益率'],
    list.map(t => `<tr><td>${link(t.priceUrl, t.name)}<br><small>${esc(t.code)}${t.dividend ? ' · 除息' : ''}</small></td>
     <td>${fmt(t.signalPrice)}</td><td>${fmt(t.entry)}</td><td>${fmt(t.exit)}</td>
     <td>${percent(t.gross)}</td><td><b>${percent(t.net)}</b></td></tr>`).join(''))
}

function auditTable(run) {
  return table(['证券', '2025 年报披露日', '11 月 20 日判定依据'], run.results.map(r =>
    `<tr><td>${esc(r.name)}<br><span class="badge ${r.status}">${r.status === 'in' ? '入选' : '排除'}</span></td>
     <td>${link(r.url, r.reportDate)}</td>
     <td>${r.checks.map(c => esc(c.reason)).join('<br>')}</td></tr>`).join(''))
}

// All rows are local and use the exact same simulation instance as the view.
function download(run, excluded) {
  const picked = new Set(run.trades.map(t => t.code))
  const data = [
    ['历史回放', '未复权价格，不含现金红利，单窗口结果仅供核验'],
    ['筛选日', '建仓日', '退出日', '单边成本（bp）', '策略净收益率（%）', '基准净收益率（%）', '超额（百分点）'],
    [run.signalDate, run.entryDate, run.exitDate, run.costBps, run.net, run.benchmarkNet, run.excess],
    ['信号日条件', ...run.rules.map(label)], [],
    ['代码', '证券', '组合', '信号日收盘（元）', '建仓开盘（元）', '期末收盘（元）', '毛收益率（%）',
      '成本拖累（百分点）', '净收益率（%）', '年报披露日', '年报', '行情', '信号日判定'],
    ...run.universe.map((t, i) => {
      const r = run.results[i]
      return [t.code, t.name, picked.has(t.code) ? '策略及基准' : '仅基准', t.signalPrice, t.entry, t.exit,
        t.gross, t.cost, t.net, r.reportDate, r.url, t.priceUrl, r.checks.map(c => c.reason).join(' ')]
    }),
    ...excluded.map(({ row, reason }) => [row.code, row.name, '不纳入两组', reason])
  ]
  function cell(val) {
    const safe = typeof val === 'string' && /^\s*[=+@-]/.test(val) ? "'" + val : String(val ?? '')
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const csv = data.map(line => line.map(cell).join(',')).join('\r\n')
  const uri = 'data:text/csv;charset=utf-8,%EF%BB%BF' + encodeURIComponent(csv)
  return `<a class="action" href="${uri}" download="zhiheng-20261120-20261218-${run.costBps}bp.csv">${icon('download', 15)} 导出本次明细</a>`
}

function summary(ctx, run, excluded) {
  const n = run.trades.length
  const relative = run.excess === 0 ? '与基准持平'
    : `比基准${run.excess > 0 ? '高' : '低'} ${fmt(Math.abs(run.excess))} 个百分点`
  const dividends = run.universe.filter(t => t.dividend)
  const dates = run.results.map(r => r.reportDate).sort()
  return `<div class="callout" style="margin-top:14px">
    <b>策略净收益率 ${percent(run.net)}，${relative}</b>
    <p>信号日从 ${run.universe.length} 只中选出 ${n} 只。按当时的条件等权持有至窗口结束，不计现金红利。</p>
    </div>
    ${portfolioTable(run)}
    <div class="row"><span class="muted">两组均扣除双边成本 · 单次历史模拟，不能外推</span>
    <span class="spacer"></span>${download(run, excluded)}</div>
    ${excluded.length ? `<details open><summary>已按确认范围缩小两组样本，排除 ${excluded.length} 只</summary>${exclusions(excluded)}</details>` : ''}
    <h3>信号日实际使用了哪些条件？</h3>
    <p class="muted">按 11 月 20 日的可比样本重算分位数。同行中位数取当时样本池的同行，手动设置的数值沿用原值。</p>
    ${thresholdTable(ctx, run)}
    <p class="warning">${esc(run.warnings[0])}</p>
    <h3>策略模拟成交 · ${n} 只</h3>
    <p class="muted">每只分配初始资金的 ${fmt(100 / n)}%。股价单位为元，证券名称链接到历史行情。</p>
    ${tradeTable(run.trades)}
    ${dividends.length ? `<p class="warning">窗口内记录的除息股票包括 ${dividends.map(t => link(t.dividend.url, t.name)).join('、')}。未复权价格未加回现金红利，可能低估持有期总回报。</p>` : ''}
    <div class="stack">
      <details><summary>核对同范围等权基准 · ${run.universe.length} 只</summary>${tradeTable(run.universe)}</details>
      <details><summary>查看年报与逐股判定 · ${dates[0]} 至 ${dates.at(-1)} 披露</summary>${auditTable(run)}</details>
      <details><summary>成本和收益如何计算？</summary>
       <div class="math"><p>单边成本率 c = ${run.costBps} ÷ 10,000 = ${fmt(run.costBps / 100)}%。</p>
       <p>毛收益率 = 期末价 ÷ 建仓价 − 1</p>
       <p>净收益率 = 期末价 ÷ 建仓价 × (1 − c) ÷ (1 + c) − 1</p>
       <p>两组分别取各自成分收益率的算术平均。超额为策略净收益率减基准净收益率。计算保留原精度，表格显示值经过舍入。</p></div>
       <p class="muted">${esc(run.warnings[1])}${esc(run.warnings[2])}</p></details>
    </div>`
}

export function playbackBody(ctx, costBps = 10, eligible = false) {
  const top = controls(costBps, ctx.dirty)
  try {
    const problems = checkRules(ctx.rules)
    if (problems.length) throw new Error(problems.join(' '))
    const { eligibleCodes, excluded, blocked } = partition(ctx)
    if (blocked.length) return `${top}<h3>回放暂停 · ${blocked.length} 只缺少必要数据</h3>
      <p class="warning">无法核实下列股票的信号或成交数据。为避免改变结果，未跳过缺失记录，也未用后续行情补值。</p>
      ${exclusions(blocked)}`
    if (excluded.length && (!eligible || !eligibleCodes.length)) {
      return `${top}<h3>${ctx.rows.length} 只中有 ${excluded.length} 只不适用当前指标</h3>
      <p>完整范围暂不能回放。下列记录的财务或同行口径不具可比性。</p>
      ${eligibleCodes.length ? `<div class="box">
        <p>若继续，将同时从策略和基准中移除这 ${excluded.length} 只，按剩余 ${eligibleCodes.length} 只重算信号日分位数。原筛选条件和股票池保持不变。</p>
        <button type="button" class="primary" data-act="eligible">同意用 ${eligibleCodes.length} 只可比样本回放</button></div>`
        : '<p class="warning">没有可比较的样本，请调整指标或范围。</p>'}
      ${exclusions(excluded)}`
    }
    const run = replay(ctx.source, ctx.rules, eligibleCodes, costBps)
    return top + summary(ctx, run, excluded)
  } catch (error) {
    return `${top}<h3>本次未生成回放结果</h3><p class="warning">${esc(error.message)}</p>`
  }
}
