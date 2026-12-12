const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let last = -100
function frame(ms) {
  if (!reduced.matches) requestAnimationFrame(frame)
  if (ms - last < 72 || canvas.getBoundingClientRect().bottom < 0) return
  last = ms
  const w = (canvas.width = Math.min(1920, canvas.clientWidth * 1.3))
  const h = (canvas.height = canvas.clientHeight * 1.3)
  const t = ms * 0.00048
  const { sin, cos } = Math
  for (let j = 0; j < 4; j++) {
    const gradient = ctx.createLinearGradient(0, 0, w, 0)
    gradient.addColorStop(0, '#a48dff')
    gradient.addColorStop(0.49, '#ffdecd')
    gradient.addColorStop(1, '#ff9660')
    const y = (x, d) =>
      h *
      (0.65 +
        j * 0.092 +
        0.105 * sin(x * 5 + j * 2 + t) -
        0.04 * cos(12 * x + t * 2 + j + d * 3) +
        0.018 * sin(x * 21 + d * 4 - t) +
        d * 0.21)
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let i = 0; i <= w; i += 2) ctx.lineTo(i, y(i / w, 0))
    ctx.lineTo(w, h)
    ctx.fillStyle = '#110f22e0'
    ctx.fill()
    ctx.strokeStyle = gradient
    ctx.shadowColor = j % 2 ? '#dfafff' : '#ffac76'
    for (let k = 0; k < 36; k++) {
      ctx.beginPath()
      for (let i = 0; i <= w; i += 8) ctx.lineTo(i, y(i / w, k / 36))
      ctx.shadowBlur = k < 2 ? 16 : 0
      ctx.lineWidth = k === 0 ? 2 : 0.7
      ctx.globalAlpha = k === 0 ? 0.96 : 0.42 * Math.exp(-k / 20)
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = gradient
    for (let i = 0; i < 1200; i++) {
      const x = (i * 0.618034) % 1,
        d = ((i * 0.754877) % 1) ** 3
      const s = 0.3 + 1.5 * (0.5 + 0.5 * sin(i * 34 + t * 5)) ** 5
      ctx.fillRect(x * w, y(x, d) + sin(i) * 6, s, s)
    }
  }
}
frame(0)
window.addEventListener('resize', () => {
  if (reduced.matches) {
    last = -100
    frame(0)
  }
})
fetch('http://127.0.0.1:8010/summary')
  .then((r) => r.json())
  .then(({ totals: t }) => {
    document.querySelector('.readings').textContent =
      'Synthetic 2026   /   ' +
      (t.total_kg / 1000).toFixed(2) +
      ' tCO₂e   /   ' +
      t.guest_nights.toLocaleString('en-US') +
      ' guest nights'
  })
  .catch(() => {})
