import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createProject} from '../../shared/dist/domain/model.js';
import {stageShaderLabPages} from '../../scripts/shaderlab-pages.mjs';
import {
  EXAMPLE_CATALOG_LIMITS, OFFICIAL_EXAMPLE_CATALOG, OFFICIAL_EXAMPLE_REPOSITORY, createExampleContribution, exampleUpdatedAt,
  githubExampleSource, parseExampleCatalog,
  readExampleCatalog, syncGitHubExamples, validateGitHubExampleSnapshot
} from '../../shared/dist/domain/exampleCatalog.js';

const version = 'a'.repeat(40), newer = 'b'.repeat(40);
const sample = createProject('Waves', {ids:{next:()=> 'waves'},clock:{nowISO:()=> '2026-01-01T00:00:00Z'}});
const manifest = (examples = [{id:'waves', path:'patterns/waves.hyshader', category:'Patterns'}]) =>
  JSON.stringify({format:'shaderlab-examples',version:1,examples});

test('relative catalog and project paths resolve from the manifest directory', async () => {
  const requests = [];
  const found = await readExampleCatalog('./examples/featured/index.json', async (path, limit) => {
    requests.push({path,limit});
    return requests.length === 1 ? manifest() : JSON.stringify(sample);
  });
  assert.deepEqual(requests,[
    {path:'examples/featured/index.json',limit:EXAMPLE_CATALOG_LIMITS.indexBytes},
    {path:'examples/featured/patterns/waves.hyshader',limit:EXAMPLE_CATALOG_LIMITS.projectBytes}
  ]);
  assert.deepEqual(found, [{id:'waves',path:'patterns/waves.hyshader',category:'Patterns',project:sample}]);
});

test('remote manifest cannot turn its project reads into arbitrary URL or escaped path reads', async () => {
  for (const path of ['../waves.hyshader','/%2e%2e/waves.hyshader','https://other.invalid/waves.hyshader','project.hyshader?t=10','asset.js','foo\\waves.hyshader']) {
    assert.throws(() => parseExampleCatalog(manifest([{id:'waves',path}])));
  }
  assert.throws(() => parseExampleCatalog(manifest([{id:'same',path:'a.hyshader'},{id:'same',path:'b.hyshader'}])));
  assert.throws(() => parseExampleCatalog(manifest([{id:'one',path:'a.hyshader'},{id:'two',path:'a.hyshader'}])));
  assert.throws(() => githubExampleSource('https://github.com.other.invalid/owner/repo'));
  assert.throws(() => githubExampleSource('https://github.com/owner/repo/tree/main/examples'));
  await assert.rejects(readExampleCatalog('../index.json', () => assert.fail('Invalid index path should not be fetched')));
});

test('GitHub sync pins all reads to one commit and skips file downloads when the ref is unchanged', async () => {
  const source = githubExampleSource('https://github.com/Haiyue/Examples.git/', 'release/public');
  const reads = [];
  const read = async path => {
    reads.push(path);
    if (path.includes('api.github.com')) return JSON.stringify([{sha:version}]);
    if (path.endsWith('/index.json')) return manifest();
    return JSON.stringify(sample);
  };
  const result = await syncGitHubExamples(source,read);
  assert.deepEqual(reads,[
    'https://api.github.com/repos/haiyue/examples/commits?per_page=1&sha=release%2Fpublic',
    'https://raw.githubusercontent.com/haiyue/examples/'+version+'/examples/index.json',
    'https://raw.githubusercontent.com/haiyue/examples/'+version+'/examples/patterns/waves.hyshader'
  ]);
  assert.deepEqual(validateGitHubExampleSnapshot(JSON.parse(JSON.stringify(result))), result);
  reads.length = 0;
  assert.equal(await syncGitHubExamples(source,read,result), result);
  assert.equal(reads.length,1);
});

test('a bad new GitHub revision rejects the whole update and does not touch the old offline snapshot', async () => {
  const source = githubExampleSource('owner/repo','','catalog/index.json');
  const previous = {source,commit:version,examples:[{id:'waves',path:'old.hyshader',project:sample}]};
  const frozen = structuredClone(previous);
  await assert.rejects(syncGitHubExamples(source, async path => {
    if (path.includes('api.github.com')) return JSON.stringify([{sha:newer}]);
    assert.match(path,new RegExp(newer+'/catalog/'));
    if (path.endsWith('/index.json')) return manifest([{id:'good',path:'good.hyshader'},{id:'bad',path:'bad.hyshader'}]);
    return path.endsWith('/good.hyshader') ? JSON.stringify(sample) : 'not a project';
  }, previous), /bad\.hyshader/);
  assert.deepEqual(previous, frozen);
});

