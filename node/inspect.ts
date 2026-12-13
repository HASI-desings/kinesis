/** `kinesis inspect`: every layer's computed bounds, opacity and transform at a frame, as JSON. */
import { Session, type SessionOptions } from './session.ts';
import { toFrames } from '../src/core/time.ts';

export async function inspect(file: string, frame: number | string, o: SessionOptions = {}) {
  const s = await Session.open(file, { ...o, scale: o.scale ?? 0.25 });
  try {
    const f = typeof frame === 'number' ? frame : toFrames(frame, { fps: s.comp.fps, duration: s.comp.duration, marker: (n) => s.comp.markers.get(n) });
    const r = await s.eval<any>('inspect', f);
    return {
      file: s.file, frame: f, time: +(f / s.comp.fps).toFixed(3), width: s.comp.width, height: s.comp.height, fps: s.comp.fps,
      markers: Object.fromEntries([...s.comp.markers].map(([k, v]) => [k, +(v / s.comp.fps).toFixed(3)])),
      layers: r.layers.map((l: any) => ({ ...l, site: s.siteOf(l.id) ?? l.site })).sort((a: any, b: any) => a.id - b.id),
    };
  } finally {
    await s.close();
  }
}
