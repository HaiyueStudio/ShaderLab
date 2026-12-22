import {spawnSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {prepare,app,require} from './prepare.mjs';
import {patchCanvasAndroid} from './patch-canvas-android.mjs';
import {verifyIOSIcons} from './verify-ios-icons.mjs';
import {verifyIOSLocalizations} from './verify-ios-localizations.mjs';
import {patchCanvasIOS} from './patch-canvas-ios.mjs';
const [action='build',platform='android',...args]=process.argv.slice(2);
const profile=path.join(app,'.ns-profile');mkdirSync(profile,{recursive:true});
if (action === '--version') {
  const result = spawnSync(process.execPath, [require.resolve('nativescript/bin/tns'), '--version', '--profileDir', profile, '--disableAnalytics'], {cwd:app,stdio:'inherit'});
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
if(!['build','run','prepare'].includes(action)||!['android','ios'].includes(platform))throw Error('Use build|run|prepare android|ios');
if(platform==='ios'&&process.platform!=='darwin')throw Error('iOS 原生编译需要 macOS + Xcode。Windows 可执行 npm run bundle:ios 验证代码与资源。');
if(platform==='android'&&(!process.env.ANDROID_HOME||!process.env.JAVA_HOME))throw Error('请设置 ANDROID_HOME（Android SDK 35）和 JAVA_HOME（JDK 21）。');
await prepare();
if(platform==='android')console.log('Canvas Android lifetime patch:',await patchCanvasAndroid());
else console.log('Canvas iOS lifetime patch:',patchCanvasIOS());
const command=[require.resolve('nativescript/bin/tns'),action,platform,...args,'--profileDir',profile,'--disableAnalytics'];
const result=platform==='ios'?spawnSync('bundle',['exec',process.execPath,...command],{cwd:app,stdio:'inherit',env:{...process.env,BUNDLE_GEMFILE:path.join(app,'Gemfile')}}):spawnSync(process.execPath,command,{cwd:app,stdio:'inherit'});
if(result.error)throw result.error;
if(result.status===0&&platform==='ios'&&action==='build'&&args.includes('--for-device')){
 const built=path.join(app,'platforms/ios/build',args.includes('--release')?'Release-iphoneos':'Debug-iphoneos','ShaderLab.xcarchive/Products/Applications/ShaderLab.app');
 verifyIOSIcons(built);verifyIOSLocalizations(built);
}
process.exit(result.status??1);
