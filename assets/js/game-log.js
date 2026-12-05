const gameLog = document.querySelector(".game-log");
const filters = gameLog.querySelector(".game-log-filters");
const buttons = filters.querySelectorAll("[data-game-filter]");
const cards = gameLog.querySelectorAll("[data-game-status]");
const results = gameLog.querySelector(".game-log-results");

for (const button of buttons) {
    button.addEventListener("click", () => {
        const status = button.dataset.gameFilter;
        let count = 0;

        for (const option of buttons) {
            option.setAttribute("aria-pressed", String(option === button));
        }

        for (const card of cards) {
            card.hidden = status !== "all" && card.dataset.gameStatus !== status;
            count += Number(!card.hidden);
        }

        results.textContent = count ? `共 ${count} 条游戏记录。` : `暂无「${button.textContent}」记录。`;
        results.classList.toggle("game-log-results-empty", count === 0);
    });
}

filters.hidden = false;
