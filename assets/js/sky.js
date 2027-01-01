import { initGalaxy } from './galaxy.js'

const sky = document.querySelector('.sky-effects')
const greeting = document.querySelector('.nav-decoration-greeting')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const colors = ['var(--gold)', 'var(--sky)', 'var(--violet)', 'var(--aurora)']
const canAnimate = () => !reduced.matches && !document.hidden && !!sky.animate

function particle(kind, x, y, color, frames, duration, delay) {
    const node = document.createElement('i')
    node.className = kind
    Object.assign(node.style, { left: x + 'px', top: y + 'px', color })
    sky.append(node)
    const animation = node.animate(frames, { duration, delay, fill: 'both' })
    animation.onfinish = animation.oncancel = () => node.remove()
    return node
}

function meteor(x, y, delay = 0) {
    const distance = Math.min(innerWidth * .36, 390)
    particle('sky-meteor', x, y, 'var(--sky)', [
        { translate: '0 0', opacity: 0, scale: '.35 1' },
        { opacity: .83, scale: '1 1', offset: .25 },
        { translate: -distance + 'px ' + distance * .625 + 'px', opacity: 0, scale: '.45 1' }
    ], 1150, delay)
}

initGalaxy(sky.querySelector('.milky-way'))
// 让流星偶尔划过页边，阅读区不持续播放动画。
function scheduleMeteor() {
    setTimeout(() => {
        if (canAnimate() && innerWidth > 1000) {
            meteor(innerWidth * (Math.random() < .5 ? .18 : 1.05), innerHeight * Math.random() * .62)
        }
        scheduleMeteor()
    }, 16000 + Math.random() * 22000)
}
scheduleMeteor()

function burst(x, y, radius, color, delay) {
    for (let i = 0; i < 24; i++) {
        const angle = i * Math.PI / 12
        const length = radius * (i % 2 ? .58 : 1)
        const dx = Math.cos(angle) * length
        const dy = Math.sin(angle) * length
        const spark = particle('sky-spark', x, y, i % 3 ? color : colors[0], [
            { transform: 'translate(0,0) scale(.2)', opacity: 0 },
            { opacity: .95, offset: .12 },
            { transform: 'translate(' + dx * .9 + 'px,' + dy * .9 + 'px)', opacity: .8, offset: .56 },
            { transform: 'translate(' + dx + 'px,' + (dy + 15) + 'px) scale(.25)', opacity: 0 }
        ], 1150 + Math.random() * 310, delay)
        spark.style.setProperty("--angle", angle + "rad")
    }
}

function celebrate() {
    if (!canAnimate()) return
    sky.querySelectorAll('.sky-spark').forEach(node => node.remove())
    const box = greeting.getBoundingClientRect()
    burst(box.left + box.width / 2, box.bottom, 43, colors[2], 0)
    burst(innerWidth * .085, 54, 55, colors[1], 230)
    burst(innerWidth * .92, 63, 62, colors[0], 470)
}

if (greeting) {
    greeting.addEventListener('click', celebrate)
    // 进入页面后自动绽放，停留在页首时偶尔重放。滚动阅读时暂停。
    function welcome() {
        if (scrollY < 40 && !sky.querySelector('.sky-spark')) celebrate()
    }
    welcome()
    window.addEventListener('pageshow', event => { if (event.persisted) welcome() })
    setInterval(welcome, 18000)
}
reduced.addEventListener('change', () => {
    if (reduced.matches) sky.getAnimations({ subtree: true }).forEach(animation => animation.cancel())
})
