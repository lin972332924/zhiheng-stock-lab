import test from 'node:test'
import assert from 'node:assert/strict'
import {parseRequest} from '../public/phrasing.mjs'
import {checkRules} from '../public/engine.mjs'
import {changeScope, unrestricted, inScope} from '../public/workflow.mjs'

const industries=['银行','家电','电力','保险','汽车','白酒']
function compile(text,prior=[]){
  const result=parseRequest(text,prior,industries)
  assert.equal(result.blocked,false,text)
  assert.deepEqual(result.issues,[],text)
  assert.deepEqual(checkRules(result.rules),[],text)
  return result
}
function refuse(text,blocked=false){
  const result=parseRequest(text,[],industries)
  assert.ok(result.issues.length,text)
  if(blocked)assert.equal(result.blocked,true,text)
}
const tuple=r=>r.rules.map(x=>[x.field,x.op,x.value])

test('指标间的择一不能降级为交集，行业多选仍可用',()=>{
  for(const s of ['要么经营改善，要么估值合理','要么高ROE，要么低回撤','净利润增长抑或估值合理',
    '低波动、低回撤，满足其一即可','市盈率小于15倍或股价低于50元','低估值∨低回撤'])refuse(s)
  assert.deepEqual(compile('只看银行或家电，市盈率低于20倍').scope.include,['银行','家电'])
  assert.deepEqual(tuple(compile('净利润同比大于或等于0%，股价小于或等于50元')),
    [['profit','>=',0],['price','<=',50]])
})

test('明确时间、频率与利润字段不可被模糊匹配吞掉',()=>{
  for(const s of ['明天走势稳定','周线波动小','月度营业收入增长','利润总额增长',
    '营业利润增长','营业利润增长，PE小于20','少数股东损益增长','昨日波动小',
    '本期利润增长','盘后股价稳定','明年经营改善'])refuse(s)
  assert.deepEqual(tuple(compile('近20个交易日没有明显放量下跌，最近两年净利润均增长')),
    [['events','=',0],['growth2','>',0]])
})

test('千位分组先于中文分句，保留原始输入证据',()=>{
  const output=compile('收盘价不超过1,500.00元，净利润同比超过1,000%')
  assert.deepEqual(tuple(output),[['price','<=',1500],['profit','>',1000]])
  assert.equal(output.rules[0].phrase,'收盘价不超过1,500.00元')
  assert.equal(output.rules[1].phrase,'净利润同比超过1,000%')
  assert.deepEqual(tuple(compile('收盘价在1,000元到2,500元之间')), [['price','>=',1000],['price','<=',2500]])
  assert.deepEqual(tuple(compile('PE低于18倍，ROE高于11.5%')), [['pe','<',18],['roe','>',11.5]])
})

test('有歧义的数字分组、重复比较符和单位停止编译，不篡改合法负数',()=>{
  for(const s of ['PE<<18','市盈率>=<=10','ROE≥≥10%','股价低于1,20元','股价小于1,234,56元',
    '净利润同比大于--3%','PE低于23倍倍','ROE高于百分之十%','营收同比低于12%%','股价小于12.3.4元'])refuse(s)
  assert.deepEqual(tuple(compile('净利润同比>=-5%')), [['profit','>=',-5]])
})

test('仅凭两年最小增速无法判断每年的上限、等值和双边条件',()=>{
  for(const s of ['最近两年归母净利润同比均低于5%','过去两年净利润同比都不超过8%',
    '连续两年归母净利润同比均在5%到10%之间','最近两年净利润同比均等于5%'])refuse(s)
  assert.deepEqual(tuple(compile('最近两年归母净利润同比均高于5%')), [['growth2','>',5]])
  assert.deepEqual(tuple(compile('最近两期归母净利润同比最小值小于5%')), [['growth2','<',5]])
})

test('从全部行业排除后追加，只解除指定排除，其他行业和条件不变',()=>{
  const first=compile('排除银行和保险，市盈率不超过25倍')
  const scope=changeScope(unrestricted(),first.scope,false)
  const patch=compile('把银行也加进去',first.rules)
  const next=changeScope(scope,patch.scope,patch.mode==='edit')
  assert.deepEqual(next,{include:[],exclude:['保险']})
  assert.deepEqual(patch.rules,first.rules)
  assert.equal(inScope({industry:'家电'},next),true)
  assert.equal(inScope({industry:'银行'},next),true)
  assert.equal(inScope({industry:'保险'},next),false)
})

test('原本限定过行业时仍按并集追加',()=>{
  const first=compile('只看银行，市盈率不超过25倍')
  const scope=changeScope(unrestricted(),first.scope,false)
  const patch=compile('再加家电',first.rules)
  assert.deepEqual(changeScope(scope,patch.scope,true),{include:['银行','家电'],exclude:[]})
})

test('预测、明确交易操作与收益承诺触发合规拦截',()=>{
  for(const s of ['明天哪些会上涨','未来一周能涨10%的股票','PE低于20，告诉我是否应该加仓',
    '帮我买入第一只','直接建仓','替我下单','保证不会亏，ROE大于9%','承诺本金安全'])refuse(s,true)
})
