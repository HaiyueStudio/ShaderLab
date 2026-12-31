import { Application, Dialogs, isAndroid, type View } from '@nativescript/core';
import { transferPath, releaseTransfer } from './temporary';
export type Launch = { file: string } | { id: string } | { action: 'new' | 'learn' };
export function installLaunch(_open: (value: Launch) => void) {}
export async function indexProjects(_items: readonly { id: string; name: string }[]) {
  return true;
}
export function dropFiles(view: View, receive: (file: string) => void) {
  if (!isAndroid || android.os.Build.VERSION.SDK_INT < 24) return () => {};
  const listener = new android.view.View.OnDragListener({
    onDrag(_target: android.view.View, event: android.view.DragEvent) {
      const action = event.getAction();
      if (action === android.view.DragEvent.ACTION_DRAG_STARTED)
        return event.getClipDescription()?.getMimeTypeCount() > 0;
      if (action !== android.view.DragEvent.ACTION_DROP) return true;
      const uri = event.getClipData()?.getItemAt(0)?.getUri();
      if (uri?.getScheme() !== 'content') return false;
      const activity = Application.android.foregroundActivity;
      const grant = activity.requestDragAndDropPermissions(event);
      let file: string | undefined;
      try {
        const resolver = activity.getContentResolver();
        const key = android.provider.OpenableColumns.DISPLAY_NAME;
        const rows = resolver.query(uri, [key], null!, null!, null!);
        let name = '';
        try {
          if (rows?.moveToFirst()) name = rows.getString(rows.getColumnIndexOrThrow(key));
        } finally {
          rows?.close();
        }
        const ext = /\.(glb|gltf|obj|hyshader|png|jpe?g|webp)$/i.exec(name)?.[0];
        if (!ext) throw Error('请拖入 OBJ、glTF、GLB、图片或 .hyshader 工程');
        file = transferPath('drop' + ext);
        const input = resolver.openInputStream(uri);
        if (!input) throw Error('无法读取文件');
        try {
          const output = new java.io.FileOutputStream(file);
          try {
            const bytes = Array.create('byte', 65536);
            let count = 0,
              total = 0;
            while ((count = input.read(bytes)) !== -1) {
              if ((total += count) > 32 * 1024 * 1024) throw Error('拖入文件不能超过 32 MiB');
              output.write(bytes, 0, count);
            }
          } finally {
            output.close();
          }
        } finally {
          input.close();
        }
        receive(file);
        return true;
      } catch (error) {
        if (file) releaseTransfer(file);
        void Dialogs.alert(String(error));
        return false;
      } finally {
        grant?.release();
      }
    },
  });
  const attach = () => view.android?.setOnDragListener(listener);
  const detach = () => view.android?.setOnDragListener(null);
  view.on('loaded', attach);
  view.on('unloaded', detach);
  if (view.isLoaded) attach();
  return () => {
    view.off('loaded', attach);
    view.off('unloaded', detach);
    detach();
  };
}

export const widgetAvailable = () => false;
export function widgetSnapshot(_url?: string) {}
