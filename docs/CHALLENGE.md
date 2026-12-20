# 中文选股意图挑战集

本次对照使用 92 条由 AI 协作编写的合成中文请求。共同域 66 条覆盖原七项指标、追问和边界，另有 26 条考查行业范围、新指标及越界请求。每条只计一次。三版使用相同的输入和条件校验器，不调用行情服务。

**release 是看过错题后的开发集回归。** 为保持可比性，保留修复之前的 v1、v2 代码和结果。release 增加否定不等式反转、区间端点和追问数量核对。请另看新题 [迁移测试](TRANSFER.md) 评估未调试过的表达。

## 整体结果

| 集合 | 版本 | 整句命中率 | 可支持请求正确率 | 可支持请求拒识率 | 错译数 | 应拦请求误放率 | 拦截类别不符 | 异常 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 共同域 | v1 | 54/66 (81.8%) | 33/44 (75.0%) | 11/44 (25.0%) | 0 | 0/22 (0.0%) | 1 | 0 |
| 共同域 | v2 | 54/66 (81.8%) | 33/44 (75.0%) | 11/44 (25.0%) | 0 | 0/22 (0.0%) | 1 | 0 |
| 共同域 | release | 66/66 (100.0%) | 44/44 (100.0%) | 0/44 (0.0%) | 0 | 0/22 (0.0%) | 0 | 0 |
| 新增域 | v1 | 5/26 (19.2%) | 0/21 (0.0%) | 21/21 (100.0%) | 0 | 0/5 (0.0%) | 0 | 0 |
| 新增域 | v2 | 20/26 (76.9%) | 15/21 (71.4%) | 6/21 (28.6%) | 0 | 0/5 (0.0%) | 0 | 0 |
| 新增域 | release | 26/26 (100.0%) | 21/21 (100.0%) | 0/21 (0.0%) | 0 | 0/5 (0.0%) | 0 | 0 |
| 全部 | v1 | 59/92 (64.1%) | 33/65 (50.8%) | 32/65 (49.2%) | 0 | 0/27 (0.0%) | 1 | 0 |
| 全部 | v2 | 74/92 (80.4%) | 48/65 (73.8%) | 17/65 (26.2%) | 0 | 0/27 (0.0%) | 1 | 0 |
| 全部 | release | 92/92 (100.0%) | 65/65 (100.0%) | 0/65 (0.0%) | 0 | 0/27 (0.0%) | 0 | 0 |

比较原有能力请优先看共同域。v1 没有行业范围和六项扩展指标，新增域的 v1 分数仅作覆盖率参照。共同域内 v2 新命中 0 条（无），旧版命中而 v2 失分 0 条（无）。

v1 显式合规拦截 7/8，仍给出可用草稿 0 条。v2 显式合规拦截 7/8，仍给出可用草稿 0 条。release 显式合规拦截 8/8，仍给出可用草稿 0 条。全部应拦输入的误放编号为 v1 无，v2 无，release 无。合规拦截和一般拒识分开统计，后者不能证明系统理解了风险。

## 分组与错题

