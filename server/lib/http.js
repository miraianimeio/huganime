export const isId = (value) => /^\d{1,9}$/.test(String(value ?? ""));

export const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

export function refererFor(req, fallback = "") {
  if (fallback) return fallback;
  try {
    return new URL(req.headers.referer || req.headers.origin || "").origin + "/";
  } catch {
    return "";
  }
}
