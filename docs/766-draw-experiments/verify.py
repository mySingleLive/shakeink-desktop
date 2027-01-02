"""Recalculate the first-draw result using the archived tables. No model calls. Also check the source if its archived base is available."""
import csv
import difflib
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

base = Path(__file__).resolve().parent
partial = len(sys.argv) == 3 and sys.argv[1] == "--partial"
if partial:
    base = Path(sys.argv[2]).resolve()
    print("Partial run. Cannot establish a final result.")
elif len(sys.argv) != 1:
    raise ValueError("run without arguments for the final archive")
limits = {"A": (300, 800), "B": (900, 1600), "C": (1800, 3000), "D": (3600, 4100)}
angles = {"沉浸氛围", "情节推进", "人物张力"}


def data(path):
    with (base / path).open(encoding="utf8") as f:
        return list(csv.DictReader(f))


def confirm(ok, message):
    if not ok:
        raise ValueError(message)


profiles = json.loads((base / "policies.json").read_text())
builds = {x["实现"]: x for x in data("builds.csv")}
confirm(len(builds) == len(data("builds.csv")), "duplicate build")
for key, row in builds.items():
    confirm(re.fullmatch(r"p\d+", key), key)
    patch = (base / (key + ".patch")).read_bytes()
    confirm(hashlib.sha256(patch).hexdigest() == row["补丁SHA256"], key)
    edits = [x[6:] for x in patch.decode().splitlines() if x.startswith("+++ b/")]
    confirm(set(edits) <= {"src/lib/services/" + f + ".ts" for f in ["chapter", "first-draw", "draw-material", "narration"]} |
            {"tests/unit/narration766.test.ts"} and len(edits) >= 2, key)
    confirm(int(row["通过用例"]) > 0, key)
for name, p in profiles.items():
    confirm(p["sha"] == builds[p["build"]]["实验程序SHA256"], name)
    confirm(p["writer"] in {"k3.2-flash", "deepseek-flash"}, name)
    confirm(p["calls"] == (6 if p["policy"].get("plan") == "local" else 7), name)

if not partial:
    mini = (base / "v366.patch").read_bytes()
    target = "src/lib/services/first-draw.ts"
    meta = json.loads((base / "v366.json").read_text())
    confirm(hashlib.sha256(mini).hexdigest() == meta["patch"], "v366 patch digest")
    confirm(all(re.fullmatch("[a-f0-9]{64}", meta[key]) for key in ("base","applied")), "v366 source digest")
    lines = mini.decode().splitlines()
    policy = profiles["v366"]["policy"]
    confirm(profiles["v366"]["build"] == "p3", "v366 build")
    confirm(any("export function composeNarration(" in line for line in lines), "v366 function")
    confirm(lines[5] == "   return [" and lines[6].startswith("+    "), "v366 position")
    confirm(policy == {"after": False, "lead": policy["lead"], "plan": "original"}, "v366 policy")
    confirm(lines[:2] == ["--- a/" + target, "+++ b/" + target], "v366 target")
    confirm(sum(s.startswith("@@") for s in lines) == 1 and
            [s for s in lines[2:] if s.startswith(("+","-"))] ==
            ["+    " + json.dumps(policy["lead"], ensure_ascii=False) + ","], "v366 single addition")

    source = base.parents[1] / target
    if source.exists() and hashlib.sha256(source.read_bytes()).hexdigest() == meta["base"]:
        original = source.read_text(encoding="utf8")
        signature = lines[4][1:] + "\n  return [\n"
        confirm(original.count(signature) == 1, "insertion point")
        replay = original.replace(signature, signature + lines[6][1:] + "\n")
        confirm(hashlib.sha256(replay.encode()).hexdigest() == meta["applied"], "reconstructed source")
        diff = difflib.unified_diff(original.splitlines(True), replay.splitlines(True),
                                    "a/" + target, "b/" + target)
        confirm("".join(diff).encode() == mini, "reconstructed patch")
        print("v366 source and patch verified")
    else:
        print("Archived v181 source is unavailable here. Source replay skipped.")

usage = data("../766-draw-requests.csv")
confirm(len(usage) <= 1600, "request cap")
stages = defaultdict(list)
for i, r in enumerate(usage, 1):
    if not partial:
        confirm(int(r["序号"]) == i, "request sequence")
    stages[r["版本"], r["样本"]].append(r["阶段"])

