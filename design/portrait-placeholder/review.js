const root = document.documentElement
const get = id => document.getElementById(id)
const stamp = document.querySelector('.stamp')
const preview = get('preview')
const viewport = get('viewport')
const layer = get('zoomLayer')
let activeImage = null
const hasImage = () => activeImage !== null
const icon = name => `<i data-lucide="${name}"></i>`
const cards = { portrait: portraitArt('card'), avatar: avatarArt('initial') }
const originals = { portrait: portraitArt('full'), avatar: avatarArt('largeInitial') }
const steps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
const bounded = (value, bound) => Math.max(-bound, Math.min(value, bound))
let scale = 1, offsetX = 0, offsetY = 0
let noteTimer, drag, dragged = false

function picture(kind, large) {
  if (root.dataset.view === 'filled') return ''
  if (root.dataset.view === 'empty') return (large ? originals : cards)[kind]
  if (kind === 'avatar') return '沈'
  if (large) return icon('image-plus')
  return icon('image-plus') + (root.classList.contains('readonly') ? '暂无立绘' : '生成立绘')
}

function render() {
  const view = root.dataset.view
  const readonly = root.classList.contains('readonly')
  const label = readonly ? '暂无立绘' : '生成立绘'
  get('art').innerHTML = picture('portrait', false)
  get('avatarArt').innerHTML = picture('avatar', false)
  stamp.innerHTML = view === 'filled' ? icon('expand') + '立绘'
    : (readonly ? '' : icon('image-plus')) + `<span>${label}</span>`
  get('portrait').ariaLabel = view === 'filled' ? '查看立绘' : (readonly ? '查看立绘，暂无立绘' : '查看或生成立绘')
  lucide.createIcons({attrs:{'aria-hidden':'true'}})
}

for (const key of ['view', 'theme']) {
  const choices = document.querySelectorAll('button[data-' + key + ']')
  for (const button of choices) button.onclick = () => {
    for (const choice of choices) choice.ariaPressed = String(choice === button)
    if (key === 'view') {
      root.dataset.view = button.dataset.view
      render()
    } else {
      root.classList.remove('paper', 'ink')
      root.classList.add(button.dataset.theme)
    }
  }
}

for (const id of ['hover', 'narrow', 'readonly']) {
  get(id).onclick = () => {
    get(id).ariaPressed = String(root.classList.toggle(id))
    if (id === 'readonly') render()
    if (id === 'narrow') get('desk').scrollTop = 0
  }
}
for (const a of document.querySelectorAll('nav a')) {
  a.onclick = () => { document.querySelector(a.hash).open = true }
}
get('count').textContent = Array.from(get('summary').textContent).length + ' / 300'

