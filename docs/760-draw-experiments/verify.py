"""只读取已导出的首检数字和请求序号，核对本次实验。无需模型与书库。"""
import csv
import re
from collections import defaultdict
from fractions import Fraction
from pathlib import Path
from statistics import mean

DOCS = Path(__file__).resolve().parents[1]
LIMITS = {"A": (300, 800), "B": (900, 1600), "C": (1800, 3000)}
ANGLES = {"沉浸氛围", "情节推进", "人物张力"}
BATCHES = {(f"v{i}", g) for i in range(1, 19)
           for g in ("ABC" if i == 18 else "AB" if i in (1, 4, 8, 9, 11) else "A")}
BATCHES.add(("ds2", "A"))
EXTRA = {"v11", "v12", "v13"}
CATEGORIES = ("动作和对白节拍规整", "铺垫与回应衔接紧密", "细节按固定方式铺陈",
              "判断与细节相互解释", "转折与收尾过于整齐")
HISTORY = (("756-model-readings.csv", "moon0", "原版AI率"),
           ("757-draw-readings.csv", "v23", "第23版AI率"),
           ("759-draw-readings.csv", "v9", "759第9版AI率"))


def require(valid, key):
    if not valid:
        raise ValueError(f"台账不一致，位置为 {key}")


def read(name):
    with (DOCS / name).open(encoding="utf-8", newline="") as file:
        yield from csv.DictReader(file)


def checks(group, n, marked, panel, status, hard):
    lower, upper = LIMITS[group]
    score = marked is not None and panel is not None and 10 * marked < 3 * n and panel < 30
    length = lower <= n <= upper and status != "incomplete"
    return score, length, score and length and status == "ready" and hard == 0


