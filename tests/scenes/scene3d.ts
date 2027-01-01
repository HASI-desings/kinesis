import { comp, mesh, key } from 'kinesis';

// Real 3D: chrome extruded title over a gold torus, glass sphere, plastic box; studio lighting,
// shadow-catcher floor with reflection, slow camera orbit.
export default comp({ width: 1920, height: 1080, fps: 30, duration: '3s', background: '#0c0d10' }, (c) => {
  c.scene3d({
    objects: [
      { geometry: mesh.text('KINESIS', { size: 230, depth: 70, bevel: 9 }), material: 'chrome', position: [0, -60, 0],
        rotation: key([[0, [12, -35, 0]], ['2s', [0, 0, 0], 'easeOutCubic']]) },
      { geometry: mesh.torus(120, 34), material: 'gold', position: [-560, 200, 120], rotation: (x: any) => [60 + x.time * 40, x.time * 60, 0] },
      { geometry: mesh.sphere(110), material: 'glass', position: [560, 190, 60] },
      { geometry: mesh.box([150, 150, 150], { radius: 18 }), material: { preset: 'glossy', color: '#ff3b5c' }, position: [0, 220, 260], rotation: (x: any) => [20, 35 + x.time * 30, 0] },
    ],
    environment: 'studio',
    floor: { y: 300, opacity: 0.6, reflection: 0.25 },
    camera: { orbit: key([[0, [-18, 8]], ['3s', [8, 4], 'easeInOutSine']]) },
    dof: { aperture: 10 },
  });
});
