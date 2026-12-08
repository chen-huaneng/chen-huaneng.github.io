const hover = matchMedia('(hover: hover) and (pointer: fine)');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

export function connectLivePhoto({ frame, video, button, status, canPreview, onStart, onStop }) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let playback;
    let press;
    let suppressClick = false;

    function stop() {
        playback = undefined;
        video.pause();
        frame.classList.remove('is-playing');
        button.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-label', button.dataset.play);
        onStop?.();
    }

    function fail() {
        if (!playback) return;
        if (!playback.muted) status.textContent = status.dataset.error;
        stop();
    }

    async function play(muted, held = false) {
        onStart?.();
        const request = { muted, held };
        playback = request;
        status.textContent = '';
        video.muted = muted;
        if (!video.hasAttribute('src')) video.src = video.dataset.src;
        video.currentTime = 0;
        button.setAttribute('aria-pressed', 'true');
        button.setAttribute('aria-label', button.dataset.stop);
        try {
            await video.play();
            if (playback === request) frame.classList.add('is-playing');
        } catch {
            if (playback === request) fail();
        }
    }

    function release() {
        clearTimeout(press?.timer);
        press = undefined;
        if (playback?.held) stop();
    }

    frame.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'mouse' && hover.matches && !motion.matches && !playback && canPreview?.() !== false) {
            play(true);
        }
    }, options);
    frame.addEventListener('pointerleave', () => {
        if (playback?.muted && !press) stop();
    }, options);
    frame.addEventListener('pointerdown', (event) => {
        if (!event.isPrimary) return;
        suppressClick = false;
        if (event.pointerType === 'mouse' || button.contains(event.target)) return;
        release();
        if (playback) return;
        press = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            timer: setTimeout(() => {
                suppressClick = true;
                play(true, true);
            }, 320),
        };
    }, options);
    frame.addEventListener('pointermove', (event) => {
        if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) {
            release();
        }
    }, options);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        frame.addEventListener(name, (event) => {
            if (press?.id === event.pointerId) release();
        }, options);
    }
    frame.addEventListener('contextmenu', (event) => {
        if (press) event.preventDefault();
    }, options);
    frame.addEventListener('click', (event) => {
        if (suppressClick && event.detail > 0 && !button.contains(event.target)) {
            event.preventDefault();
            event.stopPropagation();
        }
    }, { ...options, capture: true });
    button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (playback && !playback.muted) stop();
        else play(false);
    }, options);
    video.addEventListener('ended', stop, options);
    video.addEventListener('error', fail, options);
    button.hidden = false;

    return {
        stop,
        disconnect() {
            release();
            stop();
            listeners.abort();
        },
    };
}
