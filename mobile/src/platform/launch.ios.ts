/// <reference types="@nativescript/types-ios/lib/ios/objc-x86_64/objc!CoreSpotlight" />
import { Application, ApplicationSettings, Dialogs, File, path, type View } from '@nativescript/core';
import { transferPath, releaseTransfer } from './temporary';
import type { Launch } from './launch';
const domain = 'studio.haiyue.shaderlab.works';
function copy(url: NSURL) {
  if (!url.fileURL || !url.path) throw Error('只支持本地文件');
  const access = url.startAccessingSecurityScopedResource();
  try {
    const source = File.fromPath(url.path);
    if (/\.(obj|glb|gltf|stl|ply|zip)$/i.test(url.lastPathComponent)&&source.size>32*1024*1024) throw Error('模型最大 32 MiB');
    if (!source.size || source.size > 128 * 1024 * 1024) throw Error('文件为空或超过 128 MiB');
    const file = transferPath(url.lastPathComponent);
    try {
      if (!NSFileManager.defaultManager.copyItemAtPathToPathError(url.path, file)) throw Error('复制文件失败');
      return file;
    } catch (e) {
      releaseTransfer(file);
      throw e;
    }
  } finally {
    if (access) url.stopAccessingSecurityScopedResource();
  }
}
export function installLaunch(open: (value: Launch) => void) {
  const retry = () => {
    if (
      !ApplicationSettings.getBoolean('shaderlab.spotlight', false) &&
      ApplicationSettings.getBoolean(pendingKey, false)
    )
      void indexProjects([]);
  };
  Application.on(Application.launchEvent, retry);
  Application.on(Application.resumeEvent, retry);
  const intent = () => {
    const prefs = NSUserDefaults.standardUserDefaults;
    const key = 'studio.shaderlab.pendingIntent',
      action = prefs.stringForKey(key);
    if (action === 'new' || action === 'learn') {
      prefs.removeObjectForKey(key);
      open({ action });
    }
  };
  NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(
    'ShaderLabIntentReady',
    null as unknown as NSObject,
    NSOperationQueue.mainQueue,
    intent,
  );
  Application.on(Application.resumeEvent, intent);
  Application.on(Application.launchEvent, intent);
  Application.ios.addDelegateHandler('applicationOpenURLOptions', (_app, url) => {
    if (!url.fileURL || url.pathExtension?.toLowerCase() !== 'hyshader') return false;
    try {
      open({ file: copy(url) });
      return true;
    } catch (e) {
      setTimeout(() => void Dialogs.alert(String(e)), 300);
      return false;
    }
  });
  Application.ios.addDelegateHandler('applicationPerformActionForShortcutItemCompletionHandler', (_app, item, done) => {
    if (item.type === 'new' || item.type === 'learn') {
      open({ action: item.type });
      done(true);
    } else done(false);
  });
  Application.ios.addDelegateHandler('applicationContinueUserActivityRestorationHandler', (_app, activity) => {
    if (typeof CSSearchableItemActionType === 'undefined' || activity.activityType !== CSSearchableItemActionType)
      return false;
    const value = activity.userInfo?.objectForKey(CSSearchableItemActivityIdentifier);
    if (!value || !String(value).startsWith(domain + ':')) return false;
    open({ id: String(value).slice(domain.length + 1) });
    return true;
  });
  Application.on(Application.launchEvent, () => {
    UIApplication.sharedApplication.shortcutItems = NSArray.arrayWithArray([
      UIApplicationShortcutItem.alloc().initWithTypeLocalizedTitle('new', '新建 Shader'),
      UIApplicationShortcutItem.alloc().initWithTypeLocalizedTitle('learn', '继续学习'),
    ]);
  });
}
const pendingKey = 'shaderlab.spotlight.pendingRemoval';
let signature = '',
  chain = Promise.resolve(true);
