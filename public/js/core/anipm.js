export const ANI_ORIGIN = "https://ani.pm";
const NS = "anipm.player";
let counter = 0;

export function isAniFrame(frame) {
  try { return !!frame && new URL(frame.src).origin === ANI_ORIGIN; } catch { return false; }
}

export function aniSend(frame, cmd, args = {}) {
  if (!isAniFrame(frame) || !frame.contentWindow) return;
  counter += 1;
  frame.contentWindow.postMessage({ ns: NS, v: 1, id: `hug-${counter}`, cmd, ...args, args }, ANI_ORIGIN);
}

export function aniConfigure(frame, { autoSkip, resume } = {}) {
  aniSend(frame, "hello");
  aniSend(frame, "setAutoNext", { on: false, enabled: false, value: false });
  aniSend(frame, "setAutoSkip", { on: !!autoSkip, enabled: !!autoSkip, value: !!autoSkip });
  if (resume > 0) aniSend(frame, "seek", { time: resume });
}

export function isAniMessage(event) {
  return event.origin === ANI_ORIGIN && event.data && typeof event.data === "object" && event.data.ns === NS;
}

function pick(...values) {
  for (const value of values) {
    const number = Number(value);
    if (value !== null && value !== undefined && value !== "" && Number.isFinite(number)) return number;
  }
  return null;
}

export function readAni(data) {
  const name = String(data.event || data.type || data.name || "").toLowerCase();
  const body = data.data || data.state || data.payload || data;
  const time = pick(body.currentTime, body.time, body.position);
  const duration = pick(body.duration, body.total);
  return {
    name,
    ready: name === "ready" || name === "hello",
    ended: name === "ended" || name === "complete" || body.ended === true,
    tick: time !== null && time >= 0 ? { time, duration: duration > 0 ? duration : 0 } : null
  };
}
