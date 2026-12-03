import {t} from '../../../shared/dist/views/i18n.js';
import type {CatalogAbortSignal} from './catalog-http';

interface CatalogRequest {
  start(url:string, accept:string, limit:number):void;
  cancel():void;
}
interface CatalogListener {complete(text:string|null,status:number,error:number):void}
declare const org: {haiyue:{shaderlab:{CatalogHttp:{
  new (listener:CatalogListener):CatalogRequest;
  Listener:new (methods:CatalogListener)=>CatalogListener;
}}}};

export async function readGitHubCatalogText(url:string,limit:number,signal:CatalogAbortSignal):Promise<string> {
  if(signal.aborted)throw Error('同步已取消。');
  return new Promise((resolve,reject)=>{
    const api=org.haiyue.shaderlab.CatalogHttp;
    const request=new api(new api.Listener({complete(text,status,error){
      signal.off('abort',abort);
      if(error===1)reject(Error(t('示例文件或示例库超过大小限制。')));
      else if(error===2)reject(Error(t('示例文件内容为空或编码无效。')));
      else if(status!==200&&status>0)reject(Error(t('GitHub 读取失败（HTTP {status}）',{status})));
      else if(error||text===null)reject(Error(t('无法连接 GitHub，请重试。')));
      else resolve(String(text));
    }}));
    const abort=()=>{signal.off('abort',abort);request.cancel();reject(Error('同步已取消。'));};
    signal.on('abort',abort);
    try {request.start(url,url.startsWith('https://api.github.com/')?'application/vnd.github+json':'text/plain',limit);}
    catch(error){signal.off('abort',abort);reject(error);}
  });
}
