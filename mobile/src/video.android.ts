import { ImageAsset } from '@nativescript/canvas';
import { File } from '@nativescript/core';
import { cacheDataUrl } from './files';
export class NativeVideo {
    private file: string;
    private decoder: android.media.MediaMetadataRetriever;
    readonly duration: number;
    private frame = -1;
    private width = 1024;
    private height = 1024;
    private bitmap?: android.graphics.Bitmap;
    constructor(url: string, id: string) {
        this.decoder = new android.media.MediaMetadataRetriever();
        let file: string | undefined;
        try {
            file = this.file = cacheDataUrl(url,'shaderlab-video-'+id.replace(/[^a-zA-Z0-9_-]/g,'')+'.mp4');
            this.decoder.setDataSource(file);
            const width=Number(this.decoder.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
            const height=Number(this.decoder.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
            if(width>0&&height>0){
                const scale=Math.min(1,1024/Math.max(width,height));
                this.width=Math.max(1,Math.round(width*scale));
                this.height=Math.max(1,Math.round(height*scale));
            }
            this.duration=Number(this.decoder.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION))/1000;
            if(!Number.isFinite(this.duration)||this.duration<=0)throw Error('视频时长无效');
        } catch(error) {
            try{this.decoder.release();}catch{/* Preserve the original media error. */}
            if(file)void File.fromPath(file).remove().catch(()=>{});
            throw error;
        }
    }
    at(time: number) { const frame = Math.floor(time % this.duration * 12); if (frame === this.frame)
        return null; const bitmap = android.os.Build.VERSION.SDK_INT >= 27 ? this.decoder.getScaledFrameAtTime(Math.round(frame / 12 * 1e6), android.media.MediaMetadataRetriever.OPTION_CLOSEST, this.width, this.height) : this.decoder.getFrameAtTime(Math.round(frame / 12 * 1e6), android.media.MediaMetadataRetriever.OPTION_CLOSEST); if (!bitmap)
        throw Error('无法解码视频帧'); const image = new ImageAsset(); if (!image.loadFromNativeSync(bitmap)) {
        bitmap.recycle();
        throw Error('视频图片加载失败');
    } this.bitmap?.recycle(); this.bitmap = bitmap; this.frame = frame; return image; }
    dispose() {
        try{this.decoder.release();}catch{/* The platform may already have released the decoder. */}
        this.bitmap?.recycle();this.bitmap=undefined;
        void File.fromPath(this.file).remove().catch(()=>{});
    }
}
