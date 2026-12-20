// Kept separate so that field validation and the research calculations can
// share the same descriptions without a circular engine dependency.
export const researchFields = Object.freeze({
  growth2: {
    label: '两年最低利润增速', unit: '%',
    formula: '取 2025 年报披露的归母净利润同比与 2024 年同比中的较小值。2024 年同比按 2025 年报可比口径的 2024、2023 年归母净利润计算。'
  },
  cash: {
    label: '经营现金流覆盖率', unit: '%',
    formula: '2025 年经营活动现金流量净额 ÷ 同年归母净利润 × 100%。归母净利润非正时不比较，银行、保险、证券不适用。'
  },
  cashDelta: {
    label: '现金覆盖率变化', unit: '个百分点',
    formula: '2025 年经营现金流覆盖率减去 2024 年同口径覆盖率。任一年归母净利润非正时不比较，银行、保险、证券不适用。'
  },
  peer: {
    label: '同行估值溢价率', unit: '%',
    formula: '（静态市盈率 ÷ 样本内同行静态市盈率中位数 − 1）× 100%。同一行业至少 3 只有效正市盈率，包含自身。负值表示折价。'
  },
  hist: {
    label: '41日价格分位', unit: '%',
    formula: '在截至当日的 41 个交易日中，未复权收盘价不高于当日收盘价的天数 ÷ 41 × 100%。计入当日与所有并列价格。'
  },
  events: {
    label: '20日放量下跌次数', unit: '次',
    formula: '最近 20 个交易日中，未复权收盘价日收益率 ≤ −2% 且成交量 ≥ 此前 5 个交易日平均成交量的 1.5 倍的天数。当日不参与均量计算。'
  }
})