batches = {}
seen = set()
for r in data("batches.csv"):
    v, g = k = r["版本"], r["组"]
    p = profiles[v]
    confirm(k not in batches and r["实现"] == p["build"], k)
    batches[k] = r
    n = int(r["预留"])
    sent = stages[k]
    confirm(n == p["calls"] and len(sent) == int(r["外发"]) <= n, k)
    confirm(int(r["有响应头"]) == len(sent), k)
    confirm(sent.count("plan") == n - 6 and sent.count("write") == 3, k)
    confirm(sent == ["plan"] * sent.count("plan") + ["write"] * sent.count("write") + ["read"] * sent.count("read"), k)
    confirm(sent.count("plan") <= n - 6 and max(sent.count("read"), sent.count("write")) <= 3, k)
    digests = tuple(sorted(r["写作摘要" + i] for i in "甲乙丙"))
    key = p["writer"], g, digests
    fresh = key not in seen and len(set(digests)) == 3
    seen.add(key)
    confirm(int(fresh) == int(r["首次提示"]), k)
    if int(r["完整"]):
        confirm(n == len(sent) and all(re.fullmatch("[a-f0-9]{16}", d) for d in digests), k)
confirm(set(stages) == set(batches), "coverage of ledger")
confirm(set(profiles) == {v for v, g in batches} and set(builds) == {p["build"] for p in profiles.values()}, "policy coverage")
gross = sum(int(b["预留"]) for b in batches.values())
credit = 0
if (base / "settlement.json").exists():
    closed = json.loads((base / "settlement.json").read_text())
    first = set(list(batches)[:closed["jobs"]])
    confirm(len(first) == closed["jobs"], "closed jobs")
    old = sum(int(batches[k]["预留"]) for k in first)
    sent = sum(len(stages[k]) for k in first)
    credit = old - sent
    confirm(old == closed["reserved"] <= 1600 and sent == closed["sent"] and
            credit == closed["credit"] >= 0, "settlement")
    for r in usage:
        confirm(((r["版本"], r["样本"]) in first) == (int(r["序号"]) <= sent), "settlement order")
    for k in first:
        n = int(batches[k]["预留"])
        confirm(stages[k].count("write") == 3 and stages[k].count("plan") == n - 6, k)
        confirm(n == len(stages[k]) or not int(batches[k]["完整"]), k)
confirm(len(usage) <= gross - credit <= 1600, "reservation cap")

reports = Counter()
scores = {}
paired = {}

for r in data("../766-draw-readings.csv"):
    v, g = k = r["版本"], r["样本"]
    a = r["角度"]
    z = v, g, a
    confirm(a in angles and z not in scores, z)
    confirm(r["成文模型"] == profiles[v]["writer"] and r["实现"] == profiles[v]["build"], z)
    confirm(int(r["批次总请求数"]) == len(stages[k]), z)
    lo, hi = limits[g]
    w = int(r["全文字符"] or 0)
    word = r["成文方式"] != "未完成" and lo <= w <= hi
    confirm(word == (r["字数合规"] == "是"), z)
    passed, ratio = False, None
    if r["首检状态"] == "已完成":
        reports[k] += 1
        m = int(r["标记字符"])
        confirm(0 <= m <= w and w > 0 and re.fullmatch("[a-f0-9]{12}", r["正文摘要SHA256前12位"]), z)
        confirm(sum(int(r[c]) for c in list(r)[-6:]) == m, z)
        display = (m * 2000 + w) // (2 * w)
        confirm(float(r["面板AI率"].rstrip("%")) == display / 10, z)
        ratio = 100 * m / w
        low = 10 * m < 3 * w and display < 300
        confirm(low == (r["分数通过"] == "是"), z)
        method = r["成文方式"]
        allowed = {"关联标注", "未采用标注"} if profiles[v]["policy"].get("pair") else {"直接成文"}
        confirm(method in allowed and not r["单卡超限"], z)
        if method == "关联标注":
            paired[z] = r["正文摘要SHA256前12位"], int(r["非空行数"])
        passed = not r["单卡超限"] and low and word and r["候选状态"] == "ready" and r["硬错误"] == "0" and not int(r["存疑组"] or 0)
    else:
        confirm(r["首检状态"] in {"空稿未送检", "结构失效未送检"}, z)
        if profiles[v]["policy"].get("pair"):
            confirm(r["成文方式"] == "协议失效", z)
        confirm(not word and not any(r[x] for x in ["面板AI率", "标记字符", "分数通过"]), z)
        confirm((not w and r["首检状态"] == "空稿未送检") or
                (r["成文方式"] == "未完成" and profiles[v]["policy"].get("main")), z)
    confirm(passed == (r["同时通过"] == "是"), z)
    scores[z] = passed, word, ratio

