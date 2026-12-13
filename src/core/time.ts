/**
 * Time model.
 *
 * Internally everything is measured in FRAMES (floats allowed, for motion-blur sub-frames).
 * Authors can write time as:
 *   30            -> frame 30
 *   '30f'         -> frame 30
 *   '1.5s'        -> 1.5 seconds
 *   '500ms'       -> 0.5 seconds
 *   '1:02.5'      -> 1 minute 2.5 seconds (timecode-ish)
 *   'drop'        -> the frame of marker "drop"
 *   'drop+0.5s'   -> marker plus an offset (any unit), also 'drop-10f'
 *   'end'         -> comp duration, 'end-1s'
 */
export type TimeLike = number | string;

export interface TimeContext {
  fps: number;
  /** duration of the comp in frames (for 'end') */
  duration?: number;
  /** marker lookup (name -> frame) */
  marker?: (name: string) => number | undefined;
}

const UNIT_RE = /^(-?\d*\.?\d+)\s*(ms|s|f|m)?$/;

function parseAtom(atom: string, ctx: TimeContext): number {
  const a = atom.trim();
  if (a === '') return 0;
  const m = UNIT_RE.exec(a);
  if (m) {
    const v = parseFloat(m[1]);
    switch (m[2]) {
      case 'ms': return (v / 1000) * ctx.fps;
      case 's': return v * ctx.fps;
      case 'm': return v * 60 * ctx.fps;
      case 'f': case undefined: return v;
    }
  }
  const tc = /^(\d+):(\d+(?:\.\d+)?)$/.exec(a);
  if (tc) return (parseInt(tc[1]) * 60 + parseFloat(tc[2])) * ctx.fps;
  if (a === 'end') {
    if (ctx.duration == null) throw new TimeError(`'end' used where comp duration is unknown`);
    return ctx.duration;
  }
  if (a === 'start') return 0;
  if (ctx.marker) {
    const f = ctx.marker(a);
    if (f != null) return f;
  }
  throw new TimeError(`Cannot parse time "${atom}". Use frames (30), seconds ('1.5s'), ms ('500ms'), or a marker name defined with c.marker().`);
}

export class TimeError extends Error {
  code = 'E_TIME';
}

/** Resolve a TimeLike to frames. */
export function toFrames(t: TimeLike, ctx: TimeContext): number {
  if (typeof t === 'number') {
    if (!Number.isFinite(t)) throw new TimeError(`Time must be finite, got ${t}`);
    return t;
  }
  // split on + / - that are operators (not leading sign, not inside a number exponent)
  const s = t.trim();
  const parts: { sign: number; atom: string }[] = [];
  let cur = '';
  let sign = 1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ((ch === '+' || ch === '-') && cur.trim() !== '' && !/e$/i.test(cur)) {
      parts.push({ sign, atom: cur });
      sign = ch === '-' ? -1 : 1;
      cur = '';
    } else cur += ch;
  }
  parts.push({ sign, atom: cur });
  return parts.reduce((acc, p) => acc + p.sign * parseAtom(p.atom, ctx), 0);
}

export const seconds = (frames: number, fps: number) => frames / fps;

/** Format frames as a short human timestamp, e.g. "1.50s (f90)". */
export function fmtTime(frame: number, fps: number): string {
  return `${(frame / fps).toFixed(2)}s`;
}
