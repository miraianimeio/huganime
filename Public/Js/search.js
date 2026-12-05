(() => {
  "use strict";

  const API = "https://graphql.anilist.co";
  const MAX_RESULTS = 8;
  const DEBOUNCE_MS = 350;
  const HISTORY_KEY = "huganime-history";
  const HISTORY_MAX = 20;
  const ADULT_KEY = "huganime-adult";

  const QUERY = `
    query ($q: String, $perPage: Int, $adult: Boolean) {
      Page(page: 1, perPage: $perPage) {
        media(search: $q, type: ANIME, isAdult: $adult, sort: SEARCH_MATCH) {
          id
          isAdult
          siteUrl
          title { romaji english }
          coverImage { large medium }
          averageScore
          format
          seasonYear
          duration
          episodes
          status
          nextAiringEpisode { episode }
        }
      }
    }`;

  const CHARACTER_SEARCH_QUERY = `
    query ($q: String, $perPage: Int) {
      Page(page: 1, perPage: $perPage) {
        characters(search: $q, sort: SEARCH_MATCH) {
          id
          name { full native }
          image { large }
          gender
          age
        }
      }
    }`;

  const CHARACTER_DETAIL_QUERY = `
    query ($id: Int) {
      Character(id: $id) {
        id
        siteUrl
        name { full native alternative }
        image { large }
        description(asHtml: false)
        gender
        age
        dateOfBirth { year month day }
        bloodType
        media(type: ANIME, perPage: 8, sort: POPULARITY_DESC) {
          nodes {
            id
            siteUrl
            title { romaji english }
            format
            seasonYear
            coverImage { medium }
          }
        }
      }
    }`;

  const FORMATS = { TV: "TV", TV_SHORT: "TV Short", MOVIE: "Movie", SPECIAL: "Special", OVA: "OVA", ONA: "ONA", MUSIC: "Music" };

  const box = document.querySelector(".nav-search");
  const input = document.getElementById("manga-search");
  const results = document.getElementById("search-results");
  if (!box || !input || !results) return;

  const clearBtn = box.querySelector(".search-clear");
  const tabs = Array.from(box.querySelectorAll(".search-tab"));
  const adultBtn = document.getElementById("search-adult");

  // adult toggle: off = hide 18+ (isAdult:false); on = no filter, so AniList returns adult and non-adult titles
  let showAdult = false;
  try { showAdult = store()?.getItem(ADULT_KEY) === "1"; } catch { /* storage blocked */ }

  let activeType = "anime";
  let timer = 0;
  let controller = null;
  let detailController = null;
  let requestId = 0;
  const cache = new Map();
  const characterDetails = new Map();
  const characterDialog = document.createElement("dialog");
  characterDialog.className = "character-search-dialog";
  characterDialog.setAttribute("aria-labelledby", "character-search-title");
  document.body.appendChild(characterDialog);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function store() {
    try { return window.localStorage; } catch { return null; }
  }

  async function postQuery(query, variables, signal) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query, variables }),
        signal,
      });
      if (res.status === 429) {
        const retry = Number(res.headers.get("Retry-After")) || 2;
        await new Promise((resolve) => setTimeout(resolve, Math.min(retry, 5) * 1000));
        continue;
      }
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (json.errors?.length) throw new Error(json.errors[0].message);
      return json.data;
    }
    throw new Error("Rate limited");
  }

  function shortDuration(mins) {
    if (!mins) return "";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return [h && h + "h", m && m + "m"].filter(Boolean).join(" ");
  }

  function releasedEpisodes(a) {
    if (a.status === "RELEASING") {
      const next = a.nextAiringEpisode?.episode;
      return next ? next - 1 : null;
    }
    if (a.status === "NOT_YET_RELEASED") return 0;
    return a.episodes || null;
  }

  function toCard(a) {
    return {
      id: a.id,
      title: a.title?.english || a.title?.romaji || "Untitled",
      url: a.siteUrl,
      image: a.coverImage?.large || a.coverImage?.medium || "",
      score: a.averageScore ? a.averageScore / 10 : null,
      type: FORMATS[a.format] || "",
      duration: shortDuration(a.duration),
      episodes: releasedEpisodes(a),
      dub: 0,
      airing: a.status === "RELEASING",
      adult: !!a.isAdult,
    };
  }

  function addHistory(card) {
    try {
      const ls = store();
      if (!ls) return;
      const list = JSON.parse(ls.getItem(HISTORY_KEY) || "[]").filter((c) => c.id !== card.id);
      list.unshift(card);
      ls.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX)));
    } catch { /* storage blocked */ }
  }

  function openPanel() {
    box.classList.add("is-open");
    input.setAttribute("aria-expanded", "true");
  }

  function closePanel() {
    box.classList.remove("is-open");
    input.setAttribute("aria-expanded", "false");
  }

  function updateHasText() {
    box.classList.toggle("has-text", input.value.length > 0);
  }

  function showMessage(text) {
    results.replaceChildren(el("p", "search-message", text));
  }

  function titleEl(card) {
    const t = el("span", "search-result-title", card.title);
    if (card.adult) t.append(el("span", "search-result-adult", "18+"));
    return t;
  }

  function makeResult(card) {
    const item = el("button", "search-result");
    item.type = "button";
    item.setAttribute("role", "option");

    const img = el("img");
    img.alt = "";
    img.loading = "lazy";
    img.src = card.image;

    const copy = el("span", "search-result-copy");
    copy.append(
      titleEl(card),
      el("span", "search-result-meta", card.meta)
    );

    item.append(img, copy);
    item.addEventListener("click", () => choose(card));
    return item;
  }

  function makeCharacterResult(character) {
    const item = el("button", "search-result");
    item.type = "button";
    item.setAttribute("role", "option");

    const img = el("img");
    img.alt = "";
    img.loading = "lazy";
    if (character.image) img.src = character.image;

    const copy = el("span", "search-result-copy");
    copy.append(
      el("span", "search-result-title", character.name),
      el("span", "search-result-meta", [character.gender, character.age].filter(Boolean).join(" · ") || "Character")
    );

    item.append(img, copy);
    item.addEventListener("click", () => openCharacter(character));
    return item;
  }

  function showResults(cards, type = activeType) {
    if (!cards.length) return showMessage(type === "anime" ? "No anime found." : "No characters found.");
    results.replaceChildren(...cards.map(type === "anime" ? makeResult : makeCharacterResult));
  }

  // A result opens HugAnime's own watch page (/watch reads ?id= = the AniList id, and ?ep=), not AniList.
  const watchUrl = (card) => `/watch?id=${encodeURIComponent(card.id)}&ep=1`;

  function choose(card) {
    const url = watchUrl(card);
    addHistory({ ...card, url });
    closePanel();
    window.location.href = url;
  }

  async function fetchResults(q, signal) {
    const data = await postQuery(QUERY, { q, perPage: MAX_RESULTS, adult: showAdult ? null : false }, signal);
    return (data?.Page?.media || []).map((a) => {
      const card = toCard(a);
      card.meta = [
        card.type,
        a.seasonYear,
        card.score ? "★ " + card.score.toFixed(1) : "",
      ].filter(Boolean).join(" · ");
      return card;
    });
  }

  async function fetchCharacters(q, signal) {
    const data = await postQuery(CHARACTER_SEARCH_QUERY, { q, perPage: MAX_RESULTS }, signal);
    return (data?.Page?.characters || []).map((c) => ({
      id: c.id,
      name: c.name?.full || c.name?.native || "Unknown character",
      native: c.name?.native || "",
      image: c.image?.large || "",
      gender: c.gender || "",
      age: c.age || "",
    }));
  }

  async function fetchCharacterDetails(id, signal) {
    const data = await postQuery(CHARACTER_DETAIL_QUERY, { id: Number(id) }, signal);
    const character = data?.Character;
    if (!character) throw new Error("Character not found");
    return character;
  }

  function formatBirthday(date) {
    if (!date) return "";
    const parts = [date.year, date.month && String(date.month).padStart(2, "0"), date.day && String(date.day).padStart(2, "0")].filter(Boolean);
    return parts.join("-");
  }

  function renderCharacter(character) {
    const title = el("h2", "character-search-title", character.name?.full || "Character");
    title.id = "character-search-title";
    const close = el("button", "character-search-close", "Close");
    close.type = "button";
    close.setAttribute("aria-label", "Close character details");
    close.addEventListener("click", () => characterDialog.close());

    const header = el("div", "character-search-header");
    const image = el("img", "character-search-image");
    if (character.image?.large) image.src = character.image.large;
    image.alt = character.name?.full ? `${character.name.full} portrait` : "Character portrait";
    image.loading = "lazy";
    const heading = el("div", "character-search-heading");
    heading.append(title);
    if (character.name?.native && character.name.native !== character.name.full) {
      heading.append(el("p", "character-search-native", character.name.native));
    }
    header.append(image, heading, close);

    const content = el("div", "character-search-content");
    const facts = [
      ["Gender", character.gender],
      ["Age", character.age],
      ["Birthday", formatBirthday(character.dateOfBirth)],
      ["Blood type", character.bloodType],
    ].filter(([, value]) => value);
    if (facts.length) {
      const list = el("dl", "character-search-facts");
      for (const [label, value] of facts) {
        list.append(el("dt", "", label), el("dd", "", value));
      }
      content.append(list);
    }

    const description = cleanDescription(character.description);
    if (description) content.append(el("p", "character-search-description", description));

    const anime = (character.media?.nodes || []).filter(Boolean);
    if (anime.length) {
      content.append(el("h3", "character-search-section-title", "Featured anime"));
      const list = el("ul", "character-search-anime");
      for (const entry of anime) {
        const link = el("a", "character-search-anime-link");
        link.href = `/watch?id=${encodeURIComponent(entry.id)}&ep=1`;
        link.setAttribute("aria-label", `Watch ${entry.title?.english || entry.title?.romaji || "anime"}`);
        const cover = el("img");
        if (entry.coverImage?.medium) cover.src = entry.coverImage.medium;
        cover.alt = "";
        cover.loading = "lazy";
        const text = el("span");
        text.append(
          el("strong", "", entry.title?.english || entry.title?.romaji || "Untitled"),
          el("small", "", [entry.format?.replace(/_/g, " "), entry.seasonYear].filter(Boolean).join(" · "))
        );
        link.append(cover, text);
        const item = el("li");
        item.append(link);
        list.append(item);
      }
      content.append(list);
    }

    if (character.siteUrl) {
      const source = el("a", "character-search-source", "View on AniList");
      source.href = character.siteUrl;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      content.append(source);
    }

    characterDialog.replaceChildren(header, content);
  }

  function cleanDescription(value) {
    if (!value) return "";
    const doc = new DOMParser().parseFromString(value.replace(/<br\s*\/?>/gi, "\n"), "text/html");
    return doc.body.textContent.replace(/\n{3,}/g, "\n\n").trim();
  }

  async function openCharacter(character) {
    if (detailController) detailController.abort();
    detailController = new AbortController();
    characterDialog.replaceChildren(el("p", "character-search-loading", "Loading character info…"));
    if (!characterDialog.open) characterDialog.showModal();

    try {
      let details = characterDetails.get(character.id);
      if (!details) {
        details = await fetchCharacterDetails(character.id, detailController.signal);
        characterDetails.set(character.id, details);
      }
      if (characterDialog.open) renderCharacter(details);
    } catch (err) {
      if (err.name === "AbortError") return;
      console.error("Could not load character details:", err);
      if (characterDialog.open) {
        const message = el("p", "character-search-error", "Couldn't load character details. Please try again.");
        const retry = el("button", "character-search-retry", "Try again");
        retry.type = "button";
        retry.addEventListener("click", () => openCharacter(character));
        characterDialog.replaceChildren(message, retry);
      }
    }
  }

  characterDialog.addEventListener("close", () => detailController?.abort());
  characterDialog.addEventListener("click", (event) => {
    if (event.target === characterDialog) characterDialog.close();
  });

  async function runSearch() {
    const q = input.value.trim();

    if (q.length < 2) {
      if (controller) controller.abort();
      requestId++;
      results.replaceChildren();
      return;
    }

    const type = activeType;
    const key = `${type}:${type === "anime" && showAdult ? "18:" : ""}${q.toLowerCase()}`;
    if (cache.has(key)) {
      if (controller) controller.abort();
      requestId++;
      showResults(cache.get(key), type);
      return;
    }

    if (controller) controller.abort();
    controller = new AbortController();
    const myId = ++requestId;
    showMessage(type === "anime" ? "Searching anime…" : "Searching characters…");

    try {
      const cards = type === "anime"
        ? await fetchResults(q, controller.signal)
        : await fetchCharacters(q, controller.signal);
      if (myId !== requestId) return;
      cache.set(key, cards);
      showResults(cards, type);
    } catch (err) {
      if (err.name === "AbortError" || myId !== requestId) return;
      console.error("Search failed:", err);
      showMessage("Couldn't search right now. Please try again.");
    }
  }

  function scheduleSearch() {
    clearTimeout(timer);
    timer = setTimeout(runSearch, DEBOUNCE_MS);
  }

  function syncAdult() {
    if (!adultBtn) return;
    adultBtn.setAttribute("aria-checked", String(showAdult));
    adultBtn.hidden = activeType !== "anime";
  }
  syncAdult();

  adultBtn?.addEventListener("click", () => {
    showAdult = !showAdult;
    try { store()?.setItem(ADULT_KEY, showAdult ? "1" : "0"); } catch { /* storage blocked */ }
    syncAdult();
    runSearch();
    input.focus();
  });

  input.addEventListener("focus", openPanel);
  input.addEventListener("click", openPanel);

  input.addEventListener("input", () => {
    updateHasText();
    openPanel();
    scheduleSearch();
  });

  clearBtn?.addEventListener("click", () => {
    clearTimeout(timer);
    if (controller) controller.abort();
    requestId++;
    input.value = "";
    updateHasText();
    results.replaceChildren();
    input.focus();
  });

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      activeType = tab.dataset.type || "anime";
      tabs.forEach((t) => {
        const on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", String(on));
      });
      input.setAttribute("aria-label", activeType === "anime" ? "Search anime titles" : "Search anime characters");
      results.setAttribute("aria-label", activeType === "anime" ? "Anime search results" : "Character search results");
      syncAdult();
      runSearch();
      input.focus();
    });
  });

  function options() {
    return Array.from(results.querySelectorAll(".search-result"));
  }

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      const list = options();
      if (list.length) { e.preventDefault(); list[0].focus(); }
    } else if (e.key === "Enter") {
      e.preventDefault();
      clearTimeout(timer);
      const q = input.value.trim();
      if (!q) return;
      if (activeType === "anime") {
        window.location.href = "/all-anime-index?keyword=" + encodeURIComponent(q);
      } else {
        const first = options()[0];
        if (first) first.click();
        else runSearch();
      }
    } else if (e.key === "Escape") {
      closePanel();
      input.blur();
    }
  });

  results.addEventListener("keydown", (e) => {
    const list = options();
    const i = list.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list[Math.min(i + 1, list.length - 1)].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (i === 0) input.focus(); else list[i - 1].focus();
    } else if (e.key === "Escape") {
      closePanel();
      input.blur();
    }
  });

  document.addEventListener("click", (e) => {
    if (!box.contains(e.target)) closePanel();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      input.focus();
      input.select();
      openPanel();
    }
  });
})();