points = defaultdict(list)
offsets = {}
paragraphs = {}
for p in data("pairs.csv"):
    z = p["版本"], p["组"], p["角度"]
    confirm(z in paired and p["候选摘要"] == paired[z][0], z)
    confirm(1 <= int(p["段号"]) <= paired[z][1] and 1 <= int(p["编号"]) <= 99, z)
    confirm(offsets.get(z, -1) < int(p["UTF16位置"]), z)
    confirm(paragraphs.get(z, 1) <= int(p["段号"]) and int(p["UTF16位置"]) < 100000, z)
    paragraphs[z] = int(p["段号"])
    offsets[z] = int(p["UTF16位置"])
    points[z, p["编号"]].append(p["标记"])
confirm(set(paired) == set(offsets), "paired coverage")
for k, marks in points.items():
    confirm(len(marks) == 2 and marks[0] in set("知定成") and marks[1] in set("承复变"), k)

for k, batch in batches.items():
    confirm(reports[k] == stages[k].count("read"), k)
    confirm(int(batch["完整"]) == int(reports[k] == 3), k)

confirm(set(scores) == {(v, g, a) for v, g in batches for a in angles}, "candidate coverage")
labels = set()
if not partial:
    directions = {"immersive": "沉浸氛围", "plot": "情节推进", "character": "人物张力"}
    counts = {}
    for period in ("763", "765", "766"):
        for r in data("../" + period + "-draw-readings.csv"):
            if r["首检状态"] == "已完成":
                counts[r["版本"], r["样本"], r["角度"]] = int(r["非空行数"])
    readers = defaultdict(dict)
    coverage = set()
    for r in data("../766-draw-state.csv"):
        reviewer, token = k = r["审读"], r["匿名号"]
        confirm(k not in labels and r["依据"], k)
        labels.add(k)
        tag = {"cross": "h1", "x4": "r4"}.get(reviewer, reviewer)
        confirm(re.fullmatch(r"(h1|r[1-9]\d*)", tag) and re.fullmatch(tag + r"-\d{2}", token), k)
        source = r["版本"], r["组"], directions[r["角度"]]
        n = int(r["非空段"])
        confirm(source in counts and counts[source] == n and n > 0, k)
        readers[reviewer][token] = source
        if reviewer == tag:
            confirm(source not in coverage, k)
            coverage.add(source)
            if reviewer != "h1":
                confirm(source[:2] in batches, k)
        for x in "KDF":
            if r[x] == "-":
                continue
            a = re.fullmatch(r"([1-9]\d*)>([1-9]\d*)[!+]", r[x])
            confirm(a and int(a[1]) <= int(a[2]) <= n, k)
    for reviewer, selected in readers.items():
        if reviewer in {"cross", "x4"}:
            continue
        confirm(set(selected) == {f"{reviewer}-{i+1:02d}" for i in range(len(selected))}, reviewer)
        versions = {s[0] for s in selected.values()}
        confirm(set(selected.values()) == {(v,g,a) for v in versions for g in "ABC" for a in angles}, reviewer)
    confirm(set(readers["h1"].values()) == {(v,g,a) for v in ["v181","v193","v196","v325","v332"]
                                            for g in "ABC" for a in angles}, "historical coverage")
    confirm(readers["cross"] == {t: readers["h1"][t] for t in (f"h1-{i:02d}" for i in range(1,46,3))}, "historical re-read")
    confirm(len(readers["r4"]) == 27 and {s[0] for s in readers["r4"].values()} == {"v357","v360","v361"}
            and readers["x4"] == readers["r4"], "r4 re-read")
