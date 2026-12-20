export function checkWorkerUrls(code) {
  if (/new\s+Worker\s*\(\s*['"`]/.test(code)) {
    throw new Error('Worker entry must use new URL(path, import.meta.url) or an injected Worker instance.');
  }
}
