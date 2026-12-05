// "Our Story" pop-up, opened by the devs banner in the footer (the "Devs" link in the footer, marked with data-story-open).
// The big picture comes from the button's data-story-image; the text is below.
(() => {
  const opener = document.querySelector("[data-story-open]");
  if (!opener) return;

  const TITLE = "Our Story";
  const TEXT = "This is your devs of Tsukuyomi-Anime! We're sorry for not being in touch and for being inactive. We made this new website to give users the newest, best experience and features that we, as anime fans ourselves, would have wanted. Now we're back giving you our best work—and of course, the world of Tsukuyomi Anime is back!";

  let overlay = null;

  function build() {
    overlay = document.createElement("div");
    overlay.className = "story-overlay";
    overlay.innerHTML =
      '<div class="story-card" role="dialog" aria-modal="true" aria-labelledby="story-title" tabindex="-1">' +
        '<span class="story-handle" aria-hidden="true"></span>' +
        '<button class="story-close" type="button" aria-label="Close">\u00d7</button>' +
        '<div class="story-banner"></div>' +
        '<div class="story-body">' +
          '<h2 class="story-title" id="story-title"></h2>' +
          '<p class="story-text"></p>' +
        '</div>' +
      '</div>';
    overlay.querySelector(".story-banner").style.backgroundImage = "url(" + JSON.stringify(opener.dataset.storyImage || "") + ")";
    overlay.querySelector(".story-title").textContent = TITLE;
    overlay.querySelector(".story-text").textContent = TEXT;
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });   // click outside the card
    enableSwipe(overlay.querySelector(".story-card"));
    overlay.querySelector(".story-close").addEventListener("click", close);
    document.body.appendChild(overlay);
  }

  // phones: pull the sheet down to close it (works from anywhere on the sheet while it is scrolled to the top)
  function enableSwipe(card) {
    let start = null;
    card.addEventListener("touchstart", (e) => {
      start = e.touches.length === 1 && card.scrollTop <= 0 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, dy: 0 } : null;
    }, { passive: true });
    card.addEventListener("touchmove", (e) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (dy <= 0 || Math.abs(dx) > dy || card.scrollTop > 0) return;
      if (e.cancelable) e.preventDefault();
      start.dy = dy;
      card.style.transition = "none";
      card.style.transform = "translateY(" + dy + "px)";
    }, { passive: false });
    const end = () => {
      if (!start) return;
      const far = start.dy >= 90;
      start = null;
      card.style.transition = "";
      card.style.transform = "";
      if (far) close();
    };
    card.addEventListener("touchend", end);
    card.addEventListener("touchcancel", end);
  }

  function open() {
    if (!overlay) build();
    void overlay.offsetWidth;                       // lets the slide-up run
    overlay.classList.add("is-open");
    document.body.style.overflow = "hidden";
    overlay.querySelector(".story-card").focus({ preventScroll: true });
  }

  function close() {
    if (!overlay) return;
    overlay.classList.remove("is-open");
    document.body.style.overflow = "";
    opener.focus({ preventScroll: true });
  }

  opener.addEventListener("click", (e) => { e.preventDefault(); open(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay?.classList.contains("is-open")) close(); });
})();
