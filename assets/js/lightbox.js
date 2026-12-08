import { connectLivePhoto } from './live-photo.js';

const { Fancybox } = window;

if (Fancybox) {
    const sessions = new WeakMap();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    function detachLive(instance) {
        const session = sessions.get(instance);
        session?.live?.disconnect();
        if (session) session.live = undefined;
    }

    function attachLive(instance) {
        const session = sessions.get(instance);
        const slide = instance.getSlide();
        const trigger = slide?.triggerEl;
        const source = trigger?.dataset.lightboxLive;
        const frame = slide?.panzoomRef?.getWrapper();
        const viewport = frame?.querySelector('.f-panzoom__viewport');
        if (!session || session.live || !source || !viewport) return;

        const inline = trigger.closest('[data-live-photo]');
        const button = inline.querySelector('.live-photo__badge').cloneNode(true);
        const status = inline.querySelector('[role="status"]').cloneNode();
        const video = document.createElement('video');
        video.className = 'live-photo__video';
        video.dataset.src = source;
        video.playsInline = true;
        video.preload = 'none';
        video.setAttribute('aria-hidden', 'true');
        frame.classList.add('blog-lightbox__live');
        viewport.append(video);
        frame.append(button, status);

        const player = connectLivePhoto({ frame, video, button, status });
        session.live = {
            disconnect() {
                player.disconnect();
                frame.classList.remove('blog-lightbox__live');
                video.remove();
                button.remove();
                status.remove();
            },
        };
    }

    Fancybox.bind('[data-fancybox]', {
        mainClass: 'blog-lightbox',
        wheel: 'slide',
        placeFocusBack: false,
        closeButton: false,
        zoomEffect: false,
        fadeEffect: !reducedMotion,
        showClass: reducedMotion ? false : 'f-fadeIn',
        hideClass: reducedMotion ? false : 'f-fadeOut',
        l10n: {
            MODAL: '图片灯箱，按 Esc 关闭',
            CLOSE: '关闭灯箱',
            NEXT: '下一张',
            PREV: '上一张',
            ZOOM_IN: '放大',
            ZOOM_OUT: '缩小',
            RESET: '复位缩放',
            TOGGLE_THUMBS: '显示或隐藏缩略图',
        },
        Carousel: {
            Toolbar: {
                absolute: false,
                display: {
                    left: ['counter'],
                    middle: ['zoomOut', 'zoomIn', 'reset'],
                    right: ['thumbs', 'close'],
                },
            },
        },
        on: {
            initSlides(instance, slides) {
                const slide = slides[instance.getOptions().startIndex ?? 0];
                sessions.set(instance, {
                    trigger: slide?.delegateEl || slide?.triggerEl,
                    x: window.scrollX,
                    y: window.scrollY,
                });
                document.dispatchEvent(new Event('blog-lightbox:open'));
            },
            ready: attachLive,
            'Carousel.contentReady'(instance, carousel, slide) {
                if (slide === instance.getSlide()) attachLive(instance);
            },
            'Carousel.change'(instance) {
                detachLive(instance);
                attachLive(instance);
            },
            close: detachLive,
            destroy(instance) {
                detachLive(instance);
                const session = sessions.get(instance);
                sessions.delete(instance);
                if (!session) return;

                requestAnimationFrame(() => {
                    if (Fancybox.getInstance()) return;
                    session.trigger?.focus({ preventScroll: true });
                    window.scrollTo({ left: session.x, top: session.y, behavior: 'instant' });
                });
            },
        },
    });
}
