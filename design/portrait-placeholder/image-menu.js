// Shared actions for an open preview. Only the source is handed to the draft, clipboard or file picker.
const surface = get('menuSurface')
const imageMenu = get('imageMenu')
const menuButton = get('imageActions')
const stage = preview.querySelector('.stage')
const items = [...imageMenu.querySelectorAll('[role="menuitem"]')]
const menuOpen = () => surface.matches(':popover-open')
const actionItem = name => items.find(item => item.dataset.action === name)
let menuAnchor = null
let feedbackTimer

for (const hint of imageMenu.querySelectorAll('[data-mod]')) {
  hint.textContent = (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+') + hint.dataset.mod
}

function hideMenu(restore = true) {
  if (!menuOpen()) return
  surface.hidePopover()
  menuButton.setAttribute('aria-expanded','false')
  if (restore && preview.open) menuAnchor?.focus({preventScroll:true})
}

function openMenu(x, y, anchor = viewport, keyboard = false) {
  if (!preview.open || !hasImage()) return
  endDrag({})
  menuAnchor = anchor
  get('imageFeedback').hidden = true
  actionItem('in').disabled = get('zoomIn').disabled
  actionItem('out').disabled = get('zoomOut').disabled
  actionItem('center').disabled = !offsetX && !offsetY
  actionItem('reset').disabled = !offsetX && !offsetY && scale === 1
  if (!menuOpen()) surface.showPopover()
  menuButton.setAttribute('aria-expanded','true')
  const {offsetWidth:w,offsetHeight:h} = imageMenu
  const fit = (start, extent, space) => Math.max(8,Math.min(start + extent > space - 8 ? start - extent : start, space - extent - 8))
  imageMenu.style.left = fit(anchor === menuButton ? x - w : x,w,innerWidth) + 'px'
  imageMenu.style.top = fit(y,h,innerHeight) + 'px'
  imageMenu.scrollTop = 0
  if (keyboard) items[0].focus({preventScroll:true})
  else imageMenu.focus({preventScroll:true})
}

function fromButton(keyboard) {
  const rect = menuButton.getBoundingClientRect()
  openMenu(rect.right,rect.bottom + 4, menuButton, keyboard)
}

imageMenu.tabIndex = -1
menuButton.onclick = e => fromButton(!e.detail)
stage.oncontextmenu = event => {
  event.preventDefault()
  if (!hasImage()) return
  const rect = viewport.getBoundingClientRect()
  if (event.clientX === 0 && event.clientY === 0) openMenu(rect.left + rect.width/2, rect.top + rect.height/2, viewport, true)
  else openMenu(event.clientX,event.clientY)
}
surface.oncontextmenu = event => {
  event.preventDefault()
  const {left, top, right, bottom} = stage.getBoundingClientRect()
  if (event.target === surface && event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom)
    openMenu(event.clientX,event.clientY)
}
surface.onclick = event => {
  if (event.target === surface) hideMenu()
}
surface.onmousedown = event => { if (event.button === 1) event.preventDefault() }
surface.onwheel = event => { if (event.target === surface) event.preventDefault() }
surface.onpointermove = event => {
  const item = event.target.closest('[role="menuitem"]')
  if (item && !item.disabled && document.activeElement !== item) item.focus({preventScroll:true})
  else if ((!item || item.disabled) && document.activeElement !== imageMenu) imageMenu.focus({preventScroll:true})
}
window.addEventListener('resize', () => hideMenu())
window.addEventListener('blur', () => hideMenu(false))
preview.addEventListener('close', () => {
  if (preview.open) return
  hideMenu(false)
  get('imageFeedback').hidden = true
  const previous = activeImage
  activeImage = null
  layer.replaceChildren()
  releaseIfUnused(previous)
})
preview.addEventListener('cancel', event => {
  if (menuOpen()) { event.preventDefault(); hideMenu() }
})

function feedback(source, message) {
  if (!preview.open || source !== activeImage) return
  clearTimeout(feedbackTimer)
  const box = get('imageFeedback')
  box.textContent = message
  box.hidden = false
  feedbackTimer = setTimeout(() => { box.hidden = true },2500)
}

// Samples are embedded so file:// review does not require a server.
function originalBlob(source) {
  if (source.file) return source.file
  const bytes = Uint8Array.from(atob(source.src.split(',')[1]), c => c.charCodeAt(0))
  return new Blob([bytes], {type:'image/png'})
}

async function clipboardPng(source) {
  const original = originalBlob(source)
  if (original.type === 'image/png') return original
  const bitmap = await createImageBitmap(original)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  try {
    canvas.getContext('2d').drawImage(bitmap,0,0)
    return await new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG')),'image/png'))
  } finally {
    bitmap.close()
  }
}

async function copyImage(source) {
  try {
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error('clipboard')
    await navigator.clipboard.write([new ClipboardItem({'image/png':clipboardPng(source)})])
    feedback(source,'已复制图片')
  } catch {
    feedback(source,'无法复制图片，请检查剪贴板权限或另存为文件')
  }
}

async function saveImage(source) {
  let stream
  try {
    if (window.showSaveFilePicker) {
      const handle = await window.showSaveFilePicker({suggestedName:source.name})
      stream = await handle.createWritable()
      await stream.write(originalBlob(source))
      await stream.close()
      feedback(source,'图片已保存')
    } else {
      const link = document.createElement('a')
      link.href = source.src
      link.download = source.name
      preview.appendChild(link)
      link.click()
      link.remove()
      feedback(source,'已请求浏览器下载图片')
    }
  } catch (error) {
    if (stream) await stream.abort().catch(() => {})
    if (error.name !== 'AbortError') feedback(source,'无法保存图片，请检查保存位置和权限')
  }
}

function attached(source) {
  return [...get('attachments').querySelectorAll('img')].some(img => img.src === source.src)
}
function releaseIfUnused(source) {
  if (source?.file && source !== activeImage && !attached(source)) URL.revokeObjectURL(source.src)
}
function addToDraft(source) {
  preview.close()
  const attachments = get('attachments')
  const draft = get('draft')
  draft.hidden = false
  get('resumeDraft').hidden = true
  if (!attached(source)) {
    const chip = document.createElement('div')
    chip.className = 'attachment'
    const view = document.createElement('button')
    const thumb = new Image()
    thumb.src = source.src
    thumb.alt = ''
    const label = document.createElement('span')
    label.textContent = source.title
    view.title = '预览 ' + source.title
    view.append(thumb,label)
    view.onclick = () => openImage(source.kind, source)
    const remove = document.createElement('button')
    remove.ariaLabel = '移除 ' + source.title
    remove.innerHTML = icon('x')
    remove.onclick = () => { chip.remove(); releaseIfUnused(source); get('message').focus() }
    chip.append(view,remove)
    attachments.appendChild(chip)
    lucide.createIcons({attrs:{'aria-hidden':'true'}})
    chip.scrollIntoView({block:'nearest'})
  }
  get('message').focus({preventScroll:true})
}
get('hideDraft').onclick = () => {
  get('draft').hidden = true
  get('resumeDraft').hidden = false
}
get('resumeDraft').onclick = () => {
  get('draft').hidden = false
  get('resumeDraft').hidden = true
  get('message').focus()
}

const actions = {
  chat:addToDraft, copy:copyImage, save:saveImage,
  in:() => changeZoom(1), out:() => changeZoom(-1),
  center:() => position(0,0), reset:resetView
}
function perform(name) {
  if (!hasImage() || !preview.open) return
  hideMenu()
  actions[name](activeImage)
}
for (const item of items) item.onclick = () => perform(item.dataset.action)

preview.addEventListener('keydown', event => {
  if (!hasImage()) return
  const key = event.key.toLowerCase()
  const modifier = event.metaKey || event.ctrlKey
  if (modifier && !event.altKey && !event.shiftKey && (key === 'c' || key === 's')) {
    event.preventDefault()
    event.stopImmediatePropagation()
    perform(key === 'c' ? 'copy' : 'save')
    return
  }
  if (key === 'contextmenu' || (event.shiftKey && key === 'f10')) {
    event.preventDefault()
    const rect = viewport.getBoundingClientRect()
    openMenu(rect.left + rect.width/2,rect.top + rect.height/2,viewport,true)
    return
  }
  if (!menuOpen()) return
  event.stopImmediatePropagation()
  if (modifier) return
  event.preventDefault()
  const enabled = items.filter(item => !item.disabled)
  const index = enabled.indexOf(document.activeElement)
  switch (key) {
    case 'escape': case 'tab': hideMenu(); return
    case 'arrowdown': enabled[(index + 1) % enabled.length].focus(); break
    case 'arrowup': enabled[index < 1 ? enabled.length - 1 : index - 1].focus(); break
    case 'home': enabled[0].focus(); break
    case 'end': enabled.at(-1).focus(); break
    case 'enter': case ' ': enabled[index]?.click(); break
    case '+': case '=': perform('in'); break
    case '-': perform('out'); break
    case '0': perform('reset'); break
  }
}, true)

get('demoMenu').onclick = () => {
  document.querySelector('button[data-view="filled"]').click()
  openImage('portrait')
  const box = viewport.getBoundingClientRect()
  openMenu(box.left + box.width*.64,box.top + box.height*.46,viewport,true)
}
get('chooseLocal').onclick = () => get('localImage').click()
get('localImage').onchange = async event => {
  const file = event.target.files[0]
  if (!file) return
  event.target.value = ''
  const src = URL.createObjectURL(file)
  try {
    if (!['image/png','image/jpeg','image/webp','image/gif','image/avif'].includes(file.type)) throw new Error('unsupported')
    const testImage = new Image()
    testImage.src = src
    await testImage.decode()
    if (preview.open) { URL.revokeObjectURL(src); return }
    openImage('local',{kind:'local',file,src,title:file.name,name:file.name,ratio:testImage.naturalWidth/testImage.naturalHeight})
  } catch {
    URL.revokeObjectURL(src)
    clearTimeout(noteTimer)
    get('note').textContent = '无法打开这张图片，请选择有效的 PNG、JPEG、WebP、GIF 或 AVIF 图片。'
    get('note').hidden = false
    noteTimer = setTimeout(() => { get('note').hidden = true }, 3000)
  }
}
