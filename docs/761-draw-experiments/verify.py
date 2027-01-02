"""只读取已导出的首检数字和请求序号，核对本次实验。无需模型与书库。"""
import csv
import hashlib
import re
from collections import defaultdict
from fractions import Fraction
from pathlib import Path
from statistics import mean

DOCS = Path(__file__).resolve().parents[1]
LIMITS = {"A": (300, 800), "B": (900, 1600), "C": (1800, 3000)}
ANGLES = {"沉浸氛围", "情节推进", "人物张力"}
BATCHES = {(f"v{i}", g) for i in range(1, 16)
           for g in ("ABC" if i == 15 else "AB" if i in (1, 3, 5, 7, 9, 12, 14) else "A")}
EXTRA = {f"v{i}" for i in [*range(5,14),15]}
CATEGORIES = ("动作和对白节拍规整", "铺垫与回应衔接紧密", "细节按固定方式铺陈",
              "判断与细节相互解释", "转折与收尾过于整齐")
HISTORY = (("756-model-readings.csv", "moon0", "原版AI率"),
           ("757-draw-readings.csv", "v23", "第23版AI率"),
           ("760-draw-readings.csv", "v18", "760第18版AI率"))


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
    ledger = list(read("761-draw-requests.csv"))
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

    for row in read("761-draw-readings.csv"):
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
        require(row["成文模型"] == "Moonshot", key)
        material = row["位置提示摘要前12位"]
        m = int(row["位置提示字符"])
        if v in EXTRA and material:
            require(fingerprint(material) and 0 < m <= 12000, key)
            require(0 <= int(row["与位置提示最长相同片段"]) <= min(lengths[key], m), key)
        else:
            require(not material and m==0 and not row["与位置提示最长相同片段"], key)
        materials[v,g].add((material,m))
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
        stages = ["依赖分析"] * int(v in EXTRA) + ["生成"] * 3 + ["首检"] * completed
        require(requests[v, g] == stages, (v, g))
        summary(f"{v}-{g}", batch.values())
    require(all(len(bucket) == 1 for bucket in materials.values()), "三稿的位置提示应一致")
    applied = {k for k, bucket in materials.items() if next(iter(bucket))[0]}
    eligible = {k for k in BATCHES if k[0] in EXTRA}
    require(applied <= eligible, "使用位置提示的批次")
    files = DOCS / "761-draw-experiments"
    positions = list(read("761-draw-experiments/positions.csv"))
    require(len(positions) == len(eligible), "位置分析批次")
    require({(r["版本"],r["样本"]) for r in positions} == eligible, "位置分析范围")
    for r in positions:
        key = r["版本"], r["样本"]
        lines = r["本批写作位置"].split(" / ") if r["本批写作位置"] else []
        require(bool(lines) == (key in applied), key)
        require(r["采用提示"] == ("是" if lines else "否"), key)
        raw = "\n" + "\n".join(lines) + "\n"
        digest = hashlib.sha256(raw.encode()).hexdigest()[:12] if lines else ""
        require(r["摘要前12位"] == digest, key)
        require(materials[key] == {(digest,len("".join(raw.split())))}, key)
    versions = list(read("761-draw-experiments/versions.csv"))
    require(len(versions) == 15, "版本数")
    for i, r in enumerate(versions,1):
        require(int(r["版本"]) == i and 0 <= int(r["父版本"]) < i, i)
        patch = (files/f"v{i}.patch").read_bytes()
        require(r["补丁摘要前12位"] == hashlib.sha256(patch).hexdigest()[:12], i)
        changed = re.findall(rb"^diff --git a/(.+?) b/", patch, re.M)
        require(bool(changed) and all(p.decode() in {
            "src/lib/services/first-draw.ts", "src/lib/services/chapter-draw.ts",
            "src/lib/services/chapter.ts", "src/lib/services/draw-material.ts",
            "tests/unit/first-draw.test.ts", "tests/integration/chapter-draw-model-resolution.test.ts",
        } for p in changed), i)
    review = (DOCS / "761-draw-review.md").read_text(encoding="utf-8")
    rows = re.findall(r"^\| (v\d+)-([ABC]) \| (.+?) \|",review,re.M)
    require(len(rows) == len(lengths) and set(rows) == set(lengths), "逐稿盲读覆盖")
    print("采用位置提示", len(applied), "回退批次", sorted(eligible - applied))
    for row in read("761-draw-overlap.csv"):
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
