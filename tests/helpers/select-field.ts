import type { Locator, Page } from "playwright-core"

/**
 * Selects an option in a SelectField: opens the trigger, then clicks the option.
 * Pass a label string, { label } to match the accessible name, or { value } to match
 * the option's data-value attribute (exact match; ambiguity is an error).
 */
export async function chooseSelectField(page: Page, trigger: Locator, valueOrLabel: string | { label?: string; value?: string }) {
  const byValue = typeof valueOrLabel === "object" && valueOrLabel.value !== undefined ? valueOrLabel.value : null
  const wanted = typeof valueOrLabel === "string" ? valueOrLabel : valueOrLabel.label ?? ""
  if (byValue === null && !wanted) throw new Error("chooseSelectField requires a label or value")
  await trigger.click()
  const options = page.getByRole("option")
  await options.first().waitFor({ state: "visible" })
  if (byValue !== null) {
    const byAttribute = page.locator(`[role="option"][data-value="${byValue.replace(/["\\]/g, "\\$&")}"]:visible`)
    if ((await byAttribute.count()) !== 1) throw new Error(`chooseSelectField: expected exactly one option with data-value "${byValue}"`)
    await byAttribute.first().click()
    return
  }
  const exact = page.getByRole("option", { name: new RegExp(`^${wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) })
  if ((await exact.count()) === 1) { await exact.first().click(); return }
  const loose = page.getByRole("option", { name: wanted })
  if ((await loose.count()) !== 1) throw new Error(`chooseSelectField: expected exactly one option named "${wanted}"`)
  await loose.first().click()
}
