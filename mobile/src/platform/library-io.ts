import { File, getFileAccess, isAndroid } from '@nativescript/core';
import { packParts, readPack } from '../library-pack';

// Each native append receives a complete ArrayBuffer. Some bridges ignore view offsets.
export async function writeBundle(file: string, pack: Parameters<typeof packParts>[0]) {
  const { parts, size } = packParts(pack),
    access = getFileAccess();
  let written = 0;
  for (const part of parts) {
    for (let start = 0; start < part.length; start += 1048576) {
      const bytes = part.length <= 1048576 ? part : part.slice(start, start + 1048576);
      if (written === 0) await access.writeBufferAsync(file, bytes);
      else await access.appendBufferAsync(file, bytes);
      written += bytes.byteLength;
    }
  }
  if (File.fromPath(file).size !== size) throw Error('工程包未完整写入');
}

export function readBundle(file: string) {
  const length = File.fromPath(file).size;
  if (isAndroid) {
    const stream = new java.io.FileInputStream(file);
    try {
      const channel = stream.getChannel();
      return readPack(length, (size) => {
        if (!size) return new ArrayBuffer(0);
        const buffer = java.nio.ByteBuffer.allocateDirect(size);
        while (buffer.hasRemaining()) if (channel.read(buffer) <= 0) throw Error('工程包读取不完整');
        buffer.rewind();
        return (ArrayBuffer as unknown as { from(value: java.nio.ByteBuffer): ArrayBuffer }).from(buffer);
      });
    } finally {
      stream.close();
    }
  }
  const handle = NSFileHandle.fileHandleForReadingAtPath(file);
  if (!handle) throw Error('无法读取工程包');
  try {
    return readPack(length, (size) =>
      size ? interop.bufferFromData(handle.readDataOfLength(size)) : new ArrayBuffer(0),
    );
  } finally {
    handle.closeFile();
  }
}
