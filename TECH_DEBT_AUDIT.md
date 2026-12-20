# ShaderLab 技术债审计

审计日期：2026-12-19。范围：当前 ShaderLab 工作区，包括本轮之前尚未提交的 HYA 功能；不扩展为相邻 Engine 仓库审计。按 `tech-debt-audit` 流程执行，用户已授权落实优化。`RESOLVED` 表示本轮已修复，`PARTIAL` 表示仅完成可独立验证的部分。

## 执行摘要

- **High / PARTIAL — F001：依赖链存在公开漏洞记录。** 首次 npm 官方审计返回 64 条受影响包记录；更新四项依赖后降为 60 条（2 Critical、41 High、17 Moderate）。这是包含传递影响的包计数，不能解读为 60 个独立、可利用的产品漏洞。剩余告警主要集中在 NativeScript CLI、打包工具；原生运行时另有 `css-what` 告警。
- **Medium / RESOLVED — F006：构建超时不足以容纳实际压缩工作。** 默认 120 秒的构建两次超时；只延长期限的诊断运行完成于 2 分 57.2 秒。默认期限改为 300 秒并记录配置方式，无额外环境变量的最终构建在 2 分 49.3 秒完成压缩，产物校验通过。
- **Medium / RESOLVED — F002：Windows 的分层门禁存在漏检。** 原脚本直接用 `path.relative()` 的反斜杠路径匹配 `shared/`、`mobile/src/` 等前缀。已统一路径分隔符，并添加实际文件夹夹具，覆盖非法包导入、动态导入、Web 构建产物和合法白名单。
- **Medium / RESOLVED — F003：UTF-8 导出有显著临时内存开销及错误编码。** 用最终大小的 `Uint8Array` 替代 `number[]`，孤立代理字符按 TextEncoder 语义替换为 U+FFFD。8 MiB 输出的本机独立进程实验，峰值 RSS 中位数从约 389 MiB 降到约 90.6 MiB；这不是移动设备内存测量。
- **Medium / RESOLVED — F004：HYA 导出重复生成 ZIP 专用内容。** 提取共用的 `createEngineManifest()` 编译入口；Web、移动端的 HYA 直接编码 manifest，不再先序列化并丢弃 `effect.mjs`、`manifest.json`、`project.hyshader`。ZIP 仍使用同一编译实现。
- **Low / RESOLVED — F005：Windows 测试不必要地要求符号链接权限。** GUI 实验夹具的目录链接在 Windows 使用 junction，避免普通权限下的 EPERM。
- 保留现有工程格式、编译快照和过期请求检查，以及 HYA 每边最大 2048 的尺寸规则。预览运行时的独立像素预算不属于 HYA 导出限制。

## 架构模型

`shared/domain` 定义可交换的 `.hyshader` 工程、通道、参数和导出契约；`shared/application` 的 `ShaderApplication` 是工程、session、revision、保存与编译状态的唯一所有者。编译使用 prepare/commit/release 协议阻止旧结果覆盖当前状态，保存和草稿有独立有序队列。`shared/views` 生成平台无关的编辑器片段，DOM、NativeScript、文件系统和 GPU 对象留在平台适配器。实际实现与 G02/G07 ADR 的这一主干一致。

Web 提供页面、CodeMirror、IndexedDB 和 WebGPU 运行时；移动端提供原生页面、文件持久化与 GPU 宿主，并按显式白名单复用 Web 的编译源码。WGSL/GLSL/HLSL/TypeScript/Slang 转换作用于独立工程快照。导出是冷路径，但会处理接近工程容量上限的内嵌媒体，因此重复序列化和临时分配有实际成本。导出到其他引擎的源码模板是产品数据，不是 shared 的运行时依赖。

主要依据：`docs/for-ai/adr/2026-10-16-g02-shared-application.md:7`、`docs/for-ai/adr/2026-10-17-g07-shared-editor-views.md:7`、`shared/application/application.ts:241`、`shared/application/application.ts:281`、`mobile/src/pages.ts:9`。

## 发现清单

以下行号指向修复后的工作区，描述同时交代修复前的触发条件。

