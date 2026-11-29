const controls = document.querySelector(".game-log-controls");
const games = document.getElementById("game-log-list");

if (controls && games) {
    const viewButtons = controls.querySelectorAll("[data-game-view]");

    for (const button of viewButtons) {
        button.addEventListener("click", () => {
            games.classList.toggle("game-log-grid", button.dataset.gameView === "grid");
            for (const item of viewButtons) {
                item.setAttribute("aria-pressed", String(item === button));
            }
        });
    }

    for (const image of games.querySelectorAll(".game-log-poster, .game-log-cover")) {
        const showFallback = () => {
            const fallback = image.dataset.imageFallback;
            if (fallback) {
                delete image.dataset.imageFallback;
                image.src = fallback;
            } else {
                image.hidden = true;
            }
        };
        image.addEventListener("error", showFallback);
        if (image.complete && !image.naturalWidth) showFallback();
    }

    controls.hidden = false;
}
