// The record owner is the subject of a directional label. Empty means insufficient evidence.
export function isRelationshipLabel(value: string, source: string, target: string) {
  return (
    /^[\p{Script=Han}]{1,6}$/u.test(value) &&
    value !== source.trim() &&
    value !== target.trim() &&
    !/^(?:关系词|关系短名|关系名称|本方记录|对方记录|未知|未知关系|不明|无|暂无|未命名|关系|关系不明|关系未知|无法判断|不确定|无依据|暂无关系|无法确定|不详|待定|未提及)$/.test(value)
  )
}

// Keep previously accepted labels readable. Only new imports reject these
// additional placeholders and request a more specific role.
export function isImportRelationshipLabel(value: string, source: string, target: string) {
  return isRelationshipLabel(value, source, target) &&
    !/^(?:相关者|关联者|关系者|未说明|未交代|不清楚|其他关系|普通关系|关系人|相关人物|当事人|有关系|关联人|相关人|关联人物|相关角色|相关|其他|无关系|关系对象|不详关系|无明确关系|未明确|待确认|无直接关系|不适用|对方|本方|有关联|关系待定)$/.test(value)
}

const reciprocal = new Set([
  "同事", "同僚", "同学", "同窗", "同门", "同乡", "同伴", "伙伴", "队友", "战友", "盟友", "搭档",
  "合伙人", "朋友", "好友", "挚友", "旧友", "旧识", "知己", "邻居", "亲戚", "恋人", "对手", "敌人", "仇人",
])
const directed = new Set([
  "师父", "师傅", "徒弟", "老师", "学生", "导师", "弟子", "上司", "下属", "队长", "部下", "雇主", "雇员",
  "父亲", "母亲", "儿子", "女儿", "哥哥", "弟弟", "姐姐", "妹妹", "兄长", "丈夫", "妻子",
])

// 仅接受完整陈述。单独的称谓无法确定指向，须明示记录方和目标。
export function explicitRelationshipLabel(owner: string, item: {target: string; description: string}) {
  const self = owner.trim(), target = item.target.trim()
  if (!self || !target || self === target) return ""
  const text = item.description.trim().replace(/[。.]$/u, "")
  const prefix = self + "是" + target + "的"
  if (text.startsWith(prefix)) {
    const role = text.slice(prefix.length)
    return directed.has(role) || reciprocal.has(role) ? role : ""
  }
  const pair = [
    "二人是", "两人是", `${self}与${target}是`, `${self}和${target}是`, `${target}与${self}是`, `${target}和${self}是`,
  ].find(start => text.startsWith(start))
  const role = pair ? text.slice(pair.length) : text
  return reciprocal.has(role) ? role : ""
}
