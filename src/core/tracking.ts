/**
 * Motion tracking (AE Tracker): follow features in footage, then attach layers to them or
 * stabilise the shot. The analysis itself runs in Node before rendering (node/track.ts) and is
 * injected here, exactly like audio analysis, so evaluation stays pure and deterministic.
 *
 *   const t = c.track('skate.mp4', { point: [812, 430] });               // video pixels
 *   const plate = c.video('skate.mp4', { width: c.width, height: c.height, fit: 'cover' });
 *   c.text('KICKFLIP', { position: t.follow(plate, { offset: [0, -80] }) }); // sticks to the board
 *
 *   const t2 = c.track('shaky.mp4', { points: [[300, 200], [900, 240]] }); // 2 points: rotation + scale
 *   c.video('shaky.mp4', { ...t2.stabilize(), width: c.width, height: c.height, fit: 'cover' });
 */
import { KinesisError } from './errors.ts';
import { evalProp, type ExprCtx } from './property.ts';
import { toFrames } from './time.ts';
import { parseSvgPath, transformPath, isPath, type Path } from './path.ts';
import type { Comp, Layer } from './comp.ts';

export interface TrackRequest {
  key: string;
  src: string;
  /** feature centres in video pixels */
  points: number[][];
  /** template size (px) */
  size: number;
  /** search radius per frame (px) */
  search: number;
  /** video seconds where tracking starts */
  startAt: number;
  /** seconds of video to analyse */
  duration: number;
  /** analysis rate (frames per second of video) */
  fps: number;
}

export interface TrackData {
  width: number;
  height: number;
  fps: number;
  startAt: number;
  /** [point][frame] = [x, y, confidence 0..1] */
  points: number[][][];
}

