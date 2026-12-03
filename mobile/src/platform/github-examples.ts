import {Color, GridLayout, Label, StackLayout, TextField, knownFolders, type Page} from '@nativescript/core';
import {HYNativeCardGrid} from '@haiyue/native/ui';
import {AbortController} from '@nativescript/core/abortcontroller';
import {
  DEFAULT_EXAMPLE_CATALOG, OFFICIAL_EXAMPLE_CATALOG, OFFICIAL_EXAMPLE_REPOSITORY, exampleUpdatedAt,
  githubExampleSource, syncGitHubExamples, validateGitHubExampleSnapshot,
  type GitHubExampleSnapshot, type GitHubExampleSource
} from '../../../shared/dist/domain/exampleCatalog.js';
import type {ShaderProject} from '../../../shared/dist/domain/model.js';
import {t} from '../../../shared/dist/views/i18n.js';
import {shaderAppearance} from '../../../shared/dist/views/presentation.js';
import {nativeAction, nativeCardTarget} from './presentation';
import {NativeArchiveBackend} from './archive-backend';
import {localizedNativeText} from './settings';
import {readGitHubCatalogText,type CatalogAbortSignal} from './catalog-http';

const cache = new NativeArchiveBackend(knownFolders.documents().getFolder('GitHubExamples'));
const CACHE_KEY = 'catalog';
let syncing = false;

async function readCache() {
  const value = await cache.run(tx => tx.get(CACHE_KEY));
  return value === undefined ? undefined : validateGitHubExampleSnapshot(value);
}

async function sync(source: GitHubExampleSource, signal: CatalogAbortSignal, previous?: GitHubExampleSnapshot) {
  const check=()=>{if(signal.aborted)throw Error('同步已取消。');};
  check();
  if (syncing) throw Error(t('已有示例同步正在进行。'));
  syncing = true;
  try {
    const next = await syncGitHubExamples(source,(url,limit)=>readGitHubCatalogText(url,limit,signal),previous);
    check();
    if (next !== previous) await cache.run(tx => {check();return tx.set(CACHE_KEY, next);});
    return next;
  } finally {
    syncing = false;
  }
}

function text(value: string, className = 'muted') {
  const label = new Label();
  label.text = value;
  label.className = className;
  label.textWrap = true;
  return label;
}

