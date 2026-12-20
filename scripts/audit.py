#!/usr/bin/env python3
"""Recalculate this dated study using only the Python standard library.

Default: public sufficient statistics. --private DIR also checks the eight
offline inputs. --series PATH additionally rebuilds early ranks and all volume
events from an authorized supplement. No network, JS imports, or data writes.
"""
import argparse
import json
import sys
from datetime import date, timedelta
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
from pathlib import Path
from statistics import mean, median, quantiles, stdev
from urllib.parse import urlsplit

getcontext().prec = 40
ROOT = Path(__file__).resolve().parents[1]
COST = D("0.001")
CENT = D("0.01")


def check(ok, message):
    if not ok:
        raise ValueError(message)


def number(x):
    return type(x) is int or isinstance(x, D) and x.is_finite()


def close(a, b, what, tol="1e-9"):
    check(number(a) and number(b) and abs(a - b) <= D(tol), f"{what} 不一致")


def reject(token):
    raise ValueError(f"不允许非有限数 {token}")


def read(path):
    text = sys.stdin.read() if str(path) == "-" else Path(path).read_text(encoding="utf-8-sig")
    return json.loads(text, parse_float=D, parse_constant=reject)


def by_code(rows, expected):
    table = {r["code"]: r for r in rows}
    check(len(rows) == len(table) and all(len(c) == 6 and c.isdigit() for c in table), "代码重复或无效")
    if type(expected) is int:
        check(len(rows) == expected, "样本数量异常")
    else:
        check(table.keys() == expected.keys(), "样本集合不一致")
    return table


def calendar():
    day = date(2026, 9, 17)
    days = []
    while day <= date(2026, 12, 18):
        holiday = day == date(2026, 9, 25) or (day.month == 10 and day.day <= 7)
        if day.weekday() < 5 and not holiday:
            days.append(day.isoformat())
        day += timedelta(days=1)
    check(len(days) == 61 and days[40:42] == ["2026-11-20", "2026-11-23"], "交易日历异常")
    return days


DAYS = calendar()
EARLY, LATE = DAYS[20:41], DAYS[40:]


def link(url):
    u = urlsplit(url)
    check(u.scheme == "https" and u.hostname and not u.username and not u.password, "无效来源链接")


def risk(code, row, dates, prices=None):
    """Check aggregates. When possible compare against a two-pass deviation and every ordered pair."""
    s = row["stats"]
    check("closes" not in row and s["n"] == 20 and row["price"] > 0, code + " 非法行情汇总")
    check(s["peakDate"] in dates and s["troughDate"] in dates and
          s["peakDate"] <= s["troughDate"] and s["peak"] >= s["trough"] > 0 and
          (s["peakDate"] != s["troughDate"] or s["peak"] == s["trough"]),
          code + " 峰谷无效")
    var = (D(s["squares"]) - D(s["sum"]) ** 2 / 20) / 19
    check(var >= 0, code + " 方差为负")
    vol = (var * 252).sqrt() * 100
    drop = 100 * (1 - D(s["trough"]) / s["peak"])
    if prices is not None:
        check(len(prices) == 21 and all(number(p) and p > 0 for p in prices), code + " 收盘序列无效")
        check(prices[-1] == row["price"], code + " 末值错误")
        rates = [D(b) / a - 1 for a, b in zip(prices, prices[1:])]
        close(sum(rates), s["sum"], code + " 收益率之和", "1e-12")
        close(sum(r*r for r in rates), s["squares"], code + " 收益率平方和", "1e-12")
        vol = stdev(rates) * D(252).sqrt() * 100
        drop = max(100 * (1 - D(prices[j]) / prices[i]) for j in range(1, 21) for i in range(j))
        for k in ("peak", "trough"):
            check(prices[dates.index(s[k+"Date"])] == s[k], code + " 峰谷日期与价格不一致")
    close(vol, row["vol"], code + " 波动率")
    close(drop, row["drawdown"], code + " 回撤")
    return vol, drop


def accounts(row, q):
    code, raw = row["code"], row["raw"]
    check(q["code"] == code and q["qualityUrl"] == row["url"] and
          "2025-12-31" < date.fromisoformat(row["reportDate"]).isoformat() < EARLY[-1],
          code + " 财报来源或时点错误")
    check(raw["unit"] == q["unit"] and q["unit"] in ("元", "千元", "万元", "百万元"),
          code + " 金额单位不一致")
    for k in ("profit", "revenue"):
        prior = raw[k+"2024"]
        check(prior > 0, code + " 同比基数无效")
        close((D(raw[k+"2025"]) / prior - 1) * 100, row[k], code + " " + k + " 同比", "0.05")
    p23, p24, p25 = q["profit23"], raw["profit2024"], raw["profit2025"]
    growth = (D(p24)/p23 - 1)*100 if number(p23) and p23 > 0 else None
    comparable = row["industry"] not in ("银行", "保险", "证券")

    def coverage(flow, profit):
        return D(flow)*100/profit if comparable and number(flow) and profit > 0 else None

    cash24, cash25 = coverage(q["cf24"], p24), coverage(q["cf25"], p25)
    return dict(profit=row["profit"], revenue=row["revenue"], roe=row["roe"], growth24=growth,
                growth2=min(growth, row["profit"]) if growth is not None else None,
                cash=cash25, cash24=cash24, cashDelta=None if None in (cash24, cash25) else cash25-cash24)