| ID | Category | File:Line | Severity | Effort | Description | Recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| F001 | 依赖 / 安全卫生 | `mobile/package.json:31`、`mobile/package.json:38`、`mobile/package.json:40`、`package-lock.json:10043` | High | M | **PARTIAL，已确认的依赖告警。** NativeScript 的精确锁定依赖包含 simple-git 等公开告警；同一底层问题会使多个上层包计入告警。npm 给出的部分自动修复会倒退 CLI/webpack 主版本，不能直接采用。尚未证明这些告警均能通过 ShaderLab 产品输入触达。 | 已更新当前声明范围内的四项依赖；剩余 CLI/原生运行时问题以独立迁移验证处理，不用跨主版本 overrides 强行压平依赖。 |
| F002 | 架构门禁 / 测试 | `scripts/check-boundaries.mjs:10`、`test/shared-application/boundaries.test.mjs:8` | Medium | S | **RESOLVED，已复现的漏检。** 在 Windows 夹具中，shared 导入 `@haiyue/engine`，旧脚本仍输出通过。原始 relative 路径与斜杠前缀不一致，使平台分层检查被跳过。 | 将用于规则匹配的相对路径统一为 `/`；提取可测试的检查函数，保留真实 CLI 入口。 |
| F003 | 性能 / 编码契约 | `shared/domain/engineExport.ts:38`、`test/shared-application/product-p2.test.mjs:17` | Medium | S | **RESOLVED，已确认的开销和编码差异。** 旧实现将每个字节先放进 JS 数字数组，再复制到 typed array；媒体导出增加数百 MiB 临时内存。孤立 UTF-16 代理字符还会被编码成非法 UTF-8。 | 根据共享的 UTF-8 长度计算分配最终缓冲区，直接写字节，并与 TextEncoder 比较所有字符宽度、错误代理字符和大文本。 |
| F004 | 架构 / 导出性能 | `web/src/enginePackage.ts:18`、`web/src/creationTools.ts:104`、`mobile/src/platform/creation-tools.ts:101` | Medium | S | **RESOLVED，已确认的冗余工作。** 两端 HYA 曾调用完整 `createEnginePackage()` 后只读取 manifest，白白生成三份带完整工程或资源的 JSON/JS 内容。 | 独立返回编译 manifest；ZIP 和 HYA 共用校验、源码转换、通道绑定和 WGSL 验证，分别编码自己的目标容器。 |
| F005 | 测试可移植性 | `mobile/test/gui-engine-experiment-loader.test.mjs:14` | Low | S | **RESOLVED，已确认的环境失败。** 目录 symlink 默认类型在 Windows 普通账户下会因缺少权限而失败，测试尚未开始验证 GUI 行为。 | Windows 用 junction，其他平台显式使用目录链接；继续运行原始 GUI 行为断言，不添加跳过。 |
| F006 | 构建可靠性 / 配置 | `scripts/build-rollup-once.mjs:12`、`web/README.md:7` | Medium | S | **RESOLVED，已确认的配置不足。** 两次 120 秒运行均在输出前被 runner 终止；同一代码延长窗口后在 177.2 秒完成。最终默认命令完成于 169.3 秒，不能把先前中止当作源码编译失败。不能据此推断所有机器都需要相同耗时。 | 默认改为有限的 300 秒，保留环境变量覆盖、真实退出码和产物完成标记校验；不放宽产物体积预算。 |

