import { comp, mesh, MATERIALS } from 'kinesis';

// Material gallery: every preset on a sphere, an extruded SVG logo mark in front, DOF focused on it.
const MARK = 'M50 0 L100 28 L100 72 L50 100 L0 72 L0 28 Z M50 22 L80 39 L80 61 L50 78 L20 61 L20 39 Z';
export default comp({ width: 1920, height: 1080, fps: 30, duration: 1, background: '#101216' }, (c) => {
  const names = Object.keys(MATERIALS);
  const objects: any[] = names.map((m, i) => ({
    geometry: mesh.sphere(70), material: m,
    position: [((i % 8) - 3.5) * 200, Math.floor(i / 8) * 200 - 60, 500],
  }));
  objects.push({ geometry: mesh.path(MARK, { size: 260, depth: 60, bevel: 8, fillRule: 'evenodd' }), material: 'gold', position: [0, 310, -150], rotation: [-15, 25, 0] });
  c.scene3d({
    objects, environment: 'studio', floor: { y: 450, opacity: 0.5 },
    camera: { orbit: [0, 10] }, dof: { focus: 1500, aperture: 0 },
  });
  names.forEach((m, i) => c.text(m, { size: 20, color: '#9aa0aa', position: [960 + ((i % 8) - 3.5) * 158, 497 + Math.floor(i / 8) * 165], tags: ['decorative'] }));
});