type Work = { id: string; name: string };
export function indexProjects(items: readonly Work[]): Promise<boolean> {
  const enabled = ApplicationSettings.getBoolean('shaderlab.spotlight', false);
  const list = enabled ? items.map(({ id, name }) => ({ id, name })) : [];
  const key = JSON.stringify([enabled, list]);
  if (signature === key) return chain;
  if (!enabled) ApplicationSettings.setBoolean(pendingKey, true);
  signature = key;
  chain = chain
    .then(async () => {
      if (signature !== key) return false;
      if (typeof CSSearchableIndex === 'undefined' || !CSSearchableIndex.isIndexingAvailable())
        throw Error('系统索引暂不可用');
      await replaceIndex(list);
      if (signature === key) ApplicationSettings.remove(pendingKey);
      return true;
    })
    .catch(() => {
      if (signature === key) signature = '';
      return false;
    });
  return chain;
}
function replaceIndex(list: Work[]) {
  return new Promise<void>((ok, fail) => {
    const index = CSSearchableIndex.defaultSearchableIndex();
    index.deleteSearchableItemsWithDomainIdentifiersCompletionHandler([domain], (e) => {
      if (e) return fail(e);
      if (!list.length || !ApplicationSettings.getBoolean('shaderlab.spotlight', false)) return ok();
      try {
        const native = list.map((v) => {
          const data = CSSearchableItemAttributeSet.alloc().initWithItemContentType('public.json');
          data.title = v.name;
          data.contentDescription = 'ShaderLab';
          return CSSearchableItem.alloc().initWithUniqueIdentifierDomainIdentifierAttributeSet(
            domain + ':' + v.id,
            domain,
            data,
          );
        });
        index.indexSearchableItemsCompletionHandler(native, (error) => (error ? fail(error) : ok()));
      } catch (error) {
        fail(error);
      }
    });
  });
}
@NativeClass()
class Drop extends NSObject implements UIDropInteractionDelegate {
  static ObjCProtocols = [UIDropInteractionDelegate];
  receive?: (file: string) => void;
  dropInteractionCanHandleSession(_i: UIDropInteraction, s: UIDropSession) {
    return !!s.items.firstObject?.itemProvider.hasItemConformingToTypeIdentifier('public.data');
  }
  dropInteractionSessionDidUpdate(_i: UIDropInteraction, _s: UIDropSession) {
    return UIDropProposal.alloc().initWithDropOperation(UIDropOperation.Copy);
  }
  dropInteractionPerformDrop(_i: UIDropInteraction, s: UIDropSession) {
    const provider = s.items.firstObject?.itemProvider;
    if (!provider) return;
    const kind = provider.registeredTypeIdentifiers.firstObject;
    if (!kind) return;
    provider.loadFileRepresentationForTypeIdentifierCompletionHandler(kind, (url: NSURL, err: NSError) => {
      if (!this.receive) return;
      try {
        if (err || !url) throw Error('无法导入拖入的文件');
        const file = copy(url);
        setTimeout(() => (this.receive ? this.receive(file) : releaseTransfer(file)), 0);
      } catch (e) {
        setTimeout(() => void Dialogs.alert(String(e)), 0);
      }
    });
  }
}
export function dropFiles(view: View, receive: (file: string) => void) {
  const d = Drop.new() as Drop;
  d.receive = receive;
  const interaction = UIDropInteraction.alloc().initWithDelegate(d);
  const attach = () => {
    (view.ios as UIView)?.addInteraction(interaction);
  };
  const detach = () => {
    (view.ios as UIView)?.removeInteraction(interaction);
  };
  view.on('loaded', attach);
  view.on('unloaded', detach);
  return () => {
    d.receive = undefined;
    view.off('loaded', attach);
    view.off('unloaded', detach);
    detach();
  };
}

const group = () =>
  NSFileManager.defaultManager.containerURLForSecurityApplicationGroupIdentifier('group.studio.haiyue.shaderlab');
export const widgetAvailable = () => !!group();
export function widgetSnapshot(url?: string) {
  const directory = group();
  if (!directory) throw Error('此版本未启用桌面小组件');
  const target = path.join(directory.path, 'snapshot.png');
  if (!url) {
    if (File.exists(target)) File.fromPath(target).removeSync();
    return;
  }
  const data = NSData.alloc().initWithBase64EncodedStringOptions(
    url.slice(url.indexOf(',') + 1),
    0 as NSDataBase64DecodingOptions,
  );
  if (!data?.writeToFileAtomically(target, true)) throw Error('快照保存失败');
}