export interface TrackOptions {
  point?: number[];
  points?: number[][];
  size?: number;
  search?: number;
  startAt?: number;
  duration?: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Tracker {
  constructor(private comp: Comp, readonly request: TrackRequest) {}

  get data(): TrackData {
    const d = this.comp.trackData?.get(this.request.key);
    if (!d) throw new KinesisError('E_TRACK', `Tracking data for "${this.request.src}" is not available`, { hint: 'Tracks are analysed by the kinesis CLI before rendering; evaluate the scene through `kinesis` commands.' });
    return d;
  }

  /** Tracked position (video px) of point i at a video time (seconds). Holds at the ends. */
  at(videoSeconds: number, i = 0): [number, number] {
    const d = this.data, P = d.points[i];
    if (!P) throw new KinesisError('E_TRACK', `Track has no point ${i}`);
    const f = Math.max(0, Math.min(P.length - 1, (videoSeconds - d.startAt) * d.fps));
    const a = Math.floor(f), b = Math.min(P.length - 1, a + 1), t = f - a;
    return [lerp(P[a][0], P[b][0], t), lerp(P[a][1], P[b][1], t)];
  }
  /** Confidence 0..1 of point i (normalised cross-correlation of the match). */
  confidence(videoSeconds: number, i = 0) {
    const d = this.data, P = d.points[i];
    return P[Math.max(0, Math.min(P.length - 1, Math.round((videoSeconds - d.startAt) * d.fps)))][2];
  }
  /** Rotation (degrees) of the line between points 0 and 1, relative to the first frame. */
  angle(videoSeconds: number) {
    if (this.data.points.length < 2) return 0;
    const ang = (t: number) => { const a = this.at(t, 0), b = this.at(t, 1); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    let d = ((ang(videoSeconds) - ang(this.data.startAt)) * 180) / Math.PI;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  }
  /** Scale of the point pair relative to the first frame (zooms). */
  scale(videoSeconds: number) {
    if (this.data.points.length < 2) return 1;
    const len = (t: number) => { const a = this.at(t, 0), b = this.at(t, 1); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
    return len(videoSeconds) / Math.max(1e-6, len(this.data.startAt));
  }
  /** Centre of all tracked points (video px). */
  center(videoSeconds: number): [number, number] {
    const n = this.data.points.length;
    let x = 0, y = 0;
    for (let i = 0; i < n; i++) { const p = this.at(videoSeconds, i); x += p[0] / n; y += p[1] / n; }
    return [x, y];
  }

  // ---------------------------------------------------------------- layer helpers
  /** Video time shown by a video layer at the current comp frame. */
  private videoTime(plate: Layer): number {
    const comp = this.comp as any, p = plate.props;
    const frame = comp.currentFrame as number;
    const local = frame - plate.offset;
    if (p.timeRemap != null) return evalProp(p.timeRemap, comp.ctxFor(plate, frame, 'timeRemap')) as number;
    const startAt = p.startAt != null ? toFrames(p.startAt, { fps: this.comp.fps }) : 0;
    return (local * (p.rate ?? 1) + startAt) / this.comp.fps;
  }

  /** Video px → the plate layer's own space (its content box), following image fit rules. */
  private toLayer(plate: Layer, v: number[]): [number, number, number] {
    const d = this.data, p = plate.props;
    const nw = d.width, nh = d.height;
    let w = nw, h = nh;
    if (p.width && p.height) {
      if (p.fit === 'contain') { const k = Math.min(p.width / nw, p.height / nh); w = nw * k; h = nh * k; }
      else if (p.fit === 'cover') { const k = Math.max(p.width / nw, p.height / nh); w = nw * k; h = nh * k; }
      else { w = p.width; h = p.height; }
    } else if (p.width) { w = p.width; h = (nh * p.width) / nw; } else if (p.height) { h = p.height; w = (nw * p.height) / nh; }
    const bw = p.fit === 'cover' && p.width && p.height ? p.width : w, bh = p.fit === 'cover' && p.width && p.height ? p.height : h;
    const ox = (bw - w) / 2, oy = (bh - h) / 2;
    return [ox + (v[0] * w) / nw, oy + (v[1] * h) / nh, w / nw];
  }

  /** The plate's transform at the current frame (or `base` overrides) applied to layer px. */
  private toComp(plate: Layer, lp: number[], base: Record<string, any> = plate.props): [number, number] {
    const comp = this.comp as any, frame = comp.currentFrame as number;
    const get = (k: string, d: any) => (base[k] == null ? d : evalProp(base[k], comp.ctxFor(plate, frame, k)));
    const pos = get('position', [this.comp.width / 2, this.comp.height / 2]) as number[];
    const sc = get('scale', 1) as number | number[];
    const [sx, sy] = Array.isArray(sc) ? [sc[0], sc[1] ?? sc[0]] : [sc, sc];
    const rot = ((get('rotation', 0) as number) * Math.PI) / 180;
    const p = plate.props, d = this.data;
    const full = this.toLayer(plate, [d.width, d.height]), zero = this.toLayer(plate, [0, 0]);
    const bw = p.fit === 'cover' && p.width && p.height ? p.width : full[0] + zero[0], bh = p.fit === 'cover' && p.width && p.height ? p.height : full[1] + zero[1];
    const anc = get('anchor', 'center');
    const a = Array.isArray(anc) ? anc : [bw / 2, bh / 2];
    const x = (lp[0] - a[0]) * sx, y = (lp[1] - a[1]) * sy;
    return [pos[0] + x * Math.cos(rot) - y * Math.sin(rot), pos[1] + x * Math.sin(rot) + y * Math.cos(rot)];
  }

  private feature(vt: number) { return this.data.points.length > 1 ? this.center(vt) : this.at(vt, 0); }

  /** Position expression: where tracked point `i` (default: centre of all points) appears in the comp, on this plate. */
  follow(plate: Layer, o: { point?: number; offset?: number[]; rotate?: boolean } = {}) {
    if (!plate || !plate.props) throw new KinesisError('E_TRACK', 'follow(plate) needs the video layer the track was made on');
    return (_: ExprCtx) => {
      const vt = this.videoTime(plate);
      const v = o.point != null ? this.at(vt, o.point) : this.feature(vt);
      const c = this.toComp(plate, this.toLayer(plate, v));
      let off = o.offset ?? [0, 0];
      if (o.rotate) { const r = (this.angle(vt) * Math.PI) / 180; off = [off[0] * Math.cos(r) - off[1] * Math.sin(r), off[0] * Math.sin(r) + off[1] * Math.cos(r)]; }
      return [c[0] + off[0], c[1] + off[1]];
    };
  }
  /** Rotation expression matching the tracked pair (degrees), for attached layers. */
  followRotation(plate: Layer) { return (ctx: ExprCtx) => (typeof ctx.value === 'number' ? ctx.value : 0) + this.angle(this.videoTime(plate)); }

  /** Similarity (2 points: move + rotate + scale; 1 point: move) from the first tracked frame to video time vt, in video px. */
  similarity(vt: number): [number, number, number, number, number, number] {
    const t0 = this.data.startAt;
    if (this.data.points.length < 2) { const a = this.at(t0), b = this.at(vt); return [1, 0, 0, 1, b[0] - a[0], b[1] - a[1]]; }
    const a0 = this.at(t0, 0), b0 = this.at(t0, 1), a = this.at(vt, 0), b = this.at(vt, 1);
    const k = Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1e-6, Math.hypot(b0[0] - a0[0], b0[1] - a0[1]));
    const r = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0]);
    const c = Math.cos(r) * k, s = Math.sin(r) * k;
    // x' = R·k·(x − a0) + a
    return [c, s, -s, c, a[0] - (c * a0[0] - s * a0[1]), a[1] - (s * a0[0] + c * a0[1])];
  }

