import { metrics, evaluate, diff } from './engine.mjs'
import { leaveOneOut, explainExclusions } from './analysis.mjs'
import { esc, icon, fmt, label, sym, repair, formatValue, states, sourceNotes } from './explain.mjs'

const badge = (state, text = states[state]) => `<span class="badge ${state}">${esc(text)}</span>`
const openStock = row => `<button type="button" class="action" data-act="stock" data-k="${esc(row.code)}">${esc(row.name)}</button>`
const names = (codes, rows) => codes.map(code => rows.find(r => r.code === code)).filter(Boolean).map(openStock).join('、')
const note = dirty => dirty ? '<p class="warning">条件有未确认的修改，请以本页列出的阈值为准。</p>' : ''
const table = (columns, body) => `<div class="scroll"><table class="mini"><thead><tr>${columns.map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`

function voteTable(rows, sensitivity) {
  return table(['股票', '基准结果', '入选次数', '阈值变化后'], rows.map(row => {
    const n = sensitivity.passes[row.code], total = sensitivity.total
    const result = n === total ? '始终入选' : !n ? '均未入选'
      : row.status === 'in' ? `${total - n} 组移出` : `${n} 组新增`
    return `<tr><td>${openStock(row)}</td><td>${badge(row.status)}</td><td><b>${n}</b> / ${total}</td><td>${result}</td></tr>`
  }).join(''))
}

function boundaries(sensitivity, rules) {
  return table(['指标', '原阈值', '收紧一组', '放宽一组'], sensitivity.variants.map(({ field, values }, i) => {
    const { op, value } = rules[i]
    const { label: name, unit } = metrics[field]
    const tighter = n => op.startsWith('<') ? n < value : n > value
    const tight = values.slice(1).find(tighter)
    const loose = values.slice(1).find(n => !tighter(n))
    const render = n => n == null ? '—' : esc(n + unit)
    return `<tr><td>${esc(name)} ${esc(sym(op))}</td><td>${render(value)}</td><td>${render(tight)}</td><td>${render(loose)}</td></tr>`
  }).join(''))
}

export function stressBody(ctx) {
  const { rows, rules, results, sensitivity: s, source, dirty } = ctx
  const count = state => results.filter(r => r.status === state).length
  const current = count('in')
  const changes = leaveOneOut(rows, rules)
  const removals = table(['移除的条件', '入选总数', '新增股票'], changes.map(({ added }, i) =>
    `<tr><td>${esc(label(rules[i]))}</td><td>${current + added.length} 只</td><td>${added.length
      ? `<b class="ok">+${added.length}</b>　${names(added, rows)}` : '无新增'}</td></tr>`).join(''))
  const baseline = `${note(dirty)}<p class="muted">${esc(source.asOf)} · 同一批 ${rows.length} 只股票 · 基准入选 ${current} 只，排除 ${count('out')} 只，待核实 ${count('unknown')} 只</p>`
  const shares = explainExclusions(results)
  const distribution = table(['条件','仅此项未过','与其他项同时未过','分摊排除数'], shares.map((c,i) =>
    `<tr><td>${esc(label(rules[i]))}</td><td>${c.only}</td><td>${c.shared}</td><td>${fmt(c.credit,3)}</td></tr>`).join(''))
  const attribution = `<details><summary>多项同时失败时，怎样分摊 ${count('out')} 只排除股？</summary>
    <p>按所有可能的条件顺序取平均。若一只股票有 k 项明确失败，每项各分得 1/k。缺失项不算失败。这个分摊相当于对排除数量计算 Shapley 值，与条件排列顺序无关。</p>
    ${distribution}<p class="muted">分摊之和为 ${fmt(shares.reduce((a,b)=>a+b.credit,0),2)}。显示值有舍入。这解释的是规则重叠，不能推断市场因果关系。</p></details>`
  const removeSection = `<h3>哪项条件影响最大？</h3>
    <p class="muted">每次只移除一项，其余阈值保持不变。新增名单可能重叠，不能直接相加。</p>
    ${removals}${attribution}${rules.length === 1 ? '<p class="muted">移除唯一条件后，全部样本都计入对照组。</p>' : ''}`
  if (!s) return `${baseline}<p class="warning">未执行联合检验。请将条件控制在 6 项以内，再查看组合结果。</p>${removeSection}`
  const active = results.filter(row => s.passes[row.code] > 0)
    .sort((a, b) => s.passes[b.code] - s.passes[a.code])
  const never = results.filter(row => s.passes[row.code] === 0)
  return `${baseline}
    <div class="callout"><b>${s.core.length} 只在 ${s.total} 组条件下始终入选</b>
      <p>另有 ${current - s.core.length} 只基准入选股在部分组合中移出，${active.length - current} 只在部分组合中新入选。</p>
    </div>
    <h3>各股对阈值变化的敏感度</h3>
    <p class="muted">每组有效条件计一次，含基准方案。入选次数仅反映筛选结果是否稳定，不能用来预测收益。</p>
    ${active.length ? voteTable(active, s) : '<p>所有组合都没有入选股票。</p>'}
    ${never.length ? `<details><summary>查看所有组合均未入选的 ${never.length} 只</summary>${voteTable(never, s)}</details>` : ''}
    ${removeSection}
    <h3>${s.total} 组条件如何产生？</h3>
    <p>每项保留原阈值和比较符，再各尝试收紧、放宽一个观测值组。同值股票一起变化。遇到样本边界时只取存在的相邻值，等号条件保持不变。</p>
    <p class="math">${s.variants.map(v => v.values.length).join(' × ')} = ${s.total + s.dropped} 组，排除 ${s.dropped} 组冲突后，实际检验 ${s.total} 组。</p>
    <details><summary>查看各项临界值与计算精度</summary>
      <p class="muted">下表保留计算原值，不对相邻阈值取整。横线表示该方向无新分组。缺失数据不参与分组，也不计入通过次数。</p>
      ${boundaries(s, rules)}</details>`
}

