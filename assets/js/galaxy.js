// 固定随机种子，无逐帧重绘。只在窗口尺寸或主题改变后重画星尘。
export function initGalaxy(canvas) {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    function draw() {
        const w = innerWidth, h = innerHeight
        const ratio = Math.min(devicePixelRatio, 1.5, 2400 / Math.max(w, h))
        canvas.width = w * ratio
        canvas.height = h * ratio
        ctx.scale(ratio, ratio)
        const dark = document.documentElement.dataset.theme === 'dark'
        const palette = dark ? ['#bdd1ff','#98aeff','#f6e7ff','#a692ef'] : ['#647fb7','#879ae2','#9e8fd6','#705fae']
        let seed = 1977
        const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
        const noise = () => random() + random() + random() - 1.5
        const count = Math.min(26000, w * 16)
        for (let i = 0; i < count; i++) {
            const x = random() * w
            const u = x / w
            const lane = .8 - .59 * u + .053 * Math.sin(9*u)
            const offset = noise() * (.09 + random() * .26)
            const y = h * (lane + offset + (offset > 0 ? .018 : -.012) * Math.cos(12*u))
            const size = random() ** 5 * 1.1 + .32
            ctx.fillStyle = palette[i%4]
            ctx.globalAlpha = (.08 + random() * .48) * (dark ? .9 : .5)
            ctx.fillRect(x,y,size,size)
        }
    }
    draw()
    let pending
    function refresh() {
        clearTimeout(pending)
        pending = setTimeout(draw, 140)
    }
    window.addEventListener('resize', refresh)
    new MutationObserver(refresh).observe(document.documentElement, {attributes:true,attributeFilter:['data-theme']})
}
