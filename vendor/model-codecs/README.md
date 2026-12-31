# Offline model codecs

The web and NativeScript model workers share these local JavaScript decoders. They do not download code or require WebAssembly at runtime.

| File | Source | Local changes | License |
| --- | --- | --- | --- |
| zip.js | fflate 0.8.4 | ESM bundle limited to unzipSync and its dependencies | LICENSE.fflate |
| mesh.js | meshoptimizer 1.3.0 | JavaScript reference decoder | LICENSE.meshoptimizer |
| draco.js | three 0.160.0, examples/jsm/libs/draco/gltf/draco_decoder.js | ESM export of the Draco decoder factory with Node-specific loading disabled | LICENSE.draco and LICENSE.three |

Only decoder interfaces used by ShaderLab are declared in the adjacent TypeScript declarations. The encoder packages used to create tiny test triangles are not needed at runtime. After updating a decoder, run the compressed geometry and ZIP tests in web/test/spatial.test.mjs and rebuild both mobile bundles.
