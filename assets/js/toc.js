(function () {
  'use strict'

  var panel = document.getElementById('toc-panel')
  var fab = document.getElementById('toc-fab')
  if (!panel || !fab) {
    return
  }

  // 把目录里的每个链接与正文中的标题对应起来
  var links = Array.prototype.slice.call(panel.querySelectorAll('a[href^="#"]'))
  var entries = []

  for (var i = 0; i < links.length; i++) {
    var link = links[i]
    var href = link.getAttribute('href') || ''
    if (href.length < 2) {
      continue
    }

    var id = href.slice(1)
    var target = document.getElementById(id)

    if (!target) {
      try {
        target = document.getElementById(decodeURIComponent(id))
      } catch (error) {
        target = null
      }
    }

    if (target) {
      entries.push({ link: link, target: target })
    }
  }

  if (!entries.length) {
    return
  }

  var OFFSET = 20 // 视口顶部保留的空白，与 CSS 的 scroll-margin-top 保持一致
  var TRIGGER = 150 // 章节进入「激活区」的距离，越大高亮切换越早
  var list = panel.querySelector('.toc-body')
  var progress = panel.querySelector('.toc-progress')
  var star = document.createElement('span')
  star.className = 'toc-star'
  star.setAttribute('aria-hidden', 'true')
  list.appendChild(star)
  var desktopQuery = window.matchMedia('(min-width: 1320px)')
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  var activeLink = null
  var ticking = false
  var destination = null
  var settleTimer

  // 长距离跳转期间只高亮目的章节，滚动结束或被用户打断后恢复实际位置。
  function settle() {
    clearTimeout(settleTimer)
    destination = null
    onScroll()
  }

  function scrollBehavior() {
    return reducedMotion.matches ? 'auto' : 'smooth'
  }

  // 只有进入上下边缘区域才移动列表，读者在目录中使用键盘时保留焦点位置。
  function trackLink(link) {
    var y = link.offsetTop + link.offsetHeight / 2
    var initial = !list.style.getPropertyValue('--star-y')
    list.style.setProperty('--star-y', y + 'px')
    var margin = Math.min(84, list.clientHeight * .22)
    var relative = y - list.scrollTop
    if ((relative < margin || relative > list.clientHeight - margin) && !list.querySelector(':focus-visible')) {
      list.scrollTo({ top: y - list.clientHeight / 2, behavior: initial ? 'instant' : scrollBehavior() })
    }
    if (initial) requestAnimationFrame(function () { list.classList.add('tracking') })
  }

  function setActive(link) {
    if (link === activeLink) {
      return
    }

    if (activeLink) {
      activeLink.classList.remove('is-active')
      activeLink.removeAttribute('aria-current')
    }

    activeLink = link
    if (!activeLink) {
      return
    }

    activeLink.classList.add('is-active')
    activeLink.setAttribute('aria-current', 'location')
    trackLink(activeLink)
  }

  /** 找出最后一个已滚过激活线的标题（对应 SuzuBlog 的 findClosestSlug） */
  function updateActive() {
    var threshold = OFFSET + TRIGGER
    var current = entries[0].link

    for (var i = 0; i < entries.length; i++) {
      if (entries[i].target.getBoundingClientRect().top <= threshold) {
        current = entries[i].link
      } else {
        break
      }
    }

    var limit = document.documentElement.scrollHeight - window.innerHeight
    var percent = limit > 0 ? Math.min(100, Math.max(0, Math.round(window.scrollY / limit * 100))) : 100
    if (limit > 0 && window.scrollY >= limit - 1) current = entries[entries.length - 1].link
    if (destination) {
      clearTimeout(settleTimer)
      settleTimer = setTimeout(settle, 160)
    }
    setActive(destination || current)
    if (progress.textContent !== percent + '%') progress.textContent = percent + '%'
  }

  function isDrawerOpen() {
    return panel.classList.contains('is-open')
  }

  function openDrawer() {
    panel.classList.add('is-open')
    fab.classList.add('is-open')
    fab.setAttribute('aria-expanded', 'true')
    if (activeLink) {
      trackLink(activeLink)
      if (fab.matches(':focus-visible')) activeLink.focus({ preventScroll: true })
    }
  }

  function closeDrawer() {
    if (!isDrawerOpen()) {
      return
    }

    panel.classList.remove('is-open')
    fab.classList.remove('is-open')
    fab.setAttribute('aria-expanded', 'false')
  }

  function onScroll() {
    if (ticking) {
      return
    }

    ticking = true
    window.requestAnimationFrame(function () {
      ticking = false
      updateActive()
    })
  }

  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('load', onScroll)
  window.addEventListener('hashchange', onScroll)
  window.addEventListener('resize', function () {
    onScroll()
    if (desktopQuery.matches) {
      closeDrawer()
    }
  })

  // 悬浮按钮开合抽屉
  fab.addEventListener('click', function () {
    if (isDrawerOpen()) {
      closeDrawer()
    } else {
      openDrawer()
    }
  })

  // 点击面板外部收起抽屉
  document.addEventListener('click', function (event) {
    if (!isDrawerOpen()) {
      return
    }

    if (panel.contains(event.target) || fab.contains(event.target)) {
      return
    }

    closeDrawer()
  })

  // Esc 收起抽屉
  document.addEventListener('keydown', function (event) {
    if (isDrawerOpen() && event.key === 'Escape') {
      fab.focus({ preventScroll: true })
      closeDrawer()
    }
  })

  // 点击目录条目后收起抽屉（滚动本身由 PaperMod 的锚点脚本处理）
  panel.addEventListener('click', function (event) {
    var anchor = event.target.closest ? event.target.closest('a[href^="#"]') : null
    if (anchor) {
      var entry = entries.find(function (item) { return item.link === anchor })
      if (entry) {
        destination = anchor
        setActive(anchor)
        onScroll()
        entry.target.setAttribute('tabindex', '-1')
        entry.target.focus({ preventScroll: true })
      }
    }
    if (anchor && !desktopQuery.matches) {
      closeDrawer()
    }
  })

  panel.classList.add('is-visible')
  fab.classList.add('is-visible')
  updateActive()
  var observer = new ResizeObserver(function () {
    if (activeLink) trackLink(activeLink)
  })
  observer.observe(list)
  observer.observe(list.querySelector('ul'))
})()
