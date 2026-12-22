// NativeScript 9, pacote 22 and node-gyp 12 use the tar 7 streaming API.
// Keep all archive parsing, filtering and filesystem checks in upstream tar.
const {Duplex, Readable} = require('node:stream');
const {finished} = require('node:stream/promises');
const tar = require('tar-v8');

function extract(options = {}, files) {
  if (options.file || options.f || options.input != null) return tar.extract(options, files);
  const sink = Duplex.from(async source => {
    const stream = Readable.from(source, {objectMode:false});
    try {
      const input = stream.iterator({destroyOnReturn:false});
      await tar.extract({...options, input}, files);
      // The archive can end before the download. Drain through the checksum.
      await finished(stream.resume());
    } finally {
      stream.destroy();
    }
  });
  // pacote waits for 'end', NativeScript and node-gyp wait for 'finish'.
  sink.once('finish', () => sink.emit('end'));
  return sink;
}

function create(options = {}, files) {
  const result = tar.create(options, files);
  return options.file || options.f ? result : Readable.fromWeb(result);
}

module.exports = {...tar, create, c:create, extract, x:extract};
