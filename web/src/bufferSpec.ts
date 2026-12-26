export {targetSpec} from '../../shared/dist/domain/bufferSpec.js'
export function quantiles(times: number[]) {
  const sorted = times.slice().sort((a, b) => a - b);
  return [0.5, 0.95, 0.99].map((v) => sorted[Math.ceil(v * sorted.length) - 1] ?? 0);
}
