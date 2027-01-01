import { comp } from 'kinesis';
import { brand } from 'kinesis/styles';
import { counter, barChart, lineChart } from 'kinesis/presets';

/**
 * Quarterly results explainer: a hero number, a bar chart and a trend line, all in one brand kit.
 * Replace the data arrays with yours; layout, easing and labels follow.
 */
const kit = brand({ name: 'Northwind', mood: 'corporate', colors: { primary: '#2563eb', secondary: '#f59e0b', background: '#0b1220' }, fonts: { display: 'Inter', text: 'Inter' } });

export default comp({ width: 1920, height: 1080, fps: 30, duration: '18s', background: kit.palette.bg }, (c) => {
  c.seq([
    () => counter(c, { style: kit, value: 4.2, decimals: 1, suffix: 'M', label: 'Active customers' }),
    () => barChart(c, { style: kit, title: 'Revenue by region ($M)', data: [{ label: 'NA', value: 42 }, { label: 'EU', value: 35 }, { label: 'APAC', value: 28 }, { label: 'LATAM', value: 12 }] }),
    () => lineChart(c, { style: kit, title: 'Monthly growth', series: [{ name: 'Subscriptions', values: [12, 15, 14, 19, 24, 29, 33] }] }),
  ]);
});
