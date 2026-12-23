# ShaderLab 技术债审计

2026-12-23 · 基线 `01bbb60` 加审查开始时的工作区（31 个修改文件、16 个新增文件）· Web、共享层、移动端及构建发布链路

## 2026-12-23 修复与复测

**F017–F027 已修复（RESOLVED）。** 下表记录当前行为。下方折叠的原始审查保留问题首次发现时的行号、评级与复现条件。

| ID | 状态 | 修复及回归证据 |
|---|---|---|
| F017 | RESOLVED | `web/src/assist.ts:32`、`web/src/find.ts:51` 校验标识符、跳过嵌套注释并在写回前核对原文。普通文本模式仍可匹配空格。 |
| F018 | RESOLVED | `shared/application/application.ts:102` 按槽位比较动画。Web 和移动端在关键帧变化时请求重编译。测试覆盖排序、删除、复用槽位和失败提交。 |
| F019 | RESOLVED | `web/src/mediaExport.ts:9`、`web/src/runtime.ts:66` 检查 GPU 错误、帧推进与读回状态。浏览器在第二帧注入无效行距，验证下载被阻止、画布被释放，同一窗口重试成功。 |
| F020 | RESOLVED | `shared/domain/automation.ts:13` 只读取启用的 Pass 及适用的 Common，保留标签和参数槽位顺序。校验失败报告所属 Pass 与源码行。 |
| F021 | RESOLVED | `web/src/runtime.ts:157` 在数据模式按需复制 Image 原始字节到线性纹理。单测核对格式与复用，浏览器覆盖 Normal、Roughness 等切换。 |
| F022 | RESOLVED | `web/src/runtime.ts:94` 在反馈队列等待结束后复核取消令牌。模拟最后一批提交期间暂停，确认不会自动复播。 |
| F023 | RESOLVED | `web/src/timeline.ts:75` 将默认编辑区间限定在有效范围，保留实际播放时间。覆盖 3600 秒及 3600.01 秒。 |
| F024 | RESOLVED | `web/src/exportPlan.ts:9` 统一计算帧与时间。浏览器读取重试下载的序列清单，确认 15 FPS 请求 0.03 秒时记录实际起点 0 秒。 |
| F025 | RESOLVED | `web/src/mediaExport.ts:95`、`web/src/mediaExport.ts:145` 增加成本提示、反馈重放进度及取消。估算达到 512 MiB 或首帧需要渲染超过 3600 帧时请求确认，不改变 HYA 限制。 |
| F026 | RESOLVED | `.github/workflows/static.yml:47`、`web/package.json:21` 接入工作台套件，复用已有构建。HYA 预览校验实际渲染像素的红、蓝及透明度。 |
| F027 | RESOLVED | `package-lock.json:9936` 将 postcss-selector-parser 更新到 7.1.8 并移除不再使用的 cssesc。完整 npm 审计为 0，NativeScript 选择器和 CSS 加载器测试通过。 |

复测通过构建、双端类型检查、分层检查、单元测试和浏览器工作台及 HYA 下载用例。自动化用例通过 577 个，跳过 1 个 macOS 专属用例。`npm audit` 与 `npm audit --omit=dev` 均报告 0 项漏洞。未做移动真机、远程 CI、独立 Haiyue 播放器联调、峰值显存测量或 PBR 像素基准对比。

<details>
<summary>2026-12-23 修复前审查与复现记录</summary>

## 执行摘要

- 本轮新增 11 项，High 3 项、Medium 7 项、Low 1 项。优先保护用户源码、编译状态和导出内容。上轮 F001–F016 保持 **RESOLVED**，历史证据见文末。F027 涉及另一条依赖公告。
- **F017** 全工程替换可能改写注释中的非匹配字符。标识符模式用单个空格搜索时，在一行样例中得到 14 个错误位置。
- **F018** 移除动画参数后，应用可把仍含旧关键帧的 Shader 标为已编译。移动端直接更新 uniform，复用槽位时新值会被旧程序覆盖。
- **F019** 离屏渲染失败后，导出器仍可继续读取上一次成功的画面。应让渲染错误直接终止导出。
- **F020–F021** 禁用的 Buffer 也能阻断编译。法线和粗糙度使用 Image 输出时还存在颜色空间错误，值得增加像素级回归用例。
- **F022–F025** 补齐播放中断、长时间运行、帧时间量化和高分辨率导出的边界处理。**F026–F027** 补上发布检查并更新间接开发依赖。

## 架构模型

`shared/domain` 定义工程、参数、动画和导出契约。`ShaderApplication` 维护会话、修订号、编译提交和存储顺序，平台预览适配器准备并提交 GPU 程序。参数既可能只更新 uniform，也可能通过关键帧改变生成的 WGSL。这两条路径需要共享同一个编译失效判断。参见 `docs/for-ai/adr/2026-10-16-g02-shared-application.md:7`、`shared/application/application.ts:87`、`shared/domain/automation.ts:37`。

