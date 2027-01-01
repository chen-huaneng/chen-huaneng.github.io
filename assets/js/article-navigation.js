(() => {
    const postsPath = document.documentElement.dataset.postsPath;
    if (!postsPath || !('onpageswap' in window) || !('onpagereveal' in window)) return;

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const titleAttribute = 'data-article-transition-title';
    const listingLinks = [
        '.recent-posts-title a',
        '.archive-post-title a',
        '.search-result-title a',
        '.post-entry .entry-link',
    ].join(', ');

    function pathOf(url) {
        return url.pathname.replace(/\/index\.html$/, '/').replace(/\/$/, '');
    }

    const postsRoot = pathOf(new URL(postsPath, location.href));

    function isArticle(path) {
        return path.startsWith(postsRoot + '/') &&
            !/^\/page\/\d+$/.test(path.slice(postsRoot.length));
    }

    function isVisible(element) {
        const bounds = element?.getBoundingClientRect();
        return bounds && bounds.width > 0 && bounds.height > 0 &&
            bounds.bottom > 0 && bounds.top < innerHeight &&
            bounds.right > 0 && bounds.left < innerWidth;
    }

    function findListingTitle(articlePath) {
        for (const link of document.querySelectorAll(listingLinks)) {
            const url = new URL(link.href);
            if (url.origin !== location.origin || pathOf(url) !== articlePath) continue;

            const title = link.matches('.entry-link')
                ? link.closest('.post-entry')?.querySelector('.entry-header h2')
                : link;
            if (isVisible(title)) return title;
        }
    }

    function prepare(transition, activation, incoming) {
        if (!transition) return;
        const current = incoming ? activation?.entry : activation?.from;
        const other = incoming ? activation?.from : activation?.entry;
        if (!transition.types || reducedMotion.matches || !current?.url || !other?.url) {
            transition.skipTransition();
            return;
        }

        const currentPath = pathOf(new URL(current.url));
        const otherPath = pathOf(new URL(other.url));
        const currentIsArticle = isArticle(currentPath);
        const otherIsArticle = isArticle(otherPath);
        if (currentPath === otherPath || (!currentIsArticle && !otherIsArticle)) {
            transition.skipTransition();
            return;
        }

        const opening = incoming ? currentIsArticle : otherIsArticle;
        transition.types.add(opening ? 'article-open' : 'article-close');
        // Different articles keep the page fade without sharing a title.
        if (currentIsArticle && otherIsArticle) return;

        const title = currentIsArticle
            ? document.querySelector('.post-article .post-title')
            : findListingTitle(otherPath);
        if (!isVisible(title)) return;

        title.setAttribute(titleAttribute, '');
        const clearTitle = () => title.removeAttribute(titleAttribute);
        if (incoming) {
            transition.finished.then(clearTitle, clearTitle);
        } else {
            window.addEventListener('pagehide', clearTitle, { once: true });
        }
    }

    window.addEventListener('pageswap', (event) => {
        prepare(event.viewTransition, event.activation, false);
    });

    window.addEventListener('pagereveal', (event) => {
        prepare(event.viewTransition, window.navigation?.activation, true);
    });
})();