  /**
   * Tracked roto mask: draw the mask once, in VIDEO pixels on the first tracked frame, and it
   * follows the feature (position, rotation and scale with two points). Use as a mask path on the plate:
   *   c.video(src, { masks: [{ path: t.mask(plate, 'M…'), feather: 12 }] })  — or on a layer above.
   */
  mask(plate: Layer, d: string | Path) {
    const base = isPath(d) ? d : parseSvgPath(d as string);
    return () => {
      const vt = this.videoTime(plate);
      const moved = transformPath(base, this.similarity(vt));
      // video px → plate layer px → anchor-relative (mask space)
      const lp0 = this.toLayer(plate, [0, 0]), lp1 = this.toLayer(plate, [1, 1]);
      const kx = lp1[0] - lp0[0], ky = lp1[1] - lp0[1];
      const full = this.toLayer(plate, [this.data.width, this.data.height]);
      const p = plate.props;
      const bw = p.fit === 'cover' && p.width && p.height ? p.width : full[0] + lp0[0], bh = p.fit === 'cover' && p.width && p.height ? p.height : full[1] + lp0[1];
      const comp = this.comp as any;
      const anc = p.anchor == null ? 'center' : evalProp(p.anchor, comp.ctxFor(plate, comp.currentFrame, 'anchor'));
      const a = Array.isArray(anc) ? anc : [bw / 2, bh / 2];
      return transformPath(moved, [kx, 0, 0, ky, lp0[0] - a[0], lp0[1] - a[1]]);
    };
  }

  /**
   * Lock the tracked feature in place (AE "Stabilize Motion"). Rewrites the plate's anchor,
   * position, rotation and scale. With two points, rotation (and optionally scale) are cancelled
   * too. `smooth` (seconds) keeps the slow camera move and removes only the jitter. `zoom`
   * over-scales to hide the moving edges.
   */
  stabilize(plate: Layer, o: { rotation?: boolean; scale?: boolean; zoom?: number; smooth?: number } = {}) {
    if (!plate || !plate.props) throw new KinesisError('E_TRACK', 'stabilize(plate) needs the video layer to stabilise');
    const base = { position: plate.props.position, scale: plate.props.scale, rotation: plate.props.rotation, anchor: plate.props.anchor };
    const two = this.request.points.length > 1;
    const smoothed = (vt: number) => {
      const sm = o.smooth ?? 0;
      if (sm <= 0) return this.feature(this.data.startAt);
      const n = 15;
      let x = 0, y = 0;
      for (let k = 0; k < n; k++) { const q = this.feature(vt + (k / (n - 1) - 0.5) * sm); x += q[0] / n; y += q[1] / n; }
      return [x, y];
    };
    plate.props.anchor = () => { const lp = this.toLayer(plate, this.feature(this.videoTime(plate))); return [lp[0], lp[1]]; };
    plate.props.position = () => this.toComp(plate, this.toLayer(plate, smoothed(this.videoTime(plate))), base);
    if (o.rotation !== false && two) plate.props.rotation = (ctx: ExprCtx) => (base.rotation != null ? (evalProp(base.rotation, (this.comp as any).ctxFor(plate, (this.comp as any).currentFrame, 'rotation')) as number) : 0) - this.angle(this.videoTime(plate));
    if (o.zoom || (o.scale && two)) plate.props.scale = () => (o.zoom ?? 1) / (o.scale && two ? this.scale(this.videoTime(plate)) : 1);
    return plate;
  }
}
