/** Bound the time a background thumbnail may attach itself to a saved project. */
export async function captureThumbnail(capture: () => Promise<string>, after: (ms: number, expire: () => void) => () => void): Promise<string | undefined> {
  let cancel = () => {};
  try {
    const deadline = new Promise<undefined>(resolve => { cancel = after(4000, () => resolve(undefined)); });
    return await Promise.race([capture(), deadline]);
  } catch {
    return undefined;
  } finally {
    cancel();
  }
}
