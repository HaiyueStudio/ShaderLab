export function writeBytes(file: string, bytes: Uint8Array) {
  const native = java.nio.ByteBuffer.allocateDirect(bytes.byteLength);
  new Uint8Array(
    (
      ArrayBuffer as unknown as {
        from(b: java.nio.ByteBuffer): ArrayBuffer;
      }
    ).from(native),
  ).set(bytes);
  const stream = new java.io.FileOutputStream(file);
  try {
    while (native.hasRemaining()) stream.getChannel().write(native);
  } finally {
    stream.close();
  }
}