function gap(check) {
  if (check.state === 'missing') return '—'
  const d = check.actual - check.value
  if (d === 0) return check.state === 'fail' ? '相等，未过严格边界' : '恰好相等'
  const unit = metrics[check.field].unit
  const magnitude = Math.abs(d) < 0.0001 ? '不足 0.0001' : fmt(Math.abs(d), Math.abs(d) < 0.01 ? 4 : 2)
  return `${d > 0 ? '高' : '低'} ${magnitude}${unit === '%' ? ' 个百分点' : unit}`
}

function checkTable(row) {
  const state = { pass: ['in', '通过'], fail: ['out', '未通过'], missing: ['unknown', '缺失'] }
  return table(['执行条件', '实际值', '与阈值相比', '判定'], row.checks.map(c => {
    const actual = formatValue(row, c.field)
    const roundedToBoundary = c.actual !== null && c.actual !== c.value && fmt(c.actual) === fmt(c.value)
    return `<tr><td>${esc(label(c))}</td><td><b>${roundedToBoundary ? esc(c.actual + metrics[c.field].unit) : esc(actual)}</b></td>
      <td>${gap(c)}</td><td>${badge(...state[c.state])}</td></tr>`
  }).join(''))
}

function trial(ctx, row) {
  if (row.status !== 'out') return ''
  const proposal = repair(row, ctx.rules)
  if (!proposal) return '<p class="warning">无法仅靠放宽不等式使这只股票入选。请检查缺失值、等号条件和其他约束。</p>'
  const after = evaluate(ctx.rows, proposal.next)
  const { added, removed } = diff(ctx.results, after)
  const changes = proposal.changes.map(({ i, from, to, field }) => {
    const { label: name, unit } = metrics[field]
    return `<p>${esc(name)} ${esc(sym(ctx.rules[i].op))} ${esc(from)}${unit}　改为 <b>${esc(sym(ctx.rules[i].op))} ${fmt(to)}${unit}</b></p>`
  }).join('')
  return `<h3>怎样调整才会入选？</h3>
    <div class="box"><p class="muted">只放宽未通过的 ${proposal.changes.length} 项，保留比较符。按 0.01 步长寻找最近可行阈值，次数按整数计算。</p>
    ${changes}
    <p>试算后入选 <b>${after.filter(r => r.status === 'in').length} 只</b>，新增 ${added.length} 只，移出 ${removed.length} 只。</p>
    <p>新增　${names(added, ctx.rows)}</p>
    <button type="button" class="primary" data-act="repair" data-k="${esc(row.code)}">${icon('sliders-horizontal')}试算临界条件</button></div>`
}

export function stockBody(ctx, code) {
  const row = ctx.results.find(r => r.code === code)
  if (!row) return '<p class="warning">当前结果中找不到这只股票，请重新筛选。</p>'
  const s = ctx.sensitivity
  const passed = row.checks.filter(c => c.state === 'pass').length
  const missing = row.checks.filter(c => c.state === 'missing')
  const failed = row.checks.filter(c => c.state === 'fail')
  const conclusion = failed.length ? `${failed.map(c => esc(metrics[c.field].label)).join('、')}未达到要求。`
    : missing.length ? '尚无明确失败项，缺失数据使结果无法确认。' : '全部条件同时满足。'
  return `${note(ctx.dirty)}
    <div class="row">${badge(row.status)}<span class="muted">${esc(row.code)} · ${esc(row.industry)}</span><span class="spacer"></span>
      <button type="button" class="secondary" data-act="pick" data-k="${esc(row.code)}">${icon('git-compare-arrows')}加入对比</button></div>
    <div class="callout"><b>${passed} / ${row.checks.length} 项通过</b>　${conclusion}
      ${s ? `<p>在 ${s.total} 组相邻阈值中入选 <b>${s.passes[row.code]} 次</b>。该次数仅反映条件敏感度。</p>` : ''}</div>
    <h3>逐项核验</h3>
    ${checkTable(row)}
    ${[...new Map(missing.map(c=>[c.reason,c])).values()].map(c => `<p class="warning">${esc(c.reason)}</p>`).join('')}
    <p class="muted">差额按实际值减阈值计算，判定使用未舍入数值。百分比之间的差额用百分点表示。</p>
    <details><summary>查看阈值来源与判定原值</summary>
      ${table(['原始描述', '阈值来源', '实际执行条件', '判定原值'], row.checks.map((c, i) => {
        const r = ctx.rules[i]
        return `<tr><td>${esc(r.phrase || '—')}</td><td>${esc(r.basis || '手动设置')}</td><td>${esc(label(c))}</td><td>${c.actual == null ? '缺失' : esc(c.actual + metrics[c.field].unit)}</td></tr>`
      }).join(''))}</details>
    ${trial(ctx, row)}
    ${sourceNotes(row, ctx.source)}`
}
