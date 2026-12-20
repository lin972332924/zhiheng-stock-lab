import {metrics,evaluate,checkRules,diff} from './engine.mjs'
import {quantile} from './analysis.mjs'
import {paths} from './icons.mjs'

export const esc = value=>String(value??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]))
export const icon = (name,size=17)=>`<svg class="ic" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${paths[name]||''}</svg>`
export const sym = op=>({'<=':'≤','>=':'≥'}[op]||op)
export const fmt = (v,n=2)=>Number.isFinite(v)?v.toLocaleString('zh-CN',{minimumFractionDigits:n,maximumFractionDigits:n}):'—'
export const label = r=>`${metrics[r.field].label} ${sym(r.op)} ${r.value??'—'}${metrics[r.field].unit}`
export const formatValue = (r,f)=>r[f]==null?'缺失':fmt(r[f],f==='events'?0:2)+metrics[f].unit
export const states={in:'入选',out:'排除',unknown:'待核实'}
export function candidates(rows,rules,index){
  const r=rules[index], field=r.field
  const derived = {
    profit:[['profit','>',0,'利润正增长'],['revenue','>',0,'营收正增长']],
    revenue:[['revenue','>',0,'营收正增长'],['profit','>',0,'利润正增长']],
    vol:[['drawdown','<=',null,'回撤 P50'],['events','=',0,'无放量下跌']],
    pe:[['peer','<',0,'低于同行中位']],
    peer:[['pe','<=',null,'静态 PE P50'],['peer','<',0,'低于同行中位']],
    cash:[['cash','>=',100,'现金覆盖利润'],['cashDelta','>',0,'覆盖率改善']],
    cashDelta:[['cashDelta','>',0,'覆盖率改善'],['cash','>=',100,'现金覆盖利润']],
    growth2:[['profit','>',0,'当年正增长'],['growth2','>',0,'两年均正增']],
    hist:[['hist','<=',50,'下半区']],
    events:[['events','=',0,'无放量下跌'],['events','<=',1,'最多一次'],['vol','<=',null,'波动 P50']],
    drawdown:[['vol','<=',null,'波动 P50']]
  }
  const options=(derived[field]||[]).concat(field==='events'?[]:[.25,.5,.75].map(q=>[field,r.op,null,'P'+q*100]))
  return options.map(([f,op,value,basis])=>{
    const num=value??quantile(rows.map(row=>row[f]),Number(basis.slice(-2))/100)
    if(!Number.isFinite(num)) return null
    const next=rules.with(index,{...r,field:f,op,value:+num.toFixed(2),basis,ambiguous:false,implicit:false})
    if (checkRules(next).length) return null
    return {basis,next,rule:next[index],count:evaluate(rows,next).filter(a=>a.status==='in').length}
  }).filter(Boolean)
}

// Find the closest executable edit on a 0.01 grid for each failed predicate.
// No threshold changes are made until the visitor explicitly applies a proposal.
export function repair(row,rules){
  if(row.status!=='out'||row.checks.some(c=>c.state==='missing')) return null
  const changes=[]
  const next=rules.map((r,i)=>{
    const c=row.checks[i]
    if(c.state!=='fail')return r
    const v=c.actual, plus=c.op.startsWith('<')
    if(c.op==='=')return r
    const scale=c.field==='events'?1:100
    let ticks=Math.round(v*scale)
    const passes=n=>plus?(c.op==='<'?v<n:v<=n):(c.op==='>'?v>n:v>=n)
    if(!passes(ticks/scale)) ticks+=plus?1:-1
    const value=ticks/scale
    changes.push({i,from:r.value,to:value,field:r.field})
    return {...r,value,basis:'临界试算',implicit:false,ambiguous:false}
  })
  if(checkRules(next).length||evaluate([row],next)[0].status!=='in')return null
  return {next,changes}
}

export function scenario(rows,rules,index,value){
  const next=rules.with(index,{...rules[index],value,basis:'手动调整',implicit:false,ambiguous:false})
  if(checkRules(next).length)return null
  const result=evaluate(rows,next)
  return {next,count:result.filter(r=>r.status==='in').length,...diff(evaluate(rows,rules),result)}
}

