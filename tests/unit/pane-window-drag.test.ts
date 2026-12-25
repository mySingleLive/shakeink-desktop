import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import ts from "typescript"

const source = ts.createSourceFile("ChatPanel.tsx", readFileSync("src/components/layout/ChatPanel.tsx", "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
function className(node: ts.JsxElement): string {
  const attribute = node.openingElement.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(source) === "className")
  if (!attribute || !ts.isJsxAttribute(attribute) || !attribute.initializer) return ""
  if (ts.isStringLiteral(attribute.initializer)) return attribute.initializer.text
  // The approved welcome adds a conditional cn() class to the same pane.
  // Inspect its actual literal classes rather than requiring a quoted prop.
  const classes: string[] = []
  function collect(value: ts.Node) { if (ts.isStringLiteralLike(value)) classes.push(value.text); ts.forEachChild(value, collect) }
  if (ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression) collect(attribute.initializer.expression)
  return classes.join(" ")
}
const elements: ts.JsxElement[] = []
function visit(node: ts.Node) { if (ts.isJsxElement(node)) elements.push(node); ts.forEachChild(node, visit) }
visit(source)
const pane = elements.find(node => className(node).startsWith("chatpane "))!
assert(pane, "The actual ChatPanel pane root must be available")

test("DRAG-01 AI title is the first pane row, before recovery/creation notices", () => {
  const children = pane.children.filter(node => !ts.isJsxText(node) && !(ts.isJsxExpression(node) && !node.expression))
  // The only node allowed before the first row is the out-of-flow image drop indicator.
  const [overlay, first] = children
  assert(ts.isJsxExpression(overlay) && overlay.expression && ts.isBinaryExpression(overlay.expression))
  assert.equal(overlay.expression.left.getText(source), "chatImages.dragging")
  assert.equal(overlay.expression.operatorToken.kind, ts.SyntaxKind.AmpersandAmpersandToken)
  const drop = overlay.expression.right
  assert(ts.isJsxElement(drop))
  assert.match(drop.openingElement.getText(source), /data-testid="chat-image-drop"/)
  for (const token of ["absolute", "pointer-events-none", "top-12"]) assert(className(drop).split(/\s+/).includes(token))
  assert(first && ts.isJsxElement(first))
  assert.match(className(first), /\bdesktop-drag\b/)
  assert.match(className(first), /\bh-11\b/)
  const text = pane.getText(source)
  for (const notice of ['recoveryStatus !== "ready"', "creatingNovel &&"]) {
    assert(text.indexOf("desktop-drag") < text.indexOf(notice))
  }
})

test("DRAG-04 AI drag contract is restricted to its title, preserving body/composer and notices", () => {
  assert.doesNotMatch(className(pane), /desktop-drag/)
  const draggable = elements.filter(node => className(node).split(/\s+/).includes("desktop-drag"))
  assert.equal(draggable.length, 1)
  assert.match(className(draggable[0]), /\bh-11\b/)
  assert.doesNotMatch(draggable[0].getText(source), /contentEditable|StoryWorkflowBar|role="status"/)
})
