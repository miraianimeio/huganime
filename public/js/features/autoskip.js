export const OUTRO_TAIL_LIMIT = 120;
export const VERIFY_MS = 3500;
const INTRO_MARGIN = 10;
const MAX_ATTEMPTS = 2;

export function seekMessages(time) {
  return [
    { event: "seek", time },
    { type: "seek", time },
    { command: "seek", time },
    { action: "seek", time },
    { method: "seek", value: time },
    { event: "command", func: "seekTo", args: [time, true] },
    { context: "player.js", version: "0.0.11", method: "setCurrentTime", value: time }
  ];
}

export function readPlayerTime(data) {
  if (!data || typeof data !== "object") return null;
  let time;
  let duration;
  if (data.event === "time") {
    time = data.time;
    duration = data.duration;
  } else if (data.type === "watching-log") {
    time = data.currentTime;
    duration = data.duration;
  } else {
    return null;
  }
  if (time === null || time === undefined || time === "") return null;
  time = Number(time);
  duration = Number(duration);
  if (!Number.isFinite(time) || time < 0) return null;
  return { time, duration: Number.isFinite(duration) && duration > 0 ? duration : 0 };
}

export function createAutoSkipper({ sendSeek, goNext, hasNext, notify = () => {}, now = () => Date.now() }) {
  const brokenServers = new Set();
  let server = "";
  let times = null;
  let run = 0;
  let active = false;
  let state = fresh();

  function fresh() {
    return { introDone: false, outroDone: false, pending: null };
  }

  function seek(target, label) {
    state.pending = { target, label, sentAt: now(), attempts: 1 };
    sendSeek(target);
  }

  return {
    get active() { return active; },

    start(serverId, loadTimes) {
      const mine = ++run;
      server = serverId;
      active = true;
      times = null;
      state = fresh();
      Promise.resolve()
        .then(loadTimes)
        .then((value) => { if (mine === run) times = value || null; })
        .catch(() => {  });
    },

    stop() {
      run++;
      active = false;
      times = null;
      state = fresh();
    },

    onTime(time, duration = 0) {
      if (!active || !Number.isFinite(time)) return;
      const s = state;

      if (s.pending) {
        const p = s.pending;
        if (time >= p.target - 2 && time <= p.target + 90) {
          s.pending = null;
        } else if (now() - p.sentAt >= VERIFY_MS) {
          if (p.attempts < MAX_ATTEMPTS) {
            p.attempts++;
            p.sentAt = now();
            sendSeek(p.target);
          } else {
            s.pending = null;
            brokenServers.add(server);
            notify("Auto Skip could not jump ahead: this player does not accept skip commands from the page.");
          }
        }
        return;
      }
      if (!times) return;

      const { intro, outro } = times;
      if (intro && !s.introDone && time >= Math.max(intro.start - 0.5, 2) && time < intro.end - INTRO_MARGIN) {
        s.introDone = true;
        if (!brokenServers.has(server)) seek(intro.end, "Opening");
        return;
      }

      if (outro && !s.outroDone && time >= outro.start - 0.5 && time < outro.end) {
        s.outroDone = true;
        const tail = duration > 0 ? duration - outro.end : 0;
        if (tail <= OUTRO_TAIL_LIMIT) {
          if (hasNext()) goNext();
        } else if (!brokenServers.has(server) && outro.end - time > INTRO_MARGIN) {
          seek(outro.end, "Ending");
        }
      }
    }
  };
}
