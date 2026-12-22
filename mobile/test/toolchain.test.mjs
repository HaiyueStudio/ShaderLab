import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const require = createRequire(import.meta.url);
const cli = createRequire(require.resolve('nativescript/package.json'));

test('Native bridge and app resolve one Core and UI runtime', () => {
  const bridge = createRequire(require.resolve('@haiyue/native'));
  for (const name of ['@nativescript/core/package.json', '@haiyue/ui/package.json']) {
    assert.equal(bridge.resolve(name), require.resolve(name), name);
  }
  assert.equal(require('@nativescript/core/package.json').version, require('../package.json').dependencies['@nativescript/core']);
});

test('NativeScript can check a project and its working tree through the simple-git v4 adapter', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'shaderlab-native-git-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  execFileSync('git', ['init','--quiet',dir]);
  const git = cli('simple-git').default(dir);
  assert.equal(await git.checkIsRepo(),true);
  assert.equal((await git.status()).isClean(),true);
  writeFileSync(join(dir,'example.txt'),'test');
  assert.equal((await git.status()).isClean(),false);
});

test('the selector parser resolved by NativeScript can read both mobile stylesheets', () => {
  const core = createRequire(require.resolve('@nativescript/core/package.json'));
  const {parse} = core('css-what');
  for (const name of ['app','editor']) {
    const sheet=readFileSync(new URL('../src/'+name+'.css',import.meta.url),'utf8');
    const rules=sheet.replace(/\/\*[\s\S]*?\*\//g,'').replace(/@import[^;]*;/g,'').split('}');
    for(const rule of rules) {
      const selector=rule.split('{')[0].trim();
      if(selector)assert.ok(parse(selector).length>0,selector);
    }
  }
});

test('the NativeScript CSS loader preserves imports, selectors and declarations', () => {
  const loader = require('@nativescript/webpack/dist/loaders/css2json-loader').default;
  const sheet = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
  let output;
  loader.call({getOptions:()=>({}), callback(error, code) {
    assert.ifError(error);
    output = code;
  }}, sheet);
  assert.match(output, /require\(".*editor\.css"\)/);
  const ast = JSON.parse(output.match(/const ___CSS2JSON_LOADER_EXPORT___ = (.*)/)[1]);
  const page = ast.stylesheet.rules.find(rule => rule.selectors?.includes('Page'));
  assert.ok(page.declarations.some(d => d.property === 'background-color' && d.value === '#101318'));
});

test('CLI can round-trip Apple metadata and load Info.plist through simple-plist', () => {
  const plist = cli('plist');
  const info = fileURLToPath(new URL('../App_Resources/iOS/Info.plist', import.meta.url));
  const data = plist.parse(readFileSync(info,'utf8'));
  assert.ok(data.CFBundleLocalizations.length > 0);
  assert.deepEqual(plist.parse(plist.build(data)), data);
  assert.deepEqual(cli('simple-plist').readFileSync(info), data);
  for (const consumer of ['ios-sim-portable','ios-mobileprovision-finder']) {
    const read = createRequire(cli.resolve(consumer))('plist').parse;
    assert.deepEqual(read(plist.build(data)), data, consumer);
  }
});

test('CLI image generation supports the Jimp operations used by NativeScript', async () => {
  const {Jimp, rgbaToInt, cssColorToHex} = cli('jimp');
  const dir = mkdtempSync(join(tmpdir(), 'shaderlab-cli-image-'));
  try {
    const file = join(dir,'icon.png');
    const image = new Jimp({width:8, height:8, color:cssColorToHex('#ffffff')});
    const overlay = new Jimp({width:4, height:4, color:rgbaToInt(128,64,32,255)});
    await image.composite(overlay,2,2).write(file);
    const scaled = (await Jimp.read(file)).scaleToFit({w:4,h:4});
    assert.deepEqual([scaled.width,scaled.height], [4,4]);
    assert.notEqual(scaled.getPixelColor(2,2),scaled.getPixelColor(0,0));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('CLI reads a local package, extracts it with tar and matches its files offline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'shaderlab-cli-package-'));
  try {
    const pkg = fileURLToPath(new URL('../../vendor/haiyue-animation-spec-0.3.0.tgz', import.meta.url));
    const pacote = cli('pacote'), tar = cli('tar');
    const options = {cache:join(dir,'cache'), offline:true, Arborist:cli('@npmcli/arborist').Arborist};
    const manifest = await pacote.manifest(pkg,options);
    assert.equal(manifest.name,'@haiyue/animation-spec');
    const source = await pacote.tarball(pkg,options);
    await pipeline(Readable.from([source]), tar.x({strip:1,C:dir}));
    assert.equal(JSON.parse(readFileSync(join(dir,'package.json'),'utf8')).version,manifest.version);
    const extracted = join(dir,'extracted');
    await pacote.extract(pkg,extracted,options);
    const packed = await pacote.tarball(extracted,{...options,ignoreScripts:true});
    const roundTrip = join(dir,'round-trip');
    const archive = join(dir,'repacked.tgz');
    writeFileSync(archive,packed);
    await pacote.extract(archive,roundTrip,options);
    assert.equal(JSON.parse(readFileSync(join(roundTrip,'package.json'),'utf8')).name,manifest.name);
    await assert.rejects(pipeline(Readable.from([Buffer.from('invalid archive')]),tar.x({cwd:dir,strict:true})));
    const {match,minimatch} = cli('minimatch');
    assert.ok(minimatch('src/app.ts','**/*.ts'));
    assert.deepEqual(match(['package.json','README.md'],'*.json'),['package.json']);
    const cache = createRequire(createRequire(cli.resolve('pacote')).resolve('cacache'));
    const {glob} = cache('glob');
    assert.deepEqual(await glob('*.json',{cwd:dir}),['package.json']);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