Web 入口 `web/src/main.ts` 和移动端 `mobile/src/pages.ts` 分别编排界面。Web 工作台中的 ShaderRuntime 持有反馈纹理、时间、场景和播放状态。媒体导出新建 runtime，独立重放工程并读回像素，HYA 走单独的实时 Shader 打包和播放器预览路径。编辑、播放、反馈回放是高频路径，导出和归档是低频但失败代价较高的路径。参见 `web/src/runtime.ts:222`、`web/src/mediaExport.ts:128`、`web/src/creationTools.ts:164`、`mobile/src/gpu-runtime.ts:326`。

## 发现清单

High 表示可能误改源码或静默产出错误结果，Medium 表示特定条件下的功能故障、资源风险或发布缺口，Low 表示当前影响有限。S 为局部改动，M 为跨模块或需要 GPU 验证，L 为跨层重构。探针结果、静态判断和容量估算分别标注。

| ID | Category | File:Line | Severity | Effort | Description | Recommendation |
|---|---|---|---|---|---|---|
| F017 NEW | 编辑安全 | `web/src/assist.ts:32–33`、`web/src/assist.ts:204–217`、`web/src/find.ts:51–72` | High | S | 探针复现。标识符模式把注释和字符串遮成空格，再允许任意查询。全部替换按遮罩偏移写回原文，确认框只给出数量。 | 在入口和匹配函数校验标识符，应用前验证原始子串，发现偏差时整批中止。 |
| F018 NEW | 编译状态与跨端一致性 | `shared/application/application.ts:102–105`、`mobile/src/platform/product-tools.ts:53–60`、`mobile/src/gpu-runtime.ts:62`、`web/src/shaders.ts:74` | High | M | 共享层探针复现。删除带关键帧的参数后，新修订直接被标为编译成功，旧程序仍向槽位赋值。Web 单独判断重编译，移动端只刷新参数。 | 共享层判断程序是否变化。仅纯数据修改可以沿用编译结果，关键帧变化由两端走正常编译提交。 |
| F019 NEW | 导出错误传播 | `web/src/runtime.ts:65`、`web/src/runtime.ts:235`、`web/src/runtime.ts:421–422`、`web/src/runtime.ts:494–498`、`web/src/mediaExport.ts:128–140`、`web/src/mediaExport.ts:174–220` | High | M | 探针确认 failed 状态下导出帧调用正常返回。静态推断，若 GPU 报错后旧纹理仍能读回，序列帧和视频可能重复旧画面并提示完成。 | 保存首个错误，在渲染、读回及下载前检查有效状态，渲染失败立即取消编码并清理。 |
| F020 NEW | 编译输入范围 | `shared/application/application.ts:87–92`、`shared/domain/model.ts:65–72`、`shared/domain/automation.ts:6–25` | Medium | S | 探针复现。禁用且编辑过的 Buffer 仍留在 codeTabs，非法参数注释导致有效 Image 编译失败。媒体导出也使用相同快照。 | 将自动扫描收窄到启用的 Pass 和适用的 Common，保留已编辑标签，错误指向来源和行号。 |
| F021 NEW | 材质数据契约 | `web/src/runtime.ts:395–400`、`web/src/runtime.ts:415–417`、`web/src/runtime.ts:473–478` | Medium | M | 静态核对。Image 按原始字节写入 sRGB 纹理，Normal 和 Roughness 将纹理本体交给引擎按默认视图采样，数据通道被解码，可能使中性法线偏转、粗糙度偏小。 | 给数据贴图提供线性视图或线性副本，保留颜色贴图的现有转换。用中性法线和灰阶图验证。 |
| F022 NEW | 播放竞态 | `web/src/runtime.ts:76–90`、`web/src/runtime.ts:227–228`、`web/src/runtime.ts:387–390` | Medium | S | 模拟队列复现。循环回跳等待反馈帧时点暂停会取消 seek，但已取消的操作也正常兑现 Promise，旧回调再次启动播放。 | seek 返回完成或取消状态，回跳仅在令牌仍有效且用户仍要求播放时恢复。 |
| F023 NEW | 时间轴可用性 | `web/src/timeline.ts:85–92`、`web/src/timeline.ts:121–130` | Medium | S | 静态可判定。无循环且播放超过 3600 秒后，默认终点向上取整超过上限，首次 range() 在对话框初始化时抛错。 | 将默认编辑区间限制在合法范围，独立显示实际播放时间。覆盖 3600 和 3600.01 秒。 |
| F024 NEW | 导出时间契约 | `web/src/mediaExport.ts:43–46`、`web/src/mediaExport.ts:87–100`、`web/src/mediaExport.ts:212–216`、`web/src/runtime.ts:80–87` | Medium | S | 静态可判定。允许 0.01 秒精度的输入，实际定位按帧率舍入，序列清单仍写请求值。例如 15 FPS 下请求 0.03 秒，首帧在 0 秒。 | 统一生成起始帧和实际时间，界面显示取整结果，清单保留实际值与请求值。 |
| F025 NEW | GPU 资源与等待时间 | `web/src/mediaExport.ts:114–139`、`web/src/runtime.ts:79–87`、`web/src/runtime.ts:410–418` | Medium | M | 容量估算。4096×2048 PNG、四个 RGBA32F Buffer 加 Image 的双缓冲约需 1088 MiB。反馈工程从 3600 秒导出时，60 FPS 要重放 216001 帧。 | 分配前估算纹理和重放成本，显示预热进度与取消入口。无需更改 HYA 的尺寸或无限播放设置。 |
| F026 NEW | 发布回归测试 | `.github/workflows/static.yml:46`、`web/package.json:21–23`、`web/test/studio-browser.mjs:78–83` | Medium | S | 配置确认。新工作台套件可单独运行，发布工作流和 test:browser 都未调用。HYA 预览仅等待画布宽度为 512，无法证明已画出正确首帧。 | 复用 CI 构建产物运行 test:studio，给已知测试工程增加首帧像素或渲染完成断言。 |
| F027 NEW | 开发依赖与安全卫生 | `package-lock.json:2702`、`package-lock.json:9880`、`package-lock.json:9897`、`package-lock.json:9949–9953` | Low | S | npm audit 报告一项 moderate，postcss-selector-parser 7.1.6 在复杂选择器下可能消耗过多 CPU。当前仅开发依赖受影响，生产审计为 0。 | 在现有版本范围内定向更新到 7.1.8 或更高兼容修复版，复跑审计和移动端样式构建。见 [GitHub 安全公告](https://github.com/advisories/GHSA-67xj-gfww-g738)。 |

## 最优先的五项修复

1. **F017 · 保护批量替换的原文。** 在 `web/src/assist.ts:204` 给标识符查询和重命名共用词法检查。输入不合法时禁用 `web/src/find.ts:51` 的动作。写入前逐项验证 `source.slice(at, at + query.length) === query`，全部通过才调用 setSource。对 `let gain = 1.; // editable note` 查询单个空格，现有探针找到 14 个原文并非空格的位置。回归应验证标识符模式零命中、正常重命名只改代码、普通文本模式仍能搜索注释。
2. **F018 · 将编译失效判断放回共享层。** 把 `web/src/productTools.ts:30–32` 的判断移至 `shared/application/application.ts:102`。按槽位排序，比较带关键帧参数的 slot、kind、keys。签名变化时返回需编译状态，提交成功后再接受修订。探针先为槽位 0 写入时间 0、值 2 的关键帧并编译，再删除参数。当前修订和已编译修订同为 3，旧 WGSL 仍含 `iParams[0] = vec4f(2.0f`。测试应覆盖删除后复用槽位、编译失败、仅修改普通值及预设。
3. **F019 · 让离屏任务明确报告失败。** `web/src/runtime.ts:235` 保留首个失败原因，导出调用在帧未推进、读回映射结束时已失败或设备丢失时抛错。`web/src/mediaExport.ts:174` 的循环和最终下载共用这一检查，并沿用 finally 释放资源。用故障注入让第 2 帧失败但第 1 帧仍可读取，断言下载次数为零、显示原始错误、编码器和 runtime 均已关闭。
4. **F020 · 分开标签可见性与编译依赖。** `shared/domain/model.ts:65` 继续保留用户写过的标签。`shared/application/application.ts:90` 按实际编译输入收集注释，给解析器传入 Pass 和行号。探针在禁用的 Buffer A 写入 `// @slider Broken 3 1 2`，有效 Image 仍报“参数范围无效”。回归应验证禁用时不分配槽位且能编译，启用后明确定位到 Buffer A 第 1 行，同时覆盖 Sound 和 Common。
5. **F021 · 验证数据贴图的实际采样值。** `web/src/runtime.ts:400` 已有线性视图，但 `web/src/runtime.ts:476` 传给材质的是纹理本体。本机安装的 `node_modules/@haiyue/engine/dist/chunks/TransparentMegaBatch-Cqw7bODN.js:5257`、`:5285` 对该纹理调用无格式参数的 createView()。[WebGPU 纹理格式规范](https://www.w3.org/TR/webgpu/#texture-formats)说明 sRGB 读写会转换颜色。优先让材质接受线性视图，接口受限时只为数据模式准备 rgba8unorm 副本。用中性法线 (0.5, 0.5, 1) 和粗糙度 0.5 作对照，比较与线性参考纹理的结果，另验 Basic、Base 和 Emissive 无回归。

## 低成本优先项

- [ ] F017 校验标识符和原文，测试含注释的批量替换。
- [ ] F020 共用编译输入筛选规则，验证禁用标签保留原文。
- [ ] F022 回跳等待期间主动暂停，再释放队列，验证保持暂停。
- [ ] F023 约束默认编辑区间，验证长时间播放后仍能打开时间轴。
- [ ] F024 用同一帧号产生预览时间和序列清单时间。
- [ ] F026 在现有构建之后执行工作台套件，验证预览首帧。

## 看起来不好但实际合理的地方

- `shared/domain/model.ts:64–72` 保留禁用标签能避免用户找不到自己编写的源码。只改自动注释扫描范围即可。
- `web/src/runtime.ts:79–88` 对依赖上一帧的 Buffer 从零重放有正确性要求，直接跳到目标帧会丢反馈历史。F025 先解决成本提示和取消。
- `web/src/runtime.ts:411` 的像素预算限制交互预览。HYA 使用 `shared/domain/hyaExport.ts:6–11` 的独立尺寸和播放规则，允许 2048×2048 与不限时播放。HYA 还承载其他类型动画，本轮按产品范围排除重新导入。
- `web/src/mediaExport.ts:128–140` 建立独立 runtime，防止离屏重放污染正在编辑的时间和反馈状态。应保留隔离，补齐失败传播。

## 给维护者的开放问题

- `web/src/find.ts:36–38` 已提示包含同名局部变量。F2 是否计划提供作用域感知的重命名？本轮 F017 只要求匹配位置准确。
- `web/src/creationTools.ts:99–103` 会把短于一秒的区间直接带入 HYA，`shared/domain/hyaExport.ts:10` 限定有限时长至少一秒。希望禁用该按钮并说明原因，还是扩展有限时长契约？这与不限时播放无关。

## 验证、范围与限制

- 已通过 `npm run build`、`npm run typecheck`、`npm run check:boundaries`、`npm test` 和 `npm run test:studio -w ./web`。自动化测试通过 570 个（共享层 100、共享 UI 17、Web 366、移动端 87），跳过 1 个 macOS 专属用例（`mobile/test/canvas-image-data.test.mjs:17`）。移动端测试只在子进程内指定相邻 Engine 目录为 Git 安全目录。浏览器套件覆盖搜索、时间轴、检查器、HYA 预览、PNG、视频与场景切换。
- `npm audit` 为 1 项 moderate，`npm audit --omit=dev` 为 0。F027 的优先级按本仓库的实际暴露范围评估。架构与一致性见 F018、F020、F022，类型及契约见 F021、F023、F024，测试见 F026，依赖与安全卫生见 F027，资源与错误处理见 F025、F019，编辑输入边界见 F017。文档核对未发现其他重大偏差。
- Node 探针调用构建产物。F018 用模拟预览端捕获真实生成代码，F019 只模拟 failed 状态，F022 用可控 Promise 代替 GPU 队列并复用循环回调逻辑。未在真实设备上制造 GPU 错误或测量 PBR 像素偏差。F025 按 `4096 × 2048 × 2 × (4 × 16 + 4)` 字节计算，未含读回、素材、编码器或工作台开销。没有实测显存峰值或预热耗时。
- 本轮未做移动真机、Electron、外部 Haiyue 播放器联调或渗透测试。仓库未配置覆盖率脚本，未报告覆盖率。未安装额外分析工具。除本报告外未改产品代码、依赖或测试。

## 规模与变更热点

按工作区中 web、mobile、shared、test、scripts、config 下的源码、脚本、样式和页面统计，共 440 个文件、40510 行，排除产物、资源、生成和供应商代码。左侧按行数排序，右侧按近六个月 Git 历史中路径出现的提交次数排序，含文档及配置。未提交文件的历史次数可以为 0。两榜交集中的 `web/src/runtime.ts` 和 `mobile/src/gpu-runtime.ts` 涉及本轮多项状态问题。

| 规模前 20 | 行数 | 近半年提交数 | 变更频次前 20 | 近半年提交数 |
|---|---:|---:|---|---:|
| web/src/tutorialContent.ts | 2441 | 1 | mobile/src/pages.ts | 15 |
| mobile/src/pages.ts | 942 | 15 | README.md | 13 |
| web/src/main.ts | 824 | 12 | web/src/main.ts | 12 |
| web/test/browser-smoke.mjs | 749 | 4 | mobile/test/compiler-browser.mjs | 10 |
| web/src/glsl.ts | 694 | 5 | web/styles.css | 10 |
| scripts/editor-e2e/browserDriver.mjs | 614 | 2 | package-lock.json | 9 |
| web/src/runtime.ts | 603 | 7 | shared/views/i18n.ts | 9 |
| mobile/src/gpu-runtime.ts | 534 | 7 | package.json | 8 |
| shared/views/japanese.ts | 525 | 5 | web/index.html | 8 |
| shared/views/tutorial-messages.ts | 523 | 1 | web/package.json | 8 |
| mobile/src/experiments/gui-ui/view.ts | 492 | 2 | web/src/wgsl.ts | 8 |
| scripts/webgpu-gate/chrome-runner.mjs | 486 | 1 | mobile/package.json | 7 |
| mobile/src/experiments/gui-ui/page.ts | 449 | 4 | mobile/src/gpu-runtime.ts | 7 |
| web/src/portableEngineTargets.ts | 438 | 1 | mobile/src/practice.ts | 7 |
| web/styles.css | 431 | 10 | web/app/descriptor.json | 7 |
| shared/application/application.ts | 391 | 5 | web/src/runtime.ts | 7 |
| web/src/wgslHlsl.ts | 357 | 3 | scripts/check-boundaries.mjs | 6 |
| web/workbench.css | 354 | 2 | shared/views/editor-page.ts | 6 |
| web/src/portableBrowserEngines.ts | 323 | 1 | web/README.md | 6 |
| web/src/wgsl.ts | 322 | 8 | web/src/productTools.ts | 6 |

---

</details>

<details>
<summary>2026-12-20 至 2026-12-22 历史审计与复测记录（F001–F016 已解决）</summary>

2026-12-20 审计 · 2026-12-21 首次复测 · 2026-12-22 工具链复测 · 基线 `e8560a7` · 对照 2026-12-19 首轮记录 · 本轮修复与复测记录

## 执行摘要

- 已修复本轮新增的 F007–F016 共十项问题，上轮 F002–F006 保持 RESOLVED。下表保留首次发现时的证据，修复方式与复测结果见后文。
- F001 已修复。完整锁文件和生产依赖的 npm 审计均为 0。CLI 的 npm 12 兼容问题通过移动端命令独立选择 npm 11 解决。
- Web、移动端与 Native 适配器统一使用 npm 发布的 `@haiyue/ui@0.6.0`。私有 Native 包的可选 peer 仍指定旧版本，保留限定在该包下的 UI 覆盖。

## 架构模型

`shared/domain` 定义工程、媒体与导出格式。`ShaderApplication` 管理 session、revision、源码历史、编译和写入顺序，手动保存与草稿共用写入队列。`ProjectArchive` 将保存版本、草稿、版本历史和回收站组织为每个工程一条记录，媒体单独存放。Web 端使用 IndexedDB，移动端使用原生文件。共享编辑器控制器连接平台界面与应用状态。见 `docs/for-ai/adr/2026-10-16-g02-shared-application.md:7`、`docs/for-ai/adr/2026-10-17-g07-shared-editor-views.md:7`、`shared/application/application.ts:281`、`shared/application/project-archive.ts:11`。

Web 入口负责编排 Gallery、编辑器、教程、练习场与编译器。工作台和图库各自管理 GPU 生命周期，移动端复用部分编译源码。Web 构建从 tsc 输出生成 esbuild 分包，再由 Editor App Kit 组装。高频路径是输入、回放、预览、草稿与作品列表，HYA 和引擎 ZIP 属于用户触发的导出路径。作品卡片可以绕过当前编辑会话直接写归档，这个边界是 F008 的关键。见 `web/src/main.ts:428`、`web/src/examplePreview.ts:18`、`mobile/src/pages.ts:345`、`scripts/build.mjs:24`。

## 发现清单

表中行号、现象和建议对应审计基线，状态对应修复后结果。RESOLVED 表示修复已落地。S 代表局部修改，M 代表改动跨越模块或需要专项回归，L 代表多阶段迁移。严重性按产品影响与触发条件评估，独立于 npm 对单项依赖给出的等级。

| ID | Category | File:Line | Severity | Effort | Description | Recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| F007 | 错误处理 / 数据恢复 | `shared/application/project-archive.ts:105`、`:140–146`，`web/src/main.ts:775`，`web/src/recovery.ts:24–25`，`mobile/src/platform/recovery.ts:24–28` | High | M | **RESOLVED · 已复现**。作品摘要逐条捕获损坏记录，草稿和回收站却先遍历并解析所有记录。一条坏记录让两类列表都抛错，Web 启动还把异常转成空数组，用户看不到有效草稿提示。 | 复用逐条读取与校验，返回有效条目和不可读 ID。区分单条损坏与整个事务失败，保留原始数据并提示部分不可读。 |
| F001 | 依赖 / 安全卫生 | `mobile/package.json:32`、`:39–41`，`package-lock.json:3378`、`:5079`、`:7981`、`:10043–10053` | High | M | **RESOLVED · 已复审依赖树**。基线完整审计有 60 条受影响包记录。NativeScript CLI 锁定 simple-git 3.36.0，后者依赖 @simple-git/argv-parser 1.1.1。二者被评为 Critical。Core 的 css-what 链另有 Moderate。 | 将 CLI/打包工具和原生运行时分开升级。先验证上游支持的组合、干净安装和双端打包，再复查原生选择器行为。避免强制跨主版本覆盖。 |
| F008 | 状态一致性 / 作品库 | `web/src/productTools.ts:110–115`，`web/src/main.ts:444–447`、`:641`、`:770`，`shared/application/application.ts:285–291`，`shared/application/project-archive.ts:82–83` | Medium | M | **RESOLVED · 已复现**。在图库收藏仍打开的作品，卡片将保存版本整份写回，活动工程保留旧 library。返回编辑器再保存会撤销收藏。图库中的 Ctrl/⌘+S 也会触发旧工程保存。 | 增加归档元数据局部更新方法，同步当前工程和撤销比较基线，保护未保存代码与标签。将全局保存快捷键限定到编辑器。 |
| F009 | 存储性能 / 失败可见性 | `web/src/main.ts:427`、`:646–647`，`web/src/workspace.ts:87`，`shared/application/application.ts:165–170`、`:300–306`，`mobile/src/pages.ts:348` | Medium | M | **RESOLVED · 已复现**。从编辑器切换脏工程时，宿主先等待 saveDraft，project.open 又调度同一 session 和 revision 的草稿。后者失败会被空 catch 吞掉。只经过图库且 route 已改变时不一定重复。 | 由应用层识别已成功持久化的相同快照，保留未完成或更新版本的兜底。向宿主报告兜底失败，避免重复归档大工程。 |
| F010 | 交互性能 | `shared/application/application.ts:41–51`、`:81–85`、`:103–113`，`shared/domain/model.ts:85–101`，`web/src/main.ts:670` | Medium | M | **RESOLVED · 已测量**。常规输入使用结构共享，撤销和重做经过完整工程校验，再 JSON.stringify 两份含媒体的工程做脏状态比较，耗时随素材体积上升。 | 对已验证的历史源码仅替换目标 Pass 和语言字段。利用不可变引用跳过未变媒体，保留保存基线、标签、参数和通道的语义比较。 |
| F011 | 构建可靠性 | `scripts/build.mjs:20–28`，`web/build-web.mjs:37–41` | Medium | S | **RESOLVED · 夹具复现**。只删除编译后的 main.js 而保留增量缓存，tsc 可返回 0 且不补发 JS。后续打包依赖该入口。整体删除 dist 时缓存也会消失，不触发此问题。 | 为各阶段校验必要输出，缺失时只清对应构建信息并重编一次。保留真实类型错误和其他打包错误。 |
| F012 | 测试可移植性 | `test/shared-ui/fresh-build.mjs:18–20`，`package.json:31`，`README.md:176` | Medium | S | **RESOLVED · Windows 探针复现**。脚本直接 spawnSync('npm', args)，当前 Windows 环境同方式执行 --version 得到 status=null、ENOENT。脚本只拼接 stderr，启动失败原因被丢失。 | 在 npm 脚本中用 process.execPath 调用 process.env.npm_execpath，检查 result.error。加入无需联网的 Windows 版本探针。 |
| F013 | 测试覆盖 / 发布 | `.github/workflows/static.yml:37–47`，`web/package.json:20–23`，`test/shared-ui/legacy-browser.mjs:4`，`web/test/workbench-browser.mjs:178–184`、`:221–225`，`web/test/hya-export-browser.mjs:63–70` | Medium | S | **RESOLVED · 入口确认**。Pages 流程运行单元测试和示例目录浏览器用例，默认 test:browser 也没有串入工作台与 HYA 下载脚本。保存 Toast、导出菜单和实际下载已有用例却不在这两条常用链路里。 | CI 复用一次已完成的 build，在相同浏览器配置下串行运行两个脚本。独立区分文件下载检查与需要 Engine 的 GPU 回放检查。 |
| F014 | GPU / 后台任务 | `web/src/main.ts:182–186`、`:545–576`，`shared/domain/exampleCatalog.ts:11` | Medium | S | **RESOLVED · 静态确认**。离开图库会停止 hover 播放，但独立缩略图队列只在 disposed 时退出。已启动的批次会在编辑器继续编译、步进和读回，反馈示例一次执行 80 步。未测量实际掉帧。 | 在准备下一个示例前检查路由和可见性，暂停后释放运行时。重返图库或页面可见时只补缺失项，取消不计入失败。 |
| F015 | 多语言 / 无障碍 | `web/src/galleryCard.ts:34`，`web/src/main.ts:76`、`:520–522` | Low | S | **RESOLVED · 静态确认**。打开按钮的 aria-label 固定使用中文。切换语言后内置卡片沿用原有节点，英语或日语读屏仍读到中文动词。 | 使用带作品名占位符的三语标签，在语言切换时原位更新，避免破坏焦点和播放。 |
| F016 | 文档偏差 | `README.md:86`，`web/src/workbench.ts:55–63`，`web/src/productTools.ts:22–25`，`web/README.md:36` | Low | S | **RESOLVED · 已确认**。根文档仍让 Web 用户从“⋯”找 HYA，入口已移到“导出”列表。 | 只改 Web 路径为“导出 → 导出 HYA 素材”，保留移动端“作品操作”说明。 |

## 上轮问题复核

| ID | 状态 | 复核依据 |
| --- | --- | --- |
| F002 | RESOLVED | `scripts/check-boundaries.mjs:10` 将系统路径分隔符归一化。Windows 分层检查与 `test/shared-application/boundaries.test.mjs:8` 的反例测试均通过。 |
| F003 | RESOLVED | `shared/domain/engineExport.ts:39` 按 UTF-8 长度分配 Uint8Array，`test/shared-application/product-p2.test.mjs:17` 保留编码回归。 |
| F004 | RESOLVED | `web/src/enginePackage.ts:18`、`web/src/creationTools.ts:114–121`、`mobile/src/platform/creation-tools.ts:109` 均走独立 manifest 路径，HYA 无需生成 ZIP 专用文件。 |
| F005 | RESOLVED | `mobile/test/gui-engine-experiment-loader.test.mjs:14` 使用 Windows junction。F012 是另一条测试的进程启动问题。 |
| F006 | RESOLVED | `web/build-web.mjs:30–43` 默认使用 esbuild 并保留有限超时，`web/package.json:16` 保留 Rollup 对照入口。普通构建通过，未扩大体积预算。 |

## 修复记录

| ID | 处理结果 |
| --- | --- |
| F007 | `ProjectArchive` 逐条读取并校验摘要、草稿和回收站记录，返回可读条目及不可读 ID。两端显示部分失败提示，保留原始记录，存储事务失败会向调用方报告。 |
| F008 | 收藏操作只更新归档中的收藏字段，并同步当前会话及保存基准，保留其他未保存编辑、草稿和历史。Web 保存快捷键限定在编辑器。 |
| F009 | 草稿按会话、修订号和活动 Pass 识别，在写队列中复查上一次成功结果。换工程保留失败重试和错误提示。 |
| F010 | 撤销与重做只复制正在编辑的分支，共享未变素材。通过结构比较判断是否回到已保存内容，避免序列化整个项目。 |
| F011 | 构建检查 JS 与类型声明文件。缺失时清理对应阶段的增量信息，重新编译并复查产物。 |
| F012 | Windows 隔离构建通过 Node 调用当前 npm 入口，保留启动错误。记录锁文件依赖与实际检查步骤，模拟缓存存在但 `main.js` 缺失。 |
| F013 | 默认浏览器回归和 Pages 检查都串入工作台与 HYA 文件下载用例，复用已组装的 Web 产物。 |
| F014 | 离开图库或标签页隐藏时停止启动新任务，释放已准备的 GPU 资源。恢复后只补缺失缩略图，取消操作不计入失败。 |
| F015 | 卡片打开按钮使用带作品名的中、英、日文标签，语言切换时原位更新。 |
| F016 | 统一 Web 使用说明为“导出 → 导出 HYA 素材”，保留移动端原路径。 |

### F001 依赖处置

- 旧锁文件首轮修复后剩 49 条告警，随后 plist 相关告警使复查结果变为 54 条，包含 42 High 和 12 Moderate。升级到 CLI 9.1.2、Core 9.1.4 和 Webpack 插件 5.0.44 后逐项处理工具依赖。最终 `npm ls --all` 有效，`npm audit` 与 `npm audit --omit=dev` 均为 0。结果只代表复查时 npm 对该锁文件的报告，未涵盖外部 SDK 和独立运行的 npm。
- CLI 升级了 Jimp、plist、pacote、tar、glob 和 minimatch，Webpack 插件改用新版资源复制插件与兼容的 CSS 解析器。工具链测试覆盖真实 Git 工作区、应用与桥接库的运行时解析、CSS、图像、Apple 配置、归档及路径匹配。
- 直接覆盖 tar 8 会使旧版调用报出 `extract needs input or file`。私有适配器转换流接口，保留上游归档安全检查，使用本地包验证读取清单、目录打包、提取和错误传递。另一个适配器为 simple-git v4 提供 CLI 需要的默认导出。
- Web 与移动端分别安装并验证依赖。Web 工作流只运行共享层和 Web 的检查。独立移动端工作流检查移动端测试及两端 JavaScript 打包。构建环境与移除兼容层的条件见 `docs/mobile-build.md`。

## 看起来不好但实际合理的地方

- 预览的 1,048,576 像素预算保护多 Pass GPU 内存，HYA 只按每边 1–2048 校验。两者用途不同，见 `web/src/runtime.ts:319` 和 `shared/domain/hyaExport.ts:5`。
- 移动端从 Web 读取白名单内的纯编译源码符合共享架构。保留边界检查，见 `scripts/check-boundaries.mjs:7`、`:26–29` 和 `docs/for-ai/adr/2026-10-16-g02-shared-application.md:7`。
- HYA 导出期间多次校验 session 和 revision 防止异步编译后下载错误工程，见 `web/src/creationTools.ts:93–121`。保留可编辑工程与转换快照有明确用途。
- 卡片仅旋转视觉层，GPU 画面尺寸在进卡时测量一次，避免随每帧倾斜重置目标，见 `web/src/galleryCard.ts:60–75`、`web/src/examplePreview.ts:63–70`。
- 教程内容按行数排第一，但属于低频内容数据。大文件和改动频率只用于确定抽查顺序。

## 验证与限制

- Windows 完整测试共 565 项，共享应用 99、共享 UI 17、Web 361、移动端 88。564 项通过，1 项 Darwin 专属资源释放测试跳过。移动端 GUI 像素基线测试依赖相邻 Engine 仓库中特定的历史提交，在仓库所有者账户下验证通过。
- 隔离验证使用两个全新的临时目录，依次执行 `npm run ci:web` 和 `npm run ci:mobile`。Windows 上 Web 安装 103 个包，477 项测试全部通过。移动端安装 776 个包，86 项测试通过，除 Darwin 专属用例外还跳过了需要相邻 Engine 仓库的可选对照实验。该实验在完整工作区已通过。移动端编译器和 GPU 浏览器回归通过。
- `npm run build` 输出 49 个文件，40,394,287 B 原始体积、20,025,513 B gzip。距当前 gzip 上限剩余 34,487 B，后续新增依赖需关注体积。增量构建时间不作为首次安装基准。
- F007–F009 由内存归档和共享应用回归覆盖，包含损坏记录与正常记录并存、收藏后保存、切换 Pass 及失败重试。测试不访问用户作品。
- F010 使用 Node 运行编译后的 ShaderApplication，空工程和合成 8 MiB 字符串交替测试两轮，每组 9 次编辑和撤销。大工程撤销中位数从 37.40、38.76 ms 降至 0.077、0.052 ms。仅测数据处理，不包含素材解码、GPU 和界面绘制。
- 浏览器压力测试在图库与编辑器之间往返 50 次。最后一次返回时缩略图任务仍在释放资源，窗口监听器由 37 暂升至 38，释放完成后恢复至 37。测试在切换前后都等待渲染画布移除，再严格比较监听器及节点数。
- 全局 npm 为 12.2.2，移动端入口通过 npm exec 选择 11.21.3。CLI 9.1.2 的在线版本检查通过，Android 和 iOS 的 JavaScript 包均编译成功。
- 验证范围包括 Web 工作台、HYA 下载、作品恢复、图库隐藏与恢复、Windows 干净安装、分层与类型检查、iOS 和 Android JavaScript 打包。未执行完整原生 SDK 归档、真机启动或外部 HYA 播放器像素验证。

## 代码体量与近期变化（审计基线）

统计 Git 跟踪的 Web、移动端、共享层、测试、脚本和配置代码，排除 vendor、构建输出与生成目录。共 424 个文件，按换行符计 38,160 行。右侧按近六个月触及该路径的提交数排序，包含文档和锁文件，同次数按路径排序。

| 最大文件 Top 20 | 行数 | 该文件改动次数 | 改动最频繁的路径 Top 20 | 提交数 |
| --- | ---: | ---: | --- | ---: |
| web/src/tutorialContent.ts | 2441 | 1 | mobile/src/pages.ts | 14 |
| mobile/src/pages.ts | 937 | 14 | README.md | 12 |
| web/src/main.ts | 791 | 11 | web/src/main.ts | 11 |
| web/test/browser-smoke.mjs | 749 | 4 | web/styles.css | 10 |
| web/src/glsl.ts | 694 | 5 | mobile/test/compiler-browser.mjs | 9 |
| scripts/editor-e2e/browserDriver.mjs | 614 | 2 | package-lock.json | 8 |
| mobile/src/gpu-runtime.ts | 534 | 7 | shared/views/i18n.ts | 8 |
| shared/views/japanese.ts | 523 | 4 | web/index.html | 8 |
| shared/views/tutorial-messages.ts | 523 | 1 | web/src/wgsl.ts | 8 |
| web/src/runtime.ts | 503 | 7 | mobile/src/gpu-runtime.ts | 7 |
| mobile/src/experiments/gui-ui/view.ts | 492 | 2 | mobile/src/practice.ts | 7 |
| scripts/webgpu-gate/chrome-runner.mjs | 486 | 1 | package.json | 7 |
| mobile/src/experiments/gui-ui/page.ts | 449 | 4 | web/app/descriptor.json | 7 |
| web/src/portableEngineTargets.ts | 438 | 1 | web/package.json | 7 |
| web/styles.css | 431 | 10 | web/src/runtime.ts | 7 |
| web/src/wgslHlsl.ts | 357 | 3 | mobile/package.json | 6 |
| web/workbench.css | 332 | 2 | scripts/check-boundaries.mjs | 6 |
| shared/application/application.ts | 327 | 4 | shared/views/editor-page.ts | 6 |
| web/src/portableBrowserEngines.ts | 323 | 1 | web/test/source-language-browser.mjs | 6 |
| web/src/wgsl.ts | 322 | 8 | mobile/src/app.css | 5 |

## 后续验证

- 在固定环境中运行外部 HYA 播放器和移动端真机回归，重点复查原生选择器与资源释放。
- 在 NativeScript 支持 npm 12、simple-git v4 和 tar 8 后，逐个移除兼容工作区与依赖覆盖，保留接口回归测试。

</details>
