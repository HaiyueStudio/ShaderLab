import {studyIndex,lessonLab} from './platform/study'
import {ApplicationSettings,Color,GridLayout,Label,ScrollView,StackLayout,TextField,Utils,type Page,type View} from '@nativescript/core';
import {TUTORIAL_CHAPTERS,TUTORIAL_STAGES,TUTORIAL_REFERENCES,searchTutorials,type TutorialChapter} from '../../shared/dist/domain/tutorials/tutorialContent.js';
import {LEARNING_STORAGE,parseLearning} from '../../shared/dist/domain/learning.js';
import {getLocale,localizeText,messageSource,t} from '../../shared/dist/views/i18n.js';
import {shaderAppearance} from '../../shared/dist/views/presentation.js';
import {nativeAction as rawAction,nativeCardTarget,paintNativeIcon} from './platform/presentation';
import {createPageNavigation} from './platform/page-navigation';
import {tutorialLayout} from './platform/tutorial-layout';
import {localizedNativeText,localizedProperty} from './platform/localization';

const C=shaderAppearance.color,L=localizeText;
const nativeAction=(value:string,primary=false)=>localizedNativeText(rawAction(value,primary),messageSource(value));
export interface TutorialPorts{project(project:import('./project').ShaderProject):Page;page(title:string):Page;chapter(id:string):Page;editor(id:string):Page;practice(id:string):Page}
function identify<V extends View>(v:V,id:string):V{v.id=v.accessibilityIdentifier=id;return v;}
function text(value:string,size=14,color:string=C.text,bold=false){const v=localizedNativeText(new Label(),messageSource(value));v.fontSize=size;v.color=new Color(color);v.fontWeight=bold?'bold':'normal';v.textWrap=true;v.textAlignment='left';v.margin=0;v.lineHeight=4;return v;}
function stack(gap=0){const v=new StackLayout();v.marginBottom=gap;return v;}
function card(){const v=new GridLayout();v.backgroundColor=new Color(C.surface);v.borderColor=new Color(C.border);v.borderWidth=1;v.borderRadius=14;return v;}
function section(title:string){const v=text(title,18,C.text,true);v.marginTop=26;v.marginBottom=14;return v;}
function paragraph(value:string){const v=text(value,15,'#c4c9e5');v.lineHeight=7;v.marginBottom=14;return v;}
function progress(value:number){const track=new GridLayout(),fill=new GridLayout();track.height=4;track.backgroundColor=new Color('#292e51');track.borderRadius=2;fill.backgroundColor=new Color(C.accent);fill.borderRadius=2;fill.horizontalAlignment='left';const update=(n:number)=>{fill.width={unit:'%',value:Math.max(0,Math.min(1,n))};};track.addChild(fill);update(value);return{view:track,update};}
function navigation(p:Page){const n=createPageNavigation(p,{current:()=>p.frame?.currentPage,navigate:create=>p.frame.navigate({create})});p.on('navigatedTo',()=>n.returned());return(create:()=>Page)=>n.open(create);}
function reader(p:Page,isReader=false){
 const scroll=identify(new ScrollView(),'tutorial-scroll'),shell=new GridLayout(),body=identify(stack(),'tutorial-content');body.horizontalAlignment='center';body.paddingTop=24;body.paddingBottom=36;shell.addChild(body);scroll.content=shell;p.content=scroll;
 let timer:ReturnType<typeof setTimeout>|undefined,last='',responsive:((layout:ReturnType<typeof tutorialLayout>)=>void)|undefined;
 const schedule=()=>{if(timer!==undefined)return;timer=setTimeout(()=>{timer=undefined;const width=scroll.getActualSize().width||p.getActualSize().width;if(width<=0)return;const layout=tutorialLayout(width,isReader),key=JSON.stringify(layout);if(last===key)return;last=key;body.width=layout.contentWidth;body.paddingLeft=body.paddingRight=layout.padding;responsive?.(layout);},0);};
 p.on('layoutChanged',schedule);p.on('loaded',schedule);p.on('unloaded',()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined;last='';});
 return{body,scroll,resize:(fn:(layout:ReturnType<typeof tutorialLayout>)=>void)=>{responsive=fn;last='';schedule();}};
}
function chapterRow(chapter:TutorialChapter,index:number,done:boolean,open:()=>void){
 const row=identify(card(),'tutorial-row-'+chapter.id);row.marginBottom=9;
 const layout=new GridLayout();layout.columns='32,12,*,18';layout.padding=14;layout.accessibilityHidden=true;
 const number=text(done?'':String(index+1).padStart(2,'0'),12,done?C.saved:C.muted,true);if(done)paintNativeIcon(number,'check',17);number.verticalAlignment='middle';number.textAlignment='center';layout.addChild(number);
 const copy=stack(),title=text(chapter.title,15,C.text,true),goal=text(chapter.goal,12,C.muted);title.lineHeight=3;goal.lineHeight=4;goal.marginTop=5;copy.addChild(title);copy.addChild(goal);GridLayout.setColumn(copy,2);layout.addChild(copy);
 const arrow=text('',24,C.muted);paintNativeIcon(arrow,'next',16);arrow.verticalAlignment='middle';arrow.textAlignment='right';GridLayout.setColumn(arrow,3);layout.addChild(arrow);row.addChild(layout);
 const hit=identify(nativeCardTarget(),'tutorial-chapter-'+chapter.id);localizedProperty(hit,'accessibilityLabel',chapter.title);hit.accessibilityHint=(done?L('已学完。','Completed. '):'')+t(chapter.goal);hit.on('tap',open);row.addChild(hit);return row;
}
export function nativeTutorialIndex(ports:TutorialPorts){
 const p=ports.page(L('教程','Tutorials'));identify(p,'tutorial-index');const open=navigation(p),{body,resize}=reader(p),known=new Set(TUTORIAL_CHAPTERS.map(c=>c.id));
 let completed=new Set<string>(),active=0,query='';const read=()=>{completed=new Set(parseLearning(ApplicationSettings.getString(LEARNING_STORAGE,'{}')).chapters.filter(id=>known.has(id)));};read();active=TUTORIAL_CHAPTERS.find(c=>!completed.has(c.id))?.stage??0;
 const eyebrow=text('SHADERLAB / 学习路线',10,C.accent,true);eyebrow.letterSpacing=.12;body.addChild(eyebrow);
 const heading=text(L('从一个像素，到一件作品','From a pixel to a finished work'),28,C.text,true);heading.lineHeight=5;heading.marginTop=10;heading.marginBottom=8;body.addChild(heading);
 body.addChild(text(L('循序渐进地学习，每一章都能打开示例并动手练习。','Learn step by step. Every chapter includes an editable example and an exercise.'),13,C.muted));
 studyIndex(ports,body,open);
 const resume=identify(card(),'tutorial-resume');resume.marginTop=22;resume.marginBottom=2;const resumeBody=stack();resumeBody.padding=18;const resumeTop=new GridLayout();resumeTop.columns='*,auto';const resumeCaption=text('',11,C.accent,true),count=identify(text('',11,C.muted),'tutorial-progress');resumeTop.addChild(resumeCaption);GridLayout.setColumn(count,1);resumeTop.addChild(count);resumeBody.addChild(resumeTop);const nextTitle=text('',19,C.text,true);nextTitle.marginTop=8;nextTitle.marginBottom=10;resumeBody.addChild(nextTitle);const totalProgress=progress(0);resumeBody.addChild(totalProgress.view);const start=identify(nativeAction('',true),'tutorial-continue');start.horizontalAlignment='left';start.margin=0;start.marginTop=14;resumeBody.addChild(start);resume.addChild(resumeBody);body.addChild(resume);
 const stagesHeading=section(L('选择学习阶段','Choose a stage'));body.addChild(stagesHeading);const nav=identify(new GridLayout(),'tutorial-stages');nav.marginBottom=8;body.addChild(nav);
 const stageViews:{view:GridLayout;button:ReturnType<typeof nativeCardTarget>;count:Label;bar:ReturnType<typeof progress>}[]=[];
 TUTORIAL_STAGES.forEach((stage,index)=>{
  const view=card(),content=stack(),meta=new GridLayout();content.padding=14;content.accessibilityHidden=true;meta.columns='*,auto';const ordinal=text('',10,C.accent,true),count=text('',10,C.muted);localizedProperty(ordinal,'text','阶段 {index}',{index:String(index+1).padStart(2,'0')});meta.addChild(ordinal);GridLayout.setColumn(count,1);meta.addChild(count);content.addChild(meta);const title=text(stage.title,15,C.text,true);title.height=42;title.verticalAlignment='middle';title.marginTop=6;title.marginBottom=8;title.maxLines=2;content.addChild(title);const bar=progress(0);content.addChild(bar.view);view.addChild(content);
  const button=identify(nativeCardTarget(),'tutorial-stage-'+index);button.on('tap',()=>{active=index;query='';search.text='';search.dismissSoftInput();draw();});view.addChild(button);nav.addChild(view);stageViews.push({view,button,count,bar});
 });
 const search=identify(new TextField(),'tutorial-search');localizedProperty(search,'hint','搜索章节、知识点');localizedProperty(search,'accessibilityLabel','搜索章节、知识点');search.style.placeholderColor=new Color(C.muted);search.accessibilityLabel=search.hint;search.autocorrect=false;search.autocapitalizationType='none';search.paddingLeft=search.paddingRight=12;search.height=44;search.marginTop=16;search.marginBottom=22;search.returnKeyType='search';search.on('returnPress',()=>search.dismissSoftInput());body.addChild(search);
 const selected=identify(stack(),'tutorial-selected-stage'),selectedTitle=text('',20,C.text,true),description=text('',13,C.muted),lessons=identify(stack(),'tutorial-chapters');selectedTitle.marginBottom=8;description.marginBottom=16;selected.addChild(selectedTitle);selected.addChild(description);selected.addChild(lessons);body.addChild(selected);
 const refresh=()=>{read();draw();};
 let indexedLocale:string|undefined,localizedIndex:string[]=[];
 function matchingChapters(){
  const needle=query.trim().toLowerCase();
  if(!needle)return TUTORIAL_CHAPTERS.filter(c=>c.stage===active);
  if(indexedLocale!==getLocale()){
   indexedLocale=getLocale();
   localizedIndex=TUTORIAL_CHAPTERS.map(c=>[t(c.title),t(c.goal),t(TUTORIAL_STAGES[c.stage]!.title)].join(' ').toLowerCase());
  }
  const matches=new Set(searchTutorials(needle));
  return TUTORIAL_CHAPTERS.filter((c,i)=>matches.has(c)||localizedIndex[i]!.includes(needle));
 }
 function draw(){
  const next=TUTORIAL_CHAPTERS.find(c=>!completed.has(c.id))??TUTORIAL_CHAPTERS[0]!,allDone=completed.size===TUTORIAL_CHAPTERS.length;resumeCaption.text=allDone?L('学习路线已完成','PATH COMPLETE'):completed.size?L('继续你的学习','CONTINUE LEARNING'):L('从这里开始','START HERE');count.text=`${completed.size} / ${TUTORIAL_CHAPTERS.length} `+L('章','chapters');nextTitle.text=t(next.title);totalProgress.update(completed.size/TUTORIAL_CHAPTERS.length);start.text=allDone?L('重温教程','Review a chapter'):completed.size?L('继续学习','Continue learning'):L('开始第一章','Start first chapter');
  for(const [index,view]of stageViews.entries()){const chapters=TUTORIAL_CHAPTERS.filter(c=>c.stage===index),done=chapters.filter(c=>completed.has(c.id)).length;view.count.text=`${done}/${chapters.length}`;view.bar.update(done/chapters.length);view.view.backgroundColor=new Color(index===active&&!query?'#20234a':C.surface);view.view.borderColor=new Color(index===active&&!query?C.accent:C.border);view.button.accessibilityState=index===active&&!query?'selected':undefined;view.button.accessibilityLabel=L('阶段 ','Stage ')+(index+1)+' · '+t(TUTORIAL_STAGES[index]!.title)+` · ${done}/${chapters.length}`;}
  const needle=query.trim(),chapters=matchingChapters();selectedTitle.text=needle?L('搜索结果','Search results')+` · ${chapters.length}`:t(TUTORIAL_STAGES[active]!.title);description.text=needle?L('点击章节即可继续阅读。','Open a chapter to start reading.'):t(TUTORIAL_STAGES[active]!.description);lessons.removeChildren();
  if(!chapters.length){const empty=paragraph(L('没有找到相关章节，试试“颜色”“距离场”或“光照”。','No chapters found. Try another concept.'));empty.marginTop=14;lessons.addChild(empty);}
  chapters.forEach(c=>lessons.addChild(chapterRow(c,TUTORIAL_CHAPTERS.indexOf(c),completed.has(c.id),()=>open(()=>ports.chapter(c.id)))));
 }
 start.on('tap',()=>{const next=TUTORIAL_CHAPTERS.find(c=>!completed.has(c.id))??TUTORIAL_CHAPTERS[0]!;open(()=>ports.chapter(next.id));});
 search.on('textChange',()=>{const next=search.text??'';if(query===next)return;query=next;draw();});p.on('navigatedTo',refresh);
 resize(layout=>{const gap=layout.gap,columns=layout.stageColumns;nav.columns=Array.from({length:columns},()=>'*').join(','+gap+',');nav.rows=Array.from({length:Math.ceil(stageViews.length/columns)},()=>'auto').join(','+gap+',');stageViews.forEach(({view},i)=>{GridLayout.setColumn(view,(i%columns)*2);GridLayout.setRow(view,Math.floor(i/columns)*2);});heading.fontSize=layout.compact?25:30;});draw();return p;
}
export function nativeTutorialChapter(id:string,ports:TutorialPorts){
 const chapter=TUTORIAL_CHAPTERS.find(c=>c.id===id);if(!chapter)throw Error('Unknown tutorial chapter: '+id);const index=TUTORIAL_CHAPTERS.indexOf(chapter),p=ports.page(L('教程','Tutorials'));identify(p,'tutorial-article');const open=navigation(p),{body,resize}=reader(p,true);
 const crumb=text(L('阶段 ','STAGE ')+String(chapter.stage+1).padStart(2,'0')+' / '+TUTORIAL_STAGES[chapter.stage]!.title,11,C.accent,true);body.addChild(crumb);const title=identify(text(chapter.title,28,C.text,true),'tutorial-article-title');title.lineHeight=5;title.marginTop=10;title.marginBottom=18;body.addChild(title);
 const goal=card(),goalBody=stack();goalBody.padding=16;const goalCaption=text(L('这一章你会学到','WHAT YOU WILL LEARN'),10,C.accent,true);goalCaption.marginBottom=7;goalBody.addChild(goalCaption);goalBody.addChild(text(chapter.goal,16,C.text,true));goal.addChild(goalBody);goal.marginBottom=22;body.addChild(goal);body.addChild(text(t('本文语言：简体中文'),12,C.muted));body.addChild(paragraph(chapter.intro));body.addChild(paragraph(chapter.detail));
 const formula=identify(card(),'tutorial-formula'),formulaBody=stack();formulaBody.padding=16;const formulaTop=new GridLayout();formulaTop.columns='*,auto';const formulaCaption=text(L('核心表达式','CORE EXPRESSION'),10,C.accent,true);formulaCaption.verticalAlignment='middle';formulaTop.addChild(formulaCaption);const copy=identify(nativeAction(L('复制','Copy')),'tutorial-copy-formula');copy.margin=0;copy.horizontalAlignment='right';copy.on('tap',()=>{Utils.copyToClipboard(chapter.formula);copy.text=L('已复制','Copied');});GridLayout.setColumn(copy,1);formulaTop.addChild(copy);formulaBody.addChild(formulaTop);const code=text(chapter.formula,13,'#b8d8e8');code.fontFamily='monospace';code.lineHeight=6;code.marginTop=10;formulaBody.addChild(code);formula.addChild(formulaBody);body.addChild(formula);
 body.addChild(section(L('本章新增','What changes')));body.addChild(paragraph(chapter.change));body.addChild(section(L('一步一步理解','Step by step')));
 chapter.steps.forEach((step,i)=>{const row=new GridLayout();row.columns='26,12,*';row.marginBottom=18;const marker=text(String(i+1).padStart(2,'0'),11,C.accent,true);marker.marginTop=3;marker.verticalAlignment='top';row.addChild(marker);const detail=stack(),heading=text(step.title,16,C.text,true);heading.marginBottom=7;detail.addChild(heading);detail.addChild(paragraph(step.body));GridLayout.setColumn(detail,2);row.addChild(detail);body.addChild(row);});
 const lab=nativeAction('分步演示、实验与自测',true);lab.on('tap',()=>open(()=>lessonLab(ports,id)));body.addChild(lab);
 const experiment=card(),experimentBody=stack();experimentBody.padding=18;const experimentTitle=text(L('动手实验','TRY IT YOURSELF'),17,C.text,true);experimentTitle.marginBottom=12;experimentBody.addChild(experimentTitle);experimentBody.addChild(text(chapter.experiment.parameter,12,C.muted));const change=text(chapter.experiment.before+'  →  '+chapter.experiment.after,19,C.accent,true);change.fontFamily='monospace';change.marginTop=8;change.marginBottom=12;experimentBody.addChild(change);experimentBody.addChild(paragraph(chapter.experiment.expected));experimentBody.addChild(paragraph(chapter.exercise));
 const actions=new GridLayout(),example=identify(nativeAction(L('打开本章示例','Open example'),true),'tutorial-open-example'),practice=identify(nativeAction(L('完成并练习','Complete & practice')),'tutorial-practice');example.margin=practice.margin=0;example.horizontalAlignment=practice.horizontalAlignment='left';example.on('tap',()=>open(()=>ports.editor(id)));practice.accessibilityLabel=L('学完本章，进入练习','Mark chapter complete and practice');practice.on('tap',()=>{open(()=>{const learning=parseLearning(ApplicationSettings.getString(LEARNING_STORAGE,'{}'));if(!learning.chapters.includes(id))learning.chapters.push(id);ApplicationSettings.setString(LEARNING_STORAGE,JSON.stringify(learning));return ports.practice(id);});});actions.addChild(example);actions.addChild(practice);experimentBody.addChild(actions);experiment.addChild(experimentBody);body.addChild(experiment);
 body.addChild(section(L('运行后应看到','EXPECTED RESULT')));body.addChild(paragraph(chapter.expected));const warning=card(),warningBody=stack();warningBody.padding=16;warning.borderLeftWidth=3;warning.borderLeftColor=new Color('#c7ab75');const warningTitle=text(L('容易遇到的问题','WATCH OUT FOR'),12,'#d8bc8b',true);warningTitle.marginBottom=8;warningBody.addChild(warningTitle);warningBody.addChild(text(chapter.pitfall,14,C.muted));warning.addChild(warningBody);body.addChild(warning);
 body.addChild(section(L('延伸阅读','Further reading')));for(const key of chapter.references){const ref=TUTORIAL_REFERENCES[key];if(!ref)continue;const link=card(),inner=stack();inner.padding=14;inner.accessibilityHidden=true;inner.addChild(text(ref.title,14,C.text,true));const author=text(ref.author,12,C.muted);author.paddingLeft=20;paintNativeIcon(author,'external',14,'left center');author.marginTop=5;inner.addChild(author);link.addChild(inner);link.marginBottom=8;const target=nativeCardTarget();target.accessibilityLabel=ref.title+' · '+ref.author;target.on('tap',()=>Utils.openUrl(ref.url));link.addChild(target);body.addChild(link);}
 const pagination=new GridLayout();pagination.columns='*,12,*';pagination.marginTop=24;for(const [direction,target]of [[0,TUTORIAL_CHAPTERS[index-1]],[1,TUTORIAL_CHAPTERS[index+1]]] as const){if(!target)continue;const button=identify(nativeAction(L(direction?'下一章':'上一章',direction?'Next chapter':'Previous chapter')),'tutorial-'+(direction?'next':'previous'));if(direction){button.paddingRight=24;paintNativeIcon(button,'next',16,'right center');}else{button.paddingLeft=24;paintNativeIcon(button,'previous',16,'left center');}button.margin=0;button.horizontalAlignment=direction?'right':'left';button.on('tap',()=>open(()=>ports.chapter(target.id)));GridLayout.setColumn(button,direction*2);pagination.addChild(button);}body.addChild(pagination);
 resize(layout=>{title.fontSize=layout.compact?25:30;const split=layout.contentWidth-layout.padding*2>=500;actions.columns=split?'auto,12,auto':'*';actions.rows=split?'auto':'auto,10,auto';GridLayout.setColumn(practice,split?2:0);GridLayout.setRow(practice,split?0:2);});return p;
}
