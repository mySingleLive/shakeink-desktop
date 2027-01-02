"""离线复核 758 计数、对照、请求和验收线。只读取去掉原文的 CSV。"""
import csv
from collections import defaultdict
from fractions import Fraction
from pathlib import Path
from statistics import mean

DOCS = Path(__file__).resolve().parents[1]
ANGLES = {"沉浸氛围", "情节推进", "人物张力"}
RANGES = {"A": (300, 800), "B": (900, 1600), "C": (1800, 3000)}
PLAN = {"v1", "v2", "v3", "v7"}
EXPECTED = {(f"v{i}", group) for i in range(1, 9)
            for group in ("ABC" if i == 8 else "AB" if i <= 2 else "A")}


def check(condition, key):
    if not condition:
        raise ValueError(f"台账不一致，位置为 {key}")


def read(file):
    with (DOCS / file).open(encoding="utf-8", newline="") as f:
        yield from csv.DictReader(f)


def ok(marked, total, displayed, status, hard):
    return (marked is not None and displayed is not None and total > 0
            and 10 * marked < 3 * total and displayed < 30
            and status == "ready" and not hard)


def verify_spans(reference):
    seen = set()
    totals = defaultdict(lambda: [0] * 7)
    for row in read("758-draw-spans.csv"):
        v, g, a = key = row["对照"], row["样本"], row["角度"]
        check(key not in seen and key in reference, key)
        seen.add(key)
        previous = reference[key]
        check(all(row[k] == previous[k] for k in ("全文字符", "标记字符", "本机补充条数")), key)
        count, marked, spans, full, clean, paras, local, *classes = map(int, list(row.values())[3:])
        check(0 <= sum(classes) == marked <= count and full + clean <= paras, key)
        check(not local and bool(spans) == bool(marked), key)
        bucket = totals["原版" if v == "moon0" else "前次实验", g]
        for i, n in enumerate((1, count, marked, full, clean, paras, sum(classes[:2]))):
            bucket[i] += n
    check(seen == set(reference) and len(seen) == 131, "原档首检覆盖")
    print("既有样本依次为份数、字数、标记字、整段标记、整段未标、总段、动作与回应类字数")
    for key, values in totals.items():
        print(*key, *values)


def main():
    check(not ok(3, 10, 30, "ready", 0), "恰好三成")
    check(not ok(749, 2500, 30, "ready", 0), "面板舍入")
    check(not ok(None, 1000, None, "ready", 0), "缺检")
    check(not ok(0, 1000, 0, "needs_review", 0), "待审")
    check(not ok(0, 1000, 0, "ready", 1), "硬错误")
    check(ok(299, 1000, 29.9, "ready", 0), "严格低于三成")
    reference = {}
    for file, versions in (("756-model-readings.csv", {"moon0"}),
                           ("757-draw-readings.csv", {f"v{i}" for i in range(1, 24)})):
        for row in read(file):
            if row["版本"] in versions and row["首检状态"] == "已完成":
                reference[row["版本"], row["样本"], row["角度"]] = row
    verify_spans(reference)
    hashes = {r["正文摘要SHA256前12位"] for r in reference.values()}
    batches = defaultdict(dict)
    windows = defaultdict(list)
    for row in read("758-draw-readings.csv"):
        v, g, a = row["版本"], row["样本"], row["角度"]
        key = (v, g, a)
        check(a in ANGLES and a not in batches[v, g], key)
        for name, col in (("moon0", "原版AI率"), ("v23", "第23版AI率")):
            check(reference[name, g, a]["面板AI率"] == row[col], key)
        digest = row["正文摘要SHA256前12位"]
        check(len(digest) == 12 and digest not in hashes, key)
        hashes.add(digest)
        planned = int(v in PLAN)
        check(row["批次规划请求数"] and row["批次总请求数"], key)
        check(int(row["批次规划请求数"]) == planned and int(row["批次总请求数"]) == 6 + planned, key)
        check(row["首检状态"] == "已完成" and not int(row["批次失败数"]), key)
        material = row["对应底本"]
        check((material in {"中文", "英文"}) == (int(row["底本非空白字符"]) > 0), key)
        check((material != "无") == bool(planned), key)
        total, marked = int(row["全文字符"]), int(row["标记字符"])
        check(0 <= marked <= total and total > 0, key)
        check(0 <= int(row["历史三版共同八字窗数"]) <= total - 7, key)
        windows[g].append(Fraction(100 * int(row["历史三版共同八字窗数"]), total - 7))
        if material in {"英文", "中文"}:
            check(0 <= int(row["底本最长相同片段"]) <= min(total, int(row["底本非空白字符"])), key)
        else:
            check(not row["底本最长相同片段"], key)
        categories = ("动作和对白节拍规整", "铺垫与回应衔接紧密", "细节按固定方式铺陈", "判断与细节相互解释", "转折与收尾过于整齐")
        check(sum(int(row[label]) for label in categories) == marked, key)
        check(int(row["整段标记"]) + int(row["整段未标"]) <= int(row["段数"]), key)
        check(bool(int(row["片段数"])) == bool(marked), key)
        panel = Fraction(row["面板AI率"].removesuffix("%"))
        check(panel * 10 == (marked * 2000 + total) // (total * 2), key)
        score = Fraction(marked * 100, total)
        check((score < 30 and panel < 30) == (row["分数通过"] == "是"), key)
        lo, hi = RANGES[g]
        passed = ok(marked, total, panel, row["候选状态"], int(row["硬错误"]))
        batches[v, g][a] = score, lo <= total <= hi, passed and lo <= total <= hi
    check(set(batches) == EXPECTED, "批次清单")
    calls = 0
    for (v, g), entries in sorted(batches.items()):
        check(set(entries) == ANGLES, (v, g))
        calls += 6 + int(v in PLAN)
        values, lengths, passed = zip(*entries.values())
        print(v, g, f"{float(mean(values)):.2f}%", "字数", sum(lengths), "同时满足数值门槛", sum(passed))
    for group, ratios in windows.items():
        print(group, "历史三版共同八字窗比例均值", f"{float(mean(ratios)):.2f}%")
    print("合计请求", calls, "其中底本", calls - 6 * len(batches))
    check(calls <= 80, "总量上限")


if __name__ == "__main__":
    main()
