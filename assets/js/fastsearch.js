import * as params from '@params';

const searchBox = document.getElementById('searchbox');
const input = document.getElementById('searchInput');
const results = document.getElementById('searchResults');
const status = document.getElementById('searchStatus');
const options = params.fuseOpts ?? {};

let fuse;
let indexFailed = false;
let searchTimer;
let composing = false;

function keywordPattern(query) {
    const keywords = query.split(/\s+/).sort((a, b) => b.length - a.length);
    return new RegExp(keywords.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu');
}

function appendHighlightedText(element, text, pattern) {
    let end = 0;
    for (const match of text.matchAll(pattern)) {
        const mark = document.createElement('mark');
        mark.textContent = match[0];
        element.append(text.slice(end, match.index), mark);
        end = match.index + match[0].length;
    }
    element.append(text.slice(end));
}

function buildSnippet(content, pattern) {
    const text = content.replace(/\s+/g, ' ').trim();
    const matchIndex = text.search(pattern);
    const length = 170;
    const start = Math.min(Math.max(0, matchIndex - 45), Math.max(0, text.length - length));
    const end = start + length;
    return `${start ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

function createResult(item, pattern) {
    const result = document.createElement('li');
    result.className = 'search-result';

    const title = document.createElement('h2');
    title.className = 'search-result-title';
    const link = document.createElement('a');
    link.href = item.permalink;
    appendHighlightedText(link, item.title, pattern);
    title.append(link);
    result.append(title);

    const meta = document.createElement('p');
    meta.className = 'search-result-meta';
    if (item.date) {
        const date = document.createElement('time');
        date.dateTime = item.date;
        date.textContent = item.date;
        meta.append(date);
    }
    for (const tag of item.tags ?? []) {
        const label = document.createElement('span');
        label.textContent = `#${tag}`;
        meta.append(label);
    }
    if (meta.childElementCount) {
        result.append(meta);
    }

    const excerpt = buildSnippet(item.content ?? '', pattern);
    if (excerpt) {
        const snippet = document.createElement('p');
        snippet.className = 'search-result-snippet';
        appendHighlightedText(snippet, excerpt, pattern);
        result.append(snippet);
    }
    return result;
}

function performSearch() {
    if (composing) {
        return;
    }
    const query = input.value.trim();
    results.replaceChildren();
    if (!query) {
        status.textContent = '';
        return;
    }
    if (!fuse) {
        status.textContent = indexFailed ? '搜索索引加载失败，请刷新页面重试。' : '正在加载搜索索引…';
        return;
    }

    const matches = fuse.search(query);
    if (!matches.length) {
        status.textContent = `没有找到与「${query}」相关的文章。`;
        return;
    }
    const pattern = keywordPattern(query);
    const visible = options.limit > 0 ? matches.slice(0, options.limit) : matches;
    results.append(...visible.map(({ item }) => createResult(item, pattern)));
    status.textContent = matches.length > visible.length
        ? `找到 ${matches.length} 篇文章，显示前 ${visible.length} 篇。`
        : `找到 ${matches.length} 篇文章。`;
}

function readQuery() {
    const query = new URL(location.href).searchParams.get('q') ?? '';
    input.value = query.slice(0, input.maxLength);
    clearTimeout(searchTimer);
    performSearch();
}

function updateQuery() {
    clearTimeout(searchTimer);
    if (composing) {
        return;
    }
    const url = new URL(location.href);
    const query = input.value.trim();
    if (query) {
        url.searchParams.set('q', query);
    } else {
        url.searchParams.delete('q');
    }
    if (url.href !== location.href) {
        history.replaceState(history.state, '', url);
    }
    performSearch();
}

function scheduleSearch() {
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(updateQuery, 150);
}

async function loadSearchIndex() {
    try {
        const response = await fetch('../index.json');
        if (!response.ok) {
            throw new Error(`Search index load failed: ${response.status}`);
        }
        fuse = new Fuse(await response.json(), {
            isCaseSensitive: options.iscasesensitive ?? false,
            includeScore: options.includescore ?? false,
            includeMatches: options.includematches ?? false,
            minMatchCharLength: options.minmatchcharlength ?? 1,
            shouldSort: options.shouldsort ?? true,
            findAllMatches: options.findallmatches ?? false,
            keys: options.keys ?? ['title', 'permalink', 'summary', 'content'],
            location: options.location ?? 0,
            threshold: options.threshold ?? 0.4,
            distance: options.distance ?? 100,
            ignoreLocation: options.ignorelocation ?? true
        });
    } catch (error) {
        indexFailed = true;
        console.error(error);
    }
    performSearch();
}

if (input && results && status) {
    readQuery();
    loadSearchIndex();
    window.addEventListener('popstate', readQuery);

    input.addEventListener('compositionstart', () => {
        composing = true;
        clearTimeout(searchTimer);
    });
    input.addEventListener('compositionend', () => {
        composing = false;
        scheduleSearch();
    });
    input.addEventListener('input', (event) => {
        if (!composing && !event.isComposing) {
            scheduleSearch();
        }
    });
    input.addEventListener('search', updateQuery);

    searchBox.addEventListener('keydown', (event) => {
        if (composing || event.isComposing) {
            return;
        }

        const active = document.activeElement;
        const links = [...results.querySelectorAll('.search-result-title a')];
        const index = links.indexOf(active);

        if (event.key === 'Escape') {
            event.preventDefault();
            input.value = '';
            updateQuery();
            input.focus();
        } else if (event.key === 'ArrowDown' && links.length) {
            event.preventDefault();
            links[index + 1]?.focus();
        } else if (event.key === 'ArrowUp' && index >= 0) {
            event.preventDefault();
            (links[index - 1] ?? input).focus();
        } else if (event.key === 'ArrowRight' && index >= 0) {
            active.click();
        } else if (event.key === 'Enter' && active === input) {
            updateQuery();
        }
    });
}
