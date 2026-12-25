/** Shadertoy: 256 keys, rows held / pressed this frame / toggle, bottom-left origin. */
export class KeyboardState {
  private revision = 0;
  /** Changes whenever the uploaded held/pressed/toggle state changes. */
  get version() { return this.revision; }
  private held = new Uint8Array(256);
  private hasPress = false;
  private pressed = new Uint8Array(256);
  private toggled = new Uint8Array(256);
  down(key: number) {
    if (!Number.isInteger(key) || key < 0 || key > 255 || this.held[key]) return false;
    this.held[key] = 1; this.pressed[key] = 1; this.hasPress = true; this.toggled[key] = this.toggled[key]! ^ 1; this.revision++; return true;
  }
  up(key: number) { if (!this.held[key]) return false; this.held[key] = 0; this.revision++; return true; }
  release() { this.hasPress = false; this.held.fill(0); this.pressed.fill(0); this.revision++; }
  reset() { this.release(); this.toggled.fill(0); }
  endFrame() {
    if (!this.hasPress) return false;
    this.hasPress = false;
    this.pressed.fill(0);
    this.revision++;
    return true;
  }
  heldKeys(){const keys:number[]=[];this.held.forEach((value,i)=>{if(value)keys.push(i)});return keys;}
  // Three 256-bit rows per sample. The recording cap is 18,000 samples.
  snapshot() {
    const bits = new Uint8Array(96);
    [this.held, this.pressed, this.toggled].forEach((row, y) => {
      for (let i = 0; i < 256; i++) if (row[i]) {
        const offset = y * 32 + (i >> 3);
        bits[offset] = bits[offset]! | (1 << (i & 7));
      }
    });
    return bits;
  }
  restore(bits: Uint8Array, crossed: readonly {keyboard: Uint8Array}[], start: number, end: number) {
    const presses = bits.slice(32, 64);
    for (let i = start; i < end; i++) {
      const frame = crossed[i]!.keyboard;
      for (let b = 0; b < 32; b++) presses[b] = presses[b]! | frame[32 + b]!;
    }
    this.hasPress = presses.some(Boolean);
    let changed = false;
    [this.held, this.pressed, this.toggled].forEach((row, y) => {
      const data = y === 1 ? presses : bits;
      const offset = y === 2 ? 64 : 0;
      for (let i = 0; i < 256; i++) {
        const value = (data[offset + (i >> 3)]! >> (i & 7)) & 1;
        if (row[i] !== value) { row[i] = value; changed = true; }
      }
    });
    if (changed) this.revision++;
  }
  pixels() {
    const data = new Uint8Array(256 * 3 * 4);
    // GPU uploads start at the top; channel() and translated texelFetch use bottom-left.
    [this.toggled, this.pressed, this.held].forEach((row, y) => row.forEach((v, x) => {
      const offset = (y * 256 + x) * 4;
      data.fill(v * 255, offset, offset + 3); data[offset + 3] = 255;
    }));
    return data;
  }
}
export function keyboardCode(event: Pick<KeyboardEvent, 'code' | 'keyCode'>): number {
  if (/^Key[A-Z]$/.test(event.code)) return event.code.charCodeAt(3);
  if (/^Digit[0-9]$/.test(event.code)) return event.code.charCodeAt(5);
  const special: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13, ShiftLeft: 16, ShiftRight: 16,
    ControlLeft: 17, ControlRight: 17, AltLeft: 18, AltRight: 18, Escape: 27, Space: 32,
    PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 };
  return special[event.code] ?? event.keyCode;
}
