// Announcements above Continue Watching: close buttons (remembered) and the Share button.
(() => {
  const KEY = "huganime-notices-closed-v1";
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } };
  const write = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* storage blocked: it just comes back next time */ } };

  const closed = read();
  document.querySelectorAll("[data-dismiss-key]").forEach((box) => {
    const key = box.dataset.dismissKey;
    if (closed.includes(key)) { box.hidden = true; return; }
    box.querySelector(".home-notice__close")?.addEventListener("click", () => {
      box.hidden = true;
      write([...new Set([...read(), key])]);
    });
  });

  // pinned items: on phones they show one at a time; the dots follow the swipe and it moves on by itself
  const track = document.getElementById("home-pinned-items");
  const dots = document.getElementById("home-pinned-dots");
  if (track && dots) {
    const chips = [...track.children];
    chips.forEach(() => dots.appendChild(document.createElement("i")));
    const mark = () => {
      const index = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      [...dots.children].forEach((d, i) => d.classList.toggle("is-on", i === Math.min(index, chips.length - 1)));
    };
    track.addEventListener("scroll", mark, { passive: true });
    mark();
    const phone = window.matchMedia("(max-width: 640px)");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let paused = false;
    track.addEventListener("touchstart", () => { paused = true; }, { passive: true });
    setInterval(() => {
      if (paused || !phone.matches || calm.matches || document.hidden || chips.length < 2) return;
      const index = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      track.scrollTo({ left: ((index + 1) % chips.length) * track.clientWidth, behavior: "smooth" });
    }, 5000);
  }

  const button = document.getElementById("home-share");
  const done = document.getElementById("home-share-done");
  button?.addEventListener("click", async () => {
    const data = { title: "HugAnime", text: "Watch anime free on HugAnime", url: location.origin + "/" };
    try {
      if (navigator.share) { await navigator.share(data); return; }
      await navigator.clipboard.writeText(data.url);
      done.textContent = "Link copied!";
    } catch (error) {
      if (error && error.name === "AbortError") return;     // the person closed the share sheet
      done.textContent = data.url;
    }
    setTimeout(() => { done.textContent = ""; }, 2500);
  });
})();
