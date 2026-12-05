/* Profile button + dropdown that replace "Sign In" in the navbar once someone is signed in.
   Everything is saved in this browser only (same as the account itself): name, bio, status and picture.
   Pictures: PNG, JPG, GIF and WebP. GIF/WebP are kept as they are (so animated ones keep moving). */
(() => {
  "use strict";

  const LOGIN_KEY = "huganime-local-login-v1";
  const PROFILE_KEY = "huganime-local-profile-v1";
  const MAX_ANIMATED_BYTES = 1.5 * 1024 * 1024;   // GIF / WebP kept untouched, so they have to stay small
  const MAX_FILE_BYTES = 8 * 1024 * 1024;         // anything bigger is refused before we even read it
  const ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
  // Bootstrap-style icons drawn inline, so they never depend on an icon font
  const PERSON = '<svg viewBox="0 0 512 512" width="100%" height="100%" fill="currentColor" aria-hidden="true" focusable="false"><path d="M399 384.2C376.9 345.8 335.4 320 288 320h-64c-47.4 0-88.9 25.8-111 64.2 35.2 39.2 86.2 63.8 143 63.8s107.8-24.7 143-63.8zM0 256a256 256 0 1 1 512 0 256 256 0 1 1-512 0zm256 16a72 72 0 1 0 0-144 72 72 0 1 0 0 144z"/></svg>';
  const CAMERA = '<svg viewBox="0 0 512 512" width="100%" height="100%" fill="currentColor" aria-hidden="true" focusable="false"><path d="M149.1 64.8 138.7 96H64c-35.3 0-64 28.7-64 64v256c0 35.3 28.7 64 64 64h384c35.3 0 64-28.7 64-64V160c0-35.3-28.7-64-64-64h-74.7l-10.4-31.2C356.4 45.2 338.1 32 317.4 32H194.6c-20.7 0-39 13.2-45.5 32.8zM256 192a96 96 0 1 1 0 192 96 96 0 1 1 0-192z"/></svg>';
  const STATUSES = [
    { id: "online", label: "Online" },
    { id: "away", label: "Away" },
    { id: "busy", label: "Do not disturb" },
    { id: "invisible", label: "Invisible" }
  ];

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/Css/account-menu.css";
  document.head.appendChild(stylesheet);

  /* ---------------------------------------------------------------- storage */

  function signedInUser() {
    try { return localStorage.getItem(LOGIN_KEY) || sessionStorage.getItem(LOGIN_KEY) || ""; } catch { return ""; }
  }

  function loadProfile(user) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null"); } catch { saved = null; }
    if (saved && typeof saved === "object" && saved.owner === user.toLowerCase()) return saved;
    return { owner: user.toLowerCase(), displayName: "", bio: "", avatar: "", status: "online", joined: new Date().toISOString() };
  }

  function saveProfile(profile) {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      return true;
    } catch {
      return false;   // storage full or blocked
    }
  }

  /* ---------------------------------------------------------------- state */

  let user = "";
  let profile = null;
  let open = false;

  const nameOf = () => profile?.displayName || user;
  const statusOf = () => STATUSES.find((s) => s.id === profile?.status) || STATUSES[0];

  /* ---------------------------------------------------------------- panel */

  const panel = document.createElement("section");
  panel.className = "acct-panel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Your profile");
  panel.innerHTML = `
    <header class="acct-head">
      <button class="acct-avatar acct-avatar--big" type="button" data-acct="pick" aria-label="Change profile picture" title="Change profile picture">
        <span class="acct-avatar-pic"></span>
        <span class="acct-cam" aria-hidden="true">${CAMERA}</span>
      </button>
      <div class="acct-id">
        <p class="acct-name"></p>
        <p class="acct-presence"><span class="acct-dot"></span><span class="acct-presence-text"></span></p>
        <p class="acct-sub"></p>
      </div>
    </header>
    <div class="acct-body">
      <label class="acct-label" for="acct-name-input">Display name</label>
      <div class="acct-row">
        <input id="acct-name-input" class="acct-input" type="text" maxlength="32" autocomplete="nickname">
        <button type="button" class="acct-save" data-acct="save">Save</button>
      </div>
      <label class="acct-label" for="acct-bio-input">Bio</label>
      <textarea id="acct-bio-input" class="acct-input acct-bio" maxlength="160" rows="3" placeholder="Tell us about yourself…"></textarea>
      <p class="acct-label">Joined</p>
      <p class="acct-joined"></p>
      <p class="acct-message" role="status" aria-live="polite"></p>
      <div class="acct-actions">
        <button type="button" class="acct-btn" data-acct="edit"><i class="fa-solid fa-pen" aria-hidden="true"></i> Edit</button>
        <div class="acct-status-wrap">
          <button type="button" class="acct-btn" data-acct="status" aria-haspopup="listbox" aria-expanded="false"><span class="acct-dot"></span><span class="acct-status-text">Status</span></button>
          <ul class="acct-status-list" role="listbox" hidden></ul>
        </div>
      </div>
      <button type="button" class="acct-logout" data-acct="logout"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Log Out</button>
    </div>
    <input class="acct-file" type="file" accept="${ACCEPT}" hidden>`;
  document.body.appendChild(panel);

  const q = (sel) => panel.querySelector(sel);
  const nameInput = q("#acct-name-input");
  const bioInput = q("#acct-bio-input");
  const message = q(".acct-message");
  const fileInput = q(".acct-file");
  const statusList = q(".acct-status-list");
  const statusButton = q('[data-acct="status"]');

  statusList.innerHTML = STATUSES.map((s) =>
    `<li role="option" data-status="${s.id}" tabindex="0"><span class="acct-dot" data-state="${s.id}"></span>${s.label}</li>`).join("");

  function say(text, isError = false) {
    message.textContent = text;
    message.classList.toggle("is-error", isError);
  }

  /* ---------------------------------------------------------------- avatars */

  function paintAvatar(el, nav = false) {
    el.replaceChildren();
    if (profile?.avatar) {
      const img = document.createElement("img");
      img.src = profile.avatar;
      img.alt = "";
      img.decoding = "async";
      el.append(img);
    } else {
      el.innerHTML = nav ? '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>' : PERSON;
    }
  }

  /* ---------------------------------------------------------------- navbar button */

  const navButtons = new Set();

  function ensureNavButtons() {
    document.querySelectorAll(".sign-in-button").forEach((signIn) => {
      const existing = signIn.nextElementSibling;
      if (existing?.classList.contains("acct-nav")) {   // the one that is already in the page's HTML
        if (!existing.dataset.bound) {
          existing.dataset.bound = "1";
          existing.addEventListener("click", (event) => { event.stopPropagation(); toggle(existing); });
        }
        return;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "acct-nav acct-avatar";
      btn.setAttribute("aria-haspopup", "dialog");
      btn.setAttribute("aria-expanded", "false");
      btn.innerHTML = '<span class="acct-avatar-pic"></span><span class="acct-dot acct-nav-dot"></span>';
      btn.addEventListener("click", (event) => { event.stopPropagation(); toggle(btn); });
      signIn.after(btn);
    });
    navButtons.clear();
    document.querySelectorAll(".acct-nav").forEach((b) => navButtons.add(b));
  }

  function renderNav() {
    ensureNavButtons();
    document.documentElement.classList.toggle("acct-signed-in", Boolean(user));
    navButtons.forEach((btn) => {
      btn.hidden = !user;
      btn.setAttribute("aria-label", user ? `Open profile for ${nameOf()}` : "Open profile");
      btn.title = user ? nameOf() : "";
      paintAvatar(btn.querySelector(".acct-avatar-pic"), true);
      btn.querySelector(".acct-dot").dataset.state = statusOf().id;
    });
    // the drawer's "Sign In" entry becomes "Profile"
    document.querySelectorAll(".nav-drawer-link[data-auth-open] > span:last-child").forEach((span) => {
      if (!span.dataset.signInText) span.dataset.signInText = span.textContent;
      span.textContent = user ? "Profile" : span.dataset.signInText;
    });
  }

  /* ---------------------------------------------------------------- panel content + position */

  function renderPanel() {
    if (!user) return;
    paintAvatar(q(".acct-avatar--big .acct-avatar-pic"));
    q(".acct-name").textContent = nameOf();
    q(".acct-presence-text").textContent = statusOf().label;
    q(".acct-presence .acct-dot").dataset.state = statusOf().id;
    q(".acct-sub").textContent = user.includes("@") ? user : `@${user}`;
    q(".acct-joined").textContent = new Date(profile.joined).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    nameInput.value = profile.displayName || user;
    bioInput.value = profile.bio || "";
    statusButton.querySelector(".acct-dot").dataset.state = statusOf().id;
    statusButton.querySelector(".acct-status-text").textContent = "Status";
    statusList.querySelectorAll("li").forEach((li) => li.setAttribute("aria-selected", String(li.dataset.status === statusOf().id)));
  }

  function place(anchor) {
    const visible = anchor?.offsetParent ? anchor : [...navButtons].find((b) => b.offsetParent);
    const rect = (visible || document.body).getBoundingClientRect();
    const top = Math.max(8, Math.round(rect.bottom + 10));
    panel.style.top = `${top}px`;
    panel.style.maxHeight = `${Math.max(240, window.innerHeight - top - 12)}px`;
  }

  function toggle(anchor) {
    open ? close() : show(anchor);
  }

  function show(anchor) {
    if (!user) return;
    window.dispatchEvent(new Event("huganime:close-menu"));
    say("");
    renderPanel();
    place(anchor);
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add("is-open"));
    open = true;
    navButtons.forEach((b) => b.setAttribute("aria-expanded", "true"));
  }

  function close() {
    if (!open) return;
    open = false;
    closeStatusList();
    panel.classList.remove("is-open");
    navButtons.forEach((b) => b.setAttribute("aria-expanded", "false"));
    setTimeout(() => { if (!open) panel.hidden = true; }, 160);
  }

  function closeStatusList() {
    statusList.hidden = true;
    statusButton.setAttribute("aria-expanded", "false");
  }

  /* ---------------------------------------------------------------- actions */

  function persist(okText) {
    if (!saveProfile(profile)) return say("Could not save. This browser's storage is full or blocked.", true);
    renderNav();
    renderPanel();
    if (okText) say(okText);
  }

  function saveText() {
    const name = nameInput.value.trim().slice(0, 32);
    profile.displayName = name && name !== user ? name : "";
    profile.bio = bioInput.value.trim().slice(0, 160);
    persist("Saved.");
  }

  function readAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  // PNG/JPG: cropped square and shrunk to 256px so it stays small. GIF/WebP: stored as they are so animation survives.
  async function shrinkStill(dataUrl) {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode"));
      el.src = dataUrl;
    });
    const size = 256;
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, side);
    canvas.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.9);
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) return say("Choose a PNG, JPG, GIF or WebP picture.", true);
    if (file.size > MAX_FILE_BYTES) return say("That picture is too large (8 MB max).", true);
    const animatedType = /^image\/(gif|webp)$/i.test(file.type);
    if (animatedType && file.size > MAX_ANIMATED_BYTES) return say("GIF and WebP pictures must be under 1.5 MB so they can stay animated.", true);
    say("Saving picture…");
    try {
      const raw = await readAsDataUrl(file);
      profile.avatar = animatedType ? raw : await shrinkStill(raw);
      persist("Profile picture updated.");
    } catch {
      say("Could not read that picture.", true);
    }
  }

  panel.addEventListener("click", (event) => {
    const item = event.target.closest("[data-status]");
    if (item) {
      profile.status = item.dataset.status;
      closeStatusList();
      return persist(`Status set to ${statusOf().label}.`);
    }
    const action = event.target.closest("[data-acct]")?.dataset.acct;
    if (!action) return;
    if (action === "save") saveText();
    else if (action === "pick") fileInput.click();
    else if (action === "edit") { nameInput.focus(); nameInput.select(); }
    else if (action === "status") {
      const willOpen = statusList.hidden;
      statusList.hidden = !willOpen;
      statusButton.setAttribute("aria-expanded", String(willOpen));
    } else if (action === "logout") {
      try { localStorage.removeItem(LOGIN_KEY); sessionStorage.removeItem(LOGIN_KEY); } catch { /* ignore */ }
      close();
      sync();
      window.dispatchEvent(new Event("huganime:auth-changed"));
    }
  });
  statusList.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.target.click(); }
  });
  nameInput.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); saveText(); } });
  bioInput.addEventListener("blur", () => { if (open && bioInput.value.trim() !== (profile.bio || "")) saveText(); });
  fileInput.addEventListener("change", () => { handleFile(fileInput.files[0]); fileInput.value = ""; });

  document.addEventListener("click", (event) => {
    if (!open) return;
    if (panel.contains(event.target) || event.target.closest(".acct-nav, [data-auth-open]")) return;
    close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !open) return;
    if (!statusList.hidden) return closeStatusList();
    close();
    [...navButtons].find((b) => b.offsetParent)?.focus();
  });
  window.addEventListener("resize", () => { if (open) place(); });
  window.addEventListener("scroll", () => { if (open) place(); }, { passive: true });

  /* ---------------------------------------------------------------- sync with sign in / out */

  function sync() {
    user = signedInUser();
    profile = user ? loadProfile(user) : null;
    if (profile && !localStorage.getItem(PROFILE_KEY)) saveProfile(profile);   // remembers the join date
    renderNav();
    if (!user) close();
  }

  window.addEventListener("huganime:auth-changed", sync);
  window.addEventListener("storage", (event) => { if (event.key === LOGIN_KEY || event.key === PROFILE_KEY) sync(); });
  window.addEventListener("huganime:toggle-profile", (event) => toggle(event.detail?.anchor));

  window.huganimeAccount = { isSignedIn: () => Boolean(signedInUser()) };
  sync();
})();