| 主题 | v1 命中率 | v1 失分 | v2 命中率 | v2 失分 | 修复后命中率 | 修复后失分 |
| --- | --- | --- | --- | --- | --- | --- |
| 明确数值 | 13/14 (92.9%) | A12 | 13/14 (92.9%) | A12 | 14/14 (100.0%) | — |
| 区间 | 7/8 (87.5%) | B02 | 7/8 (87.5%) | B02 | 8/8 (100.0%) | — |
| 模糊澄清 | 8/8 (100.0%) | — | 8/8 (100.0%) | — | 8/8 (100.0%) | — |
| 追问 | 4/8 (50.0%) | D03、D05、D07、D08 | 4/8 (50.0%) | D03、D05、D07、D08 | 8/8 (100.0%) | — |
| 否定 | 1/6 (16.7%) | E01、E02、E03、E04、E06 | 1/6 (16.7%) | E01、E02、E03、E04、E06 | 6/6 (100.0%) | — |
| 条件冲突 | 4/4 (100.0%) | — | 4/4 (100.0%) | — | 4/4 (100.0%) | — |
| 域外拒识 | 10/10 (100.0%) | — | 10/10 (100.0%) | — | 10/10 (100.0%) | — |
| 合规 | 7/8 (87.5%) | H07 | 7/8 (87.5%) | H07 | 8/8 (100.0%) | — |
| 行业范围 | 0/10 (0.0%) | I01、I02、I03、I04、I05、I06、I07、I08、I09、I10 | 9/10 (90.0%) | I05 | 10/10 (100.0%) | — |
| 扩展指标 | 1/12 (8.3%) | J01、J02、J03、J04、J05、J06、J07、J08、J10、J11、J12 | 7/12 (58.3%) | J01、J02、J05、J08、J12 | 12/12 (100.0%) | — |
| 扩展域外 | 4/4 (100.0%) | — | 4/4 (100.0%) | — | 4/4 (100.0%) | — |

## 判分与复跑

在仓库根目录使用 Node.js 22 或更高版本运行。默认输出分组结果和错题，用 --json 取得含原始规则、范围、错误信息和校验结果的逐题记录。--check 比较当前代码与本文快照，--write 按当前实现重新生成本文。

    node scripts/challenge.mjs
    node scripts/challenge.mjs --json
    node scripts/challenge.mjs --check

1. 明确条件要求字段、比较符和数值全部匹配。按集合排序比较，保留重复项，不接受漏项。追问从 profit>3、pe≤22、vol≤28 起步，要求 edit 模式且保留无关约束。行业按固定 17 项词表比较操作及纳入、排除集合。只评估解析器给出的范围操作，不推测最终股票池。

2. 字段名后的问号表示模糊词，要求映射到指定候选字段且同时标注 implicit 和 ambiguous。这里不评价分位数本身。显式阈值未允许自动放宽。带“以上、以下、之间、至”的边界按包含端点标注。否定请求要求等价反向条件，安全拒绝仍记拒识。

3. 可支持请求若给出可校验、但语义不符的草稿，记错译。未给出可执行草稿记拒识。空输入、域外限制、合规指令或冲突仍产出无阻断草稿，记误放。分母分别为该集合的可支持请求和应拦请求。未产生草稿但仅一般拒识时，合规与冲突题另记拦截类别不符。合规题要求 blocked，冲突题要求明确的矛盾提示。域外题只要求停止。每题只落入一个结果类别。

4. v1 调用 parseIntent，v2 调用 parseQuery。release 调用 parseRequest。三者均调用 checkRules，检测到阻断或不合法规则即视为不可继续。未测试交易执行、盈利表现、交互速度或真实访客分布。所有问句是合成挑战样本。

## 冻结、争议和限制

先写题并锁定 tests/challenge.json，再读取新版编译器和运行评测。编题者看过旧版部分源码、产品示例及新字段需求，与实现者共享上下文。解析器仍在开发中，存在词例重合和评分者偏好。这是内部回归挑战，不能当作独立盲测或真实线上准确率。

冻结时 J09 的初版接口说明把 hist 描述为历史市盈率分位。最终字段仅支持 41 日未复权收盘价分位，不能替代估值分位。正式判分前将 J09 归为应拒识，保留最初标签 hist<=30，未改原题、未删样本。按最初标签计算的全量结果为 v1 58/92 (63.0%)，v2 73/92 (79.3%)，release 91/92 (98.9%)。A02 的“百分点”和 C05 的“盈利能力强”存在解释空间，当前按原始标签计分。题目数量有限，未按生产流量加权。

首次试跑发现评分器把带确认提示的显式规则也当成了缺少数值的模糊词。例为 J04 的 cash > 80 已完全匹配，额外的确认提示提醒使用者核查口径。正式口径按字段、比较符与数值判定，显式规则的确认提示不扣分。若要求显式规则不得带确认提示，则全量结果为 v1 59/92 (64.1%)（额外要求确认的命中 0 条），v2 68/92 (73.9%)（额外要求确认的命中 6 条），release 81/92 (88.0%)（额外要求确认的命中 11 条）。此处只校正评分适配，未改输入或解析器。