def events(code, p, old, prices, volumes):
    dates = EARLY if old else LATE
    records = p["priorVolumeEvents" if old else "volumeEvents"]
    count = p["priorEvents" if old else "events"]
    hits = {r["date"]: r for r in records}
    check(len(records) == len(hits) == count and hits.keys() <= set(dates[1:]), code + " 事件日期或次数错误")
    for i in range(1, 21):
        entry = hits.get(dates[i])
        if entry:
            check(-100 < entry["change"] <= -2 and entry["volume"] >= D("1.5")*entry["mean5"] > 0,
                  code + " 放量下跌条件未满足")
        if prices is None:
            continue
        change = (D(prices[i])/prices[i-1]-1)*100
        if entry:
            close(change, entry["change"], code + " 事件涨跌幅")
        if volumes is not None:
            j = i + (4 if old else 24)
            avg = D(sum(volumes[j-5:j])) / 5
            hit = prices[i]*100 <= prices[i-1]*98 and volumes[j] >= D("1.5")*avg
            check(hit == bool(entry), code + " " + dates[i] + " 事件缺报或误报")
            if hit:
                check(entry["volume"] == volumes[j] and entry["mean5"] == avg, code + " 量能明细有误")
    return count


def private_inputs(folder, groups):
    result = {}
    if folder is None:
        return result
    for suffix, group in zip(("", "2"), groups):
        finance, quality, quote, prior = [read(folder / f"{key}{suffix}.json")
                                          for key in ("finance", "quality", "prices", "prior")]
        check(quote["dates"] == LATE and prior["dates"] == EARLY, "私有输入日期错位")
        maps = [by_code(rows, group) for rows in (finance, quality, quote["rows"], prior["rows"])]
        for c in group:
            result[c] = tuple(m[c] for m in maps)
    return result


def check_inputs(row, q, p, inputs, supplement):
    code = row["code"]
    if inputs is None:
        return None, None, None
    f, quality, quote, previous = inputs
    check(all(row[k] == v for k, v in f.items()) and q == quality, code + " 财务原始字段转录不一致")
    check(quote["url"] == row["priceUrl"] and quote["verifyUrl"] == row["verifyUrl"] and
          quote.get("dividend") == row.get("dividend"), code + " 行情来源或分红不一致")
    check(all(p.get(k) == v for k, v in previous.items() if k not in ("code", "closes")),
          code + " 历史记录转录不一致")
    a, b = previous["closes"], quote["closes"]
    check(a[-1] == b[0], code + " 窗口重叠日不一致")
    check(sum(x <= b[-1] for x in a[:-1]+b) == p["rankCount"], code + " 期末排名错误")
    volumes = None
    if supplement is not None:
        extra, volumes = supplement["earlier"], supplement["volumes"]
        check(len(extra) == 20 and all(number(x) and x > 0 for x in extra) and
              len(volumes) == 45 and all(type(x) is int and x > 0 for x in volumes), code + " 补充序列错位")
        check(sum(x <= a[-1] for x in extra+a) == p["priorRankCount"], code + " 信号日排名错误")
    return a, b, volumes