test('example limits are also enforced if a reader fails to apply its response limit', async () => {
  const tooLarge='x'.repeat(EXAMPLE_CATALOG_LIMITS.projectBytes+1);
  await assert.rejects(readExampleCatalog('index.json', async path =>
    path==='index.json' ? manifest() : tooLarge), /大小限制/);
});

test('a single contribution on the merged commit becomes an official example with credit', async () => {
  const local = {...sample,library:{favorite:true,folder:'Private workspace',tags:['mine']}};
  const submission = createExampleContribution(local,{author:' 小海 ',category:' Patterns ',updatedAt:'2026-05-12'});
  assert.equal(submission.filename,'shader-waves.example.json');
  assert.equal(JSON.parse(submission.text).project.library,undefined);
  assert.equal(local.library.folder,'Private workspace');
  const source=githubExampleSource(OFFICIAL_EXAMPLE_REPOSITORY);
  assert.equal(source.catalog,OFFICIAL_EXAMPLE_CATALOG);
  const base='https://raw.githubusercontent.com/'+source.repository+'/'+version+'/web/examples/';
  const index=JSON.stringify({format:'shaderlab-examples',version:1,contributions:'contributions',examples:[]});
  const files=new Map([
    ['https://api.github.com/repos/'+source.repository+'/commits?per_page=1',JSON.stringify([{sha:version}])],
    [base+'index.json',index],
    ['https://api.github.com/repos/'+source.repository+'/contents/web/examples/contributions?ref='+version,
      JSON.stringify([{type:'file',name:submission.filename},{type:'file',name:'.gitkeep'}])],
    [base+'contributions/'+submission.filename,submission.text],
  ]);
  const result=await syncGitHubExamples(source,async url=>{assert.ok(files.has(url),url);return files.get(url);});
  assert.deepEqual(result.examples,[{id:'shader-waves',path:'contributions/shader-waves.hyshader',author:'小海',
    category:'Patterns',updatedAt:'2026-05-12',project:sample}]);
  assert.deepEqual(validateGitHubExampleSnapshot(JSON.parse(JSON.stringify(result))),result);
});

test('submission records validate dates, public credit and publishing paths',async()=>{
  const filename='shader-waves.example.json';
  const base=JSON.stringify({format:'shaderlab-examples',version:1,contributions:'contributions',examples:[]});
  assert.equal(exampleUpdatedAt({id:'legacy',path:'legacy.hyshader',project:sample}),'2026-01-01');
  assert.throws(()=>createExampleContribution(sample,{author:' ',category:'',updatedAt:'2026-01-01'}),/作者名称/);
  assert.throws(()=>createExampleContribution(sample,{author:'Sea',category:'',updatedAt:'2026-02-30'}),/YYYY-MM-DD/);
  const read=async path=>path==='index.json'?base:assert.fail('Invalid listing must be rejected before reading projects');
  for(const names of [['../'+filename],[filename,filename],Array(33).fill(filename)]){
    await assert.rejects(readExampleCatalog('index.json',read,async()=>names));
  }
});

test('staging publishes a merged submission as a plain .hyshader with manifest metadata',async()=>{
  const root=await mkdtemp(join(tmpdir(),'shaderlab-contribution-'));
  try {
    const source=join(root,'examples'),folder=join(source,'contributions');
    await mkdir(folder,{recursive:true});
    await mkdir(join(root,'app-dist'));
    await writeFile(join(root,'app-dist','index.html'),'existing application');
    await writeFile(join(source,'index.json'),JSON.stringify({format:'shaderlab-examples',version:1,contributions:'contributions',examples:[]}));
    const submission=createExampleContribution(sample,{author:'Sea',category:'Patterns',updatedAt:'2026-05-12'});
    await writeFile(join(folder,submission.filename),submission.text);
    await stageShaderLabPages(root,'app-dist');
    const out=join(root,'pages-dist');
    const result=await readExampleCatalog('examples/index.json',path=>readFile(join(out,path),'utf8'));
    assert.deepEqual(result,[{id:'shader-waves',path:'contributions/shader-waves.hyshader',author:'Sea',category:'Patterns',updatedAt:'2026-05-12',project:sample}]);
    assert.equal(await readFile(join(source,'contributions',submission.filename),'utf8'),submission.text);
    await assert.rejects(readFile(join(out,'examples','contributions',submission.filename)),{code:'ENOENT'});
  } finally {await rm(root,{recursive:true,force:true});}
});