def check_row(row):
    key = row["版本"], row["样本"], row["角度"]
    n, status, hard = int(row["全文字符"]), row["候选状态"], int(row["硬错误"])
    require(n > 0 and hard >= 0, key)
    if row["首检状态"] == "已完成":
        marked = int(row["标记字符"])
        text = row["面板AI率"]
        require(text.endswith("%") and 0 <= marked <= n and status in {"ready", "needs_review"}, key)
        panel = Fraction(text[:-1])
        require(panel * 10 == (marked * 2000 + n) // (2 * n), key)
        score = Fraction(marked * 100, n)
    else:
        raise ValueError(f"本轮实测记录应有首检 {key}")
    flags = checks(key[1], n, marked, panel, status, hard)
    if score is not None:
        require(row["分数通过"] == ("是" if flags[0] else "否"), key)
    return score, *flags


def summary(name, rows):
    values = list(rows)
    scores = [item[0] for item in values if item[0] is not None]
    avg = f"{float(mean(scores)):.2f}%" if len(values) == len(scores) else "缺检"
    print(name, f"{len(scores)}/{len(values)}", avg,
          *(sum(item[i] for item in values) for i in (1, 2, 3)))


def main():
    for n, m, p, state, hard, expected in (
        (1000, 300, 30, "ready", 0, False), (1201, 360, 30, "ready", 0, False),
        (1000, None, None, "incomplete", 1, False), (1000, 0, 0, "needs_review", 0, False),
        (1000, 0, 0, "ready", 1, False), (899, 0, 0, "ready", 0, False),
        (1601, 0, 0, "ready", 0, False), (900, 269, 29.9, "ready", 0, True),
        (1600, 0, 0, "ready", 0, True),
    ):
        require(checks("B", n, m, p, state, hard)[2] == expected, "边界")
    requests = defaultdict(list)
    ledger = list(read("760-draw-requests.csv"))
    require(len(ledger) == 160, "本次额度")
    for number, row in enumerate(ledger, 1):
        require(number == int(row["请求序号"]), number)
        require(int(row["该批预留"]) == 6 + int(row["版本"] in EXTRA), number)
        requests[row["版本"], row["样本"]].append(row["阶段"])
    require(set(requests) == BATCHES, "请求批次")
    reference = {}
    hashes = set()
    print("版本 完成首检/总稿 平均首检 首检过线 字数合规 同时通过")
    for file, version, col in HISTORY:
        batch = {}
        for row in read(file):
            if row["版本"] != version:
                continue
            pos = row["样本"], row["角度"]
            require(pos not in batch, pos)
            batch[pos] = check_row(row)
            reference[(col, *pos)] = row["面板AI率"]
            hashes.add(row["正文摘要SHA256前12位"])
        require(set(batch) == {(g, a) for g in LIMITS for a in ANGLES}, version)
        summary(col, batch.values())

    batches = defaultdict(dict)
    lengths = {}
    materials = defaultdict(set)
    seen_pairs = set()
    def fingerprint(value):
        return bool(re.fullmatch("[a-f0-9]{12}",value))

    for row in read("760-draw-readings.csv"):
        v, g, a = key = row["版本"], row["样本"], row["角度"]
        require((v, g) in BATCHES and a in ANGLES and a not in batches[v, g], key)
        digest = row["正文摘要SHA256前12位"]
        require(re.fullmatch("[0-9a-f]{12}", digest) and digest not in hashes, key)
        hashes.add(digest)
        for _, _, col in HISTORY:
            require(row[col] == reference[col, g, a], key)
        score, passed, length, accepted = check_row(row)
        require(row["成稿字数合规"] == ("是" if length else "否")
                and row["同时通过"] == ("是" if accepted else "否"), key)
        if score is not None:
            counts = [int(row[label]) for label in CATEGORIES]
            require(min(counts) >= 0 and sum(counts) == int(row["标记字符"]), key)
            require(int(row["片段数"]) >= 0 and bool(int(row["片段数"])) == bool(score), key)
            require(0 <= int(row["存疑组"]) <= int(row["组数"]) and int(row["本机补充条数"]) >= 0, key)
        lengths[key] = int(row["全文字符"])
        require(row["成文模型"] == ("DeepSeek" if v == "ds2" else "Moonshot"), key)
        material = row["底本摘要前12位"]
        m = int(row["底本字符"])
        if v in EXTRA:
            require(fingerprint(material) and 16 <= m <= 12000, key)
            require(0 <= int(row["与底本最长相同片段"]) <= min(lengths[key], m), key)
            materials[v,g].add((material,m))
        else:
            require(not material and m==0 and not row["与底本最长相同片段"], key)
        planned = int(v in EXTRA)
        require(int(row["批次总请求数"]) == len(requests[v, g])
                and int(row["批次规划请求数"]) == planned
                and int(row["批次失败数"]) == 0, key)
        batches[v, g][a] = score, passed, length, accepted

    require(set(batches) == BATCHES, "正文批次")
    for (v, g), batch in sorted(batches.items()):
        require(set(batch) == ANGLES, (v, g))
        completed = sum(item[0] is not None for item in batch.values())
        require(completed == 3, (v, g))
        stages = ["取材"] * int(v in EXTRA) + ["生成"] * 3 + ["首检"] * completed
        require(requests[v, g] == stages, (v, g))
        summary(f"{v}-{g}", batch.values())
    require(set(materials) == {k for k in BATCHES if k[0] in EXTRA}, "底本覆盖")
    require(all(len(bucket) == 1 for bucket in materials.values()), "组内共享底本")
    require(len(set.union(*materials.values())) == len(materials), "跨组底本")
    for row in read("760-draw-overlap.csv"):
        v, g, a, b = (row[k] for k in ("版本","样本","角度甲","角度乙"))
        identity = (v,g,tuple(sorted((a,b))))
        require(a!=b and identity not in seen_pairs, identity)
        require(0<=int(row["最长相同片段字符"])<=min(lengths[v,g,a],lengths[v,g,b]), identity)
        seen_pairs.add(identity)
    require(len(seen_pairs)==len(BATCHES)*3, "三稿两两对照")
    all_passed = []
    for version in sorted({v for v, _ in batches}):
        if all((version, group) in batches for group in LIMITS):
            full = [item for group in LIMITS for item in batches[version, group].values()]
            summary(f"{version} 九稿", full)
            if all(item[3] for item in full):
                all_passed.append(version)
    for group in [*LIMITS, "全部"]:
        summary(group, (item for (_, g), batch in batches.items()
                        if g == group or group == "全部" for item in batch.values()))
    print("请求", len(ledger), "同版九稿同时通过", all_passed or "无")


if __name__ == "__main__":
    main()
