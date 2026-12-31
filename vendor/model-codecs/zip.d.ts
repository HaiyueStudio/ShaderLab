export function unzipSync(data:Uint8Array,options:{filter:(entry:{name:string;originalSize:number})=>boolean}):Record<string,Uint8Array>;
