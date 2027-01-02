"""离线复算 757 的原始台账，无需书库、密钥或网络。使用 Python 3.9 或更新版本。"""
import csv
import re
from collections import defaultdict
from fractions import Fraction
from pathlib import Path
from statistics import mean

DOCS = Path(__file__).resolve().parents[1]
ANGLES = {"沉浸氛围", "情节推进", "人物张力"}
RANGES = {"A": (300, 800), "B": (900, 1600), "C": (1800, 3000)}
ALL_GROUPS = {1, 7, 11, 12, 17, 20, 21, 22, 23}
PLANNED = {"v14", "v15", "v16", "v18", "v19"}
EXPECTED = {(f"v{i}", g) for i in range(1, 24) for g in ("ABC" if i in ALL_GROUPS else "A")}
EXPECTED.update({("control", "A"), ("control", "C"), ("noprev", "C")})
EXPECTED.update({(v, g) for v in ("ds20", "ds21", "ds22", "ds23") for g in RANGES})


def check(ok, key):
    if not ok:
        raise ValueError(f"台账缺失或不一致，位置为 {key}")


def rows(file):
    with (DOCS / file).open(encoding="utf-8", newline="") as source:
        yield from csv.DictReader(source)


def digest(row):
    return row["正文摘要SHA256前12位"]


def key(row):
    return row["版本"], row["样本"], row["角度"]


def measured(row):
    total, marked = int(row["全文字符"]), int(row["标记字符"])
    check(0 <= marked <= total and total > 0, key(row))
    exact = Fraction(marked * 100, total)
    displayed = Fraction(row["面板AI率"].removesuffix("%"))
    check(abs(displayed - exact) <= Fraction(1, 20), key(row))
    passed = exact < 30 and displayed < 30
    check(row["分数通过"] == ("是" if passed else "否"), key(row))
    return exact, passed


def summarize(name, entries):
    valid = [score for score, _, _ in entries if score is not None]
    status = "首检未齐" if len(valid) != len(entries) else f"{float(mean(valid)):.2f}%"
    print(name, len(entries), status, "过线", sum(int(b) for _, b, _ in entries),
          "合规字数", sum(int(h) for _, _, h in entries),
          "两项同时", sum(int(b and h) for _, b, h in entries))


def main():
    previous = {key(row): row for row in rows("756-model-readings.csv")}
    seen = {digest(row) for row in previous.values()}
    compare = list(rows("757-draw-baseline.csv"))
    check(len(compare) == 27 and {key(r) for r in compare} == {
        (v, g, a) for v in ("moon0", "moon11", "moon15") for g in RANGES for a in ANGLES
    }, "原版与两阶段对照")
    for row in compare:
        check(digest(previous[key(row)]) == digest(row), key(row))
    summarize("Moonshot 原版", [(*measured(row), row["候选状态"] == "ready")
                            for (version, _, _), row in previous.items() if version == "moon0"])
    default = [r for r in rows("755-chapter-draw-readings.csv") if r["版本"] == "baseline"]
    check(len(default) == 9, "默认原版")
    seen.update(digest(row) for row in default)
    summarize("默认原版", [(*measured(row), row["候选状态"] == "ready") for row in default])
    batches = defaultdict(dict)
    invalid = set()
    requests = {}
    for row in rows("757-draw-readings.csv"):
        v, g, a = sample = key(row)
        batch = (v, g)
        check(batch in EXPECTED and a in ANGLES and a not in batches[batch], sample)
        check(re.fullmatch("[a-f0-9]{12}", digest(row)) and digest(row) not in seen, sample)
        seen.add(digest(row))
        lo, hi = RANGES["B" if v == "control" else g]
        length = int(row["全文字符"])
        fits = lo <= length <= hi
        check((row["候选状态"] == "ready" and row["硬错误"] == "0") == fits, sample)
        check(length > 0 and int(row["段数"]) > 0, sample)
        check(abs(length / int(row["段数"]) - float(row["段均字符"])) <= 0.051, sample)
        check(float(row["句长中位数"]) > 0 and 0 <= float(row["引语百分比"]) <= 100, sample)
        plan = int(v in PLANNED)
        check(int(row["批次规划请求数"]) == plan and int(row["批次总请求数"]) == plan + 6, sample)
        check(int(row["已附取材"]) == plan, sample)
        requests[batch] = 6 + plan
        if row["首检状态"] == "已完成":
            score, passed = measured(row)
        else:
            check(row["首检状态"] == "检测失败" and not any(row[k] for k in ("标记字符", "面板AI率", "分数通过")), sample)
            invalid.add(sample)
            score, passed = None, False
        batches[batch][a] = score, passed, fits
    check(set(batches) == EXPECTED, "批次")
    for row in rows("757-draw-readings.csv"):
        v, g, _ = key(row)
        check(int(row["批次失败数"]) == sum(x[:2] == (v, g) for x in invalid), key(row))
    versions = defaultdict(list)
    for (v, g), entries in batches.items():
        check(set(entries) == ANGLES, (v, g))
        summarize(f"{v}-{g}", list(entries.values()))
        versions[v].extend(entries.values())
    for v, data in versions.items():
        if len(data) == 9:
            summarize(v + " 三组", data)
    for g in RANGES:
        values = [x for (version, group), entries in batches.items()
                  if group == g and version.startswith("v") for x in entries.values()]
        summarize(g + " 原始档各版本", values)
    decision = {}
    for version in ("v20", "ds20", "v21", "ds21", "v22", "ds22", "v23", "ds23"):
        lengths = [(row["样本"], int(row["全文字符"])) for row in rows("757-draw-readings.csv")
                   if row["版本"] == version]
        over = [n - RANGES[g][1] for g, n in lengths if n > RANGES[g][1]]
        under = [RANGES[g][0] - n for g, n in lengths if n < RANGES[g][0]]
        print(version, "上超字数", over, "下欠字数", under)
        decision[version] = (len(lengths) - len(over) - len(under), sum(over + under))
    for version in range(20, 24):
        moon, default = decision[f"v{version}"], decision[f"ds{version}"]
        print("字数比较", version, "两模型最低合格数", min(moon[0], default[0]),
              "合计合格", moon[0] + default[0], "合计偏差", moon[1] + default[1])
    summarize("含辅助对照", [x for entries in versions.values() for x in entries])
    print("请求", sum(requests.values()), "批次", len(batches), "首检失败", sorted(invalid))


if __name__ == "__main__":
    main()
