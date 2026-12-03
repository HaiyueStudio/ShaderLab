import {t} from '../../../shared/dist/views/i18n.js';
import type {CatalogAbortSignal} from './catalog-http';

@NativeClass()
class CatalogDelegate extends NSObject implements NSURLSessionDataDelegate {
  static ObjCProtocols = [NSURLSessionDataDelegate];
  response?: (response: NSURLResponse) => boolean;
  receive?: (data: NSData) => void;
  complete?: (error: NSError | null) => void;

  URLSessionDataTaskDidReceiveResponseCompletionHandler(_session:NSURLSession,_task:NSURLSessionDataTask,response:NSURLResponse,completion:(value:NSURLSessionResponseDisposition)=>void) {
    completion(this.response?.(response)?NSURLSessionResponseDisposition.Allow:NSURLSessionResponseDisposition.Cancel);
  }
  URLSessionDataTaskDidReceiveData(_session:NSURLSession,_task:NSURLSessionDataTask,data:NSData) {
    this.receive?.(data);
  }
  URLSessionTaskDidCompleteWithError(_session:NSURLSession,_task:NSURLSessionTask,error:NSError) {
    this.complete?.(error);
  }
  URLSessionTaskWillPerformHTTPRedirectionNewRequestCompletionHandler(_session:NSURLSession,_task:NSURLSessionTask,_response:NSHTTPURLResponse,_request:NSURLRequest,completion:(request:NSURLRequest)=>void) {
    completion(null as unknown as NSURLRequest);
  }
}

export async function readGitHubCatalogText(url:string,limit:number,signal:CatalogAbortSignal):Promise<string> {
  if(signal.aborted)throw Error('同步已取消。');
  return new Promise((resolve,reject)=>{
    const configuration=NSURLSessionConfiguration.ephemeralSessionConfiguration;
    configuration.timeoutIntervalForRequest=15;
    configuration.timeoutIntervalForResource=15;
    const delegate=CatalogDelegate.new() as CatalogDelegate;
    const session=NSURLSession.sessionWithConfigurationDelegateDelegateQueue(configuration,delegate,NSOperationQueue.mainQueue);
    const request=NSMutableURLRequest.requestWithURL(NSURL.URLWithString(url));
    request.setValueForHTTPHeaderField('Haiyue-ShaderLab','User-Agent');
    request.setValueForHTTPHeaderField(url.startsWith('https://api.github.com/')?'application/vnd.github+json':'text/plain','Accept');
    const task=session.dataTaskWithRequest(request);
    const body=NSMutableData.new();
    let settled=false;
    const finish=(error?:unknown,value?:string)=>{
      if(settled)return;
      settled=true;
      signal.off('abort',abort);
      delete delegate.response;delete delegate.receive;delete delegate.complete;
      session.invalidateAndCancel();
      if(error!==undefined)reject(error);
      else resolve(value!);
    };
    const abort=()=>finish(Error('同步已取消。'));
    delegate.response=response=>{
      const status=(response as NSHTTPURLResponse).statusCode;
      if(status!==200){finish(Error(t('GitHub 读取失败（HTTP {status}）',{status})));return false;}
      if(response.expectedContentLength>limit){finish(Error(t('示例文件或示例库超过大小限制。')));return false;}
      return true;
    };
    delegate.receive=data=>{
      if(data.length>limit-body.length)finish(Error(t('示例文件或示例库超过大小限制。')));
      else body.appendData(data);
    };
    delegate.complete=error=>{
      if(error){finish(Error(error.localizedDescription));return;}
      const text=NSString.alloc().initWithDataEncoding(body,NSUTF8StringEncoding);
      if(!text?.length){finish(Error(t('示例文件内容为空或编码无效。')));return;}
      finish(undefined,String(text));
    };
    signal.on('abort',abort);
    task.resume();
  });
}
