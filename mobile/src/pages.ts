import {warmDetail} from './platform/model-job';
import {remedy} from './authoring'
import {withTransfer,releaseTransfer} from './platform/temporary'
import {bindAppearance} from './platform/appearance'
import {dropFiles,indexProjects,widgetAvailable,widgetSnapshot,type Launch} from './platform/launch'
import {reviewModel} from './platform/model-preview';
import {warmModel} from './platform/import-model'
import {QuickControls} from './platform/quick-controls'
import {design,designs,daily} from './creative'
import {PRACTICE_STORAGE,PRACTICE_CHALLENGES,parsePracticeRecords} from '../../shared/dist/domain/practice.js'
import {diagnosticLesson} from '../../web/src/lessonChallenge.js'
import {dailyBackup,manageLibrary,shareBundle} from './platform/library';
import {codeBar} from './platform/code-bar';
import {manual,markRun,eventLog,manage,performancePanel} from './platform/performance';
import {sceneModelBytes} from '../../web/src/preparedModel.js';
import {estimate} from './preview-policy';
import {SHADER_LANGUAGES,LANGUAGE_LABELS,type ShaderLanguage as SupportedShaderLanguage} from './project';
import {nativeLanguagesRequested,validateNativeLanguages} from './platform/languages-validation';
import {validateProduct,nativeProductRequested} from './platform/product-validation';
import {nativeTutorialIndex,nativeTutorialChapter,type TutorialPorts} from './tutorial';
import {tutorialReview} from './platform/tutorial-review';
import {uiRefreshReview} from './platform/ui-refresh-review';
import {validateCreations,nativeCreationRequested} from './platform/creation-validation';
import {nativeCreationLibrary,nativeEngineExport,type NativeCreationPorts} from './platform/creation-tools';
import {createEngineManifest,createEnginePackage} from '../../web/src/enginePackage.js';
import type {HlslTranslator} from '../../web/src/hlslTypes.js';
import {nativeExampleContribution,nativeParameters,nativeMetadata,nativeInspection,nativeSharing,type NativeProductPorts} from './platform/product-tools';
import {filterLibrary,duplicateProject,receiveProject,type LibraryFilter} from '../../shared/dist/domain/library.js';
import {type ArchivedWorkSummary} from '../../shared/dist/application/project-archive.js';
import {captureThumbnail} from '../../shared/dist/application/project-thumbnail.js';
import {practiceForChapter} from '../../shared/dist/domain/learning.js';
import {HYNativeCardGrid,hyShowNativeOverlay} from '@haiyue/native/ui';
import {HYNativeButton,nativeAction,nativeAssetIcon,paintNativeIcon,nativeCardTarget,nativeTab,pickNative} from './platform/presentation';
import {NativeGalleryPreviews,projectThumbnail} from './platform/gallery-previews';
import {nativeGitHubExamples} from './platform/github-examples';
import type {HYIconName} from '@haiyue/ui/core';
import {practiceIndex} from './practice';
import {NativeCodeChrome} from './platform/code-chrome';
import {confirmNative} from './platform/confirmation';
import {createGalleryDeleteAction} from './platform/gallery-deletion';
import {createPageNavigation} from './platform/page-navigation';
import {keyboardRows,keyCode} from './platform/shader-keys';
import {openStudio} from './platform/studio-tools';
import {NativeStudio} from './studio';
import {showNativeDrafts,showNativeTrash,showNativeHistory,reviewNativeConversion} from './platform/recovery';
import {EditorKeyboardHost,type EditorCommand} from './platform/editor-keyboard';
import {openNativeSearch,focusNativeLine,nativeComposing,nativeSelection,selectNativeRange} from './platform/editor-tools';
import {validateRecovery} from './platform/recovery-validation';
import {shaderPreviewModes} from '../../shared/dist/views/presentation.js';
import {shaderAppearance,shaderTheme} from '../../shared/dist/views/presentation.js';
import {editorIcons} from '../../shared/dist/views/editor-icons.js';
import {shaderReference} from '../../shared/dist/views/shader-reference.js';
import {saveIndicator,saveMessage} from '../../shared/dist/views/editor-controller.js';
import {openNativeChannelDrawer} from './platform/channel-drawer';
import {preferences} from './preferences';
import {installNativeSettings,localizedNativeText} from './platform/settings';
import {t,onLocaleChange,getLocale} from '../../shared/dist/views/i18n.js';
import {localizedProperty} from './platform/localization';
import {preferredProject,preferredSource} from '../../shared/dist/domain/preferences.js';
import {guiComparisonRequested} from './experiments/gui-ui/flags';
import {configurePreviewExperiment, previewProfileSnapshot} from './experiments/gui-ui/preview-profile';
import {installFrameProbe,measureGuiComparison,type FrameProbe} from './experiments/gui-ui/sampling';
import { NativeSharedEditor, useSharedEditor } from './platform/shared-editor';
import { validateNativeEditor, nativePerformanceRequested, measureNativeEditor, nativeLifecycleRequested } from './platform/validation';
import { TrailingTask } from './platform/trailing-task';
import { observeEditorDocument } from './platform/editor-document';
import { validateNativeLifetimes } from './platform/lifecycle-validation';
import { preparedPreview } from '../../shared/dist/ports/preparedPreview.js';
import { ApplicationSettings, Application, Page, Frame, Slider, GridLayout, StackLayout, ScrollView, Label, Button, TextView, TextField, Switch, ActionBar, ActionItem, NavigationButton, Image, ImageSource, Color, Utils, knownFolders, path, File, Dialogs, isAndroid, type View, type TouchGestureEventData } from '@nativescript/core';
import { Canvas } from '@nativescript/canvas';
import { NativeRenderHost, NativeTouchInput, NativeCanvasTextures } from '@haiyue/native/engine';
import { NativeDesktopInput } from '@haiyue/native/input/desktop';
import { savePhoto } from '@haiyue/native/media';
import { createProject, parseProject, passOf, PASS_IDS, PASS_LABELS, PREVIEW_SCALES, CUBE_FACES, CUBE_FACE_LABELS, cameraFacing, codeOf, type CodeId, type ShaderLanguage, type ShaderProject, type Channel, type BufferId, type PassId } from './project';
import { spatialExamples, spatialLessons } from '../../web/src/spatialExamples.js';
import { examples } from '../../web/src/examples.js';
import { BUILTIN_TEXTURES, builtinTexture } from '../../shared/dist/domain/builtinTextures.js';
import { TUTORIAL_CHAPTERS } from '../../shared/dist/domain/tutorials/tutorialContent.js';
import { makeTutorialProject } from '../../shared/dist/domain/tutorials/tutorialLabs.js';
const tutorialProject=(id:string)=>makeTutorialProject(id,createProject);
import { translateGlsl } from '../../web/src/glsl.js';
import { createSourceConverter } from '../../web/src/sourceConversion.js';
import { externalCommon, glslCommon } from '../../web/src/sourceCommon.js';
import { projectHlslOptions, normalizeExtendedSources } from '../../web/src/sourceProject.js';
import { projectTranslationOptions } from '../../web/src/glslProject.js';
import { encodeWave } from '../../web/src/sound.js';
import { MobileSession } from './session';
import { languageOf, sourceOf } from '../../shared/dist/domain/sourceLanguage.js';
import { MobileProjects } from './storage';
import { mobileLayout, type MobilePane } from './layout';
import { applyShaderHighlight, bindShaderHighlight } from './highlight';
import { NativeShaderRuntime, NativeCompileError } from './gpu-runtime';
import { NativeSoundStream } from './audio';
import { MobileCompiler } from './compiler';
import { pickFile, shareFile, dataUrl, writeBytes } from './files';
let projects = new MobileProjects();
function label(text: string, cls = '', wrap = true) { const v = localizedNativeText(new Label(),text); v.className = cls; v.textWrap = wrap;if(wrap){v.iosAccessibilityAdjustsFontSize=true;v.iosAccessibilityMaxFontScale=1.6;} return v; }
function button(text: string, fn: () => void | Promise<void>, cls = '',translate=true) {
    const b=cls==='example-card-target'?nativeCardTarget():nativeAction(translate?t(text):text,cls==='primary');
    if(translate)localizedNativeText(b,text);if(cls==='danger'&&b instanceof HYNativeButton)b.setPresentation({text:translate?t(text):text,variant:'danger'},shaderTheme);
    b.className=cls;b.accessibilityLabel=translate?t(text):text;b.on('tap',()=>void perform(fn));return b;
}
function iconButton(icon:HYIconName,name:string,fn:()=>void|Promise<void>,cls='') { const b=new HYNativeButton({text:'',icon,variant:cls==='primary'?'primary':'quiet',a11y:{label:t(name)}},shaderTheme);localizedNativeText(b,'',name);b.width=44;b.height=44;b.on('tap',()=>void perform(fn));return b; }
function imageButton(icon:string,name:string,fn:()=>void|Promise<void>,variant:'primary'|'secondary'|'quiet'='quiet'){const b=nativeAssetIcon(icon,name,variant);localizedNativeText(b,'',name);b.on('tap',()=>void perform(fn));return b;}
async function perform(fn: () => unknown | Promise<unknown>) { try {
    await fn();
}
catch (error) {
    await Dialogs.alert({ title: 'ShaderLab', message: t(String(error instanceof Error ? error.message : error)), okButtonText: t('知道了') });
} }
function scroll(content: View, horizontal = false) { const v = new ScrollView(); v.orientation = horizontal ? 'horizontal' : 'vertical'; v.content = content; return v; }
function row(...children: View[]) { const v = new StackLayout(); v.orientation = 'horizontal'; for (const child of children)
    {child.verticalAlignment='middle';v.addChild(child);} return v; }