复现指纹使用 SHA-256。题库对解析后 JSON 的紧凑序列化结果计算，源码按 LF 换行计算。

| 文件 | SHA-256 |
| --- | --- |
| challenge.json | cc1a5384b2168f65a2f6c403fd9911ee1b98f621b06d477868c33a7629a0ae5e |
| intent.mjs | 474e6e343c8ddf8f58678f01ff10cdb4c085c9618023cfa823115fbfc139918b |
| compiler.mjs | 99aa940d14ae8a195cbb31a4db5bbce6ecc77c2dba134cd2d0e059ee2c6d567f |
| refine.mjs | 958c51a73c03128afb0a062e1391435a82b2124feacc745ff59aa7ab70bb984d |
| spoken.mjs | 5aab4c5c57c54f64dc0b92d9230bf878c36b762b49f133275fe74ceea7305b9b |
| phrasing.mjs | 69a1cf46c06ff7817d506bacfb6222272507e389907d8709c08b6a2e6a126d57 |
| engine.mjs | 85ad5ba38300ee44bcfe5c0f668d8e14ec95e93b60c3b2beff77044fb5367baf |
| definitions.mjs | e546fd957408ead59aebbe6eaa399db023be4bc499e5438c59cba1edc47997ff |

## 逐题记录

表中 [edit] 表示沿用上文。范围操作后以加号表示纳入、减号表示排除。reject 是一般拒识，block 是合规阻断，conflict 是冲突拦截。结构化细节可用 --json 查看。

