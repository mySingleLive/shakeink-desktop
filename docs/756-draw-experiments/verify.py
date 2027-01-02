"""离线核对 756 实验台账。不访问书库，不请求模型，不修改文件。"""
import csv
from collections import defaultdict
from fractions import Fraction
from pathlib import Path
from statistics import mean

CSV = Path(__file__).resolve().parents[1] / "756-draw-readings.csv"
ANGLES = {"沉浸氛围", "情节推进", "人物张力"}


def check(condition, location):
    if not condition:
        raise ValueError(f"记录不完整或矛盾，位置为 {location}")


def inspect(path, expected):
    batches = defaultdict(dict)
    seen = set()
    with path.open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            version, group, angle = row["版本"], row["样本"], row["角度"]
            key = (version, group)
            sample = (version, group, angle)
            digest = row["正文摘要SHA256前12位"]
            check(len(digest) == 12 and digest not in seen, sample)
            seen.add(digest)
            check(row["首检状态"] == "已完成" and row["批次失败数"] == "0", sample)
            plans = 0 if version == "moon0" else 1
            check(int(row["批次总请求数"]) == 6 + plans and int(row["批次规划请求数"]) == plans, sample)
            marked, total = int(row["标记字符"]), int(row["全文字符"])
            check(0 <= marked <= total and total > 0, sample)
            exact = Fraction(marked * 100, total)
            displayed = Fraction(row["面板AI率"].removesuffix("%"))
            check(abs(exact - displayed) <= Fraction(1, 20), sample)
            below = exact < 30 and displayed < 30
            check(row["分数通过"] == ("是" if below else "否"), sample)
            check(angle not in batches[key], sample)
            ok = int(row["硬错误"]) == 0 and row["候选状态"] == "ready"
            batches[key][angle] = (exact, int(below), int(ok))
    check(set(batches) == expected, path)
    by_version = defaultdict(list)
    for (version, group), entries in batches.items():
        check(set(entries) == ANGLES, (version, group))
        by_version[version].extend(entries.values())
        show(f"{version}-{group}", list(entries.values()))
    for version, entries in by_version.items():
        if len(entries) == 9:
            show(f"{version} 三组", entries)
    show(f"共 {len(batches)} 批", [x for rows in by_version.values() for x in rows])
    print("请求合计", sum(6 if name == "moon0" else 7 for name, group in batches), "（含独立首检）")


def show(name, entries):
    exact, passed, ready = zip(*entries)
    print(f"{name}  均值 {float(mean(exact)):.2f}%  低于 30% {sum(passed)}/{len(entries)}"
          f"  硬检查正常 {sum(ready)}/{len(entries)}")


if __name__ == "__main__":
    expected = {(f"v{version}", "A") for version in range(1, 15)}
    expected.update((f"v{version}", group) for version in (3, 8, 11, 14) for group in "BC")
    inspect(CSV, expected)
    comparison = {(name, group) for name in ("moon0", "moon11", "moon15") for group in "ABC"}
    comparison.add(("moon12", "A"))
    inspect(CSV.with_name("756-model-readings.csv"), comparison)