// Keep part of the image within reach even when panning at or below 100%.
function position(x, y) {
  const maxX = layer.offsetWidth * scale / 2
  const maxY = layer.offsetHeight * scale / 2
  offsetX = bounded(x, maxX)
  offsetY = bounded(y, maxY)
  layer.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`
}

function zoom(target, pointer) {
  if (!hasImage()) return
  const previous = scale
  scale = Math.min(steps.at(-1), Math.max(steps[0], Math.round(target * 100) / 100))
  const ratio = scale / previous
  const rect = viewport.getBoundingClientRect()
  const x = pointer ? pointer.clientX - rect.left - rect.width / 2 : 0
  const y = pointer ? pointer.clientY - rect.top - rect.height / 2 : 0
  position(x + (offsetX - x) * ratio, y + (offsetY - y) * ratio)
  preview.dataset.scale = String(scale)
  viewport.toggleAttribute('data-zoomed', scale > 1)
  viewport.ariaLabel = scale > 1 ? '还原图片' : '放大图片'
  get('resetZoom').firstElementChild.textContent = Math.round(scale * 100) + '%'
  get('zoomOut').disabled = scale === steps[0]
  get('zoomIn').disabled = scale === steps.at(-1)
}

function changeZoom(direction) {
  const next = direction > 0 ? steps.find(s => s > scale) : steps.findLast(s => s < scale)
  if (next !== undefined) zoom(next)
}

function resetView() {
  offsetX = offsetY = 0
  zoom(1)
}

get('zoomOut').onclick = () => changeZoom(-1)
get('zoomIn').onclick = () => changeZoom(1)
get('resetZoom').onclick = resetView
get('recenter').onclick = () => position(0, 0)
viewport.addEventListener('wheel', event => {
  if (!hasImage()) return
  event.preventDefault()
  if (!event.deltaY || drag) return
  const delta = event.deltaY * [1, 16, viewport.clientHeight][event.deltaMode]
  const factor = Math.pow(1.25, -bounded(delta, 150) / 100)
  const next = Math.round(scale * factor * 100) / 100
  zoom(next === scale ? scale - Math.sign(delta) * .01 : next, event)
}, { passive:false })

// Avoid native wheel-button autoscroll and auxiliary clicks in the viewer.
viewport.onmousedown = viewport.onauxclick = event => {
  if (event.button === 1) event.preventDefault()
}
viewport.onpointerdown = event => {
  const middle = event.button === 1
  if (middle) event.preventDefault()
  if (!hasImage() || !event.isPrimary || (!middle && event.button !== 0)) return
  dragged = false
  drag = { id:event.pointerId, middle, x:event.clientX, y:event.clientY, left:offsetX, top:offsetY }
  viewport.setPointerCapture(event.pointerId)
  if (middle) viewport.setAttribute('data-dragging', '')
}
viewport.onpointermove = event => {
  if (event.pointerId !== drag?.id) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  if (!drag.middle && !dragged && Math.hypot(dx, dy) < 4) return
  dragged = true
  if (!drag.middle && scale <= 1) return
  viewport.setAttribute('data-dragging', '')
  position(drag.left + dx, drag.top + dy)
}
function endDrag(event) {
  if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.id)) return
  if (viewport.hasPointerCapture(drag.id)) viewport.releasePointerCapture(drag.id)
  viewport.removeAttribute('data-dragging')
  drag = null
}
viewport.onlostpointercapture = viewport.onpointercancel = viewport.onpointerup = endDrag
window.addEventListener('blur', endDrag)
preview.addEventListener('close', endDrag)
viewport.onclick = event => {
  if (!hasImage() || event.button !== 0) return
  if (!dragged || !event.detail) {
    if (scale > 1) resetView()
    else zoom(2, event.detail ? event : null)
  }
  dragged = false
}

preview.onkeydown = event => {
  if (!hasImage() || event.ctrlKey || event.metaKey || event.altKey) return
  switch (event.key) {
    case '+': case '=': changeZoom(1); break
    case '-': changeZoom(-1); break
    case '0': resetView(); break
    case 'Enter': case ' ':
      if (event.target !== viewport) return
      viewport.click()
      break
    case 'ArrowLeft': position(offsetX + 36, offsetY); break
    case 'ArrowRight': position(offsetX - 36, offsetY); break
    case 'ArrowUp': position(offsetX, offsetY + 36); break
    case 'ArrowDown': position(offsetX, offsetY - 36); break
    default: return
  }
  event.preventDefault()
}

new ResizeObserver(() => {
  if (preview.open && hasImage()) position(offsetX, offsetY)
}).observe(viewport)

function openImage(kind, source) {
  const label = kind === 'avatar' ? '头像' : '立绘'
  activeImage = source ?? (root.dataset.view === 'filled' ? {
    kind, src:demoImages[kind], name:'沈听澜-' + label + '.png', title:label + ' · 沈听澜',
  } : null)
  preview.dataset.kind = kind
  preview.toggleAttribute('data-image',hasImage())
  get('title').textContent = activeImage?.title ?? (label + ' · 沈听澜')
  preview.querySelector('.hint').textContent = '暂无' + label
  get('generate').hidden = root.classList.contains('readonly') || kind === 'local'
  get('generate').querySelector('span').textContent = (hasImage() ? '编辑或生成' : '生成') + label
  if (hasImage()) {
    const image = new Image()
    image.src = activeImage.src
    image.alt = ''
    image.draggable = false
    layer.replaceChildren(image)
    if (kind === 'local') preview.style.setProperty('--source-ratio',activeImage.ratio)
  } else {
    layer.innerHTML = picture(kind, true)
    if (root.dataset.view === 'old') lucide.createIcons({attrs:{'aria-hidden':'true'}})
  }
  drag = null
  dragged = false
  viewport.removeAttribute('data-dragging')
  preview.querySelector('.tools').hidden = !hasImage()
  if (hasImage()) {
    viewport.setAttribute('role', 'button')
    viewport.tabIndex = 0
    viewport.setAttribute('aria-describedby', 'zoomTip')
    viewport.setAttribute('aria-keyshortcuts','Shift+F10')
  } else {
    for (const attr of ['role', 'tabindex', 'aria-label', 'aria-describedby','aria-keyshortcuts', 'data-zoomed']) {
      viewport.removeAttribute(attr)
    }
    layer.style.removeProperty('transform')
    delete preview.dataset.scale
  }
  preview.showModal()
  if (hasImage()) resetView()
}

get('portrait').onclick = () => openImage('portrait')
get('avatar').onclick = () => openImage('avatar')
get('close').onclick = get('cancel').onclick = () => preview.close()
get('generate').onclick = () => {
  preview.close()
  get('note').hidden = false
  get('note').textContent = '交互稿仅演示入口，未调用模型。'
  clearTimeout(noteTimer)
  noteTimer = setTimeout(() => { get('note').hidden = true }, 2800)
}
render()
