import { comp, key, rect, fx } from 'kinesis';
export default comp({ width: 1920, height: 1080, fps: 30, duration: '4s', background: '#08080c' }, (c) => {
  // ring of 3D cards; camera orbits around the center
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    c.solid({ name: `card${i}`, threeD: true, width: 260, height: 360, color: `hsl(${i * 36}, 70%, 60%)`,
      position: [960 + Math.sin(a) * 600, 540, Math.cos(a) * 600], rotationY: (a * 180) / Math.PI + 180, opacity: 0.92 });
  }
  c.camera({
    position: ({ time }) => { const a = time * 0.6; return [960 + Math.sin(a) * 1500, 400, -Math.cos(a) * 1500]; },
    pointOfInterest: [960, 540, 0],
    zoom: 1600,
  });
  c.text('3D CAMERA ORBIT', { size: 64, position: [960, 1000], weight: 800, color: '#fff' });
});
