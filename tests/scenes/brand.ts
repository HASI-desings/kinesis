import { comp } from 'kinesis';
import { brand } from 'kinesis/styles';
import { logoDraw, lowerThirdBar, barChart } from 'kinesis/presets';

// One brand kit drives every preset: palette, fonts, mark, name, tagline.
const acme = brand({
  name: 'ORBITAL', tagline: 'Launch systems for small satellites', mood: 'tech',
  colors: { primary: '#ff5a1f', secondary: '#ffd166', background: '#0d0f14' },
  fonts: { display: 'Space Grotesk', text: 'Inter' },
  // any-size logo path: fitted into the preset mark box automatically
  logo: { path: 'M500 80 A420 420 0 1 1 499 80 Z M500 260 A240 240 0 1 0 501 260 Z M150 500 L850 500 L850 540 L150 540 Z' },
});

export default comp({ width: 1920, height: 1080, fps: 30, duration: '14s', background: acme.palette.bg }, (c) => {
  c.seq([
    () => logoDraw(c, { style: acme }),
    () => lowerThirdBar(c, { style: acme, name: 'Dr. Ada Park', title: 'Chief Engineer' }),
    () => barChart(c, { style: acme, title: 'Launches per year', data: [{ label: '2022', value: 4 }, { label: '2023', value: 9 }, { label: '2024', value: 17 }] }),
  ]);
});
