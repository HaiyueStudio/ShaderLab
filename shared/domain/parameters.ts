/** Eight stable vec4 slots are shared by WGSL, GLSL and HLSL as iParams[0…7]. */
export type ParameterValue = number | boolean | string;
export type ControlKind='vec2'|'vec3'|'vec4'|'angle'|'direction'|'enum'|'gradient';
export type Ease='linear'|'smooth'|'in'|'out'|'hold'|'bezier';
export interface ShaderParameter { unit?:string; mapping?:"square"|"sqrt"; visibleIf?:{slot:number;value:boolean}; repeat?:"cycle"|"mirror";driver?:{slot:number;gain:number;bias:number}; control?:{type:ControlKind;slots:number[];labels?:string[]}; slot:number; name:string; kind:'float'|'color'|'bool'; value:ParameterValue; initial:ParameterValue; min?:number; max?:number; step?:number; group?:string; keys?:{time:number;value:ParameterValue;ease?:Ease;curve?:[number,number,number,number]}[] }
export interface ParameterPreset { name:string; values:Record<string,ParameterValue> }
export const PARAMETER_SLOTS=8, FRAME_FLOATS=68, FRAME_BYTES=FRAME_FLOATS*4;
export function validateParameters(parameters:unknown,presets:unknown){
 const assert=(v:unknown,m:string)=>{if(!v)throw Error(m);};
 assert(parameters===undefined||Array.isArray(parameters)&&parameters.length<=8,'最多定义 8 个参数。');
 const slots=new Set<number>();
 for(const p of (parameters??[]) as ShaderParameter[]){
  assert(p&&Number.isInteger(p.slot)&&p.slot>=0&&p.slot<8&&!slots.has(p.slot),'参数槽位无效或重复。');slots.add(p.slot);
  assert(typeof p.name==='string'&&p.name.trim()&&p.name.length<=60,'参数名称长度须为 1–60。');
  assert(['float','color','bool'].includes(p.kind),'参数类型无效。');
  if(p.kind==='float')assert([p.min,p.max,p.step].every(v=>typeof v==='number'&&Number.isFinite(v))&&p.min!<p.max!&&p.step!>0,'参数范围无效。');
  assert(p.group===undefined||typeof p.group==='string'&&p.group.length<=60,'参数分组无效');
  assert(p.unit===undefined||(p.kind==='float'&&typeof p.unit==='string'&&p.unit.length<=16),'参数单位无效');
  assert(p.mapping===undefined||(p.kind==='float'&&['square','sqrt'].includes(p.mapping)),'参数映射无效');
  const condition=p.visibleIf;
  assert(condition===undefined||(condition&&typeof condition.value==='boolean'&&p.kind!=='bool'&&(parameters as ShaderParameter[]).some(q=>q?.kind==='bool'&&q.slot===condition.slot)),'显示条件须引用开关');
  assert(p.repeat===undefined||p.repeat==='cycle'||p.repeat==='mirror','无效循环模式')
  const d=p.driver
  assert(d===undefined||(d&&p.kind==='float'&&[d.bias,d.gain].every(n=>Number.isFinite(n)&&Number.isFinite(Math.fround(n)))&&(parameters as ShaderParameter[]).some(v=>v?.slot===d.slot&&v.kind==='float'&&!v.driver)),'驱动源须为未被驱动的数值参数')
  assert(p.keys===undefined||Array.isArray(p.keys)&&p.keys.length<=64&&p.keys.every((k,i,all)=>k&&(k.ease===undefined||['linear','smooth','in','out','hold','bezier'].includes(k.ease))&&(k.curve===undefined||(Array.isArray(k.curve)&&k.curve.length===4&&k.curve.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))&&Number.isFinite(k.time)&&k.time>=0&&k.time<=3600&&(!i||k.time-all[i-1]!.time>=0.001)&&validValue(p,k.value)&&Number.isFinite(Math.fround(Number(k.value)||0))),'关键帧无效或超出参数范围');
  for(const v of [p.value,p.initial])assert(validValue(p,v),'参数数值无效。');
 }
 for(const p of (parameters??[]) as ShaderParameter[]){
   const c=p.control;if(!c)continue;
   const length={vec2:2,vec3:3,vec4:4,angle:1,direction:3,enum:1,gradient:2}[c.type];
   assert(!!length&&Array.isArray(c.slots)&&c.slots.length===length&&c.slots[0]===p.slot&&new Set(c.slots).size===length&&c.slots.every(n=>(parameters as ShaderParameter[]).some(v=>v.slot===n&&v.kind===(c.type==='gradient'?'color':'float'))),'无效的参数分量。');
   if(c.type==='enum')assert(Array.isArray(c.labels)&&c.labels.length>=2&&c.labels.length<=32&&c.labels.every(l=>typeof l==='string'&&l.length<=60),'枚举需要 2–32 个选项');
 }
 assert(presets===undefined||Array.isArray(presets)&&presets.length<=20,'最多保存 20 个参数预设。');
 const names=new Set<string>();
 for(const preset of (presets??[]) as ParameterPreset[]){
  assert(preset&&typeof preset.name==='string'&&preset.name.trim()&&preset.name.length<=60&&!names.has(preset.name),'预设名称无效或重复。');names.add(preset.name);
  assert(preset.values&&typeof preset.values==='object'&&!Array.isArray(preset.values),'预设内容无效。');
  for(const [slot,v] of Object.entries(preset.values)){const p=(parameters as ShaderParameter[]|undefined)?.find(p=>String(p.slot)===slot);assert(p&&validValue(p,v),'预设引用了无效参数。');}
 }
}
export function validValue(p:ShaderParameter,v:unknown):v is ParameterValue{return p.kind==='bool'?typeof v==='boolean':p.kind==='color'?typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v):typeof v==='number'&&Number.isFinite(v)&&v>=p.min!&&v<=p.max!;}
export function parameterData(parameters:readonly ShaderParameter[]=[]){const data=new Float32Array(32);for(const p of parameters){const at=p.slot*4;if(p.kind==='color'){const n=parseInt(String(p.value).slice(1),16);data.set([(n>>16&255)/255,(n>>8&255)/255,(n&255)/255,1],at);}else data[at]=Number(p.value);}return data;}
export function nextParameter(parameters:readonly ShaderParameter[],kind:ShaderParameter['kind']):ShaderParameter{
 const slot=Array.from({length:8},(_,i)=>i).find(i=>!parameters.some(p=>p.slot===i));if(slot===undefined)throw Error('最多定义 8 个参数。');
 const value=kind==='color'?'#3dd4b0':kind==='bool'?true:1;
 return {slot,name:'Parameter '+(slot+1),kind,value,initial:value,...(kind==='float'?{min:0,max:5,step:.01}:{})};
}

