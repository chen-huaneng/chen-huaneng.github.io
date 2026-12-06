function initBackToTop() {
    const link = document.getElementById('top-link');
    if (!link) return;

    const hasProgress = link.classList.contains('post-top-link');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let scrollLimit;

    function scheduleUpdate() {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            const viewport = document.documentElement.clientHeight;
            const threshold = hasProgress ? Math.min(viewport * 0.8, 480) : 800;
            link.classList.toggle('hidden', window.scrollY <= threshold);
            if (hasProgress) {
                scrollLimit ??= document.documentElement.scrollHeight - viewport;
                const progress = scrollLimit > 0 ? Math.max(0, Math.min(window.scrollY / scrollLimit, 1)) : 0;
                link.style.setProperty('--post-scroll-progress', progress.toFixed(4));
            }
        });
    }

    function measure() {
        scrollLimit = undefined;
        scheduleUpdate();
    }

    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('pageshow', measure);
    window.addEventListener('resize', measure);
    if (hasProgress && 'ResizeObserver' in window) {
        new ResizeObserver(measure).observe(document.body);
    }
    link.addEventListener('click', (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        document.body.focus({ preventScroll: true });
        window.scrollTo({ top: 0, behavior: motion.matches ? 'instant' : 'smooth' });
        if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    });
    scheduleUpdate();
}

async function copyCode(text, button) {
    try {
        if (navigator.clipboard) {
            await navigator.clipboard.writeText(text);
            return;
        }
    } catch {
        // The clipboard interface can be present but blocked.
    }

    const field = document.createElement('textarea');
    const active = document.activeElement;
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0';
    document.body.append(field);
    try {
        field.select();
        return document.execCommand('copy');
    } finally {
        field.remove();
        if (active === button) button.focus({ preventScroll: true });
    }
}

function initCodeToolbars() {
    const template = document.getElementById('code-toolbar-template');
    if (!template) return;

    const status = document.getElementById('code-copy-status');
    let statusTimer;
    const blocks = document.querySelectorAll('.post-content pre > code');
    const processed = new Set();

    for (const code of blocks) {
        const cell = code.closest('.lntd');
        if (cell?.nextElementSibling) continue;
        const pre = code.parentElement;
        let block = pre.closest('.highlight');
        if (processed.has(block)) continue;
        if (!block) {
            block = document.createElement('div');
            block.className = 'highlight code-block-plain';
            pre.before(block);
            block.append(pre);
        }
        processed.add(block);

        const toolbar = template.content.firstElementChild.cloneNode(true);
        if (template.dataset.showLanguage) {
            const languageClass = [...code.classList].find((name) => name.startsWith('language-'));
            toolbar.querySelector('.lang-label').textContent = code.dataset.lang || languageClass?.slice(9) || '';
        }
        block.prepend(toolbar);

        const button = toolbar.querySelector('.copy-code');
        if (!button) continue;
        let reset;
        let busy = false;

        button.addEventListener('click', async () => {
            if (busy) return;
            busy = true;
            clearTimeout(reset);
            delete button.dataset.state;
            const copy = code.cloneNode(true);
            copy.querySelectorAll('.ln, .lnt').forEach((number) => number.remove());

            let state = 'error';
            try {
                if (await copyCode(copy.textContent, button) !== false) state = 'check';
            } catch {
                // Keep the failure message when clipboard access is denied.
            } finally {
                busy = false;
            }
            button.dataset.state = state;
            const message = button.querySelector('.copy-code__labels .copy-code__' + state).textContent;
            clearTimeout(statusTimer);
            status.textContent = '';
            statusTimer = setTimeout(() => { status.textContent = message; }, 50);
            reset = setTimeout(() => { delete button.dataset.state; }, 2200);
        });
    }
}

function initLivePhotos() {
    const photos = document.querySelectorAll('[data-live-photo]');
    if (!photos.length) return;

    const hover = matchMedia('(hover: hover) and (pointer: fine)');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let stopActive;

    for (const photo of photos) {
        const frame = photo.querySelector('.live-photo__frame');
        const video = frame.querySelector('video');
        const button = frame.querySelector('button');
        const status = photo.querySelector('[role="status"]');
        let mode;
        let press;

        function release() {
            clearTimeout(press?.timer);
            press = undefined;
            if (mode?.held) stop();
        }

        function stop() {
            mode = undefined;
            video.pause();
            photo.classList.remove('is-playing');
            button.setAttribute('aria-pressed', 'false');
            button.setAttribute('aria-label', button.dataset.play);
            if (stopActive === stop) stopActive = undefined;
        }

        async function start(preview, held = false) {
            stopActive?.();
            stopActive = stop;
            const playback = { preview, held };
            mode = playback;
            status.textContent = '';
            if (!video.hasAttribute('src')) video.src = video.dataset.src;
            video.muted = preview || held;
            video.currentTime = 0;
            button.setAttribute('aria-pressed', 'true');
            button.setAttribute('aria-label', button.dataset.stop);
            try {
                await video.play();
                if (mode === playback) photo.classList.add('is-playing');
            } catch {
                if (mode !== playback) return;
                stop();
                if (!preview) status.textContent = status.dataset.error;
            }
        }

        frame.addEventListener('pointerenter', (event) => {
            if (event.pointerType === 'mouse' && hover.matches && !motion.matches && !stopActive) start(true);
        });
        frame.addEventListener('pointerleave', () => {
            if (mode?.preview) stop();
        });
        frame.addEventListener('pointerdown', (event) => {
            if (event.pointerType === 'mouse' || !event.isPrimary || button.contains(event.target)) return;
            release();
            if (mode) return;
            press = {
                id: event.pointerId,
                x: event.clientX,
                y: event.clientY,
                timer: setTimeout(() => start(false, true), 320),
            };
        });
        frame.addEventListener('pointermove', (event) => {
            if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) {
                release();
            }
        });
        for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            frame.addEventListener(name, (event) => {
                if (press?.id === event.pointerId) release();
            });
        }
        frame.addEventListener('contextmenu', (event) => {
            if (press) event.preventDefault();
        });
        button.addEventListener('click', () => {
            if (mode && !mode.preview) stop();
            else start(false);
        });
        video.addEventListener('ended', stop);
        video.addEventListener('error', () => {
            if (mode && !mode.preview) status.textContent = status.dataset.error;
            stop();
        });
        button.hidden = false;
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stopActive?.();
    });
}

initBackToTop();
initCodeToolbars();
initLivePhotos();