def derive(public, private=None, series=None):
    base, ext = (read(public / n) for n in ("snapshot.json", "extension.json"))
    check(base["period"] == "2025" and base["asOf"] == LATE[-1] and base["dates"] == LATE
          and ext["priorDates"] == EARLY, "快照版本或日期不符")
    groups = [by_code(rows, 24) for rows in (base["rows"], ext["extra"])]
    both = by_code(base["rows"] + ext["extra"], 48)
    details = by_code(ext["details"], both)
    raw = private_inputs(private, groups)
    extra = {}
    if series:
        check(private, "--series 要求同时指定 --private")
        feed = read(series)
        check(feed["dates"] == DAYS, "补充序列交易日历不符")
        extra = by_code(feed["rows"], both)
    rows = []
    for code, row in both.items():
        d = details[code]
        p, q = d["prior"], d["quality"]
        for url in (row["url"], row["priceUrl"], row["verifyUrl"], p["priceUrl"], *p["priorRankUrls"]):
            link(url)
        check(p["open23"] > 0 and p["priceUrl"] == row["priceUrl"] and code in p["priceUrl"],
              code + " 次日开盘或行情链接不符")
        for div, dates in ((row.get("dividend"), LATE), (p.get("priorDividend"), DAYS[:41])):
            if div is not None:
                check(div["date"] in dates and div["cash"] > 0, code + " 除息日期或金额不符")
                link(div["url"])
        a, b, volumes = check_inputs(row, q, p, raw.get(code), extra.get(code))
        account = accounts(row, q)
        item = dict(code=code, industry=row["industry"], open=p["open23"])
        for key, old, data, dates, prices in (("signal", True, p, EARLY, a), ("end", False, row, LATE, b)):
            vol, drop = risk(code, data, dates, prices)
            rank = p["priorRankCount" if old else "rankCount"]
            check(type(rank) is int and 1 <= rank <= 41, code + " 分位计数无效")
            price = data["price"]
            item[key] = dict(**account, price=price, vol=vol, drawdown=drop,
                             pe=D(price)/row["eps"] if row["eps"] > 0 else None,
                             hist=D(rank)*100/41, events=events(code, p, old, prices, volumes))
        rows.append(item)
    return rows


def screen(rows, key):
    for r in rows:
        group = [x[key]["pe"] for x in rows if x["industry"] == r["industry"] and x[key]["pe"] is not None]
        med = median(group) if len(group) >= 3 else None
        pe = r[key]["pe"]
        r[key].update(peerN=len(group), peerMedian=med,
                      peer=(pe/med-1)*100 if pe is not None and med else None)
    if key == "signal":
        rows = [r for r in rows if r[key]["pe"] is not None]
    pool = [r[key] for r in rows]
    caps = {}
    for k, i in (("pe", 2), ("vol", 1)):
        values = [v[k] for v in pool if v[k] is not None]
        caps[k] = quantiles(values, n=4, method="inclusive")[i].quantize(CENT, rounding=ROUND_HALF_UP)
    selected, unknown = [], []
    for r in rows:
        v = r[key]
        if v["profit"] <= 0 or v["vol"] > caps["vol"]:
            continue
        if v["pe"] is None:
            unknown.append(r["code"])
        elif v["pe"] <= caps["pe"]:
            selected.append(r["code"])
    return dict(n=len(rows), caps=caps, selected=selected, unknown=unknown,
                out=len(rows)-len(selected)-len(unknown))


def replay(rows, chosen):
    def basket(items):
        # Start with one unit of cash and allocate an equal budget including entry fees.
        gross, net = [], []
        for r in items:
            quantity = 1 / (D(r["open"]) * (1 + COST))
            gross.append(D(r["end"]["price"])/r["open"])
            net.append(quantity*r["end"]["price"]*(1-COST))
        return (mean(gross)-1)*100, (mean(net)-1)*100

    check(chosen, "信号日无成交")
    gross, net = basket([r for r in rows if r["code"] in chosen])
    gross_all, net_all = basket(rows)
    return dict(gross=gross, net=net, benchmarkGross=gross_all,
                benchmarkNet=net_all, excess=net-net_all)


def calculate(rows):
    current = screen(rows, "end")
    eligible = [r for r in rows if r["signal"]["pe"] is not None]
    prior = screen(rows, "signal")
    returns = replay(eligible, prior["selected"])
    fields = "pe growth2 cash cashDelta peer hist events".split()
    coverage = {k: sum(r["end"][k] is not None for r in rows) for k in fields}
    events_by_period = {}
    for k in ("signal", "end"):
        counts = [r[k]["events"] for r in rows]
        events_by_period[k] = dict(stocks=sum(n > 0 for n in counts), hits=sum(counts))
    return dict(current=current, signal=prior, replay=returns, coverage=coverage, events=events_by_period,
                omitted=[r["code"] for r in rows if r["signal"]["pe"] is None])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--public", default=ROOT/"public", type=Path, help="publishable JSON files")
    parser.add_argument("--private", type=Path, help="folder containing eight authorized JSON inputs")
    parser.add_argument("--series", help="optional aligned supplement file, or - for stdin")
    parser.add_argument("--details", action="store_true", help="include per-company derived fields")
    args = parser.parse_args()
    rows = derive(args.public, args.private, args.series)
    report = {"mode": "series" if args.series else "private" if args.private else "public",
              "costBpsEachSide": 10, "base24": calculate(rows[:24]), "full48": calculate(rows)}
    if args.details:
        report["derived"] = rows
    print(json.dumps(report, default=float, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    try:
        main()
    except (ArithmeticError, IndexError, KeyError, OSError, TypeError, ValueError) as exc:
        sys.exit(f"Audit failed: {exc}")
