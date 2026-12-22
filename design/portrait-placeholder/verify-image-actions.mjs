// Exercise the offline design only. No OS clipboard access, save dialog or real uploads.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const browser = await chromium.launch({executablePath:process.env.SHAKEINK_TEST_CHROMIUM || undefined})
try {
  const page = await browser.newPage({offline:true,acceptDownloads:false})
  page.setDefaultTimeout(3500)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    if (!/^(data|file|blob):/.test(req.url())) errors.push('Network request')
  })
  await page.addInitScript(() => {
    // Inspect the true Blob and ClipboardItem, substituting only the OS boundaries.
    const results = window.reviewResults = {}
    Object.defineProperty(navigator,'clipboard',{value:{
      async write([item]) {
        if (results.deny) throw new DOMException('Denied','NotAllowedError')
        const png = await item.getType('image/png')
        results.copy = {type:png.type, size:png.size}
        const bitmap = await createImageBitmap(png)
        results.dimensions = [bitmap.width,bitmap.height]
        bitmap.close()
      }
    }})
    window.showSaveFilePicker = async ({suggestedName}) => {
      if (results.cancel) throw new DOMException('Cancelled','AbortError')
      return {async createWritable() {
        let data
        return {
          async write(blob) { data = blob },
          async close() {
            const reader = new FileReader()
            reader.onload = () => { results.saved = {name:suggestedName, url:reader.result} }
            reader.readAsDataURL(data)
          }
        }
      }}
    }
  })
  await page.goto(new URL('index.html',import.meta.url).href)
  const surface = page.locator('#imageMenu')
  const feedback = page.locator('#imageFeedback')
  const click = selector => page.locator(selector).click()
  async function choose(name) {
    await click('#imageActions')
    await click('[data-action="' + name + '"]')
    await expect(surface).toBeHidden()
  }
  await click('#demoMenu')
  await expect(surface).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-action="copy"]')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(surface).toBeHidden()
  const sample = await sharp({create:{width:920,height:450,channels:3,background:'#a56658'}}).jpeg().toBuffer()
  for (const [kind,width,height] of [['portrait',682,1023],['avatar',480,480],['local',920,450]]) {
    await page.evaluate(() => { Object.keys(reviewResults).forEach(k => delete reviewResults[k]) })
    if (kind === 'avatar') await click('#avatar')
    if (kind === 'local') await page.locator('#localImage').setInputFiles({name:'example.jpg',mimeType:'image/jpeg',buffer:sample})
    await expect(page.locator('#preview')).toHaveAttribute('data-kind',kind)
    await click('#zoomIn')
    await page.keyboard.press('ArrowLeft')
    await choose('copy')
    await expect(feedback).toHaveText('已复制图片')
    assert.deepEqual(await page.evaluate(()=>reviewResults.dimensions),[width,height])
    assert.equal(await page.evaluate(()=>reviewResults.copy.type),'image/png')
    await choose('save')
    await expect(feedback).toHaveText('图片已保存')
    await page.waitForFunction(() => !!reviewResults.saved)
    assert.equal(await page.evaluate(()=> reviewResults.saved.name === activeImage.name),true)
    if (kind === 'local') {
      const url = await page.evaluate(()=> reviewResults.saved.url)
      assert.deepEqual(Buffer.from(url.split(',')[1],'base64'), sample)
    } else {
      assert.equal(await page.evaluate(()=> reviewResults.saved.url === activeImage.src),true)
    }
    await page.evaluate(()=> { reviewResults.cancel = true; delete reviewResults.saved })
    await choose('save')
    await expect(feedback).toBeHidden()
    assert.equal(await page.evaluate(()=> !!reviewResults.saved),false)
    await page.evaluate(()=> { reviewResults.deny = true })
    await choose('copy')
    await expect(feedback).toContainText('无法复制')
    await choose('chat')
    await expect(page.locator('#draft')).toBeVisible()
    if (kind === 'portrait') await page.locator('#message').fill('核对草稿内容')
    await expect(page.locator('#message')).toHaveValue('核对草稿内容')
    console.log(kind + ' export payload, cancel, failure, draft passed')
  }
  await expect(page.locator('#attachments img')).toHaveCount(3)
  await page.locator('#attachments img').last().click()
  await choose('chat')
  await expect(page.locator('#attachments img')).toHaveCount(3)
  await page.locator('#attachments button[aria-label^="移除"]').last().click()
  await expect(page.locator('#attachments img')).toHaveCount(2)
  assert.deepEqual(errors,[])
  console.log('Image action prototype checks passed using isolated clipboard and file picker doubles.')
} finally {
  await browser.close()
}