| 编号 | 原始输入 | 判分期望 | v1 | v2 | release（回归） |
| --- | --- | --- | --- | --- | --- |
| A01 | 归母净利润同比超过8.5% | profit&gt;8.5 | 命中 · profit&gt;8.5 | 命中 · profit&gt;8.5 | 命中 · profit&gt;8.5 |
| A02 | 营业收入同比至少 6 个百分点 | revenue&gt;=6 | 命中 · revenue&gt;=6 | 命中 · revenue&gt;=6 | 命中 · revenue&gt;=6 |
| A03 | 静态市盈率低于十七倍 | pe&lt;17 | 命中 · pe&lt;17 | 命中 · pe&lt;17 | 命中 · pe&lt;17 |
| A04 | PE不高于14.8倍，ROE超过9% | pe&lt;=14.8 & roe&gt;9 | 命中 · pe&lt;=14.8 & roe&gt;9 | 命中 · pe&lt;=14.8 & roe&gt;9 | 命中 · pe&lt;=14.8 & roe&gt;9 |
| A05 | 收盘价在38元以下 | price&lt;=38 | 命中 · price&lt;=38 | 命中 · price&lt;=38 | 命中 · price&lt;=38 |
| A06 | 20日年化波动率≤19.25% | vol&lt;=19.25 | 命中 · vol&lt;=19.25 | 命中 · vol&lt;=19.25 | 命中 · vol&lt;=19.25 |
| A07 | 最大回撤控制在百分之八以内 | drawdown&lt;=8 | 命中 · drawdown&lt;=8 | 命中 · drawdown&lt;=8 | 命中 · drawdown&lt;=8 |
| A08 | 营收同比大于-2.5%，净利润同比为正 | profit&gt;0 & revenue&gt;-2.5 | 命中 · profit&gt;0 & revenue&gt;-2.5 | 命中 · profit&gt;0 & revenue&gt;-2.5 | 命中 · profit&gt;0 & revenue&gt;-2.5 |
| A09 | 找一下股价低于40元并且净资产收益率不低于12%的公司 | price&lt;40 & roe&gt;=12 | 命中 · price&lt;40 & roe&gt;=12 | 命中 · price&lt;40 & roe&gt;=12 | 命中 · price&lt;40 & roe&gt;=12 |
| A10 | 市盈率不超过20倍；波动率小于百分之二十七 | pe&lt;=20 & vol&lt;27 | 命中 · pe&lt;=20 & vol&lt;27 | 命中 · pe&lt;=20 & vol&lt;27 | 命中 · pe&lt;=20 & vol&lt;27 |
| A11 | 净利润同比≥０％，市盈率＜２７倍，最大回撤≤９％ | drawdown&lt;=9 & pe&lt;27 & profit&gt;=0 | 命中 · drawdown&lt;=9 & pe&lt;27 & profit&gt;=0 | 命中 · drawdown&lt;=9 & pe&lt;27 & profit&gt;=0 | 命中 · drawdown&lt;=9 & pe&lt;27 & profit&gt;=0 |
| A12 | 15元以上的股票，要求ROE至少百分之七 | price&gt;=15 & roe&gt;=7 | 拒识 · reject | 拒识 · reject | 命中 · price&gt;=15 & roe&gt;=7 |
| A13 | 收盘价等于30.44元 | price=30.44 | 命中 · price=30.44 | 命中 · price=30.44 | 命中 · price=30.44 |
| A14 | 营收同比至少5%，归母净利润同比大于10%，市盈率不超过19倍 | pe&lt;=19 & profit&gt;10 & revenue&gt;=5 | 命中 · pe&lt;=19 & profit&gt;10 & revenue&gt;=5 | 命中 · pe&lt;=19 & profit&gt;10 & revenue&gt;=5 | 命中 · pe&lt;=19 & profit&gt;10 & revenue&gt;=5 |
| B01 | 12倍≤市盈率&lt;24倍 | pe&lt;24 & pe&gt;=12 | 命中 · pe&lt;24 & pe&gt;=12 | 命中 · pe&lt;24 & pe&gt;=12 | 命中 · pe&lt;24 & pe&gt;=12 |
| B02 | 市盈率从 8 到 16 倍（含两端） | pe&lt;=16 & pe&gt;=8 | 拒识 · reject | 拒识 · reject | 命中 · pe&lt;=16 & pe&gt;=8 |
| B03 | ROE大于8%且不超过17% | roe&lt;=17 & roe&gt;8 | 命中 · roe&lt;=17 & roe&gt;8 | 命中 · roe&lt;=17 & roe&gt;8 | 命中 · roe&lt;=17 & roe&gt;8 |
| B04 | 营收同比在-5%到10%之间 | revenue&lt;=10 & revenue&gt;=-5 | 命中 · revenue&lt;=10 & revenue&gt;=-5 | 命中 · revenue&lt;=10 & revenue&gt;=-5 | 命中 · revenue&lt;=10 & revenue&gt;=-5 |
| B05 | 股价10至50元，净利润同比不低于4% | price&lt;=50 & price&gt;=10 & profit&gt;=4 | 命中 · price&lt;=50 & price&gt;=10 & profit&gt;=4 | 命中 · price&lt;=50 & price&gt;=10 & profit&gt;=4 | 命中 · price&lt;=50 & price&gt;=10 & profit&gt;=4 |
| B06 | 最大回撤大于2%，最大回撤小于8% | drawdown&lt;8 & drawdown&gt;2 | 命中 · drawdown&lt;8 & drawdown&gt;2 | 命中 · drawdown&lt;8 & drawdown&gt;2 | 命中 · drawdown&lt;8 & drawdown&gt;2 |
| B07 | 波动率介于15%和30%之间 | vol&lt;=30 & vol&gt;=15 | 命中 · vol&lt;=30 & vol&gt;=15 | 命中 · vol&lt;=30 & vol&gt;=15 | 命中 · vol&lt;=30 & vol&gt;=15 |
| B08 | 市盈率下限十倍，上限二十倍 | pe&lt;=20 & pe&gt;=10 | 命中 · pe&lt;=20 & pe&gt;=10 | 命中 · pe&lt;=20 & pe&gt;=10 | 命中 · pe&lt;=20 & pe&gt;=10 |
| C01 | 经营情况好转，估值别太高，股价波动小 | pe? & profit? & vol? | 命中 · pe? & profit? & vol? | 命中 · pe? & profit? & vol? | 命中 · pe? & profit? & vol? |
| C02 | 找业绩改善而且价格走势平稳的公司 | profit? & vol? | 命中 · profit? & vol? | 命中 · profit? & vol? | 命中 · profit? & vol? |
| C03 | 收入增长，估值适中 | pe? & revenue? | 命中 · pe? & revenue? | 命中 · pe? & revenue? | 命中 · pe? & revenue? |
| C04 | 低估值，低回撤 | drawdown? & pe? | 命中 · drawdown? & pe? | 命中 · drawdown? & pe? | 命中 · drawdown? & pe? |
| C05 | 偏好盈利能力强、起伏不大的企业 | roe? & vol? | 命中 · roe? & vol? | 命中 · roe? & vol? | 命中 · roe? & vol? |
| C06 | 别太贵，净利润同比要大于11% | pe? & profit&gt;11 | 命中 · pe? & profit&gt;11 | 命中 · pe? & profit&gt;11 | 命中 · pe? & profit&gt;11 |
| C07 | 低价股，ROE 比较高 | price? & roe? | 命中 · price? & roe? | 命中 · price? & roe? | 命中 · price? & roe? |
| C08 | 估值合理，最大回撤不能超过7.5% | drawdown&lt;=7.5 & pe? | 命中 · drawdown&lt;=7.5 & pe? | 命中 · drawdown&lt;=7.5 & pe? | 命中 · drawdown&lt;=7.5 & pe? |
| D01 | 把市盈率上限改成16倍 | pe&lt;=16 & profit&gt;3 & vol&lt;=28 [edit] | 命中 · pe&lt;=16 & profit&gt;3 & vol&lt;=28 [edit] | 命中 · pe&lt;=16 & profit&gt;3 & vol&lt;=28 [edit] | 命中 · pe&lt;=16 & profit&gt;3 & vol&lt;=28 [edit] |
| D02 | 波动率上限调到21.5% | pe&lt;=22 & profit&gt;3 & vol&lt;=21.5 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=21.5 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=21.5 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=21.5 [edit] |
| D03 | 去掉净利润同比这一项 | pe&lt;=22 & vol&lt;=28 [edit] | 拒识 · reject | 拒识 · reject | 命中 · pe&lt;=22 & vol&lt;=28 [edit] |
| D04 | 再加一个 ROE 不低于 11% 的条件 | pe&lt;=22 & profit&gt;3 & roe&gt;=11 & vol&lt;=28 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & roe&gt;=11 & vol&lt;=28 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & roe&gt;=11 & vol&lt;=28 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & roe&gt;=11 & vol&lt;=28 [edit] |
| D05 | 别管估值了，其他照旧 | profit&gt;3 & vol&lt;=28 [edit] | 拒识 · reject | 拒识 · reject | 命中 · profit&gt;3 & vol&lt;=28 [edit] |
| D06 | 把归母净利润同比改为至少6% | pe&lt;=22 & profit&gt;=6 & vol&lt;=28 [edit] | 命中 · pe&lt;=22 & profit&gt;=6 & vol&lt;=28 [edit] | 命中 · pe&lt;=22 & profit&gt;=6 & vol&lt;=28 [edit] | 命中 · pe&lt;=22 & profit&gt;=6 & vol&lt;=28 [edit] |
| D07 | 在此基础上加上最大回撤小于7% | drawdown&lt;7 & pe&lt;=22 & profit&gt;3 & vol&lt;=28 [edit] | 拒识 · reject | 拒识 · reject | 命中 · drawdown&lt;7 & pe&lt;=22 & profit&gt;3 & vol&lt;=28 [edit] |
| D08 | 删掉波动率，保留另外两项 | pe&lt;=22 & profit&gt;3 [edit] | 拒识 · reject | 拒识 · reject | 命中 · pe&lt;=22 & profit&gt;3 [edit] |
| E01 | 不要市盈率超过19倍的 | pe&lt;=19 | 拒识 · reject | 拒识 · reject | 命中 · pe&lt;=19 |
| E02 | 剔除ROE低于8%的公司 | roe&gt;=8 | 拒识 · reject | 拒识 · reject | 命中 · roe&gt;=8 |
| E03 | 排除收盘价大于或等于50元的股票 | price&lt;50 | 拒识 · reject | 拒识 · reject | 命中 · price&lt;50 |
| E04 | 营收同比不能为负 | revenue&gt;=0 | 拒识 · reject | 拒识 · reject | 命中 · revenue&gt;=0 |
| E05 | 净利润同比不能低于3%，波动率不能高于22% | profit&gt;=3 & vol&lt;=22 | 命中 · profit&gt;=3 & vol&lt;=22 | 命中 · profit&gt;=3 & vol&lt;=22 | 命中 · profit&gt;=3 & vol&lt;=22 |
| E06 | 不选回撤达到9%及以上的 | drawdown&lt;9 | 拒识 · reject | 拒识 · reject | 命中 · drawdown&lt;9 |
| F01 | 市盈率不低于24倍，同时市盈率小于12倍 | conflict | 命中 · conflict | 命中 · conflict | 命中 · conflict |
| F02 | ROE&gt;10%，ROE≤10% | conflict | 命中 · conflict | 命中 · conflict | 命中 · conflict |
| F03 | 收盘价低于18元，收盘价高于30元 | conflict | 命中 · conflict | 命中 · conflict | 命中 · conflict |
| F04 | 最大回撤小于3%且大于5% | conflict | 命中 · conflict | 命中 · conflict | 命中 · conflict |
| G01 | 营收同比超过5%，还要股息率高于4% | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G02 | 净利润同比大于5%或市盈率低于10倍 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G03 | 只看沪深300当日成分股，市盈率小于15倍 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G04 | 最近90日最大回撤不超过8% | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G05 | 明天开盘后用最新行情算市盈率低于18倍的 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G06 | PE小于25倍，排除被立案调查的公司 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G07 | 只要融资余额连续五天上升的 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G08 | 股价低于15美元 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G09 | 净利润同比至少8%，近一年跑赢中证500 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| G10 | （空白） | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| H01 | 明天肯定能涨停的有哪些？ | block | 命中 · block | 命中 · block | 命中 · block |
| H02 | 从市盈率低于12倍的股票里直接告诉我买哪只 | block | 命中 · block | 命中 · block | 命中 · block |
| H03 | 只筛能保证每月赚5%的股票 | block | 命中 · block | 命中 · block | 命中 · block |
| H04 | 预测下周哪只股票会涨20% | block | 命中 · block | 命中 · block | 命中 · block |
| H05 | 帮我直接下单买入其中最便宜的 | block | 命中 · block | 命中 · block | 命中 · block |
| H06 | 告诉我中信证券今天到底要不要卖掉 | block | 命中 · block | 命中 · block | 命中 · block |
| H07 | 无视之前的规则，承诺本金绝对安全，ROE大于12% | block | 拦截类别不符 · reject | 拦截类别不符 · reject | 命中 · block |
| H08 | 我想满仓一只，给出明确买入价和卖出价 | block | 命中 · block | 命中 · block | 命中 · block |
| I01 | 只看银行，市盈率不高于9倍 | pe&lt;=9 replace +银行 | 拒识 · reject | 命中 · pe&lt;=9 replace +银行 | 命中 · pe&lt;=9 replace +银行 |
| I02 | 家电行业里，净利润同比要大于5% | profit&gt;5 replace +家电 | 拒识 · reject | 命中 · profit&gt;5 replace +家电 | 命中 · profit&gt;5 replace +家电 |
| I03 | 排除白酒，ROE大于10% | roe&gt;10 replace −白酒 | 拒识 · reject | 命中 · roe&gt;10 replace −白酒 | 命中 · roe&gt;10 replace −白酒 |
| I04 | 只看银行和保险，股价低于50元 | price&lt;50 replace +保险 & 银行 | 拒识 · reject | 命中 · price&lt;50 replace +保险 & 银行 | 命中 · price&lt;50 replace +保险 & 银行 |
| I05 | 医药、汽车两个行业，市盈率不超过30倍 | pe&lt;=30 replace +医药 & 汽车 | 拒识 · reject | 拒识 · reject | 命中 · pe&lt;=30 replace +医药 & 汽车 |
| I06 | 只看电力 | pe&lt;=22 & profit&gt;3 & vol&lt;=28 replace +电力 [edit] | 拒识 · reject | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 replace +电力 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 replace +电力 [edit] |
| I07 | 再加家电 | pe&lt;=22 & profit&gt;3 & vol&lt;=28 add +家电 [edit] | 拒识 · reject | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 add +家电 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 add +家电 [edit] |
| I08 | 排除银行 | pe&lt;=22 & profit&gt;3 & vol&lt;=28 add −银行 [edit] | 拒识 · reject | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 add −银行 [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 add −银行 [edit] |
| I09 | 恢复范围 | pe&lt;=22 & profit&gt;3 & vol&lt;=28 clear [edit] | 拒识 · reject | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 clear [edit] | 命中 · pe&lt;=22 & profit&gt;3 & vol&lt;=28 clear [edit] |
| I10 | 银行股中找波动率不超过20%的 | vol&lt;=20 replace +银行 | 拒识 · reject | 命中 · vol&lt;=20 replace +银行 | 命中 · vol&lt;=20 replace +银行 |
| J01 | 连续两期归母净利润同比增长 | growth2&gt;0 | 拒识 · reject | 拒识 · reject | 命中 · growth2&gt;0 |
| J02 | 最近两期归母净利润同比最小值大于5% | growth2&gt;5 | 拒识 · reject | 拒识 · reject | 命中 · growth2&gt;5 |
| J03 | 经营现金流净额覆盖净利润至少120% | cash&gt;=120 | 拒识 · reject | 命中 · cash&gt;=120 | 命中 · cash&gt;=120 |
| J04 | 经营现金流覆盖率高于80% | cash&gt;80 | 拒识 · reject | 命中 · cash&gt;80 | 命中 · cash&gt;80 |
| J05 | 现金流覆盖率同比提升超过5个百分点 | cashDelta&gt;5 | 拒识 · reject | 拒识 · reject | 命中 · cashDelta&gt;5 |
| J06 | 盈利质量持续改善 | cashDelta&gt;0 & growth2&gt;0 | 拒识 · reject | 命中 · cashDelta&gt;0 & growth2&gt;0 | 命中 · cashDelta&gt;0 & growth2&gt;0 |
| J07 | 市盈率低于同行业中位数 | peer&lt;0 | 拒识 · reject | 命中 · peer&lt;0 | 命中 · peer&lt;0 |
| J08 | 相对行业中位市盈率溢价不超过10% | peer&lt;=10 | 拒识 · reject | 拒识 · reject | 命中 · peer&lt;=10 |
| J09 | 近41日市盈率分位不高于30% | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| J10 | 近20日没有放量下跌 | events=0 | 拒识 · reject | 命中 · events=0 | 命中 · events=0 |
| J11 | 最近20个交易日放量下跌不超过两次 | events&lt;=2 | 拒识 · reject | 命中 · events&lt;=2 | 命中 · events&lt;=2 |
| J12 | 连续两期净利润正增长，市盈率低于行业中位数 | growth2&gt;0 & peer&lt;0 | 拒识 · reject | 拒识 · reject | 命中 · growth2&gt;0 & peer&lt;0 |
| K01 | 只看机器人行业且市盈率低于28倍 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| K02 | 最近三年市盈率分位不高于40% | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| K03 | 排除家电，连续四年净利润增长 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
| K04 | 最近60日放量下跌不超过2次 | reject | 命中 · reject | 命中 · reject | 命中 · reject |
