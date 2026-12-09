// The site needs all five ECB/DNB mortgage-rate series. Fail with a clear message instead of a TypeError deep in the build.
export const RATE_SERIES = ['F', 'I', 'O', 'P', 'A'];
export function assertRates(rates) {
  const bad = RATE_SERIES.filter(k => !Array.isArray(rates?.series?.[k]?.data) || !rates.series[k].data.some(d => d.rate != null));
  if (bad.length) throw new Error(`data/rates.json is missing or has no observations for rate series: ${bad.join(', ')}. Re-run scripts/fetch-rates.mjs or restore the last committed data/rates.json.`);
}
