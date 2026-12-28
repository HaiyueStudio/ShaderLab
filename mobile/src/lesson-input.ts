import type { KeyboardState } from '../../web/src/keyboardTexture.js';
// Frame zero clears the keyboard. Include held, released, toggled and reset states.
export function previewKeys(keys: Pick<KeyboardState, 'down' | 'up'>, frame: number) {
  if (frame === 1) {
    keys.down(39);
    keys.down(65);
  }
  if (frame === 6) keys.up(65);
  if (frame === 17) keys.down(32);
  if (frame === 19) keys.up(32);
  if (frame === 20) {
    keys.up(39);
    keys.down(38);
  }
  if (frame === 28) keys.down(82);
  if (frame === 29) keys.up(82);
  if (frame === 45) {
    keys.up(38);
    keys.down(37);
    keys.down(32);
  }
  if (frame === 48) keys.up(32);
  if (frame === 60) keys.up(37);
}