export function nativeGitHubExamples(page: Page, openProject: (project: ShaderProject) => void) {
  const content = new StackLayout();
  content.className = 'body';
  const heading = text('', 'section'), status = text(''), editor = new StackLayout();
  status.id = status.accessibilityIdentifier = 'github-example-status';
  status.marginBottom = 12;
  content.addChild(heading);
  content.addChild(status);
  content.addChild(editor);
  function field(id: string, name: string, hint: string) {
    const label = localizedNativeText(new Label(), name);
    label.className = 'muted';
    editor.addChild(label);
    const input = new TextField();
    input.id = input.accessibilityIdentifier = id;
    input.accessibilityLabel = t(name);
    input.hint = hint;
    input.autocorrect = false;
    input.autocapitalizationType = 'none';
    input.marginBottom = 12;
    editor.addChild(input);
    return input;
  }
  const repo = field('github-example-repository', '公开 GitHub 仓库', 'owner/repo');
  const ref = field('github-example-ref', '分支、标签或提交号', t('留空使用默认分支'));
  const catalog = field('github-example-path', '清单路径', OFFICIAL_EXAMPLE_CATALOG);
  repo.text = OFFICIAL_EXAMPLE_REPOSITORY;
  repo.on('textChange',()=>{
    try {catalog.hint = githubExampleSource(repo.text ?? '').catalog;}
    catch {catalog.hint = DEFAULT_EXAMPLE_CATALOG;}
  });
  const actions = new GridLayout();
  actions.columns = '*,8,*';
  actions.marginBottom = 12;
  content.addChild(actions);
  const settings = nativeAction(t('设置示例来源'));
  actions.addChild(settings);
  const refresh = nativeAction(t('同步示例'), true);
  refresh.id = refresh.accessibilityIdentifier = 'github-example-sync';
  GridLayout.setColumn(refresh, 2);
  actions.addChild(refresh);
  const cards = new HYNativeCardGrid({minCardWidth: 250, maxColumns: 3, gap: 12});
  cards.id = cards.accessibilityIdentifier = 'github-example-cards';
  content.addChild(cards);

  let snapshot: GitHubExampleSnapshot | undefined;
  let editing = false, busy = true, restored = false;
  let visible = true, currentSync: AbortController | undefined;
  catalog.text = '';
  function draw() {
    heading.text = snapshot ? snapshot.source.repository : t('从公开仓库同步示例');
    editor.visibility = editing ? 'visible' : 'collapse';
    settings.visibility = snapshot ? 'visible' : 'collapse';
    refresh.isEnabled = settings.isEnabled = !busy;
    repo.isEnabled = ref.isEnabled = catalog.isEnabled = !busy;
    settings.text = t(editing ? '关闭来源设置' : '设置示例来源');
    cards.setItems((snapshot?.examples ?? []).map(item => {
      const card = new GridLayout();
      card.className = 'card';
      card.minHeight = 105;
      const details = new StackLayout();
      details.padding = 14;
      details.accessibilityHidden = true;
      details.addChild(text(item.category ? t('官方示例') + ' · ' + item.category : t('官方示例')));
      details.addChild(text(item.project.name, 'section'));
      details.addChild(text(t('作者 · {name}',{name:item.author ?? t('未署名')}) + '   ' + t('更新于 {date}',{date:exampleUpdatedAt(item)})));
      if (item.project.description) {
        const description = text(item.project.description);
        description.maxLines = 2;
        description.color = new Color(shaderAppearance.color.muted);
        details.addChild(description);
      }
      card.addChild(details);
      const open = nativeCardTarget();
      open.id = open.accessibilityIdentifier = 'github-example-' + item.id;
      open.accessibilityLabel = item.project.name;
      open.accessibilityHint = t('打开示例副本') + ' · ' + t('作者 · {name}',{name:item.author ?? t('未署名')}) + ' · ' + t('更新于 {date}',{date:exampleUpdatedAt(item)});
      open.horizontalAlignment = open.verticalAlignment = 'stretch';
      open.on('tap', () => {if(visible)openProject(item.project);});
      card.addChild(open);
      return card;
    }));
  }

  settings.on('tap', () => {
    editing = !editing;
    if (editing && snapshot) {
      repo.text = snapshot.source.repository;
      ref.text = snapshot.source.ref;
      catalog.text = snapshot.source.catalog;
    }
    draw();
  });
  refresh.on('tap', async () => {
    if (busy || !visible || !page.isLoaded) return;
    repo.dismissSoftInput();
    ref.dismissSoftInput();
    catalog.dismissSoftInput();
    busy = true;
    const job = currentSync = new AbortController();
    let timedOut=false;
    const deadline = setTimeout(()=>{timedOut=true;job.abort();},60000);
    draw();
    status.text = t('正在同步 GitHub 示例…');
    try {
      const source = editing || !snapshot ? githubExampleSource(repo.text ?? '', ref.text ?? '', catalog.text ?? '') : snapshot.source;
      const previous = await readCache().catch(() => undefined);
      const result = await sync(source,job.signal,previous);
      if(!visible||currentSync!==job)return;
      snapshot = result;
      editing = false;
      status.text = t('已同步 {count} 个示例 · {commit}', {count: snapshot.examples.length, commit: snapshot.commit.slice(0, 7)});
    } catch (error) {
      if(!visible||currentSync!==job)return;
      const reason = t(timedOut?'同步超时，请重试。':error instanceof Error ? error.message : String(error));
      status.text = t('同步失败：{reason}', {reason});
    } finally {
      clearTimeout(deadline);
      if(currentSync===job){currentSync=undefined;busy=false;if(visible)draw();}
    }
  });

  draw();
  const leave=()=>{visible=false;if(currentSync){const job=currentSync;currentSync=undefined;busy=false;job.abort();}};
  page.on('navigatingFrom',leave);
  page.on('unloaded',leave);
  page.on('navigatedTo',()=>{
    if(!visible&&restored)status.text=snapshot?t('离线副本 · {count} 个示例 · {commit}',{count:snapshot.examples.length,commit:snapshot.commit.slice(0,7)}):t('同步后的示例可以离线打开。');
    visible=true;draw();
  });
  page.on('loaded', async () => {
    if (restored) return;
    restored = true;
    try {
      snapshot = await readCache();
      if(visible)status.text = snapshot ?
        t('离线副本 · {count} 个示例 · {commit}', {count: snapshot.examples.length, commit: snapshot.commit.slice(0, 7)}) :
        t('同步后的示例可以离线打开。');
    } catch {
      if(visible)status.text = t('无法读取离线副本，请重新同步。');
    } finally {
      busy = false;
      editing = !snapshot;
      if(visible)draw();
    }
  });
  return content;
}