// The line is a staircase over *actual observations*. No interpolated hit counts.
export function plot(rows,rules,index){
  const r=rules[index], data=rows.map(row=>row[r.field]).filter(Number.isFinite)
  if(!data.length||r.op==='=')return null
  const other=rules.filter((_,i)=>i!==index)
  const pool=other.length?evaluate(rows,other).filter(a=>a.status==='in'):rows
  const eligible=pool.map(a=>a[r.field]).filter(Number.isFinite)
  if(!eligible.length)return null
  const upper=r.op.startsWith('<'),threshold=r.value
  const extent=[...eligible,threshold], a=Math.min(...extent), b=Math.max(...extent)
  const floor=['profit','revenue','roe','cash','cashDelta','growth2'].includes(r.field)?-1e6:r.field==='peer'?-100:0
  const span=Math.max(b-a,1)
  const min=Math.max(floor,Math.floor(a-span*.06)), max=Math.min(['drawdown','hist'].includes(r.field)?100:r.field==='events'?20:1e6,Math.ceil(b+span*.06))
  if(max<=min)return null
  const maxY=Math.max(4,Math.ceil(eligible.length/4)*4)
  const x=v=>32+(v-min)/(max-min)*396
  const y=n=>136-n/maxY*114
  const axis=Array.from({length:5},(_,j)=>j*maxY/4)
  const tallies=Array.from({length:6},(_,j)=>min+j*(max-min)/5)
  const count=evaluate(rows,rules).filter(a=>a.status==='in').length
  let c=upper?0:eligible.length,d=`M32,${y(c)}`
  for(const v of eligible.sort((u,v)=>u-v)){ c+=upper?1:-1; d+=` H${x(v)} V${y(c)}` }
  d+=' H428'
  const px=x(threshold),py=y(count),box=Math.max(64,Math.min(px,397))
  const svg=`<svg class="curve" viewBox="0 0 450 168" role="img" aria-label="横轴是${metrics[r.field].label}阈值，纵轴是入选只数。当前${threshold}${metrics[r.field].unit}入选${count}只">
  <defs><linearGradient id="shade" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#6f7af9" stop-opacity=".27"/><stop offset="100%" stop-color="#7783fc" stop-opacity=".025"/></linearGradient></defs>
  ${axis.map(n=>`<path d="M32 ${y(n)}H428" stroke="#dfe4ee" stroke-dasharray="3 4"/><text x="20" y="${y(n)+4}" text-anchor="end">${n}</text>`).join('')}
  <path d="${d} V136 H32Z" fill="url(#shade)"/><path d="${d}" fill="none" stroke="#5465ed" stroke-width="2.7" stroke-linejoin="round"/>
  ${tallies.map(n=>`<text x="${x(n)}" y="157" text-anchor="middle">${+n.toFixed(1)}</text>`).join('')}
  <path d="M${px} ${py}V136" stroke="#525cea" stroke-width="1.4" stroke-dasharray="4 3"/>
  <circle cx="${px}" cy="${py}" r="10" fill="#5565f4" opacity=".16"/><circle cx="${px}" cy="${py}" r="5.7" fill="#5264ed" stroke="white" stroke-width="2"/>
  <g transform="translate(${box} ${py<36?py+22:py-21})"><rect x="-34" y="-12" width="68" height="24" rx="6" fill="#3444c4"/><text class="point-label" x="0" y="4.5" text-anchor="middle">${count} 只</text></g></svg>`
  return {svg,min,max}
}

export function sourceNotes(row,snap){
  const link=(url,name)=>url?`<a target="_blank" rel="noopener noreferrer" href="${esc(url)}">${esc(name)} ${icon('external-link',14)}</a>`:''
  const {raw,stats,dividend}=row
  const lines=raw?['profit','revenue'].map(f=>`<tr><td>${f==='profit'?'归母净利润':'营业收入'}</td><td>${fmt(raw[f+snap.period])}</td><td>${fmt(raw[f+(+snap.period-1)])}</td><td>${formatValue(row,f)}</td></tr>`).join(''):''
  return `<h3>财报原始字段</h3><p class="muted">${snap.period} 年报 · ${row.reportDate} 披露 · 金额单位为${esc(raw?.unit)}</p>
  <div class="scroll"><table class="mini"><thead><tr><th>字段</th><th>${snap.period} 年</th><th>上年可比数</th><th>同比</th></tr></thead><tbody>${lines}</tbody></table></div>
  <p>基本每股收益 <b>${row.eps??'—'}</b> 元/股　加权 ROE <b>${formatValue(row,'roe')}</b></p>
  ${row.note?`<p>${esc(row.note)}</p>`:''}
  <div class="links">${link(row.url,row.source)} ${link(row.extraUrl,'交叉核对公告')}</div>
  <h3>行情与派生指标</h3>
  <p class="muted">${snap.dates[0]} 至 ${snap.asOf} · 21 个交易日 · 未复权收盘价</p>
  <div class="math">
  <p><b>静态市盈率</b>　${row.pe==null?'缺少有效价格或正的基本每股收益，无法计算。':`${fmt(row.price)} 元 ÷ ${row.eps} 元/股 ≈ ${fmt(row.pe,4)} 倍`}</p>
  <p><b>年化波动率</b>　${row.vol==null?'缺失，未补值':`${fmt(row.vol,4)}%　每日简单收益率 r = 收盘价 ÷ 前收盘价 − 1<br>Σr = ${stats.sum.toFixed(9)}　 Σr² = ${stats.squares.toFixed(9)}<br>√[(Σr² − (Σr)² / 20) × 252 / 19] × 100%`}</p>
  <p><b>最大回撤</b>　${row.drawdown==null?'缺失，未补值':`${fmt(row.drawdown,4)}%　1 − ${fmt(stats.trough)} / ${fmt(stats.peak)}<br>${stats.peakDate} 峰值至 ${stats.troughDate} 谷值，单位为元`}</p></div>
  <div class="links">${link(row.priceUrl,row.priceSource)} ${link(row.verifyUrl,row.verifyUrl?.includes('yahoo')?'Yahoo Finance · 历史价格':'英为财情 · 历史价格')}</div>
  ${dividend?`<p class="warning">窗口内 ${dividend.date} 除息，每股派息 ${fmt(dividend.cash)} 元（税前）。未复权序列包含分红影响。${link(dividend.url,'分红公告')}</p>`:''}
  <p class="muted">行情页可能默认展示其他日期，请按上述区间核查 Close 列。年报 EPS 未按后续股本变化重算。入选判定使用计算原值，显示数值经过舍入。</p>`
}

