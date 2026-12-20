import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative, dirname, sep } from 'node:path';
import ts from 'typescript';
import { pathToFileURL } from 'node:url';
// Existing shader/compiler content is still product code. Native consumes source,
// never Web's generated page artifacts or browser UI/runtime entry points.
const mobileWebSources = new Set(['enginePackage','hyaPackage','gpuProfiler','sound','wgsl','glslProject','sourceProject','sourceConversion','sourceCommon','hlslTypes','channelBindings','shaders','keyboardTexture','examples','tutorialContent','tutorialLabs','glsl']);
export function boundaryViolations(directory) {
const root = resolve(directory), violations = [];
const relativePath = file => relative(root, file).split(sep).join('/');
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = resolve(dir, name);
    if (statSync(file).isDirectory()) { walk(file); continue; }
    if (!/\.[cm]?[jt]s$/.test(file) || file.endsWith('.d.ts')) continue;
    const source = readFileSync(file, 'utf8'), location = relativePath(file);
    // Parse actual imports. Exported source templates are data, not dependencies
    // of shared; regex matching also mistook quoted generated code for imports.
    const imports=[];const visit=node=>{if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier))imports.push(node.moduleSpecifier.text);if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword&&node.arguments[0]&&ts.isStringLiteralLike(node.arguments[0]))imports.push(node.arguments[0].text);ts.forEachChild(node,visit);};visit(ts.createSourceFile(file,source,ts.ScriptTarget.Latest,false,file.endsWith('.ts')?ts.ScriptKind.TS:ts.ScriptKind.JS));
    for (const spec of imports) {
      const shared = location.startsWith('shared/');
      if (spec.startsWith('.')) {
        const target = resolve(dirname(file), spec), targetPath = relativePath(target);
        if (!target.startsWith(root + sep)) violations.push(`${location} imports outside ShaderLab: ${spec}`);
        if (shared && !target.startsWith(resolve(root, 'shared') + sep)) violations.push(`${location} imports a platform adapter: ${spec}`);
        if (location.startsWith('mobile/src/')) {
          if (targetPath.startsWith('web/dist/')) violations.push(`${location} depends on Web build artifacts: ${spec}`);
          if (targetPath.startsWith('web/src/') && !mobileWebSources.has(targetPath.slice(8).replace(/\.js$/, ''))) violations.push(`${location} imports unapproved Web code: ${spec}`);
        }
      } else if (shared && !(location.startsWith('shared/views/') && ['@haiyue/ui/core','@haiyue/ui/portable'].includes(spec))) violations.push(`${location} imports a runtime package: ${spec}`);
      else if (/^@haiyue\/(?:engine|ui)\/(?:src|dist)\//.test(spec)) violations.push(`${location} imports private package implementation: ${spec}`);
    }
  }
}
for (const dir of ['web/src','mobile/src','shared/domain','shared/application','shared/ports','shared/views']) walk(resolve(root, dir));
for (const manifest of ['package.json','web/package.json','mobile/package.json']) {
  const pkg = JSON.parse(readFileSync(resolve(root, manifest)));
  for (const value of Object.values({ ...pkg.dependencies, ...pkg.devDependencies })) {
    // Packed artifacts inside this repository are permitted; sibling checkouts are not.
    if (typeof value === 'string' && value.startsWith('file:')) {
      const target = resolve(dirname(resolve(root, manifest)), value.slice(5));
      if (!target.startsWith(root + sep)) violations.push(`${manifest} uses a sibling checkout dependency`);
    }
  }
}
return violations;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
const violations = boundaryViolations(resolve(import.meta.dirname, '..'));
if (violations.length) throw Error(violations.join('\n'));
console.log('ShaderLab boundaries passed: shared has no platform imports; mobile has no Web build-artifact imports.');
}
