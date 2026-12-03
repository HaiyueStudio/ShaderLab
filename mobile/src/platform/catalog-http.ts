export type CatalogAbortSignal = import('@nativescript/core/abortcontroller').AbortSignal;
export function readGitHubCatalogText(_url: string, _limit: number, _signal: CatalogAbortSignal): Promise<string> {
  return Promise.reject(Error('GitHub 同步需要移动端网络适配器。'));
}
