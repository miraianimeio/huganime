// Contact page: checks the form and opens the visitor's email app with the message filled in (no server needed).
const form = document.getElementById("ct-form");
const statusEl = document.getElementById("ct-status");
const to = document.getElementById("ct-email")?.textContent.trim() || "";

function say(text, bad) {
  statusEl.textContent = text;
  if (bad) statusEl.dataset.state = "bad"; else delete statusEl.dataset.state;
}

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") || "").trim();
  const email = String(data.get("email") || "").trim();
  const message = String(data.get("message") || "").trim();
  const subject = String(data.get("subject") || "").trim();
  const consent = form.elements.consent;
  consent.closest(".ct_consent").classList.toggle("is-bad", !consent.checked);
  let ok = consent.checked;
  for (const field of form.elements) {
    if (!field.name) continue;
    if (field.type === "checkbox") continue;
    const empty = field.required && !String(field.value).trim();
    const badMail = field.type === "email" && field.value && !field.checkValidity();
    field.setAttribute("aria-invalid", empty || badMail ? "true" : "false");
    if (empty || badMail) ok = false;
  }
  if (!ok) return say("Please fill in every field and tick the consent box.", true);
  const body = `${message}\n\n-- ${name} <${email}>`;
  say("Opening your email app…");
  window.location.href = `mailto:${to}?subject=${encodeURIComponent("[HugAnime] " + subject)}&body=${encodeURIComponent(body)}`;
});
