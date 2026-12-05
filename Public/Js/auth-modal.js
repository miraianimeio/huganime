(() => {
  "use strict";

  const ACCOUNT_KEY = "huganime-local-account-v1";
  const LOGIN_KEY = "huganime-local-login-v1";
  const ITERATIONS = 210000;
  const encoder = new TextEncoder();

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "/Css/auth-modal.css";
  document.head.appendChild(stylesheet);

  // Warm up the Frieren picture as soon as the page is ready (not when the modal opens), so it is already downloaded and
  // decoded by the time someone clicks Sign In. Kept in a variable so the browser does not throw it away.
  const AUTH_ART = "/Assets/auth-character.webp";
  let artWarm = null;
  try {
    if (!(localStorage.getItem("huganime-local-login-v1") || sessionStorage.getItem("huganime-local-login-v1"))) {
      artWarm = new Image();
      artWarm.decoding = "async";
      artWarm.src = AUTH_ART;
      if (artWarm.decode) artWarm.decode().catch(() => {});
    }
  } catch (error) { /* storage blocked: the picture just loads when the modal opens */ }

  // the profile button + dropdown that take over from "Sign In" once someone is signed in
  const accountScript = document.createElement("script");
  accountScript.src = "/Js/account-menu.js";
  document.body.appendChild(accountScript);

  // The sign-in form is only built the first time someone actually opens it. Until then the page has no
  // password field at all, so the browser's password manager (the key icon in the address bar) stays out of the way.
  let api = null;

  function signedInUser() {
    try {
      return localStorage.getItem(LOGIN_KEY) || sessionStorage.getItem(LOGIN_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function build() {
    const root = document.createElement("div");
    root.className = "auth-modal";
    root.hidden = true;
    root.innerHTML = `
      <section class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title" aria-describedby="auth-description">
        <button class="auth-close" type="button" aria-label="Close sign in dialog"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        <div class="auth-art" aria-hidden="true">
          <img class="auth-character" src="/Assets/auth-character.webp" width="1371" height="977" alt="" loading="eager" decoding="sync" fetchpriority="high">
          <img class="auth-character-mobile" src="/Assets/auth-character.webp" width="1371" height="977" alt="" loading="eager" decoding="sync">
        </div>
        <div class="auth-content">
          <div class="auth-form-view">
            <h2 class="auth-title" id="auth-title">Sign In</h2>
            <p class="auth-description" id="auth-description">Welcome back!</p>
            <form class="auth-form" novalidate>
              <label class="auth-field">
                <span class="auth-sr-only">Username or email</span>
                <i class="fa-solid fa-circle-user" aria-hidden="true"></i>
                <input name="username" type="text" autocomplete="username" placeholder="Username or email" required>
              </label>
              <label class="auth-field">
                <span class="auth-sr-only">Password</span>
                <i class="fa-solid fa-lock" aria-hidden="true"></i>
                <input name="password" type="password" autocomplete="current-password" placeholder="Password" required>
              </label>
              <label class="auth-field auth-confirm-field" hidden>
                <span class="auth-sr-only">Confirm password</span>
                <i class="fa-solid fa-lock" aria-hidden="true"></i>
                <input name="confirmPassword" type="password" autocomplete="new-password" placeholder="Confirm password">
              </label>
              <label class="auth-remember"><input name="remember" type="checkbox" checked><span>Remember me on this device</span></label>
              <p class="auth-message" role="status" aria-live="polite"></p>
              <button class="auth-submit" type="submit">Sign In</button>
            </form>
            <p class="auth-local-note">This account is saved only in this browser. Clearing this site’s data will remove it.</p>
            <p class="auth-switch">Don’t have an account? <button type="button" data-auth-mode="register">Register</button></p>
          </div>
          <div class="auth-account-view" hidden>
            <h2 class="auth-title" id="auth-account-title">Your browser account</h2>
            <p class="auth-description" id="auth-account-description">Signed in on this device as <strong class="auth-account-name"></strong>.</p>
            <p class="auth-local-note">This account is stored only in this browser and is not synced to a server.</p>
            <button class="auth-submit auth-signout" type="button">Sign Out</button>
          </div>
        </div>
      </section>`;
    document.body.appendChild(root);

    const dialog = root.querySelector(".auth-dialog");
    const formView = root.querySelector(".auth-form-view");
    const accountView = root.querySelector(".auth-account-view");
    const form = root.querySelector(".auth-form");
    const title = root.querySelector("#auth-title");
    const description = root.querySelector("#auth-description");
    const usernameInput = form.elements.username;
    const passwordInput = form.elements.password;
    const confirmField = root.querySelector(".auth-confirm-field");
    const confirmInput = form.elements.confirmPassword;
    const message = root.querySelector(".auth-message");
    const submit = root.querySelector(".auth-submit");
    const remember = form.elements.remember;
    const closeButton = root.querySelector(".auth-close");
    let mode = "login";
    let returnFocus = null;
    let closingTimer = 0;

    function getLoggedInUser() {
      try {
        return localStorage.getItem(LOGIN_KEY) || sessionStorage.getItem(LOGIN_KEY) || "";
      } catch (error) {
        showMessage("Browser storage is unavailable. Enable site storage to use a local account.");
        return "";
      }
    }

    function showMessage(text, isError = true) {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
    }

    function setMode(nextMode) {
      mode = nextMode;
      const registering = mode === "register";
      title.textContent = registering ? "Create account" : "Sign In";
      description.textContent = registering ? "Create an account for this browser." : "Welcome back!";
      confirmField.hidden = !registering;
      confirmInput.required = registering;
      confirmInput.value = "";
      passwordInput.autocomplete = registering ? "new-password" : "current-password";
      submit.textContent = registering ? "Create Account" : "Sign In";
      root.querySelector(".auth-switch").innerHTML = registering
        ? 'Already have an account? <button type="button" data-auth-mode="login">Sign In</button>'
        : 'Don’t have an account? <button type="button" data-auth-mode="register">Register</button>';
      showMessage("");
    }

    function displayAccount(user) {
      formView.hidden = Boolean(user);
      accountView.hidden = !user;
      if (user) {
        accountView.querySelector(".auth-account-name").textContent = user;
        dialog.setAttribute("aria-labelledby", "auth-account-title");
        dialog.setAttribute("aria-describedby", "auth-account-description");
      } else {
        dialog.setAttribute("aria-labelledby", "auth-title");
        dialog.setAttribute("aria-describedby", "auth-description");
      }
    }

    function openModal(trigger) {
      returnFocus = trigger?.closest("#site-menu") ? document.querySelector(".menu-toggle") : (trigger || document.activeElement);
      window.dispatchEvent(new Event("huganime:close-menu"));
      setMode("login");
      form.reset();
      remember.checked = true;
      displayAccount(getLoggedInUser());
      clearTimeout(closingTimer);
      root.hidden = false;
      requestAnimationFrame(() => {
        root.classList.add("is-open");
        (formView.hidden ? root.querySelector(".auth-signout") : usernameInput).focus({ preventScroll: true });
      });
    }

    function closeModal({ restoreFocus = true } = {}) {
      if (root.hidden) return;
      root.classList.remove("is-open");
      closingTimer = window.setTimeout(() => { root.hidden = true; }, 220);
      if (restoreFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    }

    function base64(bytes) {
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    }

    function fromBase64(value) {
      return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    }

    async function passwordHash(password, salt) {
      if (!window.crypto?.subtle) throw new Error("Secure password hashing is unavailable in this browser context.");
      const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
      return new Uint8Array(await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
        key,
        256
      ));
    }

    function hashesMatch(left, right) {
      if (left.length !== right.length) return false;
      let mismatch = 0;
      for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
      return mismatch === 0;
    }

    function saveLogin(user) {
      try {
        sessionStorage.removeItem(LOGIN_KEY);
        localStorage.removeItem(LOGIN_KEY);
        (remember.checked ? localStorage : sessionStorage).setItem(LOGIN_KEY, user);
        return true;
      } catch (error) {
        showMessage("Could not save your sign-in state in this browser.");
        return false;
      }
    }

    async function submitForm(event) {
      event.preventDefault();
      const username = usernameInput.value.trim();
      const password = passwordInput.value;
      if (!username || !password) return showMessage("Enter your username or email and password.");
      if (mode === "register" && password !== confirmInput.value) return showMessage("The passwords do not match.");
      if (mode === "register" && password.length < 8) return showMessage("Use a password with at least 8 characters.");
      submit.disabled = true;
      showMessage(mode === "register" ? "Creating your browser account…" : "Signing in…", false);

      try {
        const saved = localStorage.getItem(ACCOUNT_KEY);
        if (mode === "register") {
          if (saved) return showMessage("A browser account already exists. Sign in, or clear this site’s data to create another.");
          const salt = crypto.getRandomValues(new Uint8Array(16));
          const hash = await passwordHash(password, salt);
          localStorage.setItem(ACCOUNT_KEY, JSON.stringify({
            username,
            salt: base64(salt),
            hash: base64(hash),
            iterations: ITERATIONS
          }));
        } else {
          if (!saved) return showMessage("No browser account exists yet. Choose Register to create one.");
          const account = JSON.parse(saved);
          if (typeof account.username !== "string" || typeof account.salt !== "string" || typeof account.hash !== "string") {
            throw new Error("The saved browser account data is invalid.");
          }
          const validUser = account.username.toLowerCase() === username.toLowerCase();
          const actual = await passwordHash(password, fromBase64(account.salt));
          const expected = fromBase64(account.hash);
          if (!validUser || !hashesMatch(actual, expected)) return showMessage("Username or password is incorrect.");
        }

        if (!saveLogin(username)) return;
        displayAccount(username);
        passwordInput.value = "";
        confirmInput.value = "";
        window.dispatchEvent(new Event("huganime:auth-changed"));
        closeModal({ restoreFocus: false });
      } catch (error) {
        showMessage(error?.message || "Could not access this browser’s saved account.");
      } finally {
        submit.disabled = false;
      }
    }

    root.addEventListener("click", (event) => {
      if (event.target === root) closeModal();
    });
    closeButton.addEventListener("click", () => closeModal());
    form.addEventListener("submit", submitForm);
    root.addEventListener("click", (event) => {
      const switchButton = event.target.closest("[data-auth-mode]");
      if (switchButton) {
        setMode(switchButton.dataset.authMode);
        usernameInput.focus();
      }
    });
    root.querySelector(".auth-signout").addEventListener("click", () => {
      try {
        localStorage.removeItem(LOGIN_KEY);
        sessionStorage.removeItem(LOGIN_KEY);
        displayAccount("");
        window.dispatchEvent(new Event("huganime:auth-changed"));
        setMode("login");
        form.reset();
        remember.checked = true;
        showMessage("You have signed out on this device.", false);
        usernameInput.focus({ preventScroll: true });
      } catch (error) {
        showMessage("Could not sign out because browser storage is unavailable.");
      }
    });

    document.addEventListener("keydown", (event) => {
      if (root.hidden) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
      } else if (event.key === "Tab") {
        const focusable = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled])')]
          .filter((element) => !element.closest("[hidden]"));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    return { open: openModal };
  }

  function showAuth(trigger) {
    if (signedInUser()) {
      const anchor = trigger && !trigger.closest("#site-menu") ? trigger : null;
      return window.dispatchEvent(new CustomEvent("huganime:toggle-profile", { detail: { anchor } }));
    }
    api = api || build();
    api.open(trigger);
  }

  document.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-auth-open]");
    if (!trigger) return;
    event.preventDefault();
    showAuth(trigger);
  });
  window.addEventListener("huganime:open-auth", () => showAuth(null));
})();
