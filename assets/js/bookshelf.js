const bookshelf = document.querySelector("[data-bookshelf]");
const controls = bookshelf.querySelector(".bookshelf-controls");
const search = controls.querySelector("input");
const buttons = [...controls.querySelectorAll("[data-book-filter]")];
const results = controls.querySelector('[role="status"]');
const empty = bookshelf.querySelector(".bookshelf-empty");
const { unit, kind } = bookshelf.dataset;
const normalize = (text) => text.normalize("NFKC").toLowerCase().replace(/[-‐‑–—]/g, "");
const years = [...bookshelf.querySelectorAll("[data-book-year]")].map((section) => ({
    section,
    count: section.querySelector("[data-book-year-count]"),
    link: bookshelf.querySelector(`[data-book-year-link="${section.dataset.bookYear}"]`),
    books: [...section.querySelectorAll("[data-book-status]")].map((card) => ({
        card,
        text: normalize(card.querySelector(".bookshelf-card-body").textContent),
    })),
}));

let status = "all";
const emptyMessages = new Map(buttons.map((button) => [button.dataset.bookFilter, button.dataset.empty]));

function filterBooks() {
    const terms = normalize(search.value).trim().split(/\s+/);
    let total = 0;

    for (const { section, count, link, books } of years) {
        let matches = 0;
        for (const { card, text } of books) {
            const visible = (status === "all" || card.dataset.bookStatus === status)
                && terms.every((term) => text.includes(term));
            card.hidden = !visible;
            matches += Number(visible);
        }
        section.hidden = link.hidden = matches === 0;
        count.textContent = `${matches} ${unit}`;
        total += matches;
    }

    empty.hidden = total > 0;
    empty.textContent = search.value.trim()
        ? `没有找到匹配的${kind}。`
        : emptyMessages.get(status) ?? bookshelf.dataset.empty;
    results.textContent = total ? `找到 ${total} ${unit}${kind}。` : empty.textContent;
}

controls.querySelector("form").addEventListener("submit", (event) => event.preventDefault());
search.addEventListener("input", filterBooks);
for (const button of buttons) {
    button.addEventListener("click", () => {
        status = button.dataset.bookFilter;
        for (const option of buttons) {
            option.setAttribute("aria-pressed", String(option === button));
        }
        filterBooks();
    });
}

for (const image of bookshelf.querySelectorAll(".bookshelf-cover img")) {
    const showPlaceholder = () => { image.hidden = true; };
    image.addEventListener("error", showPlaceholder, { once: true });
    if (image.complete && !image.naturalWidth) {
        showPlaceholder();
    }
}

controls.hidden = false;
