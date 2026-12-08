export function isUsable(availability, serverId, language, { lookupServers = new Set() } = {}) {
  const values = Object.values(availability);
  if (values.length && values.every((v) => v === false)) return true;
  const key = `${serverId}:${language}`;
  if (lookupServers.has(serverId) && !(key in availability)) return false;
  return availability[key] !== false;
}

export function pickFallback({ servers, language, availability, failed = new Set(), keyOf = (id, lang) => `${id}:${lang}`, lookupServers }) {
  const usable = (id, lang) => isUsable(availability, id, lang, { lookupServers }) && !failed.has(keyOf(id, lang));
  const confirmed = (id, lang) => availability[`${id}:${lang}`] === true;
  const order = [language, language === "sub" ? "dub" : "sub"];
  for (const strict of [true, false]) {
    for (const lang of order) {
      const next = servers.find((server) => usable(server.id, lang) && (!strict || confirmed(server.id, lang)));
      if (next) return { server: next.id, language: lang };
    }
  }
  return null;
}
