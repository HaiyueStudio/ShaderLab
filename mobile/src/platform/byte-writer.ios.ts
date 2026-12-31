export function writeBytes(file: string, bytes: Uint8Array) {
  if (
    !NSData.dataWithBytesLength(
      interop.handleof(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
      bytes.byteLength,
    ).writeToFileAtomically(file, true)
  )
    throw Error('文件写入失败');
}
