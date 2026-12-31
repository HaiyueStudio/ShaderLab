import { Application, Dialogs, isAndroid, type View } from '@nativescript/core';
import { copyModel } from './model-job';
import { releaseTransfer } from './temporary';
export type Launch = { file: string } | { id: string } | { action: 'new' | 'learn' };
export function installLaunch(_open: (value: Launch) => void) {}
export async function indexProjects(_items: readonly { id: string; name: string }[]) {
  return true;
}
export function dropFiles(view: View, receive: (file: string) => void) {
  if (!isAndroid || android.os.Build.VERSION.SDK_INT < 24) return () => {};
  let request = 0;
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
        const ext = /\.(glb|gltf|obj|ply|stl|zip|hyshader|png|jpe?g|webp)$/i.exec(name)?.[0];
        if (!ext) throw Error('请拖入 OBJ、glTF、GLB、图片或 .hyshader 工程');
        const id = ++request;
        void copyModel(uri.toString(), 'drop' + ext, () => request === id)
          .then((file) => {
            if (id !== request) {
              releaseTransfer(file);
              return;
            }
            try {
              receive(file);
            } catch (error) {
              releaseTransfer(file);
              throw error;
            }
          })
          .catch((error) => {
            if (id === request) void Dialogs.alert(String(error));
          })
          .finally(() => grant?.release());
        return true;
      } catch (error) {
        grant?.release();
        void Dialogs.alert(String(error));
        return false;
      }
    },
  });
  const attach = () => view.android?.setOnDragListener(listener);
  const detach = () => {
    ++request;
    view.android?.setOnDragListener(null);
  };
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