function page(title: string, back = true) { const p = new Page();bindAppearance(p); p.backgroundColor = new Color(shaderAppearance.color.canvas); p.actionBar = new ActionBar(); localizedProperty(p.actionBar,'title',title); if (back) {
    const nav = new NavigationButton();
    localizedProperty(nav,'text','返回');
    if (isAndroid)
        nav.android.systemIcon = 'ic_menu_back';
    nav.on('tap', () => p.frame.goBack());
    p.actionBar.navigationButton = nav;
} return p; }
function navigate(create: () => Page) { Frame.topmost().navigate({ create }); }
async function importWork(file:string) {
    const incoming=parseProject(await File.fromPath(file).readText());
    const existing=await projects.loadWork(incoming.id);
    return receiveProject(incoming,existing?[existing.project]:[],crypto.randomUUID(),new Date().toISOString());
}
async function imported() { const file = await pickFile('project'); return file ? importWork(file) : null; }
function githubExamplesPage() {
    const p = page('官方示例');
    const navigation = createPageNavigation(p, {current:()=>p.frame?.currentPage,navigate:create=>p.frame.navigate({create})});
    p.on('navigatedTo',()=>navigation.returned());
    p.content = scroll(nativeGitHubExamples(p, project => navigation.open(() => editorPage(project, true))));
    return p;
}
let pendingLaunch:Launch|undefined;
let gallery:Page|undefined;
export function launchIntoEditor(value:Launch){
  if(pendingLaunch && 'file' in pendingLaunch)releaseTransfer(pendingLaunch.file);
  pendingLaunch=value;
  setTimeout(()=>{if(gallery&&gallery.frame?.currentPage===gallery)void perform(openPending)
    else if(gallery?.frame?.currentPage)void Dialogs.alert('已收到打开请求，返回作品库后继续。')
  },50)
}
async function openPending(){
  const value=pendingLaunch,owner=gallery
  if(!value||!owner||owner.frame?.currentPage!==owner)return;
  pendingLaunch=undefined;
  if('action' in value){
    if(value.action==='learn')navigate(tutorialIndex)
    else navigate(()=>editorPage(createProject()))
    return
  }
  const doc='file' in value?await withTransfer(value.file,importWork):(await projects.loadWork(value.id))?.project
  if(!doc)throw Error('找不到该作品')
  if(owner.frame?.currentPage===owner)navigate(()=>editorPage(doc,'file' in value,'image',undefined,true))
}
export function galleryPage() {
    const p = page('ShaderLab', false), content = new StackLayout(),root=new GridLayout();p.id='gallery-page';root.rows='*,1,1';
    const navigation = createPageNavigation(p, {current:()=>p.frame?.currentPage,navigate:create=>p.frame.navigate({create})});
    const navigate = (create:()=>Page):void => { navigation.open(create); };
    p.on('navigatedTo',()=>navigation.returned());
    installNativeSettings(p);
    if(isAndroid){
        p.actionBar.android.icon='~/assets/icon.png';p.actionBar.android.iconVisibility='always';
        const title=label('ShaderLab','',false);title.fontSize=18;title.fontWeight='bold';title.textAlignment='center';title.horizontalAlignment='center';p.actionBar.titleView=title;
    }else{
        const logo=new GridLayout();logo.id='app-logo';logo.width=logo.height=44;logo.accessibilityHidden=true;
        const artwork=new Image();artwork.src='~/assets/icon.png';artwork.width=artwork.height=32;artwork.stretch='aspectFit';logo.addChild(artwork);
        const item=new ActionItem();item.actionView=logo;item.ios.position='left';p.actionBar.actionItems.addItem(item);
    }
    content.className = 'body';
    const galleryScroll=scroll(content);galleryScroll.id='gallery-scroll';root.addChild(galleryScroll);p.content=root;
    let previews:NativeGalleryPreviews|undefined, galleryActive=false, refreshVersion=0, renderVersion=0;
    const stopPreviews=()=>{galleryActive=false;++refreshVersion;++renderVersion;previews?.dispose();previews=undefined;};
    p.on('navigatingFrom',stopPreviews);p.on('unloaded',stopPreviews);
    content.addChild(label('从灵感开始', 'title'));
    content.addChild(label('编写 WGSL / GLSL / HLSL / TypeScript / Slang，用原生 WebGPU 看见想法。', 'muted'));
    const shortcuts=new GridLayout();shortcuts.id='gallery-actions';shortcuts.columns='44,8,44,8,44,8,44,8,44,*';shortcuts.marginTop=12;shortcuts.marginBottom=4;
    const shortcut=(id:string,name:string,action:()=>void|Promise<void>,primary=false)=>{
        const control=new HYNativeButton({text:'',variant:primary?'primary':'secondary',a11y:{label:t(name)}},shaderTheme);
        localizedNativeText(control,'',name);control.id=control.accessibilityIdentifier='gallery-'+id;control.width=control.height=44;
        paintNativeIcon(control,id);
        control.on('tap',()=>void perform(action));GridLayout.setColumn(control,shortcuts.getChildrenCount()*2);shortcuts.addChild(control);
    };
    shortcut('new','新建',()=>navigate(()=>editorPage(preferredProject(preferences().shaderLanguage,{ids:{next:()=>crypto.randomUUID()},clock:{nowISO:()=>new Date().toISOString()}}))),true);
    shortcut('import','导入',async()=>{const value=await imported();if(value)navigate(()=>editorPage(value));});
    shortcut('tutorial','教程',()=>navigate(tutorialIndex));
    shortcut('practice','练习场',()=>navigate(()=>practiceIndex(project=>editorPage(project),'',tutorialChapter)));
    shortcut('restore-draft','恢复草稿',()=>showNativeDrafts(p,projects,(project,pass,identity)=>navigate(()=>editorPage(project,false,pass,identity))));
    content.addChild(shortcuts);
    const start=button(ApplicationSettings.getBoolean('shaderlab.started',false)?'创作模板与每日练习':'第一次使用？选择创作方式',async()=>{
        const records=parsePracticeRecords(ApplicationSettings.getString(PRACTICE_STORAGE,'{}')!)
        const next=daily(PRACTICE_CHALLENGES,records,new Date())
        const choice=await pickNative(start,'选择创作方式',[
          {label:'从零学习 · 教程路线',value:'learn'},
          {label:'编写代码 · 新工程',value:'code'},
          ...designs.map((name,i)=>({label:'免代码创作 · '+name,value:String(i)})),
          {label:'每日练习 · '+next.title[0],value:'daily'},
          {label:'错题复习',value:'review'}
        ])
        if(!choice||!galleryActive)return
        ApplicationSettings.setBoolean('shaderlab.started',true)
        if(choice==='learn')return navigate(tutorialIndex)
        if(choice==='code')return navigate(()=>editorPage(preferredProject(preferences().shaderLanguage,{ids:{next:()=>crypto.randomUUID()},clock:{nowISO:()=>new Date().toISOString()}})))
        if(choice==='review'||choice==='daily'){
          let id:string|null=next.id
          if(choice==='review'){
            const failed=PRACTICE_CHALLENGES.filter(c=>records[c.id]?.attempts&&!records[c.id]?.passed)
            if(!failed.length){await Dialogs.alert('目前没有未通过的练习');return}
            id=await pickNative(start,'错题复习',failed.map(c=>({label:c.title[0],value:c.id})))
          }
          if(id)navigate(()=>practiceIndex(project=>editorPage(project),id!,tutorialChapter))
          return
        }
        navigate(()=>new MobileEditor(design(Number(choice)),false,'image',false,undefined,false,true).page)
    },'',false)
    content.addChild(start)
    const lessons=button('3D 交互教程',async()=>{
        const items=spatialLessons();
        const selected=await pickNative(lessons,'3D 交互教程',items.map(p=>({value:p.id,label:p.name})));
        const item=items.find(p=>p.id===selected);
        if(item&&await Dialogs.confirm({title:item.name,message:item.description,okButtonText:'打开练习',cancelButtonText:t('取消')}))navigate(()=>editorPage(item,true));
    });
    content.addChild(lessons);
    const samples = [...examples(),...spatialExamples()];
    const examplesHeading=new GridLayout();examplesHeading.columns='*,8,auto';
    const examplesTitle=localizedNativeText(new Label(),'示例 · {count} 个 · 打开即可编辑',undefined,{count:samples.length});examplesTitle.className='section';examplesTitle.textWrap=true;examplesTitle.verticalAlignment='middle';examplesHeading.addChild(examplesTitle);
    const github=button('官方示例',()=>navigate(githubExamplesPage));github.id=github.accessibilityIdentifier='gallery-github-examples';
    GridLayout.setColumn(github,2);examplesHeading.addChild(github);content.addChild(examplesHeading);
    const cards = new HYNativeCardGrid({minCardWidth:260,maxColumns:3,gap:12});
    content.addChild(cards);
    const sampleViews = samples.map(sample => {
        const card = new GridLayout();
        card.className = 'card';
        card.padding = 0;
        const body = new StackLayout();
        body.padding = 14;
        body.accessibilityHidden = true;
        const preview = new Image();
        preview.src = '~/assets/gallery/' + sample.id + '.png';
        preview.height = 140;
        preview.stretch = 'aspectFill';
        body.addChild(preview);
        body.addChild(label(sample.label + ' · ' + sample.category, 'muted'));
        body.addChild(label(sample.project.name, 'section'));
        body.addChild(label(sample.project.description, 'muted'));
        card.addChild(body);
        const open = button('', () => navigate(() => editorPage(sample.project, true)), 'example-card-target');
        open.accessibilityLabel = sample.project.name;
        localizedProperty(open,'accessibilityHint',sample.project.description);
        open.accessibilityIdentifier = 'example-' + sample.id;
        if(sample.id.startsWith('space-'))open.on('longPress',()=>{
          if(!galleryActive||ApplicationSettings.getBoolean('shaderlab.reduceMotion',false))return;
          if(!previews||previews.closed)previews=new NativeGalleryPreviews(root,projects,id=>{
            if(manual(id))return;
            const k='shaderlab.thumbnail.'+id;ApplicationSettings.setBoolean(k,true);
            return ()=>ApplicationSettings.remove(k)
          });
          previews.enqueue(sample.project.id,url=>{
            if(galleryActive&&url)preview.imageSource=ImageSource.fromBase64Sync(url.slice(url.indexOf(',')+1));
          },()=>{},true,sample.project);
        });
        open.horizontalAlignment = 'stretch';
        open.verticalAlignment = 'stretch';
        card.addChild(open);
        return card;
    });
    cards.setItems(sampleViews);
    const worksHeading=new GridLayout();worksHeading.id='library-heading';worksHeading.columns='auto,12,*';worksHeading.marginTop=16;worksHeading.marginBottom=12;
    const worksTitle=label('我的作品','section');worksTitle.margin=0;worksTitle.verticalAlignment='middle';worksHeading.addChild(worksTitle);
    const filter:LibraryFilter={sort:'updated'},search=new TextField();localizedProperty(search,'hint','搜索作品');localizedProperty(search,'accessibilityLabel','搜索作品');search.id=search.accessibilityIdentifier='library-search';
    search.width='100%';search.maxWidth=280;search.height=44;search.horizontalAlignment='right';search.verticalAlignment='middle';
    paintNativeIcon(search,'search',18,'12 center');
    search.paddingLeft=40;search.paddingRight=12;search.style.placeholderColor=new Color(shaderAppearance.color.muted);search.autocorrect=false;search.autocapitalizationType='none';search.returnKeyType='search';search.on('returnPress',()=>search.dismissSoftInput());
    GridLayout.setColumn(search,2);worksHeading.addChild(search);content.addChild(worksHeading);
    let ordering='';
    const folders=new StackLayout();folders.orientation='horizontal';
    const strip=new ScrollView();strip.orientation='horizontal';strip.content=folders;content.addChild(strip);
    const resume=button('继续上次创作',()=>lastOpen?.());let lastOpen:(()=>Promise<void>)|undefined;
    resume.visibility='collapse';content.addChild(resume);
    const filters=button('筛选与排序',async()=>{const choice=await pickNative(filters,'筛选与排序',[{value:'favorite',label:t('只看收藏')},{value:'updated',label:t('最近更新')},{value:'passes',label:'按 Pass 数量'},{value:'language',label:'按着色器语言'},{value:'oldest',label:t('最早更新')},{value:'name',label:t('按名称')},{value:'folder',label:t('文件夹')},{value:'tag',label:t('标签')},{value:'clear',label:t('清除筛选')}]);if(choice)ordering=choice;if(choice==='passes'||choice==='language'){}else if(choice==='favorite')filter.favorites=!filter.favorites;else if(choice==='folder'||choice==='tag'){const value=await Dialogs.prompt({title:t(choice==='folder'?'文件夹':'标签'),defaultText:filter[choice]??'',okButtonText:t('确定'),cancelButtonText:t('取消')});if(value.result)filter[choice]=value.text.trim();}else if(choice==='clear'){filter.favorites=false;filter.folder='';filter.tag='';search.text='';}else if(choice)filter.sort=choice as NonNullable<LibraryFilter['sort']>;renderWorks();});content.addChild(filters);search.on('textChange',()=>{filter.query=search.text??'';renderWorks();});
    const works = new HYNativeCardGrid({minCardWidth:260,maxColumns:3,gap:12});works.id='gallery-works';
    content.addChild(button('作品管理、备份与导出中心',()=>manageLibrary(p,projects,refresh)));
    content.addChild(works);
    const deleteProject=createGalleryDeleteAction({
        confirm:project=>confirmNative(p,{title:t('删除作品'),message:t('将“{name}”移到回收站？之后可以恢复。',{name:project.name}),accept:t('删除'),destructive:true}),
        remove:id=>projects.remove(id),refresh:()=>refresh(),
    });
    let worksCache:ArchivedWorkSummary[]=[], unreadableWorks=0;
    async function refresh(){
        if(!galleryActive)return;
        const version=++refreshVersion;
        const result=await projects.listSummaries();
        if(!galleryActive||version!==refreshVersion)return;
        worksCache=result.works;
        if(worksCache.length)void dailyBackup(projects).catch(e=>{if(galleryActive)console.warn('本机备份失败',e)});
        folders.removeChildren();for(const item of new Set(['',...worksCache.map(w=>w.project.library?.folder??'')])){
           folders.addChild(button(item||'全部文件夹',()=>{filter.folder=item;renderWorks()}))
        }
        if(!result.unreadable.length||!ApplicationSettings.getBoolean('shaderlab.spotlight',false))void indexProjects(worksCache.map(w=>w.project));unreadableWorks=result.unreadable.length;renderWorks();
    }
    function renderWorks() {
        if(!galleryActive)return;
        const version=++renderVersion,items:View[]=[],saved=filterLibrary(worksCache,filter);
        if(ordering==='passes')saved.sort((a,b)=>b.passCount-a.passCount);
        if(ordering==='language')saved.sort((a,b)=>a.imageLanguage.localeCompare(b.imageLanguage));
        lastOpen=undefined;resume.visibility='collapse';
        const last=ApplicationSettings.getString('library.lastId','');
        if(unreadableWorks)items.push(label(t('有 {count} 个作品暂时无法读取，原始数据已保留。',{count:unreadableWorks}),'muted',false));
        if(!saved.length&&!unreadableWorks)items.push(label('点击编辑器里的“保存”，作品才会出现在这里。','muted'));
        for(const work of saved) {
        const {project,thumbnail}=work;
        const card = new GridLayout();
        card.className = 'card';card.padding=0;card.rows='160,auto';card.clipToBounds=true;
        const art=new GridLayout();art.backgroundColor=new Color(shaderAppearance.color.input);const image=new Image();image.stretch='aspectFill';image.accessibilityHidden=true;image.id='work-preview-'+project.id;art.addChild(image);
        const placeholder=label('正在生成预览…','muted');placeholder.textAlignment='center';placeholder.verticalAlignment='middle';art.addChild(placeholder);card.addChild(art);
        const show=(url:string)=>{try{const source=ImageSource.fromBase64Sync(url.slice(url.indexOf(',')+1));if(!source||source.width<=0)return false;image.imageSource=source;placeholder.visibility='collapse';return true;}catch{return false;}};
        if(!work.usesCamera&&!manual(project.id)&&!ApplicationSettings.getBoolean('shaderlab.reduceMotion',false))art.on('longPress',()=>{
            if(!galleryActive||version!==renderVersion)return;
            if(!previews||previews.closed)previews=new NativeGalleryPreviews(root,projects,id=>{
                if(manual(id))return;
                const k='shaderlab.thumbnail.'+id;ApplicationSettings.setBoolean(k,true);
                return ()=>ApplicationSettings.remove(k)
            });
            previews.enqueue(project.id,url=>{if(version===renderVersion)show(url)},()=>{},true)
        });
        if(work.usesCamera)placeholder.text=t('暂无预览');
        else if(!thumbnail||!show(thumbnail)){
            if(manual(project.id))placeholder.text='安全模式 · 不自动生成预览';
            else {
            if(!previews||previews.closed)previews=new NativeGalleryPreviews(root,projects,id=>{
                if(manual(id))return;
                const k='shaderlab.thumbnail.'+id;
                ApplicationSettings.setBoolean(k,true);
                return ()=>ApplicationSettings.remove(k)
            });
            previews.enqueue(project.id,url=>{if(worksCache.includes(work))work.thumbnail=url;if(version===renderVersion)show(url);},
                ()=>{if(version===renderVersion)placeholder.text=t('预览暂不可用');});}
        }
        const footer=new GridLayout();footer.columns='*,8,44,44';footer.padding=12;GridLayout.setRow(footer,1);card.addChild(footer);
        const details=new StackLayout();details.accessibilityHidden=true;const name=new Label();name.text=project.name;name.textWrap=false;name.fontSize=16;name.fontWeight='bold';name.maxLines=1;details.addChild(name);
        const meta=[project.library?.folder,...project.library?.tags??[]].filter(Boolean).join(' · '),subtitle=new Label();subtitle.text=meta||LANGUAGE_LABELS[work.imageLanguage];subtitle.fontSize=12;subtitle.textWrap=true;subtitle.color=new Color(shaderAppearance.color.muted);details.addChild(subtitle);footer.addChild(details);
        let opening=false;
        const currentProject=async()=>{const loaded=await projects.loadWork(project.id);if(!loaded)throw Error(t('作品不存在。'));return loaded.project;};
        const openWork=async()=>{
            if(opening||!galleryActive)return;
            opening=true;
            try{
                const draft=await projects.restoreDraft(project.id);
                if(!galleryActive)return;
                if(draft){
                    const choice=await pickNative(open,'此作品有未保存草稿',[{value:'draft',label:t('恢复草稿')},{value:'saved',label:t('打开已保存版本')}]);
                    if(!galleryActive||!choice)return;
                    if(choice==='draft'){navigate(()=>editorPage(draft.project,false,draft.pass,draft.identity));return;}
                }
                const savedProject=await currentProject();
                const pass=ApplicationSettings.getString('library.lastPass','image');
                const target=last===project.id&&pass&&savedProject.passes.some(p=>p.enabled&&p.id===pass)?pass as CodeId:undefined;
                if(galleryActive)navigate(()=>editorPage(savedProject,false,target));
            }finally{opening=false;}
        };
        if(last===project.id){lastOpen=openWork;resume.text='继续创作 · '+project.name;resume.visibility='visible'}
        const open=button('',openWork,'example-card-target',false);open.accessibilityLabel=project.name;footer.addChild(open);
        const openArt=button('',openWork,'example-card-target',false);openArt.accessibilityHidden=true;art.addChild(openArt);
        const remove = imageButton('trash','删除作品',()=>deleteProject(project));
        remove.id=remove.accessibilityIdentifier='delete-project-'+project.id;
        open.id=open.accessibilityIdentifier='saved-project-'+project.id;
        remove.accessibilityLabel = t('删除作品')+' · '+project.name;
        const organize=imageButton('more','作品操作',async()=>{
            const choice=await pickNative(organize,'作品操作',[{value:'source',label:'仅打开源码'},{value:'bundle',label:'分享完整工程包'},{value:'metadata',label:t('整理作品')},{value:'copy',label:t('复制作品')},{value:'favorite',label:t(project.library?.favorite?'取消收藏':'收藏')},{value:'contribute',label:t('投稿官方示例')}]);
            if(!choice||!galleryActive)return;
            if (choice === 'favorite') {
                await projects.archive.setFavorite(project.id, !project.library?.favorite);
                await refresh();
                return;
            }
            const savedProject=await currentProject();
            if(!galleryActive)return;
            if(choice==='bundle')await shareBundle(projects,[project.id]);
            else if(choice==='source')navigate(()=>editorPage(savedProject,false,'image',undefined,true));
            else if(choice==='metadata')nativeMetadata(p,savedProject,async value=>{await projects.archive.organize(savedProject.id,savedProject.library,value.library!);await refresh();});
            else if(choice==='copy'){const copy=duplicateProject(savedProject,crypto.randomUUID(),new Date().toISOString());await projects.archive.saveChecked(copy,null,undefined,undefined,false,await projects.archive.versionFiles(savedProject.id));await refresh();}
            else if(choice==='contribute')nativeExampleContribution(p,savedProject);
        });organize.accessibilityIdentifier='organize-'+project.id;GridLayout.setColumn(organize,2);footer.addChild(organize);GridLayout.setColumn(remove,3);
        footer.addChild(remove);
        items.push(card);
    } works.setItems(items);}
    if(!isAndroid)content.addChild(button('Spotlight 作品搜索',async()=>{
      const k='shaderlab.spotlight',on=ApplicationSettings.getBoolean(k,false)
      if(!await Dialogs.confirm(on?'关闭 Spotlight 并移除作品索引？':'允许 Spotlight 在本机索引已保存作品的名称？不会索引源码和素材。'))return
      ApplicationSettings.setBoolean(k,!on);
      if(!await indexProjects(worksCache.map(w=>w.project)))await Dialogs.alert(on?
        '已停止建立新索引，但系统暂未清除旧标题。返回前台时会重试。':'Spotlight 暂不可用，作品库刷新时会重试。')
    }));
    content.addChild(button('预览质量与诊断',()=>performancePanel(p)));
    const trim=()=>{previews?.dispose();previews=undefined;};
    p.on('loaded',()=>Application.on(Application.lowMemoryEvent,trim));
    p.on('unloaded',()=>Application.off(Application.lowMemoryEvent,trim));
    const trash=button('回收站',()=>showNativeTrash(p,projects,refresh));trash.accessibilityIdentifier='gallery-trash';content.addChild(trash);
    p.on('navigatedTo', () => {gallery=p;galleryActive=true;void perform(openPending);void perform(refresh);});
    return p;
}
function tutorialPorts():TutorialPorts{return{page,chapter:tutorialChapter,project:project=>editorPage(project,true),editor:id=>editorPage(tutorialProject(id),true),practice:id=>{const challenge=practiceForChapter(id);return challenge?practiceIndex(project=>editorPage(project),challenge,tutorialChapter):editorPage(tutorialProject(id),true);}};}
export function tutorialIndex(){return nativeTutorialIndex(tutorialPorts());}
export function tutorialReviewPage(){projects=new MobileProjects('ShaderLab-TutorialReview');return tutorialReview(tutorialIndex);}
export function uiRefreshReviewPage(){projects=new MobileProjects('ShaderLab-UIRefreshReview/'+Date.now());return uiRefreshReview(galleryPage,projects);}
export function languagesReviewPage(){projects=new MobileProjects('ShaderLab-LanguagesReview/'+Date.now());if(!isAndroid)UIApplication.sharedApplication.idleTimerDisabled=true;return editorPage(createProject('Language review'));}
function tutorialChapter(id:string){return nativeTutorialChapter(id,tutorialPorts());}
export function editorPage(project: ShaderProject, fork = false, initial: CodeId = 'image',recovered?:string,safe=false) {
    return new MobileEditor(project, fork, initial,false,recovered,safe).page;
}
export function validationPage() {
    if(!isAndroid)UIApplication.sharedApplication.idleTimerDisabled=true;
    // Isolated works and draft folder: never replace the user's current draft.
    projects = new MobileProjects('ShaderLab-G07');
    const fixture=File.fromPath(path.join(knownFolders.currentApp().path,'assets/g07/project.hyshader')).readTextSync();
    if(nativeLifecycleRequested()){
        const coordinator=page('G07 宿主生命周期验收');coordinator.content=label('正在执行 50 次编辑器进入与退出…');
        let started=false;coordinator.on('navigatedTo',()=>{if(started)return;started=true;setTimeout(()=>void validateNativeLifetimes(()=>{
            const editor=new MobileEditor(parseProject(fixture),false,'image',true),frame=Frame.topmost();
            frame.navigate({create:()=>editor.page,animated:false});
            return {snapshot:()=>editor.lifecycleProbe(),references:()=>editor.lifecycleReferences(),leave:()=>{if(!editor.lifecycleProbe().disposed)frame.goBack();}};
        }),0);});return coordinator;
    }
    return new MobileEditor(parseProject(fixture),false,'image',true).page;
}
class MobileEditor {
    readonly page = page('编辑器');
    private session = new MobileSession();
    private shared?: NativeSharedEditor;
    private root = new GridLayout();
    private panes = new GridLayout();
    private preview = new GridLayout();
    private previewSurface?:GridLayout;
    private code = new GridLayout();
    private channels = new StackLayout();
    private channelScroll = scroll(this.channels);
    private canvas = new Canvas();
    private editor = new TextView();
    private tabs = new StackLayout();
    private activeCodeTab?: Button;
    private navigation = new GridLayout();
    private wideLayout = false;
    private channelColumns:1|2=1;
    private codeChrome?: NativeCodeChrome;
    private outputLog = new ScrollView();
    private outputExpanded = false;
    private outputToggle!: Button;
    private time = label('0.00 s','muted',false);
    private modeButton?: Button;
    private localizeCodeActions?:()=>void;
    private paneButtons:{pane:MobilePane;view:Button}[]=[];
    private codeRun?: Button;
    private language!: Button;
    private title = new TextField();
    private status = label('正在初始化…', 'status');
    private diagnostics = label('点击运行，编译全部启用的通道。', 'muted');
    private fps = label('— FPS','muted',false);
    private compileState = label('准备编辑','muted',false);
    private channelDrawer?:{close():void;closed:Promise<void>};
    private channelOpening=false;
    private compiler = new MobileCompiler();
    private wgslCompiler: MobileCompiler['translate'] = (code, options) => this.compiler.translate(code, options);
    private get pane(): MobilePane { return this.session.application.state.pane; }
    private guarded=false;
    private pageActive=false;
    private surfaceVisible=true;
    private syncCapture(){
      this.runtime?.setCaptureVisible(!this.disposed && this.pageActive && this.foreground &&
        this.previewVisible && this.surfaceVisible && !this.guarded);
    }
    private canCompile(explicit:boolean){
      if(this.disposed)return false;
      if(this.guarded){
        if(!explicit || !this.runtime){
          this.message(explicit?'等待原生 WebGPU 初始化':'安全模式 · 请点击运行');
          return false;
        }
        this.guarded=false;
        this.syncCapture();
      }
      return true;
    }
    private async history(){
      this.shared?.controller.flushEdits();
      const studio=this.studio;
      await this.loaded;
      if(this.disposed||studio!==this.studio)return;
      const attached=()=>!this.disposed&&!this.guarded&&this.runtime?.studio===studio?this.runtime:undefined;
      await showNativeHistory(this.page,projects,this.session.application,()=>{
        this.showSource();this.renderChannels();this.draft();void this.compile();
      },attached(),studio,attached);
    }
    private runningId?:string;
    private mount?:GridLayout;
    private rebuilding=false;
    private host?: NativeRenderHost;
    private guard(id?:string){
      if(this.validate||id===this.runningId)return;
      if(this.runningId)markRun(this.runningId,false);
      this.runningId=id;
      if(id)markRun(id,true);
    }
    private async rebuild(){
      if(this.disposed||this.rebuilding)return;
      this.quick?.hide(true);
      this.rebuilding=true;
      try{
        this.shared?.controller.flushEdits();
        if(this.session.dirty)await this.session.application.saveDraft();
        if(this.disposed)return;
        const root=this.mount??this.preview;
        this.hiddenRelease?.();this.hiddenRelease=undefined;
        const host=this.host;this.host=undefined;
        host?.dispose();this.runtime=undefined;this.audio=undefined;
        root.removeChild(this.canvas);
        const canvas=this.canvas=new Canvas();
        canvas.id='editor-render-canvas';canvas.ignoreTouchEvents=true;
        canvas.on('loaded',()=>this.attach());
        if(!this.mount)GridLayout.setRow(canvas,1);
        this.guarded=true;this.select('code');
        root.addChild(canvas);
        eventLog('预览重建');
      }finally{this.rebuilding=false}
    }
    private touch?: NativeTouchInput;
    private desktop?: NativeDesktopInput;
    private studio!:NativeStudio;
    private loaded?:Promise<void>;
    private loadStudio(recovered?:string){
      this.quick?.hide(true);
      if(this.studio){
        if(this.runtime){
          this.runtime.stopAudio?.()
          this.runtime.enableMotion?.(false)
          this.runtime.simulation=undefined
        }
        this.guarded=this.guarded||manual(this.session.project.id);
        if(this.guarded){this.audio?.pause();this.runtime?.setPlaying(false);this.syncCapture()}
      }
      const invalidate=()=>{if(studio===this.studio&&!this.disposed)this.session.application.markModified();};
      const studio=this.studio=new NativeStudio(this.session.project.id,()=>{invalidate();if(studio===this.studio&&!this.disposed)this.draft();},invalidate);
      studio.recoveredDraft=recovered;
      this.loaded=(async()=>{
        await projects.ready();
        const entry=await projects.archive.sceneEntry(studio.id,undefined,!!recovered,recovered);
        if(this.studio!==studio)return;
        studio.base=entry.base;studio.restore(entry.files);
        if(studio.model)studio.model=await warmModel(studio.model,()=>!this.disposed&&this.studio===studio);
        if(this.studio!==studio||this.disposed)return;this.updateMode();
        if(this.runtime&&!this.disposed)this.runtime.studio=undefined;
      })();
      void this.loaded.catch(e=>this.message(String(e)));
      return this.loaded;
    }
    private async saveStudioDraft(project:ShaderProject,pass:CodeId,owner:string){
      const s=this.studio;await this.loaded;
      if(s.id!==project.id)throw Error('已切换作品');
      if(s===this.runtime?.studio)this.runtime.syncView();
      if(s.pendingHits?.size||s.hitError)await s.flushHits();
      await projects.draft(project,pass,owner,s.base,s.persistenceSnapshot());
    }
    private runtime?: NativeShaderRuntime;
    private guiFrameProbe?:FrameProbe;
    private audio?: NativeSoundStream;
    private hiddenRelease?: () => void;
    private changing = false;
    private disposed = false;
    private compileSequence = 0;
    private highlighter?: ReturnType<typeof bindShaderHighlight>;
    private edited=false;
    private readonly draftTask = new TrailingTask(500, () => void this.session.application.saveDraft().catch(error => this.message(String(error))));
    private layoutTimer?: ReturnType<typeof setTimeout>;
    private previewVisible = true;
    private foreground = true;
    private statsAt=0;private fullPreview=false;private previousPane?:MobilePane;private fullscreenButton?:HYNativeButton;private previewControls?:GridLayout;private previewOutput?:Button;private playbackBar?:GridLayout;
    private productPorts():NativeProductPorts{return{page:this.page,app:this.session.application,runtime:()=>this.runtime,compile:()=>this.compile(),changed:()=>this.draft(),flush:()=>this.shared?.controller.flushEdits(),advanced:()=>this.studioTools(true),fullscreen:()=>this.presentation()};}
    private async studioTools(exports:boolean|'timeline'|'debug'=false){
      this.shared?.controller.flushEdits();await this.loaded;
      const runtime=this.runtime;if(!runtime?.studio)throw Error('请等待预览初始化');
      openStudio({...this.creationPorts(),projects,studio:this.studio,renderer:runtime,imageDataUrl,
        refresh:()=>{this.showSource();this.renderChannels();this.draft();},
        jump:(id,line)=>{this.session.pass=id;this.showSource();this.select('code');setTimeout(()=>{if(!this.disposed)focusNativeLine(this.editor,line,1);},80);},
        history:()=>this.history()},exports);
    }
    private creationPorts():NativeCreationPorts{
      const hlsl:HlslTranslator=(source,options)=>this.compiler.hlsl(source,options);
      const builtin=async(id:string)=>dataUrl(path.join(knownFolders.currentApp().path,'assets',builtinTexture(id).file),'image/png');
      return{...this.productPorts(),library:projects.creations,selection:()=>{const r=nativeSelection(this.editor);return (this.editor.text??'').slice(r.start,r.end);},open:async project=>{if(this.session.dirty)await this.session.application.saveDraft();this.session.open(project);await this.loadStudio();this.showSource();this.renderChannels();this.draft();await this.compile();},manifest:project=>createEngineManifest(project,hlsl,this.wgslCompiler,builtin),package:(project,target)=>createEnginePackage(project,hlsl,this.wgslCompiler,builtin,target)};
    }
    private hud?:Label
    private clean=false
    private immersiveGestures=ApplicationSettings.getBoolean('lab.gestures',false)
    private gestureTimer?:ReturnType<typeof setTimeout>
    private immersion(){
      if(!this.fullPreview)return
      this.clean=!this.clean
      if(this.previewControls)this.previewControls.visibility=this.clean?'collapse':'visible'
      if(this.quick){this.quick.hide();this.quick.button.visibility=this.clean?'collapse':'visible'}
      if(this.hud)this.hud.visibility=this.clean?'collapse':'visible'
    }
    private presentation(){clearTimeout(this.gestureTimer);if(this.runtime)this.runtime.playRate=1;if(this.clean)this.immersion();this.editor.dismissSoftInput();this.fullPreview=!this.fullPreview;if(this.fullPreview){this.previousPane=this.pane;this.select('preview');}else{this.select(this.previousPane??'preview');this.previousPane=undefined;}this.root.getChildAt(0).visibility=this.fullPreview?'collapse':'visible';this.status.visibility=this.fullPreview?'collapse':'visible';this.syncPreviewChrome();this.layout();}
    private syncPreviewChrome(){if(this.fullscreenButton){this.fullscreenButton.backgroundImage='~/assets/gallery-actions/'+(this.fullPreview?'fullscreen-exit':'fullscreen')+'.png';this.fullscreenButton.accessibilityLabel=t(this.fullPreview?'退出全屏':'全屏预览');}if(this.previewControls){this.previewControls.columns=this.fullPreview?'44':'110,8,44';this.previewControls.width=this.fullPreview?44:162;if(this.fullscreenButton)GridLayout.setColumn(this.fullscreenButton,this.fullPreview?0:2);}if(this.modeButton)this.modeButton.visibility=this.fullPreview?'collapse':'visible';if(this.previewOutput)this.previewOutput.visibility=this.fullPreview?'collapse':'visible';if(this.playbackBar)this.playbackBar.visibility=this.fullPreview?'collapse':'visible';this.preview.padding=this.fullPreview?0:8;if(this.hud)this.hud.visibility=this.fullPreview?'visible':'collapse';}

