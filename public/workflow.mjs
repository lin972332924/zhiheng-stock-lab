import {quantile} from './analysis.mjs'
import {esc,label,fmt,icon,formatValue} from './explain.mjs'

const uniq=values=>[...new Set(values)]
const valid=list=>Array.isArray(list)&&list.every(n=>typeof n==='string'&&n.length<=20)
export function cleanScope(scope={}){
  if(!valid(scope.include)||!valid(scope.exclude))throw Error('行业范围格式有误。')
  return {include:uniq(scope.include),exclude:uniq(scope.exclude)}
}
export const unrestricted=()=>({include:[],exclude:[]})
export function changeScope(current,patch,edit){
  if(patch.operation==='clear')return unrestricted()
  if(patch.operation==='keep')return edit?cleanScope(current):unrestricted()
  if(patch.operation==='replace')return cleanScope(patch)
  // Empty inclusion means the entire pool. Re-admitting a previously
  // excluded industry must not discard all the other allowed industries.
  const include=current.include.length?uniq([...current.include,...patch.include]):[]
  const exclude=uniq([...current.exclude.filter(x=>!patch.include.includes(x)),...patch.exclude])
  return cleanScope({include,exclude})
}
export const inScope=(row,s)=>(!s.include.length||s.include.includes(row.industry))&&!s.exclude.includes(row.industry)
export const describeScope=s=>[s.include.length?'仅看'+s.include.join('、'):'',s.exclude.length?'排除'+s.exclude.join('、'):''].filter(Boolean).join('，')||'全部行业'
export function recalibrate(rules,rows){
  const decimal=new Intl.NumberFormat('en-US',{maximumFractionDigits:2,useGrouping:false})
  return rules.map(r=>{
    const match=/P(25|50|75)$/.exec(r.basis||'')
    if(!match)return {...r}
    const value=quantile(rows.map(row=>row[r.field]),+match[1]/100)
    return {...r,value:value===null?null:Number(decimal.format(value))}
  })
}
export function scopeBody(all,s,size,poolRows){
  const groups=uniq(all.map(r=>r.industry))
  const outside=all.filter(r=>!inScope(r,s))
  const option=(key,name)=>`<button class="choice ${size===key?'selected':''}" data-act="pool" data-i="${key}">${name}</button>`
  return `<h3>股票池</h3><div class="chips">${option(48,'扩展样本 · 48 只')}${option(24,'初始样本 · 24 只')}</div>
  <p class="muted">固定历史样本，行业为人工简分类。切换范围将重算分位阈值，保留手动数值。同行中位数在所选股票池内计算。</p>
  <h3>行业范围　${poolRows.length} / ${size} 只</h3>
  <p>${esc(describeScope(s))}　<button class="action" data-act="unlimit">恢复全部行业</button></p>
  <div class="chips">${groups.map(n=>`<button class="choice ${s.include.includes(n)&&!s.exclude.includes(n)?'selected':''}" data-act="industry" data-k="${esc(n)}">${esc(n)} · ${all.filter(r=>r.industry===n).length}</button>`).join('')}</div>
  <p class="muted">点击行业可改为只看该行业，再次点击可取消。支持多选，也可以输入“排除银行和保险”。</p>
  ${outside.length?`<details><summary>查看范围外的 ${outside.length} 家公司</summary>${groups.map(g=>{const list=outside.filter(r=>r.industry===g);return list.length?`<p><b>${esc(g)}</b> · ${s.exclude.includes(g)?'已排除':'未纳入'}　${list.map(r=>esc(r.name)+' '+r.code).join('、')}</p>`:''}).join('')}</details>`:''}
  <div class="end"><button class="primary" data-act="close">查看筛选预览</button></div>`
}
export function historyBody(items){
  return `<p class="muted">最近 12 次确认，仅保留在本页。点击恢复后先预览名单变化，重新确认才会生效。</p>
  <div class="stack">${items.map((s,i)=>`<div class="box"><h3>第 ${s.id} 次 · ${esc(s.text)}</h3><p>${s.rules.map(r=>esc(label(r))).join(' · ')}</p>
  <div class="row"><span class="muted">${s.size} 只池 · ${esc(describeScope(s.scope))} · 入选 ${s.codes.length} 只</span><span class="spacer"></span><button data-act="prior" data-i="${i}" class="secondary">恢复此版</button></div></div>`).join('')||'<div class="empty">确认筛选后会记录每一版策略。</div>'}</div>`
}
export function moreEvidence(row,all){
  const q=row.quality,p=row.prior
  if(!q||!p)return ''
  const link=(url,name)=>url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${name} ${icon('external-link',14)}</a>`:''
  const group=all.filter(r=>r.industry===row.industry&&r.pe>0).sort((a,b)=>a.pe-b.pe)
  return `<h3>利润与经营现金流</h3>
  <p class="muted">按 2025 年报可比数，金额单位为${esc(q.unit)}。经营现金流净额为合并口径，归母净利润扣除少数股东损益，两者范围有差异。</p>
  <div class="math"><p>2023 年归母净利润　${fmt(q.profit23)}<br>2024 年利润同比　${row.growth24==null?'不可比':fmt(row.growth24)+'%'}　两年最低增速　${formatValue(row,'growth2')}</p>
  <p>经营现金流净额　2024 年 ${fmt(q.cf24)}<br>2025 年 ${fmt(q.cf25)}<br>覆盖率　${row.cash24==null?'不可比':fmt(row.cash24)+'%'} → ${row.cash==null?'不可比':fmt(row.cash)+'%'}　变化 ${formatValue(row,'cashDelta')}</p></div>
  <p>${esc(q.note)} ${esc(row.checks.some(c=>c.state==='missing'&&c.reason===row.missingNotes.cash)?'':row.missingNotes.cash||'')}</p><div class="links">${link(q.qualityUrl,'核对年报现金流量表')}</div>
  <h3>样本内同行估值</h3><p>${row.peer==null?esc(row.missingNotes.peer):`${esc(row.industry)} · 有效 ${row.peerN} 家（含自身）<br>（${fmt(row.pe,4)} ÷ 中位数 ${fmt(row.peerMedian,4)} − 1）× 100% ≈ <b>${formatValue(row,'peer')}</b>`}</p>
  <p class="muted">${group.map(r=>esc(r.name)+' '+fmt(r.pe)+' 倍').join('　')}</p>
  <h3>价格分位与成交量</h3><p>10 月 23 日至 12 月 18 日，41 个交易日内${row.hist==null?'排名缺失。':`有 ${p.rankCount} 个收盘价不高于当日，分位为 ${formatValue(row,'hist')}。`}未复权，价格分位与估值分位含义不同。</p>
  <p>近 20 日放量下跌 <b>${formatValue(row,'events')}</b>。日收益率 ≤ −2%，且成交量 ≥ 前 5 日均量的 1.5 倍。</p>
  ${(p.volumeEvents||[]).map(e=>`<p class="math">${esc(e.date)}　${fmt(e.change,4)}%<br>当日 ${fmt(e.volume,0)} 股 ÷ 此前 5 日平均 ${fmt(e.mean5,1)} 股 ≈ ${fmt(e.volume/e.mean5)} 倍</p>`).join('')}
  <div class="links">${link(p.priceUrl,'查阅历史收盘与成交量')}</div>${p.priorDividend&&p.priorDividend.date>='2026-10-23'?`<p class="warning">${esc(p.priorDividend.date)} 除息，影响未复权价格分位。${link(p.priorDividend.url,'分红公告')}</p>`:''}`
}
