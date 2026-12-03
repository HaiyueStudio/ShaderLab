import {parseProject, validateProject, type ShaderProject} from './model.js';
import {utf8Length} from './values.js';

export const DEFAULT_EXAMPLE_CATALOG = 'examples/index.json';
export const OFFICIAL_EXAMPLE_REPOSITORY = 'HaiyueStudio/ShaderLab';
export const OFFICIAL_EXAMPLE_REPOSITORY_URL = 'https://github.com/' + OFFICIAL_EXAMPLE_REPOSITORY;
export const OFFICIAL_EXAMPLE_CATALOG = 'web/' + DEFAULT_EXAMPLE_CATALOG;
export const EXAMPLE_CONTRIBUTIONS = 'contributions';
export const OFFICIAL_EXAMPLE_FOLDER = 'web/examples/' + EXAMPLE_CONTRIBUTIONS;
export const EXAMPLE_CONTRIBUTION_SUFFIX = '.example.json';
export const EXAMPLE_CATALOG_LIMITS = {entries: 32, indexBytes: 64 * 1024, projectBytes: 8 * 1024 ** 2, totalBytes: 24 * 1024 ** 2, authorLength: 80, categoryLength: 48};
export interface CatalogEntry {id: string; path: string; category?: string; author?: string; updatedAt?: string}
export interface CatalogExample extends CatalogEntry {project: ShaderProject}
export interface GitHubExampleSource {repository: string; ref: string; catalog: string}
export interface GitHubExampleSnapshot {
  source: GitHubExampleSource;
  commit: string;
  examples: CatalogExample[];
}
export type ReadCatalogText = (path: string, limit: number) => Promise<string>;
export type ListContributions = (directory: string) => Promise<readonly string[]>;

function exampleId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
}

function textField(value: unknown, max: number, message: string) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw Error(message);
  return value.trim();
}

function updateDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('示例更新日期须使用 YYYY-MM-DD。');
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0,10) !== value) throw Error('示例更新日期须使用 YYYY-MM-DD。');
  return value;
}

function attribution(entry: {author?: unknown; category?: unknown; updatedAt?: unknown}) {
  const author = entry.author === undefined ? '' : textField(entry.author,EXAMPLE_CATALOG_LIMITS.authorLength,'请输入有效的作者名称。');
  const category = entry.category === undefined ? '' : textField(entry.category,EXAMPLE_CATALOG_LIMITS.categoryLength,'示例分类无效。');
  const updatedAt = entry.updatedAt === undefined ? undefined : updateDate(entry.updatedAt);
  return {...(author ? {author} : {}), ...(category ? {category} : {}), ...(updatedAt ? {updatedAt} : {})};
}

export function contributionId(filename: string) {
  if (!filename.endsWith(EXAMPLE_CONTRIBUTION_SUFFIX)) return undefined;
  const id = filename.slice(0,-EXAMPLE_CONTRIBUTION_SUFFIX.length);
  return exampleId(id) ? id : undefined;
}

export function createExampleContribution(project: ShaderProject, values: {author: string; category: string; updatedAt: string}) {
  const meta = attribution(values);
  if (!meta.author) throw Error('请输入有效的作者名称。');
  const portable = validateProject(project);
  delete portable.library;
  const id = portable.id.length > 57 ? portable.id.slice(0,31) + portable.id.slice(-26) : portable.id;
  const text = JSON.stringify({format:'shaderlab-example', version:1, ...meta, project:portable},null,2) + '\n';
  if (utf8Length(text) > EXAMPLE_CATALOG_LIMITS.projectBytes) throw Error('投稿文件不能超过 8 MiB。');
  return {filename:'shader-' + id + EXAMPLE_CONTRIBUTION_SUFFIX,text};
}

export function exampleUpdatedAt(example: CatalogExample) {
  return example.updatedAt ?? new Date(example.project.updatedAt).toISOString().slice(0,10);
}

function catalogPath(input: unknown, extension: RegExp): input is string {
  return typeof input === 'string' && input.length <= 240 && extension.test(input) &&
    input.split('/').every(segment => /^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(segment));
}