    private playingButton!: Button;
    private unlisten = () => { };
    constructor(project: ShaderProject, fork: boolean, initial: CodeId, private readonly validate = false,recovered?:string,safe=false,private startWithControls=false) {
        this.canvas.id='editor-render-canvas';this.compileState.id='editor-compile-state';
        this.session.application.connect({
            projects: {
                open: async context => { const file = await pickFile('project'); return file && !context.signal.aborted ? importWork(file) : null; },
                save: async (snapshot, context) => {
                    if(context.signal.aborted)return 'cancelled';
                    const project=snapshot as ShaderProject,store=projects;
                    const s=this.studio;await this.loaded;
                    if(context.signal.aborted||s!==this.studio||project.id!==s.id)return 'cancelled';
                    if(s===this.runtime?.studio)this.runtime.syncView();
                    if(s.pendingHits?.size||s.hitError)await s.flushHits();
                    if(context.signal.aborted||s!==this.studio)return 'cancelled';
                    s.base=await store.archive.saveChecked(project,s.base,undefined,context.session,false,s.persistenceSnapshot(),s.recoveredDraft??null);
                    s.recoveredDraft=undefined;
                    if(this.studio!==s)return 'cancelled';
                    const state=this.session.application.state,runtime=this.runtime;
                    if(runtime&&!this.disposed&&!context.signal.aborted&&!cameraFacing(project)
                        &&state.session===context.session&&state.revision===context.revision&&state.compile.acceptedRevision===context.revision) {
                        void captureThumbnail(()=>projectThumbnail(runtime),(ms,expire)=>{
                            const timer=setTimeout(expire,ms);return()=>clearTimeout(timer);
                        }).then(async url=>{if(url)await store.updateThumbnail(project,url);}).catch(()=>{});
                    }
                    return 'saved';
                },
                onDraftError: error => { eventLog('草稿保存失败'); if (!this.disposed) this.message(String(error)); },
                saveDraft: async (snapshot, context) => {if(context.signal.aborted)return;const state=this.session.application.state;if(context.session===state.session&&context.revision<=state.savedRevision){if(context.revision===state.revision){await projects.ready();await projects.archive.discardDraft(snapshot.id,context.session);}return;}await this.saveStudioDraft(snapshot as ShaderProject,context.activePass,context.session);},
                checkpoint:async(snapshot,context)=>{await this.loaded;const s=this.studio;if(s.pendingHits?.size||s.hitError)await s.flushHits();if(!context.signal.aborted&&s===this.studio)await projects.checkpoint(snapshot as ShaderProject,'before-conversion',context.activePass,this.studio.snapshot());},
            },
            preview: preparedPreview(() => {
                const runtime = this.runtime;
                if (!runtime) throw Error('等待原生 WebGPU 初始化');
                return { prepare: async project => {
                    await this.loaded;
                    if(this.disposed||runtime!==this.runtime||this.session.project.id!==project.id)throw Error('作品已切换');
                    if(this.guarded)throw Error('仅源码模式，请点击运行');
                    const bytes=estimate(project,runtime.engine.width||1280,runtime.engine.height||720,runtime.bufferFormat,runtime.engine.msaaSamples===4,this.studio.view?.options)+sceneModelBytes(this.studio.useModel?this.studio.model:undefined,this.studio.view?.options,project.passes,project.preview.mode==='scene')+(this.studio.sky?.byteLength??0);
                    if(bytes>96*1048576&&!await Dialogs.confirm('渲染目标与模型、环境文件合计约 '+Math.ceil(bytes/1048576)+' MiB，实际内存可能更高。继续运行？'))throw Error('已取消高负载预览');
                    if(this.disposed||runtime!==this.runtime)throw Error('预览已关闭');
                    this.guard(project.id);
                    try{
                      if(runtime.studio!==this.studio){
                        runtime.studio=this.studio;
                        try{if(this.studio.model&&this.studio.view?.options.detail){
                          await warmDetail(this.studio.model,this.studio.view.options.detail,()=>!this.disposed&&this.runtime===runtime);
                          this.guard(project.id);
                        }
                        runtime.applyStudio()}catch(e){runtime.studio=undefined;throw e}
                      }
                      return await runtime.prepareOwnedSnapshot(project)
                    }
                    catch(e){eventLog('编译失败');throw e}
                }, commit: value => runtime.commit(value), release: value => runtime.releasePrepared(value),
                    play: value => runtime.setPlaying(value), step: () => runtime.step(), reset: () => runtime.reset() };
            }),
        });
        this.session.open(project, fork);void this.loadStudio(recovered);
        if(recovered)this.session.application.markModified();
        this.guarded=!this.validate&&(safe||manual(project.id));
        if(this.guarded)this.session.application.dispatch({type:'pane.select',pane:'code'});
        if (this.session.tabs.includes(initial))
            this.session.pass = initial;
        if (useSharedEditor()) this.shared = new NativeSharedEditor(this.session.application, {
            canCompile: explicit=>this.canCompile(explicit),
            ensurePreview: async () => { if (!this.runtime) throw Error('等待原生 WebGPU 初始化'); this.audio?.reset(); },
            flushEditor: () => { if (!this.changing && this.editor.text !== this.session.source) this.session.setSource(this.editor.text ?? ''); },
            previewModeChanged: () => this.runtime?.setMode(this.session.project.preview.mode, this.session.project.preview.mesh),
            playbackChanged: action => { if (action === 'reset') this.audio?.reset(); if (this.session.application.state.playing) this.startSound(); else this.audio?.pause(); },
            compiled: () => this.presentCompileResult(),
            exportProject: async () => { await shareFile(await projects.export(this.session.project)); },
        });
        this.page.actionBarHidden = true;
        const settings=installNativeSettings(this.page,value=>this.runtime?.setMSAA(value),{inline:true});
        this.root.rows = 'auto,auto,*,auto,1';
        this.root.iosOverflowSafeArea = false;
        this.root.iosOverflowSafeAreaEnabled = false;
        this.page.content = this.root;
        const top=new GridLayout();top.id='editor-project-bar';top.columns='*,auto,auto,auto';top.className='editor-project-bar';
        const sharedHost=new GridLayout();top.addChild(sharedHost);
        if(this.shared)this.shared.mount('project',sharedHost);
        else {
            const name=new GridLayout();name.columns='*,auto,auto';this.title.text=this.session.project.name;localizedProperty(this.title,'hint','作品名称');name.addChild(this.title);
            const save=iconButton(editorIcons.save,'保存作品',()=>this.save(),'primary'),exported=iconButton(editorIcons.export,'导出工程',async()=>{await shareFile(await projects.export(this.session.project));});
            GridLayout.setColumn(save,1);GridLayout.setColumn(exported,2);name.addChild(save);name.addChild(exported);sharedHost.addChild(name);
            this.title.on('textChange',()=>{if(this.title.text!==this.session.project.name){this.session.application.dispatch({type:'project.rename',name:this.title.text||'Untitled shader'});this.draft();}});
        }
        const back=iconButton('back','返回 Gallery',async()=>{this.shared?.controller.flushEdits();if(this.session.dirty)await this.session.application.saveDraft();this.page.frame.goBack();});back.accessibilityIdentifier='editor-back';GridLayout.setColumn(back,1);top.addChild(back);
        GridLayout.setColumn(settings,2);top.addChild(settings);
        const tools=imageButton('more','更多操作',()=>this.tools(tools));GridLayout.setColumn(tools,3);top.addChild(tools);this.root.addChild(top);
        const nav=row(...([['preview','预览'],['code','代码'],['channels','通道']] as const).map(([pane,name])=>{const view=button(name,()=>this.select(pane));this.paneButtons.push({pane,view});view.on('loaded',()=>nativeTab(view,this.pane===pane,true));return view;}));
        this.navigation.addChild(nav);this.navigation.className='editor-navigation';
        GridLayout.setRow(this.navigation,1);this.root.addChild(this.navigation);
        GridLayout.setRow(this.panes, 2);
        this.root.addChild(this.panes);
        GridLayout.setRow(this.status, 3);
        this.root.addChild(this.status);
        GridLayout.setRow(this.compiler.view, 4);
        this.root.addChild(this.compiler.view);
        this.createPreview();
        if(this.validate&&(nativePerformanceRequested()||guiComparisonRequested())){
            // Canvas.width/height address the backing buffer; constrain its native
            // layout instead so both UI variants render the same pixel workload.
            this.canvas.style.width=256;this.canvas.style.height=144;this.canvas.horizontalAlignment='left';this.canvas.verticalAlignment='top';
        }
        this.createCode();
        this.panes.addChild(this.preview);
        this.panes.addChild(this.code);
        this.panes.addChild(this.channelScroll);
        this.showSource();
        this.renderChannels();
        this.root.on('layoutChanged', () => this.scheduleLayout());
        this.canvas.ignoreTouchEvents = true;
        this.canvas.on('loaded', () => this.attach());
        const dropOff=dropFiles(this.root,path=>void perform(()=>withTransfer(path,async file=>{
          if(this.disposed)return
          if(/\.hyshader$/i.test(file)){
            if(this.session.dirty)await this.session.application.saveDraft();
            const doc=await importWork(file)
            if(!this.disposed)this.page.frame.navigate({create:()=>editorPage(doc,true,'image',undefined,true)})
          }else if(/\.(glb|gltf|obj|ply|stl|zip)$/i.test(file)){
            await this.importGeometry(file)
          }else if(/\.(png|jpe?g|heic|webp)$/i.test(file)){
            if(!await Dialogs.confirm('把图片用作 Image 通道 0？')||this.disposed)return
            const dataUrl=imageDataUrl(file),assetId=crypto.randomUUID()
            this.session.application.change(d=>{d.assets.push({id:assetId,name:'Image '+(d.assets.length+1),kind:'image',dataUrl});passOf(d,'image').channels[0]={kind:'image',assetId}})
            this.renderChannels();this.draft();if(!this.guarded)await this.compile()
          }else throw Error('请拖入图片、GLB / glTF / OBJ 模型或 .hyshader 工程')
        })))
        const stopLifecycle=this.bindLifecycle();
        const stateOff = this.shared ? observeEditorDocument(this.session, {
            showSource: () => {this.channelDrawer?.close();this.showSource();}, renderChannels: () => this.renderChannels(),
            syncSource: source => { if (!this.changing && this.editor.text !== source) { this.changing = true; this.editor.text = source; this.changing = false; this.highlight(); } },
            title: () => {}, draft: () => this.draft(),
        }) : () => {};
        const saveOff=this.shared?this.shared.controller.subscribe(state=>saveIndicator(state)+':'+saveMessage(state),()=>this.syncTabSaveState()):this.session.application.subscribe(()=>this.syncTabSaveState());
        const compileLabel=()=>{const status=this.session.application.state.compile.status;this.compileState.text=t(status==='ready'?'已编译':status==='compiling'?'正在编译…':status==='failed'?'编译失败':'代码已修改');this.compileState.color=new Color(status==='failed'?shaderAppearance.color.danger:status==='ready'?shaderAppearance.color.saved:shaderAppearance.color.muted);this.outputLog.visibility=status==='failed'||this.outputExpanded?'visible':'collapse';this.codeChrome?.setErrors(this.session.application.state.compile.diagnostics.filter(d=>d.pass===this.session.pass&&d.severity==='error').map(d=>d.line));};
        const compileOff=this.session.application.select(state=>state.compile.status,compileLabel);
        const localeOff=onLocaleChange(()=>{compileLabel();this.renderChannels();if(this.rail?.visibility==='visible')this.wideControls(true,true)
        this.syncTabSaveState();this.updateMode();this.localizeCodeActions?.();});
        this.unlisten = () => { dropOff();stopLifecycle();localeOff();compileOff();saveOff();stateOff(); };
        this.layout();
    }
    private bindLifecycle(){
        let uncover:(()=>void)|undefined
        this.page.on('navigatedTo',()=>{
          this.pageActive=true;
          this.syncCapture();
          if(uncover){uncover();uncover=undefined;this.startSound()}
        })
        this.page.on('navigatingFrom', event => {
          this.pageActive=false;
          this.syncCapture();
          if(!(event as {isBackNavigation?:boolean}).isBackNavigation){this.runtime?.releaseInput();this.audio?.pause();uncover=this.host?.pausePresentation()}
          if ((event as {
            isBackNavigation?: boolean;
        }).isBackNavigation)
            this.dispose(); });
        const lowMemory=()=>{this.runtime?.trimCaches?.();eventLog('内存警告');this.message('内存紧张，已清理预览缓存')};
        Application.on(Application.lowMemoryEvent,lowMemory);
        const suspend = () => {this.guard();this.runtime?.trimCaches?.();if(this.studio.recording)this.studio.changed();if(this.session.dirty)void this.session.application.saveDraft().catch(error=>this.message(String(error)));clearTimeout(this.gestureTimer);if(this.runtime)this.runtime.playRate=1;this.foreground = false; this.shared?.suspend(); this.audio?.pause(); this.runtime?.releaseInput(); this.syncCapture(); };
        Application.on(Application.suspendEvent, suspend);
        const resume = () => { if(this.runtime?.status().ready)this.guard(this.session.project.id); this.foreground = true; this.shared?.resume(); this.syncCapture(); };
        Application.on(Application.resumeEvent, resume);
        return ()=>{
          Application.off(Application.lowMemoryEvent,lowMemory);
          Application.off(Application.suspendEvent,suspend);
          Application.off(Application.resumeEvent,resume);
        }
    }
    private quick?:QuickControls;
    private async quickTexture(){
      const app=this.session.application,project=this.session.project
      if(passOf(project,'image').channels[0]?.kind!=='none'&&!await Dialogs.confirm('替换 Image 通道 0 的贴图？'))return
      const channel=await this.upload('上传图片')
      if(!channel||this.disposed)return
      app.dispatch({type:'channel.set',pass:'image',index:0,channel})
      const mix=app.state.project.parameters?.find(v=>v.slot===4&&v.name==='贴图混合')
      if(mix)app.configureParameters(app.state.project.parameters!.map(v=>v===mix?{...v,value:.8}:v))
      this.renderChannels();this.draft();await this.compile();this.quick?.show()
    }
    private createPreview() {
        if (!this.shared) { this.createLegacyPreview(); return; }
        this.preview.rows = '*,auto,auto';this.preview.className='editor-preview';
        const surface=new GridLayout();this.previewSurface=surface;surface.className='editor-preview-surface';surface.clipToBounds=true;this.preview.addChild(surface);
        const mount=this.mount=new GridLayout();mount.addChild(this.canvas);
        this.shared.mount('preview',surface,mount,value=>{this.surfaceVisible=value;if(!value)this.runtime?.releaseInput();this.syncCapture();});
        const grip=this.miniHandle=label('拖动 · 双击关闭','muted',false)
        grip.height=32;grip.textAlignment='center';grip.verticalAlignment='top';grip.backgroundColor=new Color('#CC101621');grip.visibility='collapse';grip.accessibilityLabel='拖动小窗，双击关闭，捏合调整大小'
        let x=0,y=0,scale=0
        grip.on('pan',e=>{const p=e as import('@nativescript/core').PanGestureEventData;
          if(p.state===1){x=this.miniX;y=this.miniY}
          this.miniX=x+p.deltaX;this.miniY=y+p.deltaY
          const max=this.placeMini()
          if(p.state===3){this.miniX=this.preview.translateX>max/2?0:-max;this.miniY=this.preview.translateY;this.placeMini()}
        })
        grip.on('doubleTap',()=>{this.floating=false;this.layout()})
        grip.on('pinch',e=>{if(grip.visibility!=='visible')return
          const p=e as import('@nativescript/core').PinchGestureEventData
          if(p.state===1)scale=this.miniScale
          this.miniScale=Math.max(.3,Math.min(.85,scale*p.scale))
          this.placeMini();if(p.state===3)ApplicationSettings.setNumber('shaderlab.miniScale',this.miniScale)
        })
        surface.addChild(grip)
        const modeButton=new HYNativeButton({text:'Canvas',icon:'chevronDown',variant:'secondary',size:'compact',a11y:{label:t('渲染方式')}},shaderTheme);
        localizedProperty(modeButton,'accessibilityLabel','渲染方式');modeButton.width=110;modeButton.height=44;modeButton.accessibilityIdentifier='editor-preview-mode';this.modeButton=modeButton;
        modeButton.on('tap',()=>void perform(async()=>{
            const studio=this.studio;
            const choice=await pickNative(modeButton,'渲染方式',[...shaderPreviewModes.map(option=>({value:option.value,label:t(option.label)})),
                ...['plane','cylinder','capsule','compare'].map((value,i)=>({value,label:['平面','圆柱体','胶囊体','几何体对比'][i]})),
                ...(studio.model?[{value:'model',label:t('自定义模型')}]:[]),{value:'upload',label:t('上传模型…')+'  OBJ / GLB / glTF / STL / PLY / ZIP'}],
                this.session.project.preview.mode==='canvas'?'canvas':studio.model&&studio.useModel?'model':studio.view.shape||this.session.project.preview.mesh);
            if(!choice||this.disposed||studio!==this.studio)return;
            if(choice==='upload'){
              const f=await pickFile('model')
              if(f)await withTransfer(f,async path=>{if(!this.disposed&&studio===this.studio)await this.importGeometry(path)})
              return
            }
            if(studio.model&&choice!=='canvas'){
              studio.useModel=choice==='model';studio.changed()
            }
            if(choice!=='canvas'){
              const next=['plane','cylinder','capsule','compare'].includes(choice)?choice:'';
              if(studio.view.shape!==next){studio.view.shape=next;studio.changed()}
            }
            if(choice==='model'||(studio.view.shape&&choice!=='canvas')){
              const mesh=this.session.project.preview.mesh
              this.session.application.dispatch({type:'preview.mode',mode:'scene',mesh});this.runtime?.setMode('scene',mesh);this.updateMode();return;
            }
            const selected=shaderPreviewModes.find(option=>option.value===choice);if(!selected||this.disposed)return;
            const mesh=selected.value==='canvas'?this.session.project.preview.mesh:selected.value as typeof this.session.project.preview.mesh;
            this.session.application.dispatch({type:'preview.mode',mode:selected.value==='canvas'?'canvas':'scene',mesh});this.runtime?.setMode(this.session.project.preview.mode,mesh);this.updateMode();this.draft();
        }));const controls=this.previewControls=new GridLayout();controls.columns='110,8,44';controls.width=162;controls.height=44;controls.horizontalAlignment='right';controls.verticalAlignment='top';controls.margin=8;controls.addChild(modeButton);
        const fullscreen=this.fullscreenButton=imageButton('fullscreen','全屏预览',()=>this.presentation(),'secondary');fullscreen.id=fullscreen.accessibilityIdentifier='editor-fullscreen';GridLayout.setColumn(fullscreen,2);controls.addChild(fullscreen);surface.addChild(controls);this.updateMode();
        const outputButton=button('Image',async()=>{
            const ids=this.session.project.passes.filter(p=>p.enabled).map(p=>p.id);
            const choice=await pickNative(outputButton,'预览输出',ids.map(id=>({value:id,label:PASS_LABELS[id]})),this.runtime?.viewed??'image');
            const id=ids.find(id=>id===choice);if(id&&this.runtime){this.runtime.viewed=id;outputButton.text=PASS_LABELS[id];this.host?.requestFrame();}
        },'',false);this.previewOutput=outputButton;outputButton.accessibilityLabel=t('预览输出');outputButton.horizontalAlignment='left';outputButton.verticalAlignment='top';outputButton.margin=8;surface.addChild(outputButton);
        this.quick=new QuickControls(this.productPorts(),()=>this.quickTexture(),()=>nativeSharing(this.productPorts()),playing=>{
          this.session.application.dispatch({type:'preview.play',value:playing})
          if(playing)this.startSound();else this.audio?.pause()
        })
        const hud=this.hud=label('','muted',false)
        hud.visibility='collapse';hud.verticalAlignment='top';hud.horizontalAlignment='left';hud.margin=8;hud.padding=8;hud.backgroundColor=new Color('#bb101122')
        hud.on('tap',()=>void perform(async()=>{
          const c=await pickNative(hud,'全屏设置',[
           {label:this.immersiveGestures?'关闭全屏手势':'启用单击隐藏、双击播放和长按慢放',value:'gesture'},
           {label:'横向画幅',value:'wide'},{label:'纵向画幅',value:'tall'},{label:'自适应',value:'auto'}
          ])
          if(c==='gesture'){this.immersiveGestures=!this.immersiveGestures;ApplicationSettings.setBoolean('lab.gestures',this.immersiveGestures)}
          else if(c){this.stage=c;this.layout()}
        }))
        surface.addChild(hud)
        surface.addChild(this.quick.button);surface.addChild(this.quick.panel)
        const playback=this.playbackBar=new GridLayout();playback.columns='*,auto';playback.className='editor-playback';const toolbar=new GridLayout();playback.addChild(toolbar);this.shared.mount('toolbar',toolbar);
        const stats=new StackLayout();stats.verticalAlignment='middle';stats.paddingLeft=4;this.time.fontSize=11;this.fps.fontSize=11;this.time.textAlignment=this.fps.textAlignment='right';stats.addChild(this.time);stats.addChild(this.fps);GridLayout.setColumn(stats,1);playback.addChild(stats);GridLayout.setRow(playback,1);this.preview.addChild(playback);
    }
    private async importGeometry(file:string){
      await this.loaded;
      const s=this.studio,r=this.runtime,old=s.model,enabled=s.useModel;
      if(!r||r.studio!==s)throw Error('请先运行作品')
      const model=await reviewModel(file,this.page,r,()=>!this.disposed&&s===this.studio&&r===this.runtime)
      if(!model)return
      if(this.disposed||s!==this.studio||r!==this.runtime||s!==r.studio)return
      const previousView=s.view;
      try{s.replaceModel(model);r.applyStudio()}catch(e){s.view=previousView;s.model=old;s.useModel=enabled;r.applyStudio();throw e}
      const mesh=this.session.project.preview.mesh
      this.session.application.dispatch({type:'preview.mode',mode:'scene',mesh});r.setMode('scene',mesh);s.changed();this.updateMode()
    }
    private updateMode(){if(this.modeButton){const value=this.session.project.preview;this.modeButton.text=value.mode==='scene'&&this.studio?.model&&this.studio.useModel?t('自定义模型'):value.mode==='scene'&&this.studio?.view?.shape?this.studio.view.shape:t(shaderPreviewModes.find(option=>option.value===(value.mode==='canvas'?'canvas':value.mesh))?.label??'Canvas');}}
    private createLegacyPreview() {
        this.preview.rows = 'auto,*,auto,auto';
        const bar = row(iconButton(editorIcons.run, '运行', () => this.compile(true), 'primary'));
        this.playingButton = iconButton(editorIcons.pause, '暂停', () => { if (!this.runtime)
            return; const play = !this.runtime.playing; this.session.application.dispatch({ type: 'preview.play', value: play }); (this.playingButton as HYNativeButton).setPresentation({text:'',icon:play?editorIcons.pause:editorIcons.play,variant:'quiet',a11y:{label:t(play?'暂停':'播放')}},shaderTheme); this.playingButton.accessibilityLabel = play ? '暂停' : '播放'; if (play)
            this.startSound();
        else
            this.audio?.pause(); });
        bar.addChild(this.playingButton);
        bar.addChild(iconButton(editorIcons.reset, '重置', () => { this.session.application.dispatch({ type: 'preview.reset' }); this.audio?.reset(); this.startSound(); }));
        bar.addChild(iconButton(editorIcons.step, '单帧', () => { this.session.application.dispatch({ type: 'preview.step' }); this.audio?.pause(); (this.playingButton as HYNativeButton).setPresentation({text:'',icon:editorIcons.play,variant:'quiet',a11y:{label:t('播放')}},shaderTheme); this.playingButton.accessibilityLabel = '播放'; }));
        this.preview.addChild(scroll(bar, true));
        GridLayout.setRow(this.canvas, 1);
        this.preview.addChild(this.canvas);
        const options = row(button('Canvas / 3D', async () => { const value = await Dialogs.action({ title: t('渲染方式'), cancelButtonText: t('取消'), actions: ['Canvas', '球体', '立方体', '圆环'] }); if (value === '取消')
            return; this.session.application.dispatch({ type: 'preview.mode', mode: value === 'Canvas' ? 'canvas' : 'scene', mesh: value === '立方体' ? 'box' : value === '圆环' ? 'torus' : 'sphere' }); this.runtime?.setMode(this.session.project.preview.mode, this.session.project.preview.mesh); this.draft(); }), button('查看通道', async () => { const ids = this.session.project.passes.filter(p => p.enabled).map(p => p.id); const choice = await Dialogs.action({ title: t('预览输出'), cancelButtonText: t('取消'), actions: ids.map(id => PASS_LABELS[id]) }); const id = ids.find(id => PASS_LABELS[id] === choice); if (id && this.runtime) {
            this.runtime.viewed = id;
            this.host?.requestFrame();
        } }), button('分辨率', async () => { const choice = await Dialogs.action({ title: t('渲染比例'), cancelButtonText: t('取消'), actions: PREVIEW_SCALES.map(s => s * 100 + '%') }); const scale = PREVIEW_SCALES.find(s => s * 100 + '%' === choice); if (scale) {
            await this.legacyScale(scale);
        } }), button('键盘', () => this.keyboard()));
        const optionsScroll = scroll(options, true);
        GridLayout.setRow(optionsScroll, 2);
        this.preview.addChild(optionsScroll);
        const help = label('触摸：iMouse · 3D：拖动旋转、双指缩放', 'muted');
        help.margin = 8;
        GridLayout.setRow(help, 3);
        this.preview.addChild(help);
    }
    private stage='auto';
    private floating=false;
    private rail?:ScrollView;
    private divider?:Label;
    private railShown=ApplicationSettings.getBoolean('shaderlab.rail',true)
    private railKey=''
    private wideControls(wide:boolean,split:boolean){
      if(split&&!this.divider){
        const grip=this.divider=label('⋮','section',false)
        grip.width=18;grip.margin=0;grip.horizontalAlignment='right';grip.verticalAlignment='middle';grip.height=72;grip.textAlignment='center';grip.style.zIndex=40;grip.backgroundColor=new Color('#343765')
        grip.accessibilityLabel='拖动调整预览宽度'
        let base=0
        grip.on('pan',raw=>{
         const e=raw as import('@nativescript/core').PanGestureEventData
         if(e.state===1)base=this.preview.getActualSize().width
         if(e.state===2){
           this.ratio=Math.min(.68,Math.max(.32,(base+e.deltaX)/Math.max(1,this.panes.getActualSize().width-(this.rail?.visibility==='visible'?208:0))))
           this.layout()
         }
         if(e.state===3)ApplicationSettings.setNumber('shaderlab.split',this.ratio)
        })
        this.panes.addChild(grip)
      }
      if(this.divider)this.divider.visibility=split?'visible':'collapse'
      if(this.rail)this.rail.visibility=wide?'visible':'collapse'
      if(!wide)return
      if(!this.rail){this.rail=new ScrollView();GridLayout.setColumn(this.rail,2);this.panes.addChild(this.rail)}
      const app=this.session.application,ps=app.state.project.parameters??[]
      const key=JSON.stringify([app.state.session,this.session.tabs,this.session.pass,ps])
      if(key===this.railKey)return
      this.railKey=key
      const list=new StackLayout();list.padding=8;this.rail.content=list
      list.addChild(label('工程 · Pass','section'))
      for(const pass of this.session.tabs)list.addChild(button((pass===this.session.pass?'● ':'')+PASS_LABELS[pass],()=>{this.session.pass=pass;this.showSource();this.renderChannels();this.layout()},'',false))
      list.addChild(button('参数与预设',()=>{nativeParameters(this.productPorts())}))
      for(const p of ps){
       if(p.kind!=='float')continue
       const title=label(p.name+' · '+p.value,'muted',false),slider=new Slider()
       slider.minValue=0;slider.maxValue=Math.ceil((p.max!-p.min!)/p.step!);slider.value=Math.round((Number(p.value)-p.min!)/p.step!)
       slider.accessibilityLabel=p.name
       slider.on('valueChange',()=>{
         if(this.disposed||this.rail?.content!==list)return
         const value=Number(Math.min(p.max!,p.min!+Math.round(slider.value)*p.step!).toFixed(7))
         const params=(app.snapshot().parameters??[]).map(v=>v.slot===p.slot?{...v,value}:v)
         const change=app.configureParameters(params)
         title.text=p.name+' · '+value
         if(change.recompile)void perform(()=>this.compile());else this.runtime?.setParameters(params)
         this.draft()
       })
       list.addChild(title);list.addChild(slider)
      }
      list.addChild(button('时间轴与关键帧',()=>this.studioTools('timeline')))
      list.addChild(button('调试与取色',()=>this.studioTools('debug')))
      list.addChild(button('导出队列',()=>this.studioTools(true)))
    }
    private ratio=ApplicationSettings.getNumber('shaderlab.split',0);
    private miniScale=ApplicationSettings.getNumber('shaderlab.miniScale',.45);
    private miniHandle?:Label;
    private miniX=0;
    private miniY=0;
    private async chooseLayout(){
      if(this.wideLayout){
        const choice=await pickNative(this.editor,'预览宽度',[...[35,45,55,65].map(n=>({value:String(n),label:n+'%'})),{value:'rail',label:'显示 / 隐藏宽屏侧栏'}])
        if(choice==='rail'){this.railShown=!this.railShown;ApplicationSettings.setBoolean('shaderlab.rail',this.railShown)}
        else if(choice){this.ratio=Number(choice)/100;ApplicationSettings.setNumber('shaderlab.split',this.ratio)}
      }else{
        if(!this.previewSurface)return;
        this.floating=!this.floating;this.select('code')
      }
      this.layout()
    }
    private placeMini(){
      const bounds=this.panes.getActualSize()
      const width=Math.min(bounds.width,Math.max(124,bounds.width*this.miniScale))
      const height=Math.min(bounds.height,Math.max(100,width*.7))
      this.preview.width=width;this.preview.height=height
      const x=Math.max(0,bounds.width-width)
      this.preview.translateX=Math.max(0,Math.min(x,x+this.miniX))
      this.preview.translateY=Math.max(0,Math.min(bounds.height-height,this.miniY))
      return x
    }
    private createCode() {
        this.code.rows = 'auto,auto,*,auto,auto';this.code.className='editor-code';
        this.tabs.orientation = 'horizontal';
        this.tabs.className = 'toolbar';
        const tabBar=new GridLayout();tabBar.className='editor-pass-bar';tabBar.columns='*,auto,auto,auto';tabBar.addChild(scroll(this.tabs,true));
        for(const[index,title,command]of [[1,'撤销','undo'],[2,'重做','redo']] as const){const control=imageButton(command,title,()=>this.editorCommand(command));control.accessibilityIdentifier='editor-'+command;GridLayout.setColumn(control,index);tabBar.addChild(control);}
        const reference=button('内置变量',()=>{
            const body=new StackLayout();body.padding=20;
            for(const [name,description] of shaderReference){body.addChild(label(name));const detail=label(description,'muted');detail.marginBottom=12;body.addChild(detail);}
            hyShowNativeOverlay(this.page,{title:t('内置变量'),content:body,theme:shaderTheme,kind:'drawer',closeLabel:t('关闭'),returnFocus:reference});
        });GridLayout.setColumn(reference,3);tabBar.addChild(reference);this.code.addChild(tabBar);
        this.session.application.connect({ convertSource: createSourceConverter({
            wgsl: this.wgslCompiler,
            hlsl: (code, options) => this.compiler.hlsl(code, options),
        }) });
        this.language = button('WGSL', async () => {
            const choice = await pickNative(this.language,'转换代码语言',SHADER_LANGUAGES.map(value=>({value:LANGUAGE_LABELS[value],label:LANGUAGE_LABELS[value]})),LANGUAGE_LABELS[this.session.language]);
            if (this.disposed || (!choice||!SHADER_LANGUAGES.some(value=>LANGUAGE_LABELS[value]===choice)) || choice.toLowerCase() === this.session.language) return;
            this.language.isEnabled = false;
            this.message('正在转换代码…');
            try {
                if(nativeComposing(this.editor))throw Error(t('请先确认输入法候选，再保存或运行。'));
                const plan=await this.session.application.prepareLanguageConversion(this.session.pass,choice.toLowerCase() as ShaderLanguage);
                if (plan&&await reviewNativeConversion(this.page,this.session.application,plan)) {
                    this.showSource(); this.draft(); this.message(t('已转换为 {language}',{language:choice}));
                }
            } finally { if (!this.disposed) { this.language.isEnabled = true; this.showSource(); } }
        });
        this.language.accessibilityIdentifier = 'shader-language';
        const detect=button('自动识别',()=>{this.session.autoDetect=!this.session.autoDetect;paintDetect();});
        detect.accessibilityIdentifier='editor-detect-language';const paintDetect=()=>{(detect as HYNativeButton).setPresentation({text:t('自动识别'),icon:this.session.autoDetect?'check':undefined,variant:'quiet',size:'compact',a11y:{label:t('粘贴时自动识别语言')}},shaderTheme);detect.accessibilityState=this.session.autoDetect?'checked':undefined;};this.localizeCodeActions=paintDetect;paintDetect();
        (this.language as HYNativeButton).setPresentation({text:LANGUAGE_LABELS[this.session.language],icon:'chevronDown',variant:'secondary',size:'compact'},shaderTheme);this.language.minWidth=88;
        const more=imageButton('more','代码操作',()=>this.codeTools(more));more.accessibilityIdentifier='editor-code-tools';
        const actions=new GridLayout();actions.columns='auto,*,auto,auto,auto';actions.className='editor-code-actions';actions.addChild(this.language);GridLayout.setColumn(detect,1);detect.horizontalAlignment='left';actions.addChild(detect);const hide=iconButton('chevronDown','收起键盘',()=>this.editor.dismissSoftInput());hide.accessibilityIdentifier='editor-hide-keyboard';hide.visibility='collapse';this.editor.on('focus',()=>{hide.visibility='visible';if(this.pane!=='code')this.session.application.dispatch({type:'pane.select',pane:'code'});});this.editor.on('blur',()=>hide.visibility='collapse');GridLayout.setColumn(hide,2);actions.addChild(hide);GridLayout.setColumn(more,3);actions.addChild(more);this.codeRun=iconButton(editorIcons.run,'运行',()=>this.compile(true),'primary');this.codeRun.accessibilityIdentifier='editor-code-run';GridLayout.setColumn(this.codeRun,4);actions.addChild(this.codeRun);GridLayout.setRow(actions,1);this.code.addChild(actions);
        this.editor.className='editor-source';this.editor.accessibilityIdentifier='shader-code';
        this.editor.autocorrect = false;
        this.editor.autocapitalizationType = 'none';
        this.editor.hint = '';
        this.codeChrome=new NativeCodeChrome(this.editor);const keyboard=new EditorKeyboardHost(this.editor,command=>void perform(()=>this.editorCommand(command)));keyboard.content=this.editor;this.codeChrome.mount(keyboard);
        if(this.shared){const host=new GridLayout();GridLayout.setRow(host,2);this.code.addChild(host);this.shared.mount('editor',host,this.codeChrome.view,undefined,()=>{this.editor.focus();});}
        else {GridLayout.setRow(this.codeChrome.view,2);this.code.addChild(this.codeChrome.view);}
        this.editor.on('loaded', () => { if (isAndroid) {
            const view = this.editor.android as android.widget.EditText;
            view.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE | android.text.InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            view.setTypeface(android.graphics.Typeface.MONOSPACE);
            view.setGravity(android.view.Gravity.TOP | android.view.Gravity.LEFT);
        }
        else {
            const view = this.editor.ios as UITextView;
            view.font = UIFont.monospacedSystemFontOfSizeWeight(13, UIFontWeightRegular);
            view.spellCheckingType = UITextSpellCheckingType.No;
            view.smartQuotesType = UITextSmartQuotesType.No;
            view.smartDashesType = UITextSmartDashesType.No;
        } this.highlight(); });
        this.highlighter = bindShaderHighlight(this.editor, () => this.session.language);
        const bar=codeBar(this.editor,()=>this.session.language,source=>{
            this.session.setSource(source);this.showSource();this.draft()
        },()=>void perform(()=>this.chooseLayout()),{
 app:this.session.application,page:this.page,compile:()=>this.compile(),tools:()=>void perform(()=>this.codeTools(this.editor)),
 jump:(id,line)=>{this.session.pass=id;this.showSource();this.renderChannels();focusNativeLine(this.editor,line)}
 });
        this.code.rows='auto,auto,*,auto,auto,auto';
        GridLayout.setRow(bar,5);this.code.addChild(bar)
        this.editor.on('textChange', () => { if (this.changing)
            return; try {
            const before=this.session.source,after=this.editor.text??'';if(before===after)return;let start=0,endBefore=before.length,endAfter=after.length;while(start<endBefore&&start<endAfter&&before[start]===after[start])start++;while(endBefore>start&&endAfter>start&&before[endBefore-1]===after[endAfter-1]){endBefore--;endAfter--;}
            if(after.slice(start,endAfter)==='\n'&&endBefore===start&&!nativeComposing(this.editor)){
              const indent=(before.slice(0,start).split('\n').at(-1)?.match(/^\s*/)?.[0]??'')+(/[({[]\s*$/.test(before.slice(0,start))?'  ':'')
              if(indent){
                const next=after.slice(0,endAfter)+indent+after.slice(endAfter)
                this.session.setSource(next);this.showSource();this.draft();selectNativeRange(this.editor,endAfter+indent.length);return
              }
            }
            const group=Math.max(endBefore-start,endAfter-start)<=4&&!/[\n\r]/.test(before.slice(start,endBefore)+after.slice(start,endAfter));
            this.session.setSource(after,this.session.language,group);
            this.draft();

        }
        catch (error) {
            this.message(String(error));
        } });
        this.outputLog.content=this.diagnostics;this.outputLog.maxHeight=110;this.outputLog.visibility='collapse';this.outputLog.className='editor-output-body';
        this.outputToggle=button('编译输出',()=>{this.outputExpanded=!this.outputExpanded;this.outputLog.visibility=this.outputExpanded||this.session.application.state.compile.status==='failed'?'visible':'collapse';});this.outputToggle.accessibilityIdentifier='editor-output-toggle';
        const outputHeading=new GridLayout();outputHeading.columns='*,auto';outputHeading.className='editor-output-heading';outputHeading.addChild(this.outputToggle);this.outputToggle.horizontalAlignment='left';this.compileState.marginRight=12;this.compileState.verticalAlignment='middle';GridLayout.setColumn(this.compileState,1);outputHeading.addChild(this.compileState);GridLayout.setRow(outputHeading,3);this.code.addChild(outputHeading);
        GridLayout.setRow(this.outputLog,4);this.code.addChild(this.outputLog);
    }
    private editorCommand(command:EditorCommand){
        if(this.disposed)return;if(nativeComposing(this.editor)){this.message(t('请先确认输入法候选，再保存或运行。'));return;}
        if(command==='save')return this.save();if(command==='run')return this.compile(true);
        if(command==='find'||command==='replace'){this.select('code');openNativeSearch(this.page,this.editor,this.session.application,()=>{this.showSource();this.draft();});return;}
        if(command==='undo')this.session.application.undoSource();else this.session.application.redoSource();this.showSource();this.draft();
    }
    private async codeTools(anchor:View){
        const choices=['预览布局','创作工作台','创作素材库','导出到引擎','导出 HYA 素材','参数与预设','画面与 Pass 调试','撤销','重做','查找与替换','版本历史','粘贴','生成代码','声音','Shader 键盘'];
        const choice=await pickNative(anchor,'代码操作',choices.map(value=>({value,label:t(value)})));
        if(this.disposed)return;
        if(choice==='预览布局')await this.chooseLayout();else if(choice==='创作工作台')await this.studioTools();else if(choice==='创作素材库')await nativeCreationLibrary(this.creationPorts());else if(choice==='导出到引擎')nativeEngineExport(this.creationPorts());else if(choice==='导出 HYA 素材')nativeEngineExport(this.creationPorts(),true);else if(choice==='参数与预设')nativeParameters(this.productPorts());else if(choice==='画面与 Pass 调试')await nativeInspection(this.productPorts());else if(choice==='撤销')this.editorCommand('undo');else if(choice==='重做')this.editorCommand('redo');else if(choice==='查找与替换')this.editorCommand('find');else if(choice==='版本历史')await this.history();
        else if(choice==='粘贴'){this.session.paste(await readClipboard());this.showSource();this.draft();}
        else if(choice==='生成代码')await this.generated();
        else if(choice==='声音'){if(this.audio?.playing)this.audio.pause();else this.startSound();}
        else if(choice==='Shader 键盘')this.keyboard();
    }
    private showSource() {
        if(!this.validate){ApplicationSettings.setString('library.lastId',this.session.project.id);ApplicationSettings.setString('library.lastPass',this.session.pass)}
        this.changing = true; this.editor.text = this.session.source; this.language.text = LANGUAGE_LABELS[this.session.language]; this.language.accessibilityLabel = this.language.text; this.tabs.removeChildren();this.activeCodeTab=undefined;
        for (const id of this.session.tabs) {
            const tab=button(PASS_LABELS[id], () => { this.session.pass = id; this.showSource(); this.renderChannels(); }, '');
            nativeTab(tab,id===this.session.pass);tab.on('loaded',()=>nativeTab(tab,id===this.session.pass));
            if(id===this.session.pass){tab.paddingRight=24;this.activeCodeTab=tab;}
            this.tabs.addChild(tab);
        }
        this.syncTabSaveState();this.updateMode();this.localizeCodeActions?.();this.codeChrome?.setErrors(this.session.application.state.compile.diagnostics.filter(d=>d.pass===this.session.pass&&d.severity==='error').map(d=>d.line));this.tabs.addChild(iconButton('add', '添加 Buffer、Sound 或 Common', () => this.addPass())); this.changing = false; setTimeout(() => this.highlight(), 0); }
    private syncTabSaveState() {
        if(!this.activeCodeTab)return;
        const view=this.shared?.controller.getSnapshot(),modified=view?saveIndicator(view)==='modified':this.session.dirty||this.session.application.state.save.status==='failed';
        paintNativeIcon(this.activeCodeTab,modified?'edited':'check',13,'right center');
        const save=this.session.application.state.save,description=save.status==='saving'?'正在保存…':save.status==='failed'?'保存失败：'+save.error:modified?'有未保存的修改':'已保存';
        this.activeCodeTab.accessibilityLabel=PASS_LABELS[this.session.pass]+' · '+description;
    }
    private highlight() { if (!this.disposed)
        this.highlighter?.refresh(); }
    private draft() {this.edited=true;if (!this.shared) this.status.text = t('有未保存的修改'); this.draftTask.request(); }
    private async save() { if(this.shared){await this.shared.controller.save();await this.session.application.saveDraft();return;} if (!await this.session.application.save() || this.disposed) return; this.status.text = t(this.session.dirty ? '已保存；仍有新的修改' : '已保存到我的作品'); await this.session.application.saveDraft(); }
    private select(pane: MobilePane) { this.session.application.dispatch({ type: 'pane.select', pane }); if (pane !== 'code')
        this.editor.dismissSoftInput(); this.layout(); }
    private scheduleLayout() {
        if (this.disposed || this.layoutTimer)
            return;
        this.layoutTimer = setTimeout(() => {
            this.layoutTimer = undefined;
            if (!this.disposed)
                this.layout();
        }, 0);
    }
    // NativeScript parses column sizes as integer pixels or integer star weights,
    // so percentages (43%) and fractional stars (0.43*) cannot express this split.
    private layout() {
        if(this.disposed)return;
        const bounds=this.panes.getActualSize(),viewport=this.root.getActualSize(),layout=mobileLayout(bounds.width,bounds.height,this.pane),split=layout.split&&!this.fullPreview;
        const mini=!!this.previewSurface&&this.floating&&!split&&this.pane==='code'&&!this.fullPreview
        if(this.ratio)layout.previewFraction=this.ratio
        if(this.miniHandle&&(this.miniHandle.visibility==='visible')!==mini){
          this.miniHandle.visibility=mini?'visible':'collapse'
          if(this.quick){this.quick.hide();this.quick.button.visibility=mini?'collapse':'visible'}
          this.preview.style.zIndex=mini?20:0;this.preview.horizontalAlignment=mini?'left':'stretch';this.preview.verticalAlignment=mini?'top':'stretch'
          if(!mini){this.preview.width=this.preview.height='auto';this.preview.translateX=this.preview.translateY=0;this.syncPreviewChrome()}
          if(this.previewControls)this.previewControls.visibility=mini?'collapse':'visible'
          if(mini){if(this.playbackBar)this.playbackBar.visibility='collapse';if(this.previewOutput)this.previewOutput.visibility='collapse'}
        }
        if(mini)this.placeMini()
        const columns:1|2=viewport.width>viewport.height?2:1,columnsChanged=columns!==this.channelColumns;
        this.channelColumns=columns;
        const rows=Math.ceil(4/columns),desiredChannels=this.session.pass==='common'?104:40+rows*100+(rows-1)*8+(this.session.pass==='image'?0:44);
        const channelHeight=Math.min(desiredChannels,Math.max(180,bounds.height-200));
        if(this.previewSurface){
            this.preview.rows=split?'auto,auto,auto,*':'*,auto,auto';
            const height=split?Math.max(120,Math.round(Math.min(Math.max(120,bounds.height-channelHeight-72),(bounds.width*layout.previewFraction-16)*.75))):'auto';
            if(this.fullPreview&&this.stage!=='auto'){
              const ratio=this.stage==='wide'?16/9:9/16,w=Math.min(bounds.width,ratio*bounds.height)
              this.previewSurface.width=w;this.previewSurface.height=w/ratio
            }else{this.previewSurface.width='auto';if(this.previewSurface.height!==height)this.previewSurface.height=height;}
        }
        this.navigation.visibility=split||this.fullPreview?'collapse':'visible';if(this.codeRun)this.codeRun.visibility=split?'collapse':'visible';
        const moved=this.wideLayout!==split||this.channelScroll.parent!==(split?this.preview:this.panes);
        if(moved){
            this.wideLayout=split;if(this.channelScroll.parent instanceof GridLayout)this.channelScroll.parent.removeChild(this.channelScroll);
            if(!this.shared)this.preview.rows=split?'auto,*,auto,auto,auto':'auto,*,auto,auto';
            GridLayout.setColumn(this.channelScroll,0);GridLayout.setRow(this.channelScroll,split?(this.shared?2:4):0);(split?this.preview:this.panes).addChild(this.channelScroll);
        }
        const channelSize=split?channelHeight:'auto';if(this.channelScroll.height!==channelSize)this.channelScroll.height=channelSize;
        if(moved||columnsChanged)this.renderChannels();
        for(const {pane,view} of this.paneButtons)nativeTab(view,this.pane===pane,true);
        const rail=split&&bounds.width>=1060&&this.railShown
        this.panes.columns=split?Math.round(layout.previewFraction*100)+'*,'+Math.round((1-layout.previewFraction)*100)+'*'+(rail?',208':''):'*';
        this.wideControls(rail,split);
        this.preview.visibility=mini||split||this.pane==='preview'?'visible':'collapse';this.code.visibility=split||this.pane==='code'?'visible':'collapse';this.codeChrome?.setVisible(this.code.visibility==='visible');this.channelScroll.visibility=split||this.pane==='channels'?'visible':'collapse';GridLayout.setColumn(this.code,split?1:0);
        const visible=this.preview.visibility==='visible';if(this.previewVisible!==visible){this.previewVisible=visible;this.syncCapture();if(!visible)this.hiddenRelease=this.host?.pausePresentation();else{this.hiddenRelease?.();this.hiddenRelease=undefined;this.host?.requestFrame();}}
    }
    private attach() {
        if (this.host || this.disposed)
            return;
        this.canvas.on('touch',raw=>{
          const event=raw as TouchGestureEventData;
          if(this.fullPreview&&this.immersiveGestures&&this.runtime){
            const r=this.runtime
            clearTimeout(this.gestureTimer)
            if(event.action==='down')this.gestureTimer=setTimeout(()=>{if(!this.disposed&&this.fullPreview)r.playRate=.2},460)
            if(event.action==='up'||event.action==='cancel')r.playRate=1
          }
          const point=isAndroid?undefined:event.getActivePointers()[0]?.ios as UITouch|undefined;
          const force=isAndroid?event.android?.getPressure?.():point?.maximumPossibleForce?point.force/point.maximumPossibleForce:0;
          if(this.runtime)this.runtime.pencil=point?.type===2&&event.action!=='up'&&event.action!=='cancel'?Math.PI/2-point.altitudeAngle:undefined
          if(this.runtime)this.runtime.azimuth=point&&this.runtime.pencil!==undefined?point.azimuthAngleInView(point.view):0
          this.studio.pointer.pressure=event.action==='up'||event.action==='cancel'?0:Math.min(1,Math.max(0,force||0));
        });
        this.touch = new NativeTouchInput(this.canvas, event => { if (!['down', 'move', 'up', 'cancel'].includes(event.action)) {
            this.runtime?.releaseInput();
            return;
        } const size = this.canvas.getActualSize(); for (const point of event.points)
            this.runtime?.touch(event.action, point.id, point.x, point.y, size.width, size.height); }, { pinchZoom: true });
        const bound=this.canvas;
        let owner:NativeShaderRuntime|undefined,sound:NativeSoundStream|undefined;
        const touch=this.touch;let desktop:NativeDesktopInput|undefined;
        this.host = new NativeRenderHost(this.canvas, text => {if(this.canvas===bound)this.message(text)}, { diagnosticName: 'shaderlab', diagnosticIntervalFrames: 0, canvasInput: this.touch.target as unknown as HTMLCanvasElement, needsAnimationFrame: () => this.previewVisible && ((this.runtime?.playing ?? false)||!!this.runtime?.hasPendingGpuWork), prepareScene: async (engine) => { if(guiComparisonRequested())this.guiFrameProbe=installFrameProbe(engine); if(this.disposed||bound!==this.canvas)return;const runtime = owner = this.runtime = new NativeShaderRuntime(engine, () => this.host?.requestFrame(), (this.touch!.orbitTarget ?? this.touch!.target) as unknown as HTMLCanvasElement, (code, options) => this.compiler.hlsl(code, options), undefined, this.wgslCompiler); this.runtime.onCameraError = message => { this.message(message); this.shared?.controller.report(message); }; this.syncCapture(); configurePreviewExperiment(this.runtime, engine); if(!await runtime.initialize()||this.disposed||this.runtime!==runtime)return;runtime.setMSAA(preferences().msaa);await this.loaded;if(this.disposed||this.runtime!==runtime)return;
        runtime.captureSurface=()=>{if(this.disposed||this.canvas!==bound||!this.foreground)throw Error('画布已关闭');return bound.toDataURL('image/png')};
        const monitor=this.validate?undefined:manage(runtime);
        if(!this.validate)void engine.device.lost?.then(()=>{
            if(this.disposed||bound!==this.canvas)return;
            eventLog('设备丢失');this.guarded=true;this.syncCapture();this.audio?.pause();
            this.message('图形设备已断开。可从预览与诊断重建。');
            if(this.foreground)void perform(()=>this.rebuild());
        });
        runtime.onFrame=()=>{const state=runtime.status(),now=Date.now();monitor?.(now);if(state.playing&&now<this.statsAt)return;this.statsAt=now+250;if(this.fullPreview&&this.hud&&!this.clean)this.hud.text=Math.round(state.fps)+' FPS · '+state.width+'×'+state.height+' · '+(state.fps?(1000/state.fps).toFixed(1):'—')+' ms/帧 · 设置';const text=state.playing&&!state.fps?'— FPS':`${Math.round(state.fps)} FPS`;if(this.fps.text!==text)this.fps.text=text;const time=state.time.toFixed(2)+' s';if(this.time.text!==time)this.time.text=time;}; this.audio = sound = new NativeSoundStream((start, count) => runtime.sound(start, count), message => this.message(message)); try {
                if(this.guarded){runtime.setPlaying(false);this.message('安全模式 · 已暂停自动运行。请检查源码后点击运行。');}
                else await this.compile();
            }
            catch (error) {
                this.message(String(error));
            } return { product: 'ShaderLab', passes: this.session.tabs }; }, bindInput: () => ({ suspend: () => { this.touch?.suspend(); this.desktop?.suspend(); this.runtime?.releaseInput(); }, resume: () => { this.touch?.resume(); this.desktop?.resume(); }, dispose: () => { touch.dispose(); desktop?.dispose(); }, snapshot: () => touch.snapshot() }), disposeScene: () => { this.guiFrameProbe?.dispose(); sound?.dispose(); owner?.dispose(); } });
        const names = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', ' ', ...'abcdefghijklmnopqrstuvwxyz', ...'0123456789'];
        desktop=this.desktop = new NativeDesktopInput(this.canvas, { bindings: names.map(key => ({ key })), enabled: () => this.previewVisible && !this.disposed, onKey: event => { const code = keyCode(event.key); this.pulse(code); return true; } });
        let lastTap=0
        this.canvas.on('tap',()=>{
          this.desktop?.focus()
          if(!this.fullPreview||!this.immersiveGestures)return
          const now=Date.now()
          if(now-lastTap<290){
            lastTap=0
            const value=!this.session.application.state.playing
            this.session.application.dispatch({type:'preview.play',value})
            if(value)this.startSound();else this.audio?.pause()
          }else{
            lastTap=now
            setTimeout(()=>{if(lastTap===now&&!this.disposed&&this.fullPreview&&this.immersiveGestures)this.immersion()},300)
          }
        })
        if(nativeLanguagesRequested())void validateNativeLanguages({page:this.page,app:this.session.application,store:projects,runtime:()=>this.runtime,language:this.language,editor:this.editor,sync:()=>this.showSource(),codePane:()=>this.select('code'),previewPane:()=>this.select('preview'),disposed:()=>this.disposed});
        else if(this.validate&&guiComparisonRequested()){
            const run=async()=>{while(!this.runtime||!this.guiFrameProbe){if(this.disposed)return;await new Promise(r=>setTimeout(r,50));}
                await measureGuiComparison({frameWorkOptimized:()=>this.runtime!.optimizeFrameWork,previewProfile:()=>previewProfileSnapshot(this.runtime!),mode:'shared',application:this.session.application,engine:this.runtime.engine,probe:this.guiFrameProbe,disposed:()=>this.disposed,
                    scale:value=>this.shared!.controller.dispatch({key:'/shader-toolbar/controls/scale',type:'commit',value:String(value),reason:'keyboard',transaction:1}),
                    status:()=>this.runtime!.status(),surfaceSize:()=>({width:this.runtime!.engine.width,height:this.runtime!.engine.height}),diagnostics:()=>this.shared!.diagnostics(),readPixels:()=>this.runtime!.readImage()});};void run();
        }
        else if(this.validate&&nativePerformanceRequested())void measureNativeEditor({
            mode:this.shared?'shared':'legacy',application:this.session.application,disposed:()=>this.disposed,
            scale:value=>{if(this.shared)this.shared.controller.dispatch({key:'/shader-toolbar/controls/scale',type:'commit',value:String(value),reason:'keyboard',transaction:1});else void this.legacyScale(value as typeof PREVIEW_SCALES[number]);},
            frame:()=>new Promise((resolve,reject)=>{const engine=this.runtime?.engine;if(!engine){reject(Error('GPU unavailable'));return;}const finish=()=>{clearTimeout(timeout);engine.off('after-update',finish);resolve();};const timeout=setTimeout(()=>{engine.off('after-update',finish);reject(Error('No presented frame for 10 seconds'));},10000);engine.on('after-update',finish);}),
            status:()=>this.runtime?.status()??{frame:0,width:0,height:0,ready:false},
            surfaceSize:()=>({width:this.runtime!.engine.width,height:this.runtime!.engine.height}),
            diagnostics:()=>this.shared?.diagnostics()??this.host?.renderingSnapshot(),
        });
        else if (this.validate && this.shared && !nativeLifecycleRequested()) void validateNativeEditor({
            application:this.session.application,shared:this.shared,disposed:()=>this.disposed,
            status:()=>this.runtime?.status()??{frame:0,width:0,height:0,ready:false},
            surfaceSize:()=>({width:this.runtime!.engine.width,height:this.runtime!.engine.height}),
            setSource:source=>{this.editor.text=source;this.session.setSource(source);},
            saved:()=>projects.list(),pixels:()=>this.runtime!.readImage(),recovery:async()=>{const recovery=await validateRecovery(this.session.application,projects,this.editor,()=>this.showSource(),this.runtime);if(nativeCreationRequested())return{...recovery,creation:await validateCreations(this.creationPorts(),projects)};return nativeProductRequested()?{...recovery,product:await validateProduct(this.productPorts(),this.runtime!,projects)}:recovery;},
        });
        this.layout();
    }
    private message(text: string) { if (this.disposed)
        return;if(/^原生 WebGPU 已呈现 \d+ 帧$/.test(text)){this.status.visibility='collapse';return;}this.status.text=t(text);this.status.visibility='visible'; }
    private startSound() { if (this.foreground && this.pageActive && !this.guarded && this.runtime?.playing && this.session.project.sound.enabled)
        this.audio?.start(this.session.project.sound.volume); }
    private async legacyScale(scale:typeof PREVIEW_SCALES[number]) {
        this.session.application.dispatch({type:'preview.scale',value:scale});this.draft();await this.compile();
    }
    private async compile(explicit=false) {
        if(this.shared){await this.shared.controller.compile(explicit);return;}
        if(!this.canCompile(explicit))return;
        if (!this.runtime) {
        this.message('等待原生 WebGPU 初始化');
        return;
    } const sequence = ++this.compileSequence; this.audio?.reset();this.status.visibility='collapse'; try {
        const compiled = await this.session.application.compile();
        if (this.disposed || sequence !== this.compileSequence || this.session.application.state.compile.status === 'idle') return;
        const result = this.session.application.state.compile;
        if (!compiled) throw new NativeCompileError([...result.diagnostics]);
        this.diagnostics.text = result.diagnostics.length ? result.diagnostics.map(d => PASS_LABELS[d.pass] + ':' + d.line + ':' + d.column + ' ' + d.message).join('\n') : t('编译成功');
        this.diagnostics.className = result.diagnostics.length ? 'error' : 'muted';
        this.status.visibility='collapse';
        this.startSound();
    }
    catch (error) {
        if (this.disposed || sequence !== this.compileSequence) return;
        this.diagnostics.text = error instanceof NativeCompileError ? error.diagnostics.map(d => PASS_LABELS[d.pass] + ':' + d.line + ':' + d.column + ' ' + d.message).join('\n') : String(error);
        this.diagnostics.className = 'error';
        this.message('编译失败，请查看代码区诊断');
        this.select('code');
    }
 }
    private presentCompileResult() {
        if(this.disposed)return;
        const result=this.session.application.state.compile;
        if(result.status!=='ready'&&result.status!=='failed')return;
        this.diagnostics.text=result.diagnostics.length?result.diagnostics.map(d=>PASS_LABELS[d.pass]+':'+d.line+':'+d.column+' '+d.message).join('\n'):t('编译成功');
        this.diagnostics.className=result.status==='failed'?'error':'muted';
        if(result.status==='failed')this.message('编译失败；保留当前页面与上次预览');else this.status.visibility='collapse';
        const items=new StackLayout();if(result.diagnostics.length){for(const diagnostic of result.diagnostics){const row=button(`${PASS_LABELS[diagnostic.pass]}:${diagnostic.line}:${diagnostic.column} · ${diagnostic.message}`,async()=>{if(diagnostic.language&&diagnostic.language!==languageOf(this.session.project,diagnostic.pass)){this.session.pass=diagnostic.pass;await this.generated();return;}this.session.pass=diagnostic.pass;this.showSource();this.select('code');setTimeout(()=>{if(!this.disposed)focusNativeLine(this.editor,diagnostic.line,diagnostic.column);},50);},'',false);row.accessibilityIdentifier='diagnostic-'+diagnostic.pass+'-'+diagnostic.line;items.addChild(row);}}else items.addChild(label(this.diagnostics.text,this.diagnostics.className,false));this.outputLog.content=items;
        if(result.status==='ready'){
          this.startSound();
          if(this.startWithControls){this.startWithControls=false;this.quick?.show()}
        }else{
          items.addChild(label(remedy(this.diagnostics.text),'muted'))
          const lesson=diagnosticLesson(this.diagnostics.text)
          if(lesson)items.addChild(button('查看相关教程',()=>this.page.frame.navigate({create:()=>tutorialChapter(lesson)})))
        }
    }
    private async addPass() { const ids: CodeId[] = ['common', 'buffer-a', 'buffer-b', 'buffer-c', 'buffer-d', 'sound']; const available = ids.filter(id => !this.session.tabs.includes(id)); if (!available.length)
        return; const choice = await Dialogs.action({ title: t('添加页签'), cancelButtonText: t('取消'), actions: available.map(id => PASS_LABELS[id]) }), id = available.find(id => PASS_LABELS[id] === choice); if (!id)
        return; this.session.add(id);this.session.setSource(preferredSource(id,preferences().shaderLanguage),preferences().shaderLanguage); this.showSource(); this.renderChannels(); this.draft(); if (id === 'sound')
        await this.compile(); }
    private renderChannels() {
        this.channels.removeChildren();this.channels.padding=this.wideLayout?0:12;
        this.channels.addChild(label(PASS_LABELS[this.session.pass]+' · '+t('纹理通道'),'editor-channel-heading'));
        if(this.session.pass==='common'){this.channels.addChild(label('Common 的函数和常量可供所有 Buffer、Image 和 Sound 共用；通道在各个渲染页签里绑定。','muted'));return;}
        const pass=passOf(this.session.project,this.session.pass),grid=new HYNativeCardGrid({minCardWidth:130,maxColumns:this.channelColumns,gap:8}),items:View[]=[];
        for(let i=0;i<4;i++){
            const channel=pass.channels[i]!,card=new GridLayout();card.className='card';card.margin=0;card.padding=0;card.height=100;
            const body=new StackLayout();body.padding=8;body.accessibilityHidden=true;body.addChild(label('iChannel'+i,'muted',false));
            if(channel.kind==='builtin'){const image=new Image();image.src='~/assets/'+builtinTexture(channel.texture).file;image.height=42;image.stretch='aspectFill';body.addChild(image);}
            else {const symbol=label(channel.kind==='buffer'?PASS_LABELS[channel.pass]:'','muted',false);symbol.height=42;symbol.textAlignment='center';symbol.verticalAlignment='middle';
              if(channel.kind!=='buffer')paintNativeIcon(symbol,channel.kind==='none'?'new':channel.kind==='cubemap'?'image':channel.kind);
              body.addChild(symbol);}
            const name=label(channelLabel(channel,this.session.project),'muted',false);name.fontSize=10;body.addChild(name);card.addChild(body);
            const choose=button('',()=>this.chooseChannel(i),'example-card-target');choose.accessibilityIdentifier='editor-channel-'+i;choose.accessibilityLabel=t('选择 iChannel{index} 素材',{index:i});choose.horizontalAlignment=choose.verticalAlignment='stretch';card.addChild(choose);items.push(card);
        }
        grid.setItems(items);this.channels.addChild(grid);
        if(this.session.pass!=='image')this.channels.addChild(button(pass.enabled?'停用此页签':'启用此页签',()=>{if(this.session.pass==='common')return;this.session.enable(this.session.pass,!pass.enabled);this.renderChannels();this.draft();}));
    }
    private async chooseChannel(index: number) {
        if(this.session.pass==='common'||this.channelOpening||this.channelDrawer)return;
        this.channelOpening=true;
        try {
        const pass=this.session.pass,session=this.session.application.state.session;
        // Finish the UIKit button event before presenting, and coalesce repeated taps.
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        if(this.disposed||session!==this.session.application.state.session||pass!==this.session.pass)return;
        const drawer=openNativeChannelDrawer(this.page,{project:()=>this.session.project,session:()=>this.session.application.state.session,pass,index,
            bind:async value=>{if(this.disposed||session!==this.session.application.state.session)throw Error('作品已切换，请重新选择通道。');this.session.application.dispatch({type:'channel.set',pass,index,channel:value});this.showSource();this.renderChannels();this.draft();await this.compile();},
            upload:kind=>this.upload(kind==='image'?'上传图片':kind==='video'?'上传视频':'上传立方体六面',session),
            bufferPreview:async id=>{
                if(!this.runtime)return;
                const image=await this.runtime.readImage(id),raster=new NativeCanvasTextures(this.runtime.engine.device);
                try{const canvas=raster.createCanvas2D(image.width,image.height),ctx=canvas.getContext('2d');if(!ctx)return;const pixels=ctx.createImageData(image.width,image.height);pixels.data.set(image.pixels);ctx.putImageData(pixels,0,0);const url=canvas.toDataURL('image/png');return ImageSource.fromBase64Sync(url.slice(url.indexOf(',')+1));}finally{raster.dispose();}
            },
        });
        this.channelDrawer=drawer;
        void drawer.closed.then(()=>{if(this.channelDrawer===drawer)this.channelDrawer=undefined;});
        } finally {this.channelOpening=false;}
    }
    private async upload(choice: string,ownerSession=this.session.application.state.session): Promise<Channel | undefined> { if (this.session.project.assets.length >= 16)
        throw Error('每个作品最多 16 个资源'); if (choice === '上传立方体六面') {
        const faces = {} as Record<typeof CUBE_FACES[number], string>;
        for (const face of CUBE_FACES) {
            await Dialogs.alert({title:'ShaderLab',message:t('请选择 {name}',{name:CUBE_FACE_LABELS[face]}),okButtonText:t('知道了')});
            const file = await pickFile('image');
            if(this.disposed||ownerSession!==this.session.application.state.session)throw Error('作品已切换，请重新上传素材。');
            if (!file)
                return;
            faces[face] = imageDataUrl(file);
        }
        const id = crypto.randomUUID();
        this.session.application.change(p => { p.assets.push({ id, name: 'Cubemap ' + (p.assets.length + 1), kind: 'cubemap', faces }); });
        return { kind: 'cubemap', assetId: id };
    } const video = choice === '上传视频', file = await pickFile(video ? 'video' : 'image');if(this.disposed||ownerSession!==this.session.application.state.session)throw Error('作品已切换，请重新上传素材。'); if (!file)
        return; const id = crypto.randomUUID(), kind = video ? 'video' as const : 'image' as const, url = video ? dataUrl(file, 'video/mp4') : imageDataUrl(file); if (url.length > (video ? 24 : 8) * 1024 * 1024 * 1.34)
        throw Error('资源过大，请压缩后导入'); this.session.application.change(p => { p.assets.push({ id, name: File.fromPath(file).name, kind, dataUrl: url }); }); return { kind, assetId: id }; }
    private async generated() {
        const id = this.session.pass, snapshot = this.session.application.snapshot();
        const errors=await normalizeExtendedSources(snapshot,this.wgslCompiler,'common');if(errors.length)throw Error(errors.map(d=>d.message).join('\n'));
        const authored = sourceOf(snapshot, id), sourceLanguage = languageOf(snapshot, id);
        let code: string, language: 'wgsl' | 'glsl', notes: string;
        if(sourceLanguage==='typescript'||sourceLanguage==='slang'){
            code=await createSourceConverter({wgsl:this.wgslCompiler,hlsl:(source,options)=>this.compiler.hlsl(source,options)})(snapshot,id,'wgsl');language='wgsl';notes='生成结果只读。';
        }else if (sourceLanguage !== 'wgsl') {
            const result = sourceLanguage === 'hlsl' ? await this.compiler.hlsl(authored, await projectHlslOptions(snapshot, id, this.wgslCompiler)) : translateGlsl(authored, { ...projectTranslationOptions(snapshot, id), ...(externalCommon(authored) ? { common: await glslCommon(snapshot, id, this.wgslCompiler) } : {}) });
            if (result.code === null)
                throw Error(result.diagnostics.map(d => d.line + ':' + d.column + ' ' + d.message).join('\n'));
            code = result.code;
            language = 'wgsl';
            notes = result.warnings.join('\n');
        }
        else {
            if (id === 'common')
                throw Error('请在使用 Common 的 Image / Buffer / Sound 页签导出完整 GLSL。');
            if (languageOf(snapshot, 'common') === 'hlsl' && sourceOf(snapshot, 'common').trim())
                throw Error('HLSL Common 暂不支持生成 Shadertoy GLSL，请导出作品或在 HLSL 页签查看 WGSL。');
            this.message('正在生成 GLSL…');
            code = await createSourceConverter({ wgsl: this.wgslCompiler, hlsl: (source, options) => this.compiler.hlsl(source, options) })(structuredClone(snapshot), id, 'glsl');
            language = 'glsl';
            notes = '生成结果只读。Common 保持独立；导出单文件时会链接 Common。';
        }
        if (this.disposed) return;
        const body = new GridLayout();let modal:ReturnType<typeof hyShowNativeOverlay>;
        body.rows = 'auto,auto,*';
        const close = () => modal.close(), bar = row(button('关闭', close), button('复制', async () => { await Utils.copyToClipboard(code); this.message('已复制生成代码'); }), button('导出', async () => { const file = path.join(knownFolders.temp().path, 'ShaderLab.' + language); const exported = language === 'glsl' && externalCommon(code) ? (await glslCommon(snapshot, id, this.wgslCompiler)) + '\n' + code : code; await File.fromPath(file).writeText(exported); await shareFile(file); }));
        body.addChild(scroll(bar, true));
        const note = label(notes || '生成结果只读。', 'muted');
        GridLayout.setRow(note, 1);
        body.addChild(note);
        const source = new TextView();
        source.text = code;
        source.editable = false;
        source.on('loaded', () => applyShaderHighlight(source, language));
        GridLayout.setRow(source, 2);
        body.addChild(source);
        const release = this.host?.pausePresentation();
        this.audio?.pause();
        modal=hyShowNativeOverlay(this.page,{title:t('生成的 {language}',{language:language.toUpperCase()}),content:body,scrollable:false,kind:'drawer',width:760,theme:shaderTheme,closeLabel:t('关闭'),onClosed:()=>{release?.();if(!this.disposed)this.startSound();}});
    }
    private pulse(code: number) { if (!code || !this.runtime)
        return; this.runtime.keyboard.down(code); this.host?.requestFrame(); setTimeout(() => { this.runtime?.keyboard.up(code); this.host?.requestFrame(); }, 90); }
    private async keyboard() {
        const body = new StackLayout(); body.className = 'body';
        body.addChild(label('按住虚拟按键，写入 256 × 3 键盘纹理。', 'muted'));
        keyboardRows(body,()=>this.runtime);
    hyShowNativeOverlay(this.page,{title:t('Shader 键盘'),content:body,theme:shaderTheme,kind:'sheet',height:600,closeLabel:t('关闭'),onClosed:()=>{if(!this.disposed){this.runtime?.releaseInput();this.host?.requestFrame();}}}); }
    private async tools(anchor:View) { const choice=await pickNative(anchor,'作品操作',['创作工作台','预览与诊断','创作素材库','导出到引擎','导出 HYA 素材','参数与预设','整理作品','画面与 Pass 调试','分享与展示','投稿官方示例','重命名','导出作品','导入作品','保存截图到照片','分享截图','分享作品卡片','设为作品封面',...(!isAndroid&&widgetAvailable()?['更新桌面快照','清除桌面快照']:[]),'导出 Sound WAV'].map(value=>({value,label:t(value)}))); if (choice === '重命名') {
        const result = await Dialogs.prompt({ title: t('作品名称'), defaultText: this.session.project.name, okButtonText: t('确定'), cancelButtonText: t('取消') });
        if (result.result) { this.session.application.dispatch({type:'project.rename',name:result.text.trim()||'Untitled shader'}); if(!this.shared)this.title.text=result.text; }
    }
    else if(choice==='更新桌面快照'){
      if(!this.runtime?.status().ready||cameraFacing(this.session.project))throw Error('请先运行不含相机的工程')
      if(await Dialogs.confirm('将当前画面保存为桌面小组件快照？桌面上的其他人也可能看到它。')){
        widgetSnapshot(await projectThumbnail(this.runtime));this.message('桌面快照已写入，等待系统刷新')
      }
    }
    else if(choice==='清除桌面快照'){widgetSnapshot();this.message('已清除快照，等待系统刷新')}
    else if(choice==='设为作品封面'){
if(!this.runtime?.status().ready||this.session.dirty||cameraFacing(this.session.project))throw Error('请先保存并运行不含相机的工程');
const project=this.session.application.snapshot(),url=await projectThumbnail(this.runtime,true);
if(!await projects.updateThumbnail(project,url))throw Error('工程已更改，请重新保存');
this.message('已更新作品封面')
}
else if(choice==='分享作品卡片')await this.screenshot(true,true);
    else if(choice==='预览与诊断')performancePanel(this.page,this.runtime,()=>void perform(()=>this.rebuild()));
    else if(choice==='创作工作台')await this.studioTools();else if(choice==='创作素材库')await nativeCreationLibrary(this.creationPorts());
    else if(choice==='导出到引擎')nativeEngineExport(this.creationPorts());else if(choice==='导出 HYA 素材')nativeEngineExport(this.creationPorts(),true);
    else if(choice==='参数与预设')nativeParameters(this.productPorts());
    else if(choice==='画面与 Pass 调试')await nativeInspection(this.productPorts());
    else if(choice==='分享与展示')nativeSharing(this.productPorts());
    else if(choice==='投稿官方示例'&&!this.disposed){this.shared?.controller.flushEdits();nativeExampleContribution(this.page,this.session.application.snapshot());}
    else if(choice==='整理作品')nativeMetadata(this.page,this.session.application.snapshot(),async value=>{this.session.application.change(p=>{p.library=value.library;});this.draft();});
    else if (choice === '导出作品')
        await shareFile(await projects.export(this.session.project));
    else if (choice === '导入作品') {
        if(this.session.dirty)await this.session.application.saveDraft();
        if (await this.session.application.pick()) {await this.loadStudio();
            this.title.text = this.session.project.name; this.showSource(); this.renderChannels();
            this.select(this.guarded?'code':'preview'); await this.compile();
        }
    }
    else if (choice === '保存截图到照片' || choice === '分享截图')
        await this.screenshot(choice === '分享截图');
    else if (choice === '导出 Sound WAV') {
        if (!this.runtime)
            throw Error('预览尚未就绪');
        const result = await Dialogs.prompt({ title: t('WAV 导出时长（秒）'), defaultText: String(this.session.project.sound.duration), okButtonText: t('导出'), cancelButtonText: t('取消') });
        if (!result.result)
            return;
        const seconds = Number(result.text);
        if (!Number.isFinite(seconds) || seconds < 1 || seconds > 120)
            throw Error('导出范围为 1–120 秒；实时播放没有时长上限。');
        const audio = await this.runtime.sound(0, Math.round(seconds * 44100)), file = path.join(knownFolders.temp().path, 'ShaderLab.wav');
        writeBytes(file, encodeWave(audio));
        await shareFile(file);
    }
    }
    private async screenshot(share: boolean,card=false) { if (!this.runtime)
        throw Error('预览尚未就绪'); const image = await this.runtime.capture(), raster = new NativeCanvasTextures(this.runtime.engine.device); try {
        const caption=card?Math.max(48,Math.round(image.width*.135)):0;
        const canvas = raster.createCanvas2D(image.width, image.height+caption), ctx = canvas.getContext('2d');
        if (!ctx)
            throw Error('截图编码失败');
        const pixels = ctx.createImageData(image.width, image.height);
        pixels.data.set(image.pixels);
        ctx.putImageData(pixels, 0, 0);
        if(card){
          ctx.fillStyle='#101624';ctx.fillRect(0,image.height,image.width,caption)
          ctx.font='bold '+Math.round(caption*.31)+'px sans-serif';ctx.fillStyle='#F1F8FF'
          ctx.fillText(this.session.project.name,caption*.28,image.height+caption*.43,image.width-caption*.56)
          ctx.font=Math.round(caption*.19)+'px sans-serif';ctx.fillStyle='#63E7E0'
          ctx.fillText('ShaderLab   /   '+image.width+' × '+image.height,caption*.28,image.height+caption*.79)
        }
        if (share) {
            const url = canvas.toDataURL('image/png'), file = path.join(knownFolders.temp().path, 'ShaderLab.png');
            const source = isAndroid ? android.util.Base64.decode(url.slice(url.indexOf(',') + 1), android.util.Base64.DEFAULT) : NSData.alloc().initWithBase64EncodedStringOptions(url.slice(url.indexOf(',') + 1), 0 as NSDataBase64DecodingOptions);
            File.fromPath(file).writeSync(source);
            await shareFile(file);
        }
        else {
            await savePhoto(canvas, 'ShaderLab-' + Date.now() + '.png');
            this.message('截图已保存到照片');
        }
    }
    finally {
        raster.dispose();
    } }
    lifecycleReferences(){const device=this.runtime?.engine.device as any,context=(this.canvas as any)._gpuContext;return Object.fromEntries(Object.entries({editor:this,page:this.page,canvas:this.canvas,host:this.host,runtime:this.runtime,engine:this.runtime?.engine,device,nativeDevice:device?.native,queue:device?.queue,nativeQueue:device?.queue?.native,context,nativeContext:context?.native}).filter(([,value])=>!!value).map(([key,value])=>[key,new WeakRef(value!)]));}
    lifecycleProbe(){return {disposed:this.disposed,pageLoaded:this.page.isLoaded,pageNative:!!this.page.nativeViewProtected,canvasNative:!!this.canvas.nativeViewProtected,engineState:this.runtime?.engine.state,frame:this.runtime?.status().frame??0,shared:this.shared?.diagnostics(),scheduledCallbacks:this.host?.renderingSnapshot().scheduledCallbacks};}
    private dispose() { if (this.disposed)
        return; this.disposed = true;clearTimeout(this.gestureTimer); this.guard(); this.quick?.hide(true); this.highlighter?.dispose();this.codeChrome?.dispose(); if (this.layoutTimer)
        clearTimeout(this.layoutTimer);this.channelDrawer?.close(); this.draftTask.dispose(); if(this.session.dirty)void this.saveStudioDraft(this.session.application.snapshot(), this.session.pass,this.session.application.state.session).catch(() => { });else if(this.edited)void projects.ready().then(()=>projects.archive.discardDraft(this.session.project.id,this.session.application.state.session)).catch(()=>{});
        // Finish frame/device cleanup before PlatformView
        // removal tears down the native Canvas context.
        this.host?.dispose(); this.shared?.dispose(); this.session.application.dispose(); this.unlisten(); this.compiler.dispose(); this.audio?.dispose(); this.touch?.dispose(); this.desktop?.dispose(); }
}
function channelLabel(channel: Channel, project: ShaderProject) { switch (channel.kind) {
    case 'none': return '无纹理';
    case 'buffer': return PASS_LABELS[channel.pass];
    case 'keyboard': return '键盘 · held / pressed / toggle';
    case 'camera': return channel.facing === 'user' ? '前置相机 · 实时视频' : '后置相机 · 实时视频';
    case 'builtin': return builtinTexture(channel.texture).name;
    default: return project.assets.find(a => a.id === channel.assetId)?.name ?? '资源缺失';
} }
function readClipboard() { if (!isAndroid)
    return UIPasteboard.generalPasteboard.string ?? ''; const manager = Utils.android.getApplicationContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager; return manager.hasPrimaryClip() ? String(manager.getPrimaryClip().getItemAt(0).coerceToText(Utils.android.getApplicationContext())) : ''; }
function imageDataUrl(file: string) { const image = ImageSource.fromFileSync(file); if (!image || !image.width || !image.height || Math.max(image.width, image.height) > 4096)
    throw Error('图片需为可解码格式，最大 4096 × 4096 像素'); const value = 'data:image/png;base64,' + image.toBase64String('png'); if (value.length > 8 * 1024 * 1024 * 1.34)
    throw Error('PNG 图片超过 8 MB，请压缩尺寸'); return value; }
