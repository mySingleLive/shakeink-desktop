"""Recalculate the first-draw result using the archived tables. No model or workspace access."""
import csv
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

base = Path(__file__).resolve().parent
if len(sys.argv) == 2:
    base = Path(sys.argv[1]).resolve()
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
for key, row in builds.items():
    confirm(re.fullmatch(r"p\d+", key), key)
    patch = (base / (key + ".patch")).read_bytes()
    confirm(hashlib.sha256(patch).hexdigest() == row["补丁SHA256"], key)
    edits = [x[6:] for x in patch.decode().splitlines() if x.startswith("+++ b/")]
    confirm(set(edits) <= {"src/lib/services/" + f + ".ts" for f in ["chapter", "first-draw", "draw-material", "narration"]} |
            {"tests/unit/narration765.test.ts"} and len(edits) >= 2, key)
    confirm(int(row["通过用例"]) > 0, key)
for name, p in profiles.items():
    confirm(p["sha"] == builds[p["build"]]["实验程序SHA256"], name)
    confirm(p["writer"] in {"k3.2-flash", "deepseek-flash"}, name)
    confirm(p["calls"] == (6 if p["policy"].get("plan") == "local" else 7), name)

usage = data("../765-draw-requests.csv")
confirm(len(usage) <= 1600, "request cap")
stages = defaultdict(list)
for i, r in enumerate(usage, 1):
    if len(sys.argv) == 1 or (base / "settlement.json").exists():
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

parts = defaultdict(list)
for part in data("segments.csv"):
    z = part["版本"], part["样本"], part["角度"]
    confirm(int(part["位置"]) == len(parts[z]) + 1 and part["类型"] in {"主","细"}, z)
    confirm(part["必留"] in {"0","1"} and part["入文"] in {"0","1"}, z)
    confirm(part["类型"] != "主" or part["必留"] == "1", z)
    confirm(part["必留"] != "1" or part["入文"] == "1", z)
    confirm(re.fullmatch("[a-f0-9]{12}",part["段落摘要"]) and int(part["字符"]) > 0,z)
    parts[z].append(part)

reports = Counter()
scores = {}
verified = set()
for r in data("../765-draw-readings.csv"):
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
        if profiles[v]["policy"].get("main"):
            confirm(method in {"assembled", "plain"}, z)
        else:
            confirm(method == "直接成文" and not r["单卡超限"], z)
        if method == "assembled":
            group = parts[z]
            sizes, caps = Counter(), {}
            for item in group:
                index = int(item["卡"])
                confirm(index in caps or index == len(caps)+1, z)
                confirm(caps.setdefault(index,int(item["卡上限"])) == int(item["卡上限"]), z)
                sizes[index] += int(item["字符"]) * int(item["入文"])
            confirm(sum(sizes.values()) == w and sum(caps.values()) == hi, z)
            confirm(",".join(str(i) for i in caps if sizes[i] > caps[i]) == r["单卡超限"],z)
            verified.add(z)
        passed = method != "plain" and not r["单卡超限"] and low and word and r["候选状态"] == "ready" and r["硬错误"] == "0" and not int(r["存疑组"] or 0)
    else:
        confirm(r["首检状态"] in {"空稿未送检", "结构失效未送检"}, z)
        confirm(not word and not any(r[x] for x in ["面板AI率", "标记字符", "分数通过"]), z)
        confirm((not w and r["首检状态"] == "空稿未送检") or
                (r["成文方式"] == "未完成" and profiles[v]["policy"].get("main")), z)
    confirm(passed == (r["同时通过"] == "是"), z)
    scores[z] = passed, word, ratio

for k, batch in batches.items():
    confirm(reports[k] == stages[k].count("read"), k)
    confirm(int(batch["完整"]) == int(reports[k] == 3), k)
confirm(set(parts) == verified, "structured drafts")
confirm(set(scores) == {(v, g, a) for v, g in batches for a in angles}, "candidate coverage")
labels = set()
for r in data("../765-draw-review.csv"):
    key = r["版本"], r["样本"], r["角度"]
    confirm((key in scores or key[0] == "v181") and key not in labels, key)
    confirm(all(r[c] in {"0", "1"} for c in "MRXP") and r["依据"], key)
    labels.add(key)
for r in data("materials.csv"):
    confirm((r["版本"], r["组"]) in batches and r["发送序号"] in {"1","2","3"}, r)
    confirm(re.fullmatch(r"\d+\.\d+ (?:引用\d+|第\d+拍)·[一-龥]+",r["取材建议"]),r)

if (base / "../763-draw-experiments/batches.csv").exists():
    previous = {r["组"]: r for r in data("../763-draw-experiments/batches.csv") if r["版本"] == "v181"}
    repeated = [g for g, r in previous.items()
                if all(r["写作摘要"+k] == batches["v193",g]["写作摘要"+k] for k in "甲乙丙")]
    confirm(repeated == ["A"], "baseline prompt comparison")
    old = [r for r in data("../763-draw-readings.csv") if r["版本"] == "v181"]
    confirm(len(old) == 9 and all(r["字数合规"] == "是" for r in old), "baseline drafts")
    old_rates = [100 * int(r["标记字符"]) / int(r["全文字符"]) for r in old]
    confirm(round(mean(old_rates),2) == 49.08 and sum(x < 30 for x in old_rates) == 3, "baseline scores")
    print("v181", "mean", round(mean(old_rates), 2), "peak", round(max(old_rates), 1))

ranking = []
for v in profiles:
    if not all((v,g) in batches and batches[v,g]["首次提示"] == batches[v,g]["完整"] == "1" for g in "ABC"):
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
print("Complete",len(ranking),"all nine",[x[4] for x in ranking if x[0]==0])
for f,w,peak,avg,v,passed in sorted(ranking)[:6]:
    print(v,passed,"length",9-w,"peak",round(peak,1),"mean",round(avg,2))
