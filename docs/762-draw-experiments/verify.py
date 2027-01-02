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
BATCHES = {(f"v{i}", g) for i in range(1, 15)
           for g in ("ABC" if i in (1, 8, 14) else "AB" if i in (3, 6, 10) else "A")}
EXTRA = {f"v{i}" for i in range(1,15) if i != 2}
CATEGORIES = ("动作和对白节拍规整", "铺垫与回应衔接紧密", "细节按固定方式铺陈",
              "判断与细节相互解释", "转折与收尾过于整齐")
HISTORY = (("756-model-readings.csv", "moon0", "原版AI率"),
           ("757-draw-readings.csv", "v23", "第23版AI率"),
           ("761-draw-readings.csv", "v15", "761第15版AI率"))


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


# Parse only what reached the writing stage. Every address is local to one telling.
SOURCES = {"现场","转述","本人","记录","推测"}
STATES = {"待办","提议","承诺","发生","确认"}
# Per-card beat lengths from the three fixed synthetic outlines.
LAYOUT = {"A": ((2,1),(2,2)), "B": ((2,3,3),(2,3)), "C": ((3,2,3),(2,2,3),(2,2,2))}


def measure(key, lines):
    version, group = key
    index = int(version[1:])
    slots = {(i,1,b,u) for i,card in enumerate(LAYOUT[group],1)
             for b,n in enumerate(card,1) for u in range(1,n+1)}
    src = {}
    state = {}

    def add(where, pos, value, allowed):
        if value == "未定":
            return
        if pos not in slots or pos in where or value not in allowed:
            raise ValueError((key, pos, value))
        where[pos] = value

    for line in lines:
        addr, *items = line.split()
        owner = tuple(map(int,addr.split(".")))
        for entry in items:
            if index >= 10:
                label = entry[:2]
                for pair in entry[2:].split("、"):
                    pos = owner + tuple(map(int,pair.split("-")))
                    if label in SOURCES:
                        add(src,pos,label,SOURCES)
                    else:
                        add(state,pos,label,STATES - {"发生"})
            else:
                pos = owner
                if index >= 5:
                    pos += ("①②③④⑤⑥⑦⑧⑨⑩".index(entry[0])+1,)
                    entry = entry[1:]
                source, result, pace = entry.split("/")
                if pace not in {"平","略","详"}:
                    raise ValueError((key,pace))
                add(src,pos,source,SOURCES)
                add(state,pos,result,STATES)
    if not state.keys() <= src.keys():
        raise ValueError(key)
    return len(slots),len(src),len(state)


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
    ledger = list(read("762-draw-requests.csv"))
    require(len(ledger) == 160, "本次额度")
    for number, row in enumerate(ledger, 1):
        require(number == int(row["请求序号"]), number)
        require(int(row["该批预留"]) == 6 + int(row["版本"] in EXTRA), number)
        requests[row["版本"], row["样本"]].append(row["阶段"])
    require(set(requests) == BATCHES, "请求批次")
    reference = {}
    hashes = set()
    readings = {}
    text_sizes = {}
    totals = [0, 0, 0]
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
            if version in ("moon0","v15"):
                text_sizes[file[:3]+"-"+version,*pos] = int(row["全文字符"])
                readings[file[:3]+"-"+version,*pos] = row["正文摘要SHA256前12位"]
        require(set(batch) == {(g, a) for g in LIMITS for a in ANGLES}, version)
        summary(col, batch.values())

    batches = defaultdict(dict)
    lengths = {}
    short_marked = 0
    short_rhythm = 0
    materials = defaultdict(set)
    seen_pairs = set()
    def fingerprint(value):
        return bool(re.fullmatch("[a-f0-9]{12}",value))

    for row in read("762-draw-readings.csv"):
        v, g, a = key = row["版本"], row["样本"], row["角度"]
        require((v, g) in BATCHES and a in ANGLES and a not in batches[v, g], key)
        digest = row["正文摘要SHA256前12位"]
        require(re.fullmatch("[0-9a-f]{12}", digest) and digest not in hashes, key)
        hashes.add(digest)
        readings["762-"+v,g,a] = digest
        text_sizes["762-"+v,g,a] = int(row["全文字符"])
        for _, _, col in HISTORY:
            require(row[col] == reference[col, g, a], key)
        score, passed, length, accepted = check_row(row)
        require(row["成稿字数合规"] == ("是" if length else "否")
                and row["同时通过"] == ("是" if accepted else "否"), key)
        if score is not None:
            counts = [int(row[label]) for label in CATEGORIES]
            require(min(counts) >= 0 and sum(counts) == int(row["标记字符"]), key)
            if g == "A":
                short_marked += sum(counts)
                short_rhythm += sum(counts[:2])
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
    require(applied == eligible, "实测所有分析批次均应出现位置提示")
    files = DOCS / "762-draw-experiments"
    positions = list(read("762-draw-experiments/positions.csv"))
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
        counts = measure(key,lines)
        require(counts == tuple(int(r[c]) for c in ("短句总数","来源提示","状态提示")),key)
        totals = [a+b for a,b in zip(totals,counts)]
        require(materials[key] == {(digest,len("".join(raw.split())))}, key)
    versions = list(read("762-draw-experiments/versions.csv"))
    require(len(versions) == 14, "版本数")
    for i, r in enumerate(versions,1):
        require(int(r["版本"]) == i and 0 <= int(r["父版本"]) < i, i)
        require(int(r["通过测试"]) > 0 and fingerprint(r["完整补丁摘要前12位"]), i)
        patch = (files/f"v{i}.patch").read_bytes()
        require(r["补丁摘要前12位"] == hashlib.sha256(patch).hexdigest()[:12], i)
        changed = re.findall(rb"^diff --git a/(.+?) b/", patch, re.M)
        require(bool(changed) and all(p.decode() in {
            "src/lib/services/first-draw.ts", "src/lib/services/chapter-draw.ts",
            "src/lib/services/chapter.ts", "src/lib/services/draw-material.ts",
            "tests/unit/first-draw.test.ts", "tests/integration/chapter-draw-model-resolution.test.ts",
        } for p in changed), i)
    seen = set()
    columns = ("K来源","E完成","R重复","X解释","P提前")
    review = defaultdict(list)
    for row in read("762-draw-coverage.csv"):
        version,g,a = key = row["轮次及版本"],row["样本"],row["角度"]
        require(key in readings and key not in seen, key)
        require(row["正文摘要SHA256前12位"] == readings[key] and row["盲评依据"].strip(),key)
        expected = {"A": (3,4),"B": (5,5),"C": (7,9)}[g] + (1,1,1)
        for name,size in zip(columns,expected):
            require(len(row[name]) == size and set(row[name]) <= {"0","1"}, key)
        seen.add(key)
        review[version].append(row)
    require(set(readings) == seen, "盲评与首稿逐项对应")
    line_counts = {}
    for row in read("762-draw-experiments/structure.csv"):
        version,g,a = key = row["轮次及版本"],row["样本"],row["角度"]
        require(key in readings and key not in line_counts, key)
        require(row["正文摘要SHA256前12位"] == readings[key], key)
        sizes = [int(n) for n in row["非空行字数"].split()]
        require(min(sizes)>0 and sum(sizes)==text_sizes[key], key)
        line_counts[key] = len(sizes)
    require(set(line_counts) == seen,"逐篇分行统计")
    print("盲评",len(seen),"篇，按来源、完成、重复、解释、提前统计")
    def coverage(name, rows):
        measures = ["".join(r[col] for r in rows) for col in columns]
        print(name, *(f"{s.count('1')}/{len(s)}" for s in measures))

    for version, rows in review.items():
        coverage(version, rows)
    current = [row for version, rows in review.items() if version.startswith("762-")
               for row in rows]
    for group in LIMITS:
        coverage(group, [r for r in current if r["样本"] == group])
    coverage("本轮", current)
    short = {}
    for row in current:
        if row["样本"] != "A":
            continue
        key = row["轮次及版本"], row["样本"], row["角度"]
        version, g, a = key
        value = batches[version[4:], g][a]
        short[key] = (row, value)
    complete = [item for item in short.values() if "0" not in item[0]["K来源"] + item[0]["E完成"]]
    summary("短章来源与完成齐全", (value for _, value in complete))
    summary("其中未标出重复、解释和提前", (value for r, value in complete
            if all(r[c] == "0" for c in columns[2:])))
    for four_lines in (True, False):
        summary("短章四行" if four_lines else "短章其他行数",
                (value for key, (_, value) in short.items() if (line_counts[key] == 4) == four_lines))
    print("短章动作对白及铺垫回应占标记字数", short_rhythm, "/", short_marked)
    print("按批次合计短句、来源、显式状态", *totals)
    print("采用位置提示", len(applied), "回退批次", sorted(eligible - applied))
    for row in read("762-draw-overlap.csv"):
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