export function exampleCatalogPath(path: string) {
  path = path.trim().replace(/^\.\//, '');
  if (!catalogPath(path, /\.json$/)) throw Error('示例清单路径须为仓库或站点内的相对 JSON 路径。');
  return path;
}

function entries(value: unknown): CatalogEntry[] {
  if (!Array.isArray(value) || value.length > EXAMPLE_CATALOG_LIMITS.entries) throw Error('示例清单最多支持 32 个示例。');
  const ids = new Set<string>(), paths = new Set<string>();
  return value.map(entry => {
    if (!exampleId(entry?.id) || ids.has(entry.id) ||
        !catalogPath(entry.path, /\.hyshader$/) || paths.has(entry.path)) {
      throw Error('示例的 ID、工程路径或分类无效，且 ID 和路径不能重复。');
    }
    ids.add(entry.id);
    paths.add(entry.path);
    return {id: entry.id, path: entry.path, ...attribution(entry)};
  });
}

export function parseExampleCatalog(text: string) {
  return catalogDocument(text).examples;
}

function catalogDocument(text: string) {
  if (utf8Length(text) > EXAMPLE_CATALOG_LIMITS.indexBytes) throw Error('示例清单超过大小限制。');
  const value = JSON.parse(text);
  if (value?.format !== 'shaderlab-examples' || value.version !== 1) throw Error('不支持的示例清单格式或版本。');
  if (value.contributions !== undefined && value.contributions !== EXAMPLE_CONTRIBUTIONS) throw Error('示例投稿目录无效。');
  return {examples:entries(value.examples),contributions:value.contributions === EXAMPLE_CONTRIBUTIONS};
}

export async function readExampleCatalog(path: string, read: ReadCatalogText, list?: ListContributions): Promise<CatalogExample[]> {
  path = exampleCatalogPath(path);
  const catalog = catalogDocument(await read(path, EXAMPLE_CATALOG_LIMITS.indexBytes));
  const folder = path.slice(0, path.lastIndexOf('/') + 1);
  let remaining = EXAMPLE_CATALOG_LIMITS.totalBytes;
  async function readExample(file: string) {
    const limit = Math.min(remaining, EXAMPLE_CATALOG_LIMITS.projectBytes);
    const text = await read(folder + file,limit);
    const length = utf8Length(text);
    if (length > limit) throw Error('示例文件或示例库超过大小限制。');
    remaining -= length;
    return text;
  }
  const submissions = catalog.contributions && list ? (await list(folder + EXAMPLE_CONTRIBUTIONS)).slice().sort() : [];
  const identities = [...catalog.examples,...submissions.map(filename => ({
    id:contributionId(filename),path:EXAMPLE_CONTRIBUTIONS + '/' + contributionId(filename) + '.hyshader',
  }))];
  entries(identities);
  const examples: CatalogExample[] = [];
  for (const [index, item] of identities.entries()) {
    const filename = submissions[index-catalog.examples.length];
    const file = filename ? EXAMPLE_CONTRIBUTIONS + '/' + filename : item.path;
    try {
      const text = await readExample(file);
      if (!filename) {
        examples.push({...catalog.examples[index]!,project:parseProject(text)});
        continue;
      }
      const submission = JSON.parse(text);
      if (submission?.format !== 'shaderlab-example' || submission.version !== 1) throw Error('投稿文件格式或版本无效。');
      const meta = attribution(submission);
      if (!meta.author || !meta.updatedAt) throw Error('投稿需要作者名称和更新日期。');
      examples.push({id:item.id!,path:item.path,...meta,project:validateProject(submission.project)});
    } catch (error) {
      throw Error(file + ' · ' + (error instanceof Error ? error.message : String(error)));
    }
  }
  return examples;
}

export function githubExampleSource(repo: string, ref = '', path = ''): GitHubExampleSource {
  const repository = repo.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/i, '');
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})\/[a-zA-Z0-9_.-]{1,100}$/.test(repository) ||
      repository.endsWith('/.') || repository.endsWith('/..')) throw Error('请输入公开 GitHub 仓库地址或 owner/repo。');
  ref = ref.trim();
  if (ref && (ref.length > 128 || !/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(ref) || ref.includes('..') ||
      ref.split('/').some(segment => !segment || segment.startsWith('.') || segment.endsWith('.') || segment.endsWith('.lock')))) {
    throw Error('GitHub 分支、标签或提交号无效。');
  }
  const fallback = repository.toLowerCase() === OFFICIAL_EXAMPLE_REPOSITORY.toLowerCase() ? OFFICIAL_EXAMPLE_CATALOG : DEFAULT_EXAMPLE_CATALOG;
  return {repository: repository.toLowerCase(), ref, catalog: exampleCatalogPath(path.trim() || fallback)};
}

/** Resolve the ref once so an intervening push cannot mix versions of the index and files. */
export async function syncGitHubExamples(source: GitHubExampleSource, read: ReadCatalogText, cached?: GitHubExampleSnapshot): Promise<GitHubExampleSnapshot> {
  const {repository, ref, catalog} = githubExampleSource(source.repository, source.ref, source.catalog);
  const url = 'https://api.github.com/repos/' + repository + '/commits?per_page=1' + (ref ? '&sha=' + encodeURIComponent(ref) : '');
  const commits = JSON.parse(await read(url, 256 * 1024));
  const commit = Array.isArray(commits) ? commits[0]?.sha : undefined;
  if (typeof commit !== 'string' || !/^[a-f0-9]{40}$/.test(commit)) throw Error('无法解析 GitHub 提交版本。');
  if (cached?.commit === commit && cached.source.repository === repository &&
      cached.source.ref === ref && cached.source.catalog === catalog) return cached;
  const base = 'https://raw.githubusercontent.com/' + repository + '/' + commit + '/';
  const examples = await readExampleCatalog(catalog, (path, limit) => read(base + path, limit), async directory => {
    const url = 'https://api.github.com/repos/' + repository + '/contents/' + directory + '?ref=' + commit;
    const files: unknown = JSON.parse(await read(url,256 * 1024));
    if (!Array.isArray(files)) throw Error('无法读取 GitHub 投稿目录。');
    return files.filter(file=>file?.type === 'file' && typeof file.name === 'string' && file.name.endsWith(EXAMPLE_CONTRIBUTION_SUFFIX)).map(file=>file.name as string);
  });
  return {source: {repository, ref, catalog}, commit, examples};
}

export function validateGitHubExampleSnapshot(input: unknown): GitHubExampleSnapshot {
  const cache = input as GitHubExampleSnapshot | null;
  if (!cache?.source || typeof cache.commit !== 'string' || !/^[a-f0-9]{40}$/.test(cache.commit)) {
    throw Error('示例离线副本无效。');
  }
  const source = githubExampleSource(cache.source.repository, cache.source.ref, cache.source.catalog);
  const index = entries(cache.examples);
  return {source, commit: cache.commit, examples: index.map((entry, i) => ({
    ...entry, project: validateProject(cache.examples[i]!.project)
  }))};
}
