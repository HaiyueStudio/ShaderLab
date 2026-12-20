import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const slangRoot = new URL('../vendor/slang-2026.19/', import.meta.url);

export const compilerWasm = {
  'naga-wasm/naga_bg.wasm': fileURLToPath(import.meta.resolve('naga-wasm/naga_bg.wasm')),
  'shaderlab:slang-wasm': fileURLToPath(new URL('slang-wasm.wasm', slangRoot)),
};

export function compilerLicenses() {
  const notices = ['LICENSE', ...['LICENSES', 'third-party-notices'].flatMap(dir =>
    readdirSync(new URL(dir + '/', slangRoot)).map(name => dir + '/' + name))];
  return [
    ...['LICENSE.txt', 'ThirdPartyNoticeText.txt'].map(name => ({
      fileName: 'licenses/typescript/' + name,
      source: readFileSync(new URL(import.meta.resolve('typescript/' + name))),
    })),
    ...notices.map(name => ({
      fileName: 'licenses/slang/' + name,
      source: readFileSync(new URL(name, slangRoot)),
    })),
  ];
}
