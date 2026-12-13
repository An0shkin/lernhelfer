// Интервальное повторение (упрощённый SM-2). Оценки: 0 — не помню, 1 — трудно, 2 — помню, 3 — легко.
const DAY = 86400000;
export const SET_SIZE = 150;
export const LEARNED_DAYS = 7; // слово считается выученным, когда интервал ≥ 7 дней

export function newSrs() { return { reps: 0, interval: 0, ease: 2.5, due: 0, lapses: 0, last: 0 }; }

export function grade(srs, g, now = Date.now()) {
  const s = { ...(srs || newSrs()) };
  if (g === 0) {
    s.lapses++; s.reps = 0; s.interval = 0; s.ease = Math.max(1.3, s.ease - 0.2);
    s.due = now + 10 * 60000; // через 10 минут снова
  } else {
    s.reps++;
    if (s.reps === 1) s.interval = g === 3 ? 3 : 1;
    else if (s.reps === 2) s.interval = g === 1 ? 2 : (g === 3 ? 7 : 4);
    else s.interval = Math.round(s.interval * (g === 1 ? 1.2 : s.ease * (g === 3 ? 1.3 : 1)));
    s.ease = Math.max(1.3, s.ease + (g === 1 ? -0.15 : g === 3 ? 0.15 : 0));
    const today = new Date(now); today.setHours(4, 0, 0, 0); // новый день начинается в 4 утра
    s.due = today.getTime() + s.interval * DAY;
  }
  s.last = now;
  return s;
}

export const isNew = (c) => !c.srs || c.srs.reps === 0 && !c.srs.last;
export const isDue = (c, now = Date.now()) => c.srs && c.srs.last && c.srs.due <= now;
export const isLearned = (c) => c.srs && c.srs.interval >= LEARNED_DAYS;
