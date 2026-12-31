import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {decodeSceneImage} from '../../src/lib/services/scene-image'
import {ContentError} from '../../src/lib/content-errors'

// Regression for the eighth sharp call site (docs/703 SLIM-U10).
test('SLIM-U10: decodeSceneImage 接受四种栅格，拒绝非图片、MIME 不一致与超限缓冲', async () => {
  for (const [format, extension, mime] of [['png', 'png', 'image/png'], ['jpeg', 'jpg', 'image/jpeg'], ['webp', 'webp', 'image/webp'], ['gif', 'gif', 'image/gif']] as const) {
    const bytes = await sharp({create: {width: 8, height: 6, channels: 3, background: '#336699'}}).toFormat(format).toBuffer()
    assert.deepEqual(await decodeSceneImage(bytes, mime), {extension, mime})
  }
  const png = await sharp({create: {width: 8, height: 6, channels: 3, background: '#336699'}}).png().toBuffer()
  for (const [bytes, claimed] of [[Buffer.from('not an image'), undefined], [png, 'image/jpeg'], [Buffer.alloc(10 * 1024 * 1024 + 1), undefined]] as const) {
    await assert.rejects(decodeSceneImage(bytes, claimed), error => error instanceof ContentError && error.code === 'INVALID_IMAGE' && error.status === 400)
  }
})