依赖公告举例：[cross-spawn Windows 命令注入](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)、[simple-git 配置处理](https://github.com/advisories/GHSA-g4wm-2vf7-vfgr)、[css-what 嵌套选择器](https://github.com/advisories/GHSA-2xp8-p559-r942)。判定依据是本次 npm 官方接口返回的受影响范围和锁定版本；本轮未制作漏洞利用验证。

## 最优先的五项改进

1. **F001 — 分两步治理工具链依赖。** 先限定 `cross-spawn`、`fast-uri`、`follow-redirects`、`terser` 的现有 semver 范围，预演确认只改变五个传递依赖实例，再更新并验证。剩余 `simple-git`、`css-what` 等需要所属工具链采用修复版本；验收应包含干净安装、双端打包和原生真机回归。不能接受 npm 自动建议将 NativeScript 9 倒退到 1。
2. **F006 — 为真实构建保留合理时间。** CLI 的默认截止时间 `120_000 → 300_000`，仍由 `ROLLUP_BUILD_TIMEOUT_MS` 覆盖。有限等待、产物完成标记、非零退出码与体积预算继续生效；用默认 `npm run build` 验证，不能只在临时环境变量下宣称完成。
3. **F003 — 限制编码临时内存。** `number[].push(...) → new Uint8Array(utf8Length(text)) + indexed writes`。保留无 TextEncoder 的 Native 兼容性，以字节级比较验证结果，不以耗时阈值写易波动测试。
4. **F004 — 编译与容器生成分离。** `compileEffectManifest(validatedSnapshot) → EffectManifest`；`createEnginePackage()` 再调用 `engineExportFiles()`，HYA 直接使用 manifest。验证两者 ABI 相同、原工程不变、无效 WGSL 仍被拒绝、HYA 2048² 可往返。
5. **F002 — 修复门禁并测试负例。** `relative(root,file).split(sep).join('/')` 用于 location 和 targetPath；fixture 同时包含非法静态/动态导入与合法源码模板、共享 UI 公开入口，防止只验证“当前仓库没有报错”。

## 快速收益清单

- [x] F002：修正 Windows 分层规则并增加会失败的反例夹具。
- [x] F003：去除每字节 JS 数字数组，补齐 Unicode 编码边界。
- [x] F004：HYA 不生成 ZIP 专用源码和工程文件。
- [x] F005：GUI 实验测试使用 Windows junction。
- [x] F006：复核调整默认截止时间后的完整构建。
- [x] F001：完成范围内更新并复查，四项依赖已无对应告警。
- [ ] F001：治理仍需上游升级的 NativeScript CLI、打包依赖及 Core 选择器问题。

## 看起来不好但实际合理的地方

- **shared 自己实现 UTF-8，而不是直接 TextEncoder。** 这是 Native 环境约束；共享代码有禁止访问宿主全局的测试。问题是原实现的额外数组和错误字符处理，而不是纯 TS 编码器本身。依据：`shared/domain/engineExport.ts:37`、`test/shared-application/application.test.mjs:23`。
- **移动端导入 Web 的编译源码。** ADR 明确允许同仓纯产品模块复用，边界脚本有白名单；这不意味着 Native 依赖 Web 页面或 Web 构建产物。本轮仅让门禁在 Windows 正确执行。依据：`mobile/src/pages.ts:9`、`scripts/check-boundaries.mjs:7`、G02 ADR 的“构建与后续边界”。
- **两次独立校验/克隆工程。** 导出分别保留原始可编辑源码和会被转换器修改的编译快照，不能简单把两个引用合并来减少复制。依据：`web/src/enginePackage.ts:14`、`web/src/enginePackage.ts:23`。
- **prepare/commit/release、session/revision 检查和取消信号较繁琐。** 它们共同保证旧编译或导出不会覆盖新工程、GPU 句柄按所有权释放；没有以“简化 async”名义删除这些检查。依据：`shared/application/application.ts:241`、`web/src/creationTools.ts:83`。
- **运行时存在 1,048,576 像素的预览预算。** 这是编辑器的多 Pass GPU 内存预算；HYA 文件尺寸校验独立，只限制每边 1–2048。本轮不把预览预算误认为之前已经取消的 HYA 总像素限制。依据：`web/src/runtime.ts:304`、`shared/domain/hyaExport.ts:5`。
- **大文件和多语言表不直接等同于架构缺陷。** 最大文件 `web/src/tutorialContent.ts` 主要是教程数据；两个页面入口和编译器虽是变更热点，但已有源码转换、过期提交、资源所有权等行为测试。没有仅按 LOC 提议拆文件或重写。
- **GUI 实验访问冻结的相邻 Engine 提交。** 这是显式 opt-in 对照实验，默认产品依赖仍是仓内制品；其测试不能证明当前原生完整资源循环已通过。依据：`mobile/scripts/gui-engine-experiment-loader.cjs:7`、G07 ADR 第 43 行。

## 覆盖范围与局限

| 维度 | 审查结果 |
| --- | --- |
| 架构衰退 | 检查分层规则、两端入口、共享 application/ports、编译与导出链路；落实 F002/F004。未发现其他有足够证据的分层缺陷。 |
| 实现一致性 | 对照 Web/Native HYA、ZIP、素材库与存储适配；保留平台 IO 差异，没有为 DRY 单独合并整个页面。 |
| 类型与契约 | 查看工程校验、参数、源码转换诊断、manifest 和 HYA 设置；落实 F003 的字节契约。`any` 搜索线索集中在 Native API 桥和实验探针，未将其数量作为缺陷。 |
| 测试债务 | 检查 CI、共享异步测试、导出测试和平台夹具；落实 F002/F003/F004/F005 的回归。现有脚本没有统一覆盖率门槛，本轮没有虚构覆盖率百分比。 |
| 依赖与配置 | 执行 npm 官方审计与选择性更新预演；本地没有 knip、madge、depcheck、ast-grep，未临时安装。 |
| 性能与资源 | 查看 GPU 准备/释放、读回、视频/相机、存储摘要路径；落实 F003/F004。资源所有权测试不等于原生 GPU 堆测量。 |
| 错误处理 | 查看编译失败保留旧画面、保存队列失败重试、存储迁移和损坏记录处理。部分 catch 用于回收失败或旧数据隔离，未仅按空 catch 报错。 |
| 安全卫生 | 检查工程和资源输入校验、公开示例路径、依赖告警；F001 仍需上游治理。本轮是代码技术债审查，没有进行渗透测试。 |
| 文档漂移 | 对照 README、G02/G07 ADR 和当前代码；未将 ADR 明确标为 inconclusive 的原生性能/资源验收写成已通过。 |

### 定向检查与验证

原始日志保存在忽略目录 `artifacts/tech-debt-audit/`。这些日志是本机执行证据，不是发布制品。

- `npm run typecheck`：通过 Web、移动端和共享层。
- `npm run build`：最终移除临时超时环境变量后通过，Rollup 169.3 秒；41 个文件，41,404,015 字节 raw / 20,047,418 字节 gzip，现有体积预算通过。完成标记和真实退出码检查保持启用。
- `npm run check:boundaries` 和真实目录负例夹具：通过。旧脚本在同一个 Windows 非法 shared 导入夹具中错误通过，已保留复现输入。
- 定向导出/UTF-8 测试：17 项通过，包括编译失败、manifest 与 ZIP ABI 一致、无需序列化 ZIP 文件、原源码保留、Cubemap、2048² HYA 往返和错误设置。
- 最终串行 `npm test`：551 项，550 通过、0 失败、1 项跳过；跳过的是已有的仅 macOS C++ ImageData 所有权测试，不是本轮新增跳过。分组结果：共享应用 94、共享 UI 17、Web 359、移动端 80 通过 / 1 跳过。GUI 实验在普通 Windows 沙箱账户下运行通过；仅给测试进程配置了已知 Engine 路径的 Git trust 条目，未改全局配置。
- `npm run bundle:android`：通过，Webpack 5.111.1 无编译错误；这是 Android JS bundle 验证，不是 APK 安装、系统分享或真机资源循环验收。
- `node web/test/hya-export-browser.mjs`（配置现有 Engine 播放器）：最终构建后通过。浏览器实际导出 2048 × 2048 的 5,850 字节 HYA，验证无效尺寸/实时输入拦截、原工程不变；实际 GPU 播放验证参数、时间、预设、自反馈、重置、Cubemap、场景渲染和移除后的实例释放，GPU 错误列表为空。报告：`artifacts/hya-export/1797679023312/report.json`。
- 最终 `git diff --check`：通过。未修改相邻 Engine 仓库，未覆盖本轮之前的工作区改动。
- npm 官方审计：首次 64 条 → 更新后 60 条；按锁文件的 dev 标记分类，生产依赖链中的剩余记录为 `css-what`、`@nativescript/core`、`@haiyue/native` 三条 Moderate 连带记录。其余记录在开发工具链，不能据此认定都能被产品输入触发。

| 选择性更新 | 原版本 | 新版本 |
| --- | --- | --- |
| cross-spawn（主实例） | 7.0.6 | 7.1.2 |
| cross-spawn（ios-sim-portable 内） | 6.0.6 | 6.0.10 |
| fast-uri | 3.1.8 | 3.1.9 |
| follow-redirects | 1.16.1 | 1.16.3 |
| terser | 5.51.2 | 5.51.4 |

直接依赖声明不变；比较安装前后的 lock，只改变上述五个实例。未运行安装脚本，未使用 `npm audit fix --force`。

UTF-8 微基准：Node 24.19，独立进程分别执行三轮，输入为 `A海🌊` 重复 1,048,576 次，输出 8,388,608 字节；两条路径都先编译旧函数并 GC，再开始编码计时。中位数：耗时 816.6 ms → 449.2 ms，进程峰值 RSS 388.8 MiB → 90.6 MiB。RSS 包含 Node/测量脚本，不是纯算法分配量；机器负载会影响耗时，不外推真机 FPS。原始数据：`artifacts/tech-debt-audit/utf8-benchmark.json`。

### 规模与变更热点

使用 `rg --files` 统计 shared/web/mobile/scripts/config/test 中 TS、JS、MJS、CJS、CSS、HTML，排除默认忽略的构建输出、依赖、vendor 和 review。约 35.7k 行（含测试），生产和工具源码约 24.8k 行，三个主要产品模块。未达到技能要求的 50k 源码行或六个实质顶层模块的并行审查门槛。

读取最近最多 200 条提交（本仓实际 19 条）及近六个月 diff stat。以下规模为本轮审查时的快照，不把 LOC 当成缺陷指标。

| 最大文件前 20 | 行数 | 近六个月提交次数 |
| --- | ---: | ---: |
| `web/src/tutorialContent.ts` | 2441 | 1 |
| `mobile/src/pages.ts` | 931 | 13 |
| `web/test/browser-smoke.mjs` | 753 | 2 |
| `web/src/main.ts` | 736 | 9 |
| `web/src/glsl.ts` | 694 | 5 |
| `scripts/editor-e2e/browserDriver.mjs` | 614 | 2 |
| `shared/views/japanese.ts` | 527 | 2 |
| `shared/views/tutorial-messages.ts` | 523 | 1 |
| `mobile/src/gpu-runtime.ts` | 518 | 6 |
| `mobile/src/experiments/gui-ui/view.ts` | 492 | 1 |
| `scripts/webgpu-gate/chrome-runner.mjs` | 486 | 1 |
| `mobile/src/experiments/gui-ui/page.ts` | 449 | 4 |
| `web/styles.css` | 444 | 8 |
| `web/src/portableEngineTargets.ts` | 438 | 1 |
| `web/src/runtime.ts` | 428 | 5 |
| `web/src/wgslHlsl.ts` | 357 | 3 |
| `shared/application/application.ts` | 327 | 4 |
| `web/src/portableBrowserEngines.ts` | 323 | 1 |
| `web/src/wgsl.ts` | 322 | 8 |
| `web/test/hlsl-conversion-browser.mjs` | 321 | 3 |

| 近六个月修改最频繁的前 20 个路径 | 提交次数 |
| --- | ---: |
| `mobile/src/pages.ts` | 13 |
| `README.md` | 10 |
| `mobile/test/compiler-browser.mjs` | 9 |
| `web/src/main.ts` | 9 |
| `web/styles.css` | 8 |
| `web/src/wgsl.ts` | 8 |
| `package-lock.json` | 7 |
| `mobile/src/practice.ts` | 6 |
| `shared/views/i18n.ts` | 6 |
| `shared/views/editor-page.ts` | 6 |
| `mobile/src/gpu-runtime.ts` | 6 |
| `web/index.html` | 6 |
| `web/app/descriptor.json` | 6 |
| `scripts/check-boundaries.mjs` | 5 |
| `web/src/sourceProject.ts` | 5 |
| `web/src/glsl.ts` | 5 |
| `package.json` | 5 |
| `web/package.json` | 5 |
| `web/src/shadertoyExport.ts` | 5 |
| `web/src/runtime.ts` | 5 |

交集主要是两端页面、GLSL/WGSL 编译和 GPU runtime，已作为重点抽查区域。教程/翻译数据属于大而低频的角落，GUI 对照实验属于显式非默认路径。

## 留给维护者的开放问题

- G07 ADR 第 43 行记录的 Android 完整资源循环尚未通过、性能 inconclusive，是否已有更新的真机证据？本轮没有 iOS/Android 物理设备，不能替这项验收结案。
- NativeScript CLI 的精确依赖治理应在哪个升级窗口进行？应同时评估原生 Core 的 `css-what` 主版本修复，避免根级 override 造成选择器或工具链兼容性回退。
- 长期是否要求 HYA 在保存所有可编辑原始素材的同时进一步压缩资源体积？当前同时保留原工程和运行时资源是可编辑性约束；本轮只去掉中间 ZIP 内容，没有改动导出文件的数据契约。