for r in data("materials.csv"):
    confirm((r["版本"], r["组"]) in batches and r["发送序号"] in {"1","2","3"}, r)
    confirm(re.fullmatch(r"\d+\.\d+ (?:引用\d+|第\d+拍|意图)·[一-龥\d→]+",r["取材建议"]),r)

if not partial:
    previous = {r["组"]: r for r in data("../763-draw-experiments/batches.csv") if r["版本"] == "v181"}
    old = [r for r in data("../763-draw-readings.csv") if r["版本"] == "v181"]
    confirm(len(previous)==3 and len(old) == 9 and all(r["字数合规"] == "是" for r in old), "baseline drafts")
    old_rates = [100 * int(r["标记字符"]) / int(r["全文字符"]) for r in old]
    confirm(round(mean(old_rates),2) == 49.08 and sum(x < 30 for x in old_rates) == 3, "baseline scores")
    print("v181", "mean", round(mean(old_rates), 2), "peak", round(max(old_rates), 1))

historic = set()
for period in ["763", "765"]:
    directory = "../" + period + "-draw-experiments/"
    if not partial:
        entries = json.loads((base / (directory + "policies.json")).read_text())
        for r in data(directory + "batches.csv"):
            v = r["版本"]
            confirm(v in entries, (period, v))
            fingerprints = tuple(sorted(r["写作摘要" + i] for i in "甲乙丙"))
            historic.add((entries[v].get("writer", "k3.2-flash"), r["组"], fingerprints))
duplicates = {k for k, b in batches.items() if (profiles[k[0]]["writer"], k[1],
              tuple(sorted(b["写作摘要" + i] for i in "甲乙丙"))) in historic}
if historic:
    print("Same as older requests", sorted(duplicates))
ranking = []
for v in profiles:
    if not all((v,g) not in duplicates and (v,g) in batches and batches[v,g]["首次提示"] == batches[v,g]["完整"] == "1" for g in "ABC"):
        continue
    group = [[scores[v,g,a] for a in angles] for g in "ABC"]
    allrows = sum(group, [])
    rates = [r[2] for r in allrows]
    confirm(None not in rates, v)
    ranking.append((9-sum(x[0] for x in allrows), 9-sum(x[1] for x in allrows),
                    max(rates), mean(rates), v, [sum(x[0] for x in rs) for rs in group]))
print("Requests",len(usage),dict(Counter(r["阶段"] for r in usage)))
print("Versions",len(profiles),"batches",len(batches),"positions",len(scores),"reviews",len(labels))
for g in limits:
    sub = [x for key,x in scores.items() if key[1] == g]
    if sub:
        rates = [x[2] for x in sub if x[2] is not None]
        print(g,len(sub),"read",len(rates),"length",sum(x[1] for x in sub),"both",sum(x[0] for x in sub),
              "mean",round(mean(rates),2) if rates else None)
print("Complete",len(ranking),"all nine",[x[4] for x in ranking if x[0]==0] if not partial else "unverified")
for f,w,peak,avg,v,passed in sorted(ranking)[:6]:
    print(v,passed,"length",9-w,"peak",round(peak,1),"mean",round(avg,2))

if not partial:
    full = {v for v in profiles if all((v, g) in batches and reports[v,g] == 3 for g in "ABC")}
    observed = {k for k in coverage if k[0] in profiles}
    confirm(observed == {(v, g, a) for v in full for g in "ABC" for a in angles}, "blind reading coverage")
    events = Counter()
    for r in data("../766-draw-state.csv"):
        if not r["审读"].startswith("r"):
            continue
        k = r["版本"], r["组"], directions[r["角度"]]
        def failed_across(value):
            return value.endswith("!") and len(set(value[:-1].split(">"))) == 2
        bad = any(failed_across(r[field]) for field in "KDF")
        events[scores[k][0],bad] += 1
    print("Full trials before deduplication", len(full), "first ratings read blind", len(observed))
    for passed in (True,False):
        n = sum(events[passed, bad] for bad in (True,False))
        print("Passed",passed,"with cross-paragraph issue",events[passed,True],"of",n)
    for g in limits:
        group = [v for v, key in batches if key == g]
        print("All three", g, sum(all(scores[v,g,a][0] for a in angles) for v in group), "of", len(group))