export function withControl(current:readonly ShaderParameter[],type:ControlKind,name:string,args:string[]=[]){
 const result=[...current],count={vec2:2,vec3:3,vec4:4,direction:3,angle:1,enum:1,gradient:2}[type];
 const labels=type==='enum'?(args.length?args:['A','B']):[];
 const slots:number[]=[];
 for(let i=0;i<count;i++){
   const p=nextParameter(result,type==='gradient'?'color':'float');
   slots.push(p.slot);p.name=i?name+'.'+'xyzw'[i]:name;
   if(count>1)p.group=name;
   if(type==='gradient')p.value=args[i]??(i?'#e040ff':'#3dd4b0');
   else if(type==='angle'){p.min=Number(args[0]??0);p.max=Number(args[1]??360);p.step=.1;p.value=Number(args[2]??0);}
   else if(type==='enum'){p.min=0;p.max=labels.length-1;p.step=1;p.value=0;}
   else {p.value=Number(args[i]??(type==='direction'&&i===2?1:0));p.min=Math.min(-1,p.value);p.max=Math.max(1,p.value);p.step=.001;}
   p.initial=p.value;result.push(p);
 }
 result[current.length]!.control={slots,type,...(labels.length?{labels}:{})};
 validateParameters(result,[]);return result;
}
