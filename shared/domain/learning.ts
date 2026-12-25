import {PRACTICE_CHALLENGES,type PracticeChallenge,type PracticeRecords,type PracticeText} from './practice.js';
export const LEARNING_STORAGE='shaderlab.learning.v1';
export interface LearningProgress{chapters:string[]}
export function parseLearning(raw:string|null):LearningProgress{try{const p=JSON.parse(raw??'{}');return{chapters:Array.isArray(p.chapters)?[...new Set<string>(p.chapters.filter((v:unknown)=>typeof v==='string'&&/^[\w-]{1,80}$/.test(v)))].slice(0,200):[]};}catch{return{chapters:[]};}}
export const LEARNING_PATHS=[
 {topic:'Color',chapter:'color', title:['颜色与坐标','Color & coordinates'] as PracticeText,ids:['first-color','uv-map','horizontal-gradient','vertical-gradient','diagonal-gradient','quadrants']},
 {topic:'Geometry',chapter:'circle-distance',title:['距离场与形状','Distance fields & shapes'] as PracticeText,ids:['disc','ring','rectangle','cross','ellipse','rounded-box','capsule','diamond','triangle','hexagon','star','union','intersection','cutout','rotation','flower']},
 {topic:'Patterns',chapter:'patterns',title:['图案与变换','Patterns & transforms'] as PracticeText,ids:['stripes','checkerboard','tiles','wave','rays','ripples','spiral','bricks','halftone','woven','landscape']},
 {topic:'Lighting',chapter:'lighting',title:['光照与立体感','Light & depth'] as PracticeText,ids:['glow','sphere','donut']},
];
export function learningSummary(records:PracticeRecords){return LEARNING_PATHS.map(path=>{const recordsIn=path.ids.map(id=>records[id]);return{...path,completed:recordsIn.filter(r=>r?.passed).length,attempts:recordsIn.reduce((n,r)=>n+(r?.attempts??0),0),struggling:recordsIn.filter(r=>r&&!r.passed&&(r.attempts??0)>=2).length};});}
export function recommendPractice(records:PracticeRecords,current?:PracticeChallenge){const path=current&&LEARNING_PATHS.find(p=>p.ids.includes(current.id));const order=[...(path?.ids??[]),...PRACTICE_CHALLENGES.map(c=>c.id)];const id=order.find(id=>id!==current?.id&&!records[id]?.passed);return PRACTICE_CHALLENGES.find(c=>c.id===id);}
// Only link to a matching graded task. All other chapters have their own lab.
const chapterPractice = new Map(Object.entries({
  pixels:'first-color', coordinates:'uv-map', color:'horizontal-gradient', functions:'wave',
  circle:'disc', 'circle-distance':'disc', ellipse:'ellipse', segments:'capsule', curves:'flower', sdf:'ring',
  primitives:'rectangle', 'rounded-box':'rounded-box', 'capsule-distance':'capsule',
  'triangle-distance':'triangle', 'polygon-distance':'hexagon', 'star-distance':'star','ellipse-distance':'ellipse',
  transforms:'rotation', boolean:'union', intersection:'intersection', difference:'cutout', patterns:'bricks',
  lighting:'sphere', normals:'sphere', glow:'glow'
}));
export function practiceForChapter(chapter:string){return chapterPractice.get(chapter);}
export function practiceHints(c:PracticeChallenge):PracticeText[]{
 const formulas:Record<string,string>={Color:'uv = fragCoord / iResolution.xy; color = mix(a, b, weight)',Geometry:'p = (2.0 * fragCoord - iResolution.xy) / iResolution.y; mask(d) = 1.0 - smoothstep(-0.008, 0.008, d)',Patterns:'cell = floor(uv * count); local = fract(uv * count)',Lighting:'diffuse = max(dot(normalize(n), normalize(light)), 0.0)'};
 const lines=c.reference.split('\n'),snippet=lines.find(l=>/^  /.test(l)&&!l.includes('let uv')&&!l.includes('let p'))??lines.find(l=>l.includes('return'))??'';
 return [c.hint,[formulas[c.topic[1]]??'color = mix(BG, INK, coverage)',formulas[c.topic[1]]??'color = mix(BG, INK, coverage)'],[snippet.trim(),snippet.trim()]];
}
export function extensionTask(c:PracticeChallenge):PracticeText{return c.topic[1]==='Color'?['让颜色随 iTime 缓慢变化，并开放一个颜色参数。','Animate colors with iTime and expose a color parameter.']:['让图形跟随 iMouse，或用 iTime 改变尺寸与位置。','Make the shape follow iMouse, or animate its size and position with iTime.'];}
