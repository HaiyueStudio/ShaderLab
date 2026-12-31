# ShaderLab 技术债审计

## 2026-12-31 · F087–F098 修复与复测

本轮 12 项代码修复已完成。下方专项复审记录的是 `73ab458` 的原始发现和当时的测试结果。新录制固定表面落点，作品卡片对超过 4 MiB 的活动模型保留静态封面。

| 编号 | 状态 | 改动与验证 |
|---|---|---|
| F088 | RESOLVED | 将模型附件与当前几何体分开保存。浏览器实测上传、切换到方盒、保存、刷新页面、重开并选回模型。Web → App → Web 归档回归校验未激活模型的字节与选择。 |
| F089 | RESOLVED | 录制区分无历史数据、未命中与命中，保存位置、法线、UV。保留 144、272 字节旧行读取，新增 312 字节行和版本、有限值校验。独立 GPU 运行时离屏回放验证按下和命中。 |
| F087 | RESOLVED | WGSL 模式控件归属场景面板。自动化回归覆盖重复另存副本和重新进入场景的控件数、保存次数。 |
| F091 | RESOLVED | 4096 面起预建 BVH，复用相同几何体、相机、视口和指针的求交结果，保留原始索引顺序的同距判定。对照线性拾取检查最近面、UV、位移及裁剪面失效。 |
| F090 | RESOLVED | 帧间短触的待提交坐标保留到绘制一次，取消时清空。GPU 回读验证普通短触、同帧按下与释放、长按、取消和下一帧释放。 |
| F092 | RESOLVED | OBJ 分面和 glTF 分图元补齐缺失属性，保留已有法线和 UV。增加混合属性测试。 |
| F093 | RESOLVED | 打包 glTF 附件时截取声明范围，拒绝短数据。带多余尾部与恰好声明长度的附件生成同一 GLB。 |
| F094 | RESOLVED | Web Worker 读取、解析并转移网格与索引。NativeScript Worker 处理选择器文件复制、Android 拖放流、模型解析和建树，主线程经受管文件异步获取数组。失效任务终止 Worker。 |
| F095 | RESOLVED | 模型主文件、附件及中间数组走受管目录。替身测试覆盖成功、复制失败、中途取消与会话失效。 |
| F096 | RESOLVED | 深度按每像素 4 字节估算，体积渲染额外计算两张 HDR，缩小尺寸向上取整。4096 × 2048 闪电球 Web 估算 133 MiB，App 双缓冲为 165 MiB。仅估算渲染目标。 |
| F097 | RESOLVED | 悬停延迟后读取同一版本的场景，跳过 HDR 和输入轨道，过期任务不提交。浏览器回归验证卡片实际加载已保存模型并播放。 |
| F098 | RESOLVED | 空间模式禁用线框，保留 Image 偏好。Web 和 App 实体网格、拾取和导出保留 UV 变换。GPU 测试带着线框偏好和 UV 偏移进入场景。 |

**性能复测**　在同一 501 × 501 顶点、50 万面规则平面上，4 次预热后 20 次查询的中位耗时约 0.074 ms，第 19 个样本约 0.116 ms。该 Node 测试不包含建树、上传或绘制，不能推算真机帧率。

**验证结果**　`npm run build`、`npm run typecheck`、`npm run test:scene -w ./web`、`npm run test:gpu -w ./mobile`、Android 与 iOS 的 NativeScript Webpack 打包均通过。四组 Node 测试中 Web 529 项、App 144 项、共享应用层 114 项、共享 UI 17 项通过，合计 804 项通过、0 项失败。Windows 跳过 1 项仅限 macOS 的像素缓冲区生命周期测试。

**验证边界**　WebGPU 测试使用浏览器和 App 平台接口替身。NativeScript 的 Android、iOS 打包检查不覆盖真机文件提供器、原生 Worker 生命周期、手势和峰值内存。发布前仍需在两端设备上验证大模型、附件取消及连续拖放。

## 2026-12-31 · 模型导入与三维渲染专项复审（修复前）

基线 `0335cb6..73ab458`，共 47 个变更文件。仅更新审计报告，历史 F001–F086 保留下方原有状态。F075–F086 按此前复测维持 **RESOLVED**。F095 是新模型选择入口带来的临时文件问题，与 F085 涵盖的备份、分享及拖放副本分开跟踪。以下行号相对 `73ab458`。

### 执行摘要

- **12 项 NEW，High 4 项，Medium 8 项。** 优先处理模型保存、录制回放、App 模式入口和大网格拾取。
- **F088** 网页端已实测，切到立方体保存后当前场景不再带模型，重开作品就无法切回。App 保留的备用模型也会在转入 Web 时被丢弃。
- **F089、F090** 实际回读表明，App 短触时按下和命中分属两帧。录制后离屏重放也丢失命中。两者都会改变等离子闪电球的交互画面。
- **F087** App 的着色模式控件位于「另存为副本」回调里。直接进入「场景、UV 与手势」看不到它。
- **F091、F094** 在本机的合成网格上，50 万面的一次拾取中位耗时为 17.4–39.0 ms。约 0.86 MiB 的 OBJ 转换和解析合计 120–184 ms。这是 Node 微基准，不能直接等同于设备帧率。
- **F092、F093、F095** 导入时会覆盖部分有效顶点属性，保留超出声明长度的附件尾部，原生文件选择器还会留下未纳入现有清理机制的临时副本。
- **F096–F098** 显存估算遗漏体积渲染资源，作品卡片悬停和线框开关也可能让预览与编辑器状态不一致。

### 架构模型

Web 与 NativeScript 通过各自的文件接口获取字节，复用 `web/src/modelImport.ts:226–247` 统一成 GLB，经 `web/src/glb.ts:55–137` 与 `web/src/sceneGeometry.ts:58–116` 生成单套网格。工程对象只记录内置几何体和着色源码，自定义模型、机位、UV 和录制依赖独立场景附件。Web 用运行时快照与归档同步，App 用 NativeStudio 快照，跨端转换由 `web/src/portableBridge.ts:18–41,77–108` 负责。审查时需要分别验证当前绘制的几何体和工程保留的模型附件。

Image 的 WGSL 标记让两端改用共享的三维顶点、深度测试和索引绘制，Volume 再做 HDR 辉光合成。交互有两条链路，传统 `iMouse` 走手势判定和帧录制，`iHover/iHit*` 由 SpatialRenderer 根据实时指针和相机求交。导出和卡片另建运行时，需要显式传入对应的场景与交互状态。关键路径见 `web/src/runtime.ts:1018–1027`、`mobile/src/gpu-runtime.ts:680–690`、`web/src/spatialRenderer.ts:213–251`。

### 发现清单

S 表示单处或局部调整，M 表示涉及多个调用点和回归，L 表示跨端协议兼容或数据结构变更。未标注实测的项目依据源码控制流，性能与资源风险单独标明。

| ID | 类别 | File:Line | 严重度 | 工作量 | 触发条件与影响 | 建议 |
|---|---|---|---|---|---|---|
| F088 NEW | 保存与跨端一致性 | `web/src/runtime.ts:234–258,272–274`、`web/src/main.ts:600–607,1089–1095`、`web/src/sceneSnapshot.ts:49–52`、`web/src/portableBridge.ts:88–102`、`mobile/src/studio.ts:109–117,149–151` | High | M | **实测。** 上传模型后切到内置几何体仍可切回，但保存仅在 shape 为 GLB 时写模型，重开后选项消失。App 允许 `useModel=false` 与模型共存，转到 Web 时直接删除附件。影响当前保存版本，旧历史版本能否恢复另计。 | 将附件存在性和当前激活形状分开保存。校验、恢复、跨端转换和显式移除统一使用同一规则。 |
| F089 NEW | 录制与导出 | `web/src/studioInput.ts:39–59,73–85`、`web/src/mediaExport.ts:430–441`、`mobile/src/studio.ts:192–219`、`mobile/src/platform/delivery.ts:373–384`、`web/src/spatialRenderer.ts:214–230` | High | L | **App GPU 实测，Web 同类路径经源码确认。** 录制恢复鼠标和设备信号，但空间命中只读取渲染器的实时 cursor。离屏实例没有 cursor，实时回放又可能混入当前指针。选中「包含当前交互回放」仍会漏掉贴附球面的电弧。 | 增加带版本的可选命中采样，区分未命中、命中和旧轨道无数据。回放及冻结帧优先用记录值，避免用 UV 反推不唯一的三维点。 |
| F087 NEW | App 入口与副作用 | `mobile/src/platform/studio-tools.ts:24–27,35–53,119–126`、`mobile/src/platform/studio-ui.ts:72–79,122–154`、`README.md:48` | High | S | **控制流确认。** 模式下拉框和应用按钮只在「另存为副本」内部创建，随后立即写一份副本。打开场景面板看不到控件，反复另存还会向当前面板追加控件。 | 将模式控件移到 scene 的 WGSL 分支。复制流程只负责快照和持久化。对初次进入、返回、重复复制检查控件数和写入次数。 |
| F091 NEW | 拾取性能 | `web/src/scenePointer.ts:16–40,45–71`、`web/src/spatialRenderer.ts:99–104,214–218`、`web/src/runtime.ts:1224–1237,1307–1309`、`mobile/src/gpu-runtime.ts:750–752,778–779,807–809` | High | L | **性能实测。** 移动指针或带指针旋转相机需要遍历全部三角形。按住绘制还可能在事件中为 UV 扫一次、在绘制时再为命中扫一次。50 万面测试中单次中位耗时已经超过 60 FPS 的 16.7 ms 帧预算。 | 合并同帧命中查询，对大网格使用可复用的包围盒层次结构，保留最近可见三角形和重心插值，按相机、视口及几何体版本失效。 |
| F090 NEW | 短触交互 | `mobile/src/gpu-runtime.ts:766–800`、`web/src/runtime.ts:1233–1245,1252–1263,1293–1296`、`web/src/plasma.ts:153–160`、`mobile/test/gpu-browser.mjs:86–100` | Medium | M | **App GPU 实测。** 短触在松开时才把 pendingHit 转成一次按下，但指针已清空。闪电球要同时满足命中和按下才增强放电。现有测试只检查悬停通道，未检查两个条件能否在同一帧成立。Web 非鼠标指针也在抬起时清空。 | 把待提交点击连同命中快照一起保留到至少一次实际绘制后再释放。取消、开始旋转、失焦时立即取消，鼠标悬停维持原语义。 |
| F092 NEW | 网格属性保真 | `web/src/modelImport.ts:50–73,126–129`、`web/src/sceneGeometry.ts:80–87,111–115`、`web/src/glb.ts:118–130` | Medium | M | **OBJ 实测。** 一个面缺少 UV 或法线就让整个 OBJ 丢掉该属性。glTF 也是任一 primitive 缺法线就重算整个网格，覆盖作者制作的平滑法线或硬边。 | 按面组或 primitive 区分有无属性，先补缺口再合并，保留已有 UV 缝和法线。补充混合属性用例。 |
| F093 NEW | 附件边界与数据最小化 | `web/src/modelImport.ts:182–199,223–224`、`mobile/src/platform/import-model.ts:8–14`、`web/src/portableBridge.ts:35–37` | Medium | S | **实测。** 外部 BIN 只检查长度下限，先整块加入 parts，再读取声明长度。声明 36 字节、实选 48 字节时，额外 12 字节也进入可分享模型。App 逐个手选附件，误选较大文件时还可能把无关内容带进工程。没有发现自动上传。 | 校验声明长度后仅拷贝有效范围，重新计算对齐偏移，填充用零。超长可提示用户核对附件。 |
| F094 NEW | 导入响应性 | `web/src/modelImport.ts:41–105,226–246`、`web/src/main.ts:1042–1047`、`mobile/src/platform/launch.ts:33–52`、`mobile/src/gpu-runtime.ts:137–139`、`mobile/src/files.ios.ts:26–31` | Medium | L | **性能风险。** 文件读取后 OBJ 分词、三角化、编码、再次解码均同步执行，取消判断晚于转换。Android 拖放回调同步拷贝流，iOS 选择器先读完整 NSData 才检查大小。中等模型的本机纯 CPU 处理已达到百毫秒量级。 | 平台入口先校验文件大小，把拷贝和 CPU 解析移至后台，支持取消，界面线程只接收当前请求的可上传数组。 |
| F095 NEW | App 临时文件 | `mobile/src/pages.ts:796–799`、`mobile/src/platform/studio-tools.ts:176–181`、`mobile/src/platform/import-model.ts:11–13`、`mobile/src/files.android.ts:16–34`、`mobile/src/files.ios.ts:16–32`、`mobile/src/platform/temporary.ts:3–24,27–36` | Medium | M | **代码路径确认。** 模型主文件和每个附件走 project 选择器，在临时目录根部创建副本。成功、失败或中途取消均不进入现有受管目录的释放和清理路径。系统可能自行清理，应用没有确定的释放时点。 | 新增受管模型选择模式，读取后在 finally 清理自己创建的副本。拖放沿用原有所有权，避免误删用户原文件。 |
| F096 NEW | 显存预算 | `web/src/exportPlan.ts:16–23`、`web/src/spatialRenderer.ts:148–163`、`web/src/mediaExport.ts:385–391`、`mobile/src/preview-policy.ts:17–26`、`mobile/src/platform/delivery.ts:324–325` | Medium | M | **估算缺口已复核。** 规划器只统计 Pass 输出，Volume 另建全尺寸 HDR、四分之一宽高的 HDR 和深度附件。4096×2048 闪电球的目标估算为 33 MiB，仅两张额外 HDR 纹理就需 68 MiB。不能据此认定真机会耗尽显存。 | 共享三维目标规格与估算函数，分别覆盖 Surface、Volume、奇数宽高向上取整和深度预算，预览及导出使用同一份规格。 |
| F097 NEW | Web 作品预览 | `web/src/main.ts:674–686`、`web/src/examplePreview.ts:5–10,60–85`、`web/src/runtime.ts:272–275,750–761` | Medium | M | **代码路径确认。** 我的作品悬停只传 project，预览 canvas 不会加载编辑器场景。自定义模型上的空间着色会用内置网格和默认机位播放，可能与已保存封面明显不符。 | 延迟读取与作品版本配对的场景，在已有预览令牌有效时传给 commit。超预算时保留静态封面，避免展示错误模型。 |
| F098 NEW | 材质与拾取一致性 | `web/src/materialPanel.ts:189–198`、`web/src/meshTools.ts:26–37`、`web/src/runtime.ts:885,1224–1227`、`mobile/src/platform/studio-tools.ts:197–202`、`mobile/src/gpu-runtime.ts:143–145,617–619,750–752` | Medium | S | **代码路径确认。** 两端在空间模式下仍提供线框。启用后空间绘制改取原始三角网格，连 UV 变换也被绕开，同时传统点击拾取直接返回空。画面仍是实体，悬停和按下却会分离。 | 暂不支持时禁用该选项并解释原因。已有 wire 状态在空间模式下统一忽略，保留其他 UV 变换，绘制与拾取共用同一网格。 |

### 最优先的五项修复

1. **F088 · 先保证保存不丢模型。** 在 `sceneSnapshot` 中独立保存 model，用 shape 判断当前显示哪个网格。让 `parseScene` 接受带备用模型的内置网格并照常校验大小和结构。恢复时先恢复附件，再按 shape 绑定。App 转 Web 去掉删除分支，Web 转 App 显式写入 useModel。回归覆盖「上传 → 选立方体 → 保存 → 重开 → 切回模型」、旧包、跨端往返及显式移除。
2. **F089 · 把命中值作为输入帧的一部分。** 在取样前完成一次射线计算，将有效位、位置、法线和 UV 交给录制器、实时绘制与回放。先支持读取旧轨道，再引入有版本标识的可选数据。用固定机位、固定时间的诊断 Shader 对比实时、冻结和导出帧，确保回放期间移动真实指针不会污染结果。
3. **F087 · 纠正 App 控件所属页面。** 从副本回调提取 `appendShadingMode(u)`，仅在 `scene(u)` 初始化时调用一次。用模拟 StudioUI 记录创建的按钮，验证不触发复制即可切换模式，重复复制不会增加模式控件。
4. **F091 · 先消除重复求交，再做网格加速。** 给同一渲染帧生成一个命中结果，供旧 UV 输入和空间渲染共同使用。用小网格保留现有逐三角算法作为正确性基准，大网格按几何体缓存分层包围盒。验证最近命中、UV 接缝、背面剔除、镜头移动、缩放与网格替换。记录拾取次数及 P50/P95，避免把一次跑分固化为跨设备阈值。
5. **F090 · 让短触至少呈现一帧。** 在手势判定成功时将待提交的三维命中连同点击一起排队。只在实际完成该帧编码后清除，限帧跳过不算消费。覆盖同帧按下抬起、跨帧短触、长按、拖动旋转和 cancel，不能让取消手势触发放电。

### 低成本优先项

- [ ] F087 将模式控件移出复制回调，并增加菜单层回归。
- [ ] F093 只封装声明范围内的 BIN 数据，用不同长度、非四字节对齐的多附件验证偏移。
- [ ] F098 空间模式禁用暂不支持的线框选项，统一绘制与拾取的 UV 变换。

### 看起来可疑但实际合理的地方

- **空间着色复用 Image 源码中的标记。** `web/src/spatialShader.ts:1–10`、`web/src/shaders.ts:76–77,92–110` 对未启用的项目保留原有入口，旧工程不用整体迁移。没有必要仅为两个模式升级工程版本。
- **体积示例把放电路径放入小尺寸 Buffer A。** `web/src/plasma.ts:1–12,59–64`、`web/src/spatialExamples.ts:178–197` 让片元复用同一批路径节点。半浮点存储允许负坐标，不能为了少一次绘制就改成普通八位颜色纹理。
- **自定义网格没有通用体积求交。** `README.md:50`、`web/src/spatialShader.ts:39–50,65` 明确了盒子和单位球边界，任意模型只提供轮廓。这是已说明的能力边界。
- **附件读取不自动联网。** `web/src/modelImport.ts:182–185,237–247` 从已选文件匹配，缺失或多个同名文件会拒绝。保留该行为。F093 仅涉及本地选中附件的有效字节范围。
- **更换渲染尺寸时重建深度和辉光附件。** `web/src/spatialRenderer.ts:232–261` 在尺寸、格式或模式变化时替换目标并释放旧资源。此次没有证据表明每帧重建或发生 GPU 泄漏，F096 指向估算缺口。

### 给维护者的开放问题

- 空间交互回放应固定录制时的表面落点，还是在新机位下按原屏幕位置重新求交？F089 先按固定落点建议，若需要后一种行为，应额外记录归一化屏幕位置和视口信息。
- 大模型的卡片悬停是否允许退回已保存封面？若允许，可先用封面避免错误预览，再根据解码时间和内存预算启用实时播放。
- 多材质模型是否需要选择材质槽？`README.md:47` 与 `web/src/glb.ts:28–35` 当前明确只取第一张底色贴图，本轮不算缺陷。

### 验证、范围与限制

- **范围。** 阅读已有审计记录、README、根目录及 Web/App 清单、`docs/for-ai/adr` 两份共享层决策和移动构建说明。检查提交及其直接调用链，覆盖架构、跨端一致性、数据契约、测试、依赖配置、资源管理、错误处理、安全卫生与文档。仅变更 `web/package.json:27` 的测试入口，没有引入新依赖。未发现需单列的配置问题。现有工程其他模块没有全面重审。
- **通过。** `npm run typecheck`、`npm run build`、`npm run test:scene -w ./web`、`npm run test:gpu -w ./mobile`。另用 Node 测试运行器执行 `web/test/{spatial,media}.test.mjs` 以及 `mobile/test/{authoring-workflows,gpu-frame-work,studio}.test.mjs`，46 项通过，无跳过。未运行全库测试或统计行覆盖率。现有 `web/test/spatial-browser.mjs:67–86` 验证同一会话切回，未覆盖保存后重开。现有 `mobile/test/gpu-browser.mjs:86–100` 只断言触摸时的红通道。
- **额外浏览器探针。** Web 用三角形 OBJ 实际保存，读取 `scene:<id>`。首次为 GLB、536 字节，选 box 再保存为 box、无模型字节。重开前菜单仍有 model，重开后消失。独立调用 fromMobile 传入有效模型和 `useModel=false`，输出 box 且 model 为 undefined。
- **额外 GPU 探针。** 使用仓库移动端 WebGPU 测试页，诊断着色器把 `iHover`、`iMouse.z>0`、`length(iHitPosition)` 分别编码为 RGB。球心短触按下得到 (255, 0, 254)，抬起得到 (0, 255, 0)，两次事件均在帧间时也是 (0, 255, 0)。长按约 200 ms 得 (255, 255, 254)。录制该帧后，独立运行时恢复同一场景并开启 replay 得 (0, 255, 0)。这些是浏览器 WebGPU 加平台适配替身的结果，未用 iOS / Android 真机测手势、文件提供器或内存峰值。
- **导入探针。** 用两个三角面组成 OBJ，首面指定 UV 与法线，次面不带属性。首点原本应得到翻转后的 UV (0.2, 0.7) 和法线 (0, 1, 0)，实际得到 (0, 1) 和 (0, 0, 1)。另用包含三个顶点的 36 字节 glTF 位置数据，BIN 尾部附加三个浮点数，解析成功且打包结果完整保留多出的 12 字节。
- **性能探针。** 本机 Node，501×501 顶点规则平面、50 万三角形。每轮 4 次预热、20 次命中，按排序取第 11 和第 19 个样本，两轮分别为 39.0/53.7 与 17.4/23.6 ms。另用 897,941 字节的 161×161 顶点 OBJ，拆三角后 51,200 面，三次转换加解析为 184、154、120 ms。数据用于判断优化方向，受机器负载影响，不代表生产分位数。
- **估算核对。** 调用 `exportPlan` 为 4096×2048 等离子闪电球计算，结果 33 MiB。单张全尺寸 rgba16float 为 64 MiB，双边各缩小四倍后额外 4 MiB，未计深度、对齐与驱动开销。这是渲染目标估算，不是总内存实测。
- **工具限制。** `npm audit` 首次访问 npm 公告服务遭沙箱网络拒绝。自动审批随后拒绝联网检查，理由是会向外部服务提交可能含私有包的依赖名称及版本。没有漏洞扫描结论。项目未发现本地 knip、madge、depcheck 或单独覆盖率脚本，未另行安装。

<details>
<summary>规模和变更热点</summary>

运行 `git log --oneline -200` 和 `git log --stat --since="6 months ago"`。当前可见 37 次提交。按 Git 跟踪的 web/src、mobile/src、shared 下 TS、JS、WGSL、CSS 文件统计，排除资源及构建输出，共 51,369 行。该提交直接变更的上述源码文件按当前全文合计 10,534 行。下表左右分别独立排序，修改次数按近六个月的提交数统计，只用于确定检查顺序。

| 按行数前 20 | 行数 | 按修改次数前 20 | 次数 |
|---|---:|---|---:|
| `shared/domain/tutorials/tutorialContent.ts` | 2458 | `mobile/src/pages.ts` | 22 |
| `mobile/src/pages.ts` | 1478 | `web/src/main.ts` | 22 |
| `web/src/runtime.ts` | 1336 | `web/src/runtime.ts` | 16 |
| `web/src/main.ts` | 1202 | `mobile/src/gpu-runtime.ts` | 14 |
| `shared/domain/tutorials/advanced.ts` | 902 | `shared/application/project-archive.ts` | 14 |
| `mobile/src/gpu-runtime.ts` | 876 | `web/src/codeEditor.ts` | 13 |
| `web/src/mediaExport.ts` | 803 | `web/src/creationTools.ts` | 11 |
| `shared/views/tutorial-messages.ts` | 731 | `shared/views/i18n.ts` | 11 |
| `mobile/src/platform/study.ts` | 725 | `web/src/productTools.ts` | 11 |
| `web/src/glsl.ts` | 698 | `shared/application/application.ts` | 10 |
| `web/src/tutorialLab.ts` | 575 | `web/src/wgsl.ts` | 10 |
| `shared/views/japanese.ts` | 534 | `web/src/recovery.ts` | 10 |
| `mobile/src/platform/delivery.ts` | 514 | `web/src/shaders.ts` | 10 |
| `shared/application/project-archive.ts` | 506 | `mobile/src/platform/product-tools.ts` | 10 |
| `mobile/src/experiments/gui-ui/view.ts` | 492 | `web/src/glsl.ts` | 8 |
| `web/src/tutorialPlots/advanced.ts` | 469 | `web/src/tutorialPage.ts` | 8 |
| `web/src/passGraph.ts` | 468 | `web/src/mediaExport.ts` | 7 |
| `web/src/tutorialPlots/geometry.ts` | 465 | `shared/views/japanese.ts` | 7 |
| `web/src/timeline.ts` | 453 | `web/src/storage.ts` | 7 |
| `web/src/tutorialPlots/scene.ts` | 451 | `web/src/assist.ts` | 7 |

</details>

## 2026-12-28 · F075–F086 修复与复测

**RESOLVED**　以下 12 项已落地代码和自动化回归。下方复审条目保留修复前行号及复现现象。设备端验证范围另列。

| 编号 | 实现与回归 |
|---|---|
| F075、F080 | 归档在丢弃最后一份草稿时删除空壳，导入兼容旧包中的空记录。仍带附件引用的缺损记录会中止事务。迁移会重建编号并保留过期草稿的冲突状态。见 `mobile/test/studio.test.mjs`。 |
| F076、F077 | 应用、页面、预览与平台视图共同控制采集。覆盖页面后切后台再恢复，旧页面保持停采。共享工具栏和代码按钮的显式运行才解除安全模式。见 `mobile/test/mobile-regressions.test.mjs`。 |
| F078 | 历史从编辑会话获取场景。无 GPU 的覆盖用例验证恢复前检查点、版本代码、模型、相机与录制的配对。见 `mobile/test/mobile-regressions.test.mjs`。 |
| F079 | 自动模式的普通帧率波动保留反馈尺寸。实际尺寸改变时重置反馈时钟，首帧强制绘制。非反馈项目保留时间。见 `mobile/test/gpu-frame-work.test.mjs`。 |
| F081、F086 | 两套参数面板共用整数刻度转换。测试模板所有步长与非整除末档，并覆盖 UTF-16 代理对跨行移动及选区插入。见 `mobile/test/studio.test.mjs`。 |
| F082 | 时间滑杆在每个显示帧应用最后一次定位，松手时提交末值。相同尺寸连续定位 60 次，模拟设备只保留初始两张纹理，无新增分配。见 `mobile/test/mobile-regressions.test.mjs`、`mobile/test/gpu-frame-work.test.mjs`。 |
| F083 | 保留 SLB1 格式，分段计算 CRC，按最多 1 MiB 分块写出。读取时按头部、元数据及各个附件分别读取。测试覆盖校验失败、短读、写入长度和二进制内容一致性。仍需为元数据和已读取的附件保留内存。见 `mobile/test/studio.test.mjs`、`mobile/test/mobile-regressions.test.mjs`。 |
| F084、F085 | Spotlight 清除失败时提示并持久化待办，启动或回前台可独立重试。传输副本由应用跟踪并在消费结束后释放，Android 分享接收方所需副本在后续启动时按 24 小时保留期清理。见 `mobile/test/mobile-regressions.test.mjs`。 |

**验证范围**　新增 14 项自动化回归用例。移动端通过 135 项，跳过 1 项依赖 macOS 的像素缓冲生命周期测试。共享应用层通过 114 项，共享 UI 通过 17 项，Web 通过 519 项。共计 785 项通过，0 项失败。`npm run typecheck`、`npm run build`、Android 和 iOS 的 NativeScript Webpack 打包均通过。`npm run test:gpu -w ./mobile` 在浏览器 WebGPU 上验证了 8 个示例和 3 套模板。原生采集、文件、索引和部分渲染测试使用模拟接口。Windows 环境没有编译 Swift 和安装原生包，实际采集设备、权限、系统索引、文件桥接及大包内存峰值仍需在真机上验证。

## 2026-12-28 · App 端功能复审（修复前基线 4c0edde）

对比 `22aee99..4c0edde` 的 34 个文件，检查移动端和本次改动直接调用的共享代码。以下行号以 `4c0edde` 为准。只更新审计报告。F001–F058 沿用历史处置结果。F059–F074 按上次复测归档为 **RESOLVED**。本次在新入口发现的缺陷单独编号，保留下方历史现场。

### 执行摘要

- **新增 12 项，High 5 项，Medium 7 项。** 首先修整库备份，单条无内容的记录能让导出成功的备份整体无法恢复（F075）。
- 应用从后台返回时，导航栈里被遮挡的编辑器会重新发出采集请求。安全模式也存在绕过手动运行的路径（F076、F077）。
- 仅源码模式下恢复历史可能混用旧代码与当前附件。导入工程包还会消除部分草稿的冲突标记（F078、F080）。
- 自动降画质可能清空反馈状态。拖动时间滑杆会反复创建纹理，Android 调节浮点参数会丢失精度（F079、F081、F082）。
- 大工程包的多轮复制、系统索引删除失败、临时文件堆积和编辑器光标越界值得在上架前处理（F083–F086）。

### 架构模型

`shared/application/application.ts:126–152,335–370` 管理工程修订、编译提交和播放状态。`mobile/src/pages.ts:450–468,504–564` 连接每个编辑会话的 NativeStudio、归档和预览设备。工程数据、场景附件、GPU 对象各有生命周期。历史恢复要依赖编辑会话持有的场景，GPU 设备可以晚于它就绪，也可能中途被替换。

`mobile/src/app.ts:11–12` 接收系统启动请求并建立导航。NativeScript 可在返回栈里保留多个编辑器。页面是否位于前台、App 是否活跃、预览面板是否可见分别变化。`mobile/src/gpu-runtime.ts:499–521,586–603` 在宿主回调内分配目标、计算着色器并呈现画面。工程包经 `mobile/src/platform/library.ts:10–32` 进入共享归档，再由 `mobile/src/platform/archive-backend.ts:82–136` 统一发布文件索引。

### 发现清单

S 表示局部修改，M 表示需调整多处调用或补跨模块测试，L 表示需分步调整数据流并做设备测量。模拟复现仅代表被执行的 TypeScript 逻辑。表中分别注明实测、静态路径和优化风险。

| ID | 类别 | 文件与行号 | 等级 | 工作量 | 触发条件与影响 | 建议 |
|---|---|---|---|---|---|---|
| F075 NEW | 备份可靠性 | `shared/application/project-archive.ts:108–112,330,378–400,413–414` | High | S | **已复现**。只写过草稿的工程丢弃草稿后仍有空记录。整库导出将其收录，恢复时报“备份缺少作品”，同包其他工程也无法导入。 | 在写入和打包时识别真正空记录。导入兼容已生成的空壳，损坏或丢失引用仍需报错。 |
| F076 NEW | 采集生命周期 | `mobile/src/pages.ts:610–615,633–646,656,930`、`mobile/src/gpu-runtime.ts:687–698`、`shared/ports/liveCamera.ts:14–24` | High | M | **模拟复现**。打开第二个页面后让 App 切到后台再恢复，旧编辑器的采集可见性依次为 false、false、true。仍播放且配置相机或陀螺仪时，隐藏页会请求重新采集。未实测硬件启动。 | 合并 App、页面、预览和平台视图的可见性判定。仅当前页面满足所有条件才允许采集。 |
| F077 NEW | 安全模式 | `mobile/src/pages.ts:537–547,556–561,857,999,1067,1170–1172`、`shared/views/editor-controller.ts:84–89,104–108` | High | M | **静态确认**。进入“仅打开源码”后，更换通道、恢复版本或调整预览比例都会走编译路径。通用 compile 或 ensurePreview 会先移除保护，可能再次运行导致中断的工程。 | 把用户主动运行和自动刷新分开。保护状态下允许修改与保存，仅运行按钮或对应快捷键显式解除。 |
| F078 NEW | 历史恢复 | `mobile/src/pages.ts:450–460,543–545,857`、`mobile/src/platform/recovery.ts:59,76–99` | High | M | **静态确认**。仅源码打开时编辑器已加载场景，但 runtime.studio 尚未绑定。代码菜单的“恢复此版本”仍可执行，附件恢复被跳过，随后将历史工程和当前场景组合存为草稿。 | 传入当前 NativeStudio 及加载完成信号。先校验和恢复附件，再按设备可用性刷新预览。无法完整恢复时保留原状态并提示。 |
| F079 NEW | 反馈渲染 | `mobile/src/gpu-runtime.ts:499–521,551,587–601,705`、`mobile/src/preview-policy.ts:50–73`、`web/src/lessonStages.ts:66–70` | High | M | **模拟复现**。降画质后新纹理收到旧帧号 5，依赖 iFrame == 0 初始化的反馈逻辑会跳过初始化。若同帧被限帧，还会只呈现未绘制的新目标。 | 有反馈时优先保留分辨率或迁移前一帧。无法迁移时明确重启反馈，并强制绘制新目标首帧。 |
| F080 NEW | 草稿冲突 | `shared/application/project-archive.ts:101,151,212–217,327,442–448` | Medium | M | **已复现**。草稿基于较旧的正式版本，备份前保存被拒绝。导入把草稿基准无条件改成新正式版令牌，同一保存操作可以直接覆盖副本中的正式版本。原库保持不变。 | 在导出或导入时保留基准是否匹配的关系。过期草稿分配独立冲突标记，继续要求比较或另存。 |
| F081 NEW | Android 参数精度 | `mobile/src/platform/quick-controls.ts:97–103,125–143`、`mobile/src/creative.ts:28–32`、`mobile/src/platform/product-tools.ts:64`、`mobile/package.json:34` | Medium | S | **平台实现核对**。直接把浮点上下限交给 Android 整数 SeekBar。贴图混合 0–1 只有两档，事后按 0.01 取整也无法得到中间值。速度 0–4 同样只有五档。 | 复用整数刻度与浮点值双向转换。时间用毫秒或帧号，覆盖非零下限和最后一档。 |
| F082 NEW | 拖动性能 | `mobile/src/platform/quick-controls.ts:125–144`、`mobile/src/gpu-runtime.ts:120–124,499–506,701–705` | Medium | M | **模拟复现**。每次滑杆变化都 seek、reset、清空并重建全部目标。单 Image 连续定位 60 次，新建 120 张纹理并提交 60 次。实际卡顿程度待真机测量。 | 每个显示帧合并定位请求，松手确保落在最终值。同尺寸复用目标，只在需要时清空反馈内容。 |
| F083 NEW | 工程包峰值内存 | `mobile/src/library-pack.ts:8–35,37–70`、`mobile/src/platform/library.ts:10–20`、`mobile/src/files.ios.ts:52`、`mobile/src/files.android.ts:48` | Medium | L | **复制已实测，内存风险待量化**。源附件、连续包、平台写入缓冲可能同时存在。解包又按附件 slice。128 MiB 限制只约束文件大小。 | 先减少完整缓冲复制，在设备上测量峰值。随后分块读写、增量校验，保留事务发布边界。 |
| F084 NEW | Spotlight 隐私与错误处理 | `mobile/src/pages.ts:266,338–342`、`mobile/src/platform/launch.ios.ts:69–100` | Medium | M | **静态确认**。关闭搜索先保存关闭状态，系统索引删除失败时只清空内存签名，界面没有失败提示。存在不可读记录时常规刷新又跳过索引同步，旧标题可能继续可搜。 | 区分用户意愿和实际清理状态。持久化待清理任务，前台重试，关闭时独立于作品读取结果，并提示失败。 |
| F085 NEW | 临时文件生命周期 | `mobile/src/platform/launch.ios.ts:5–16,117–126`、`mobile/src/pages.ts:130–149,610–632`、`mobile/src/platform/library.ts:10–16`、`mobile/src/files.ios.ts:33–44` | Medium | S | **静态确认**。外部打开、拖入及分享备份会创建唯一命名的文件。取消、导入失败、请求被替换及分享结束后均未主动回收，长会话中可能累积工程和模型副本。 | 用专用临时目录追踪所有权。消费完成或取消后删除本次副本，启动时清理过期项。避免删除用户原件或仍在分享的文件。 |
| F086 NEW | 编辑数据完整性 | `mobile/src/code-actions.ts:20–31,55–60`、`mobile/src/platform/code-bar.ts:26–33,59–62` | Medium | S | **纯函数复现**。纵向移动按 UTF-16 列号对齐，可能落在代理对中间。再插入括号会拆开中文注释中的表情或增补汉字。横向移动已有部分保护。 | 上下移动及插入前统一校正选区端点，补充行长不同、代理对和选区替换测试。 |

### 先修这五项

1. **F075**　在归档层共用空记录判定，要求没有正式版、草稿、历史和附件引用。丢弃最后一份草稿时删掉空记录。用一份正常工程加一份遗留空记录做往返测试，再移除真实附件验证整笔回滚。
2. **F076**　让所有生命周期回调只更新自身状态，由同一方法计算采集许可。测试从 A 拖入 B、切后台、恢复、返回 A，分别统计相机打开与关闭、陀螺仪启动与停止次数。
3. **F077**　把“允许本次运行”作为明确操作传入准备阶段。用编译计数器验证仅源码打开后换通道、改比例、恢复历史均为零次，用户点击运行后只提交一次。设备重建后重新进入保护状态。
4. **F078**　历史面板接受会话级场景快照与恢复方法。构造两个不同模型、UV 和录制的版本，在尚未运行时恢复旧版本，重新打开草稿比较附件，并检查恢复前检查点可用。
5. **F079**　把反馈依赖检测放到编译结果中。对无反馈项目保留时间，分辨率变化强制绘制。对反馈项目覆盖自动降档、恢复、分屏和限帧碰撞，检查历史纹理或首帧初始化结果。

### 低成本优先项

- [ ] F075　共用空记录判定，兼容已导出的旧包。
- [ ] F081　统一浮点滑杆刻度，验证 0.01、0.25、0.8 等中间值。
- [ ] F085　回收应用自建的临时副本，测试取消与失败分支。
- [ ] F086　统一光标边界修正，覆盖上下移动后插入。

### 看起来有问题但实际合理的实现

- 限帧时继续呈现已有输出是合理的，宿主仍需显示上一帧。F079 针对上一帧已被释放的情况。见 `mobile/src/gpu-runtime.ts:515–521,587–603`。
- 工程包恢复重建作品编号和存储引用，能隔离重复导入。附件和记录在同一事务中发布，遇到损坏数据整体回滚应当保留。见 `shared/application/project-archive.ts:405–451`、`mobile/test/studio.test.mjs:189–223`。
- 小组件仅显示用户选定的静态快照，原生扩展未随 webpack 编译的限制已经写明。按本轮范围保留 Mac 接入步骤。见 `mobile/apple/README.md:3–13`、`mobile/src/platform/launch.ios.ts:149–164`。

### 给维护者的开放问题

- 反馈作品触发过热保护时，优先保留状态并降低计算帧率，还是允许在明确提示后重启模拟？涉及 `mobile/src/preview-policy.ts:43–73`。
- 编辑器打开期间连续收到多个系统文件请求，应排队还是提示仅保留最后一个？当前为单个待处理请求，见 `mobile/src/pages.ts:130–149`。
- 工程包目前不含独立创作素材库条目。是否需要单独提供该库的迁移入口？见 `mobile/src/storage.ts:12–15`、`shared/application/project-archive.ts:378–400`。

### 验证与限制

- 运行 `npm run typecheck`、`npm run build` 均通过。`npm test -w ./mobile` 通过 121 项，跳过 1 项依赖 macOS 的像素缓冲测试。共享应用层通过 114 项。合计 235 项通过、1 项跳过。未修改产品和测试源码。
- 临时使用现有内存归档夹具、模拟设备和实际页面回调进行探测。F075、F080 使用实际编码和解码流程。F076 只观测可见性指令。F079 使用单 Pass 模拟 GPU，保留真实 resize 逻辑，观察帧号与提交顺序，反馈着色器后果依据源码判断。F082 统计资源创建次数，不代表 GPU 耗时。F083 在 Node 中用 8 MiB 二进制附件得到 8,388,676 字节的包，解包新增 8,388,608 字节的附件缓冲。F086 用首行一个字母、下一行一个表情复现。
- F081 核对本地锁定的 NativeScript Core 9.1.4 的 `node_modules/@nativescript/core/ui/slider/index.android.js:18–21,67–75`。未在 Android、iOS 真机、Swift target 或系统索引服务上执行。上述探测尚未成为仓库回归用例。
- 审阅 README、G02/G07 架构记录、移动构建说明、变更历史及六个月变更频次。按移动源代码、测试、Swift、共享应用层及本次着色器入口统计约 1.48 万行。两份前 20 名清单交集包括 `mobile/src/pages.ts`（1,242 行、19 次变更）、`mobile/src/gpu-runtime.ts`（743 行、11 次）及 `shared/application/project-archive.ts`（492 行、11 次）。文件大小仅用于选取审查路径。
- 依赖和配置未发现本次直接新增的软件包。未安装 knip、madge、depcheck，未发现对应覆盖率脚本。移动工作区的 npm audit 遇到网络限制，自动审批拒绝将可能含私有包的名称与版本发送给 npm。未获得漏洞审计结果。文档偏差已并入 F077、F078，见 `AUTHORING.md:50–57`。没有其他经核实的独立文档问题。

## 2026-12-28 · F059–F074 修复复测

本轮 6 项高优先级和 10 项中优先级问题已修复。下文保留复审时的现象、行号和建议，状态按本轮复测更新。

| 编号 | 实现及验证 |
|---|---|
| F059、F063、F074 | 章节实验、项目课和自编挑战共用的画布在挂载前关闭内置触摸合成。演示、草稿、上次运行成功的代码分开保存。恢复草稿后等待手动运行。用带触摸前置条件的模拟宿主验证进入、切换、离开和恢复。 |
| F060 | 联调期间开关立即控制采集。模拟连续轮询验证仅运动时输入有效，关闭后的下一次请求角速度归零，重新开启后继续采集，断开时停止。 |
| F061、F062、F065、F070 | 保存时同时核对正式版本和恢复草稿标识，保留并发更新的草稿。录制新增帧使保存状态失效，保存期间的新增帧也能继续写入草稿。场景恢复前后的预览配置彼此独立。模拟存储中写入录制和模型后，连续 5 次只修改工程名称，二进制附件新增读写均为 0。 |
| F064、F066 | 轨道转换复用 Web 的范围映射，在显示入口和覆盖确认后检查锁。逐帧调试按时间换算，1 秒时按 30 FPS 回退到第 29 帧。无反馈图直接定位。 |
| F067–F069 | 原生独立实例为监视目标创建浮点管线。浏览器 WebGPU 实测从原为 RGBA8 的 Buffer 读回 −2，首帧时间、步长、帧率均为 0。30 FPS 第 12 帧直接采样和从头渲染的结果相同。双色纹理验证 nearest、clamp 和 repeat 可同时工作，手势使用独立绑定。HLSL / Slang 预编译模块仍使用默认采样并提示。 |
| F071、F072 | 自编题只比较提交和参考答案。渲染错误及无法区分目标的键盘输入不计入失败。键盘按住、切换、移动三章的四组 WebGPU 输入测试均能区分起始和目标，平均像素通道差分别约 3.51、0.61、10.38。 |
| F073 | 复用 Web 射线求交算法。轻点和长按拖动作用于材质，直接拖动旋转视角。测试覆盖 UV 变换、未命中和两次绘制之间的短按。 |

**验证范围**　`npm run typecheck`、`npm run build`、Android 与 iOS 的 NativeScript Webpack 打包均通过。共享应用层 114 项、共享 UI 17 项、Web 519 项、移动端 115 项测试通过，共 765 项。Windows 跳过 1 项依赖 macOS 的原生像素缓冲区生命周期测试。`npm run test:gpu -w ./mobile` 使用浏览器 WebGPU 运行移动渲染图和 8 个示例，平台输入输出使用测试适配器。尚未在实体手机上验证系统触摸、传感器、后台挂起和图形驱动。

## 2026-12-28 · NativeScript 创作工作台复审（修复前）

基线为 `7e09da5` 加审查开始时的 42 个工作区改动文件，包括未跟踪的新模块。下列行号指向这份工作区。复审阶段只改报告。F001–F052 沿用历史处置状态，F053–F058 标为 **RESOLVED**，见下方 12 月 26 日复测记录。首次记录包含复用旧路径时暴露的既有差距。

### 执行摘要

- **6 项 High，10 项 Medium。** 最先处理教程入口和传感器开关。两个原生平台都要求在绑定触摸前关闭 Canvas 自带的指针合成。联调时关闭开关也应立即停止发送运动数据。
- 恢复有附件的草稿后可能留下指向旧版本的草稿。录制中途保存后继续录制，返回作品库可能丢掉尾段。
- 章节演示和自编教程切换步骤会覆盖编辑内容。录制转关键帧能绕过同一工作台里的轨道锁。
- 帧号与时间混用导致“上一帧”反而向前跳。RGBA8 监视、HYA 比较首帧、独立采样方式也有可重复的偏差。
- 749 项自动化测试通过，1 项限 macOS 的测试跳过。当前测试没有覆盖完整的原生教程加载、跨会话草稿消费和连续传感器授权变更。下文标明了用模拟接口复现的路径和仍需真机确认的部分。

### 架构模型

工程和编译状态由 `shared/application/application.ts:46–61,391–419` 管理。Web 和 NativeScript 共用领域校验、工程归档、生成 WGSL 的代码及部分纯函数。移动端由 `mobile/src/pages.ts:339–355,393–425` 将每次编辑会话接到独立的 `NativeStudio`，再经 `ProjectArchive` 将工程、附件引用及历史写入原生文件。工程 revision、录制 revision、持久化基准和草稿 owner 各自更新，最容易在切换会话时出现差异。

预览由 `mobile/src/gpu-runtime.ts:209–218,476–546` 管理。历史首帧、HYA 比较、变量监视和课程自测共用设备上的独立渲染实例。Web 与移动端的着色器代码有交集，输入事件、采样器布置和渲染时钟仍有不同实现。移动端的章节、项目课和自编挑战共用 `mobile/src/platform/study.ts:120,204,242,301` 的运行页。因此，一个初始化错误能影响三个入口。

### 新发现

S 表示局部修改和回归测试，M 表示需要协调组件或生命周期，L 表示需要调整跨层数据流及兼容性。高优先级按入口阻断、用户对数据的控制和内容丢失风险排序。F063、F071、F072、F074 描述初始化检查之后的页面逻辑，通过独立检查或模拟接口验证，真机还会先遇到 F059。

| ID | 类别 | 文件与行号 | 严重性 | 工作量 | 触发条件与影响 | 建议 |
|---|---|---|---|---|---|---|
| F059 RESOLVED | 原生初始化、测试 | `mobile/src/platform/study.ts:315–317,467–473`，`node_modules/@nativescript/canvas/Canvas/common.js:164–167`，`node_modules/@haiyue/native/bridge/input/native-touch.android.ts:20`、`native-touch.ios.ts:25` | High | S | 新 Canvas 的 `ignoreTouchEvents` 默认 false。加载时直接创建 NativeTouchInput，两个平台的构造器均会抛错，后续渲染宿主无法创建。章节实验、项目课、自编挑战共用此入口。 | 参考 `mobile/src/practice.ts:64` 和 `mobile/src/pages.ts:476` 在挂载前设置 true。加载失败时显示错误并释放已建对象。 |
| F060 RESOLVED | 输入隐私、交互 | `mobile/src/platform/device.ts:8–11,31–40,50,73,87–89,126–128`，`web/src/devicePreview.ts:130–144` | High | S | 只在连接时读取“回传陀螺仪”开关。连接中关掉仍继续发送非零读数，连接中打开又不会开始采集。只转动设备而从未触摸时 active 仍为 false，桌面忽略这些读数。 | 监听开关即时启动或停止，关闭时清零，发送前再检查开关，触摸和运动分别计算激活状态。 |
| F061 RESOLVED | 草稿一致性 | `mobile/src/pages.ts:339–355,401–414`，`shared/application/project-archive.ts:58,96,112–120,141–149,297–309` | High | M | 会话 A 修改相机或模型并留草稿，会话 B 恢复后直接保存。附件只尝试复用正式版引用，内容相同的草稿得到新键，same 比较失败，旧 owner 又阻止清理。下次恢复旧草稿会误报另一窗口已保存。 | 在一次归档事务内核对被恢复草稿的身份和基准，复用相同附件，条件消费对应草稿，保留并发更新。 |
| F062 RESOLVED | 录制持久化 | `mobile/src/studio.ts:102–105,204–210`，`mobile/src/pages.ts:401–403,451,478–482,918,966` | High | M | 录制期间手动保存，继续录制但未到下一个 900 帧边界就离开。帧数组增长，revision 和脏标记保持原值，返回、切换和销毁分支可能跳过草稿。后台挂起另有处理。 | 每次追加都更新轻量序号，保存只确认已写入的序号。退页、换工程和挂起统一检查未写入尾段，定时写盘仍可节流。 |
| F063 RESOLVED | 教程编辑保护 | `mobile/src/platform/study.ts:163–185,221–232,251–255,285–289,329–333,358,417–422,488–489` | High | M | 分步、调参直接替换编辑器，运行成功或离开页面又保存演示文本，覆盖原草稿。自编课堂切换步骤时直接 load 表单，未保存的标题、正文、起始代码和答案也会丢失。 | 区分演示、编辑和已运行三个状态。切换课程步骤先保留当前编辑，套用演示需明确选择，参考 `web/src/tutorialLab.ts:339–345`。 |
| F064 RESOLVED | 动画数据保护 | `mobile/src/platform/timeline.ts:43–51,126–131,312–324`，`mobile/src/platform/studio-tools.ts:31–32`，`web/src/recordingTools.ts:143–153` | High | M | 锁定轨道，回工作台再进录制页，信号转换仍能覆盖整条轨道。转换直接截断数值，鼠标 X 从 0 到 1 映射到 10–20 时两键都成 10。 | 选择目标和提交时均检查锁，复用 Web 的选区归一化，替换前展示受影响的键数。 |
| F065 RESOLVED | 恢复事务 | `mobile/src/platform/recovery.ts:76–90`，`AUTHORING.md:31` | Medium | S | 仅恢复场景时 next 和 before 指向同一个对象。先替换 preview 再存恢复前检查点，旧相机附件会配上目标版本的预览模式、几何体和比例。 | 先构造独立的 next，保持 before 不变。测试恢复检查点后模式、网格、比例和相机都回到原值。 |
| F066 RESOLVED | 单帧调试 | `mobile/src/platform/studio-debug.ts:98–116`，`mobile/src/gpu-runtime.ts:487–489,513,543` | Medium | S | 实时帧序号被直接当成选定 FPS 的帧序号。60 FPS 播至 1 秒，按默认 30 FPS 退一帧，重算后到 1.9667 秒。 | 用当前时间和选定 FPS 得出目标时刻，前后步进共用计算。仅有反馈的图需要从头重算。 |
| F067 RESOLVED | 读回契约 | `mobile/src/platform/studio-debug.ts:95–96,149–165`，`mobile/src/gpu-runtime.ts:329,474,626,632`，`shared/domain/bufferSpec.ts:7–12`，`shared/domain/inspection.ts:17–20` | Medium | S | 可选 RGBA8 Buffer 做变量监视，但只为 Image 强制浮点，8 位读回没有 raw。非空断言后的 slice 会抛异常。 | 在临时实例为所选 Pass 统一设置浮点管线和目标，读回缺少 raw 时给出可理解的诊断。不要把已截断的 8 位颜色当作原始变量。 |
| F068 RESOLVED | 导出、时间一致性 | `mobile/src/platform/delivery.ts:85–94,221–235`，`mobile/src/gpu-runtime.ts:115–121,487–489,513`，`web/src/vendorHyaEffect.ts:175–190` | Medium | M | HYA 比较首帧，原生端输入的 delta 和 FPS 为 1/60、60，播放器为 0、0。另一个方向，无反馈队列从非零起点导出时首帧走 seek，delta 和 FPS 为 0、0，与从头渲染到同一帧不同。读这些变量的 Shader 会产生不一致结果。 | 将帧号、时间和步长作为显式采样参数，比较时与播放器对齐，区间导出对照完整序列的切片。 |
| F069 RESOLVED | 跨端渲染 | `mobile/src/gpu-runtime.ts:225,342–343,427`，`web/src/runtime.ts:594–599`，`web/src/sampling.ts:4–13`，`web/src/enginePackage.ts:32`，`web/src/hyaSampling.ts:3–22` | Medium | M | 在 Web 为通道配置 nearest 或 clamp 后在 App 打开，原生仍使用统一的 linear 和 repeat。HYA 会改写二维采样，预览、图集和交付件可能各不相同。原生手势也已占用 Web 第一条独立采样器的 binding 5。 | 共享采样语义和绑定布局，先处理二维纹理的寻址与过滤，未支持的模式明确提示。使用两色小纹理在边界及范围外取样比较。 |
| F070 RESOLVED | 自动保存性能 | `mobile/src/pages.ts:351–355,366`，`mobile/src/studio.ts:41–54,114–122`，`shared/application/project-archive.ts:42–49,96,117–120`，`mobile/src/platform/archive-backend.ts:95,123–129` | Medium | L | 只改源码也会在停输 500 ms 后重打包全部录制，读取已保存二进制逐字节比较。仅草稿有的新模型会在下一次草稿重复写入。满额录制单次打包为 31,104,000 字节，另有模型与环境。 | 让不可变附件携带工程内稳定引用，单独跟踪录制元数据和帧变化，增加连续源码编辑的二进制读写计数测试。 |
| F071 RESOLVED | 自编题评分 | `mobile/src/platform/study.ts:195–212,377–389,405–409`，`web/src/lessonFormat.ts:5–17` | Medium | S | 起始 WGSL 可以是待补全的模板。即使用户交出参考答案，评分仍编译起始模板计算距离，模板错误被记入学员失败。 | 自编题允许只比较提交和参考。将题面、参考、设备错误和答题失败分开，不污染进度。 |
| F072 RESOLVED | 教学输入与评分 | `mobile/src/platform/study.ts:365–387,467–481`，`web/src/lessonMetrics.ts:12–17`，`web/src/tutorialExperiments.ts:128–130`，`shared/domain/tutorials/tutorialInput.ts:15–30,63–73` | Medium | M | 键盘按住、切换和移动三章没有可操作的按键面板。四组自测只有鼠标与陀螺仪，无按键时目标变化不可见，零距离分支会要求去注释和空白后的源码相同，等价写法也可能失败。 | 接入已有 Shader 键盘，加入方向键、空格按下和释放的跨帧测试，先断言起始和目标的输出有可观测差异。 |
| F073 RESOLVED | 场景交互兼容 | `mobile/src/gpu-runtime.ts:573–592,499–514`，`web/src/scenePointer.ts:6`，`web/src/runtime.ts:1182–1208,1236–1257` | Medium | M | 原生场景的 iMouse 仍使用整个画布的坐标。点球体外也记录按下，旋转模型或变换 UV 后录制不能对应表面位置。一次绘制之间完成的按下和释放只剩负值。此项为已有差距，新录制沿用了它。 | 使用当前相机和实际几何体做命中，区分轨道控制和材质输入，为短按保留至少一帧正值。 |
| F074 RESOLVED | 草稿执行边界 | `mobile/src/platform/study.ts:321–333,478–481,488–489`，`web/src/tutorialLab.ts:494–505` | Medium | S | 退出时保存未运行的编辑，重新进入即在初始化里自动编译和播放。如果草稿导致报错或长帧，用户再次进入就会重复触发。 | 分开保存上次运行的版本与编辑草稿。恢复编辑文本后暂停，待用户点击运行。 |

### 最优先的五项修复

1. **F059 先打通真实加载链。** 在 `new Canvas()` 后立即设置 `canvas.ignoreTouchEvents = true`，再挂载视图。在加载测试中使用会拒绝默认配置的触摸适配器。逐一进入章节、项目课和自编题，断言创建一次宿主，退出后没有残留监听。
2. **F060 让开关控制每次发送。** 建立唯一的传感器启停函数，连接、开关变化、挂起、关闭共用。用户关闭开关时先停止采集、清空待发向量，再允许下一轮轮询。模拟请求序列要覆盖开、关、再开和不触屏只转动设备。
3. **F061 消费实际恢复的草稿。** 读取时一并返回草稿标识。提交时原子检查正式版基准和草稿标识。若草稿仍是原记录，按内容复用附件引用并移除已消费草稿。若被另一会话更新，保留较新草稿。回归必须包含跨会话且只改附件、源码和附件同时变更、保存期间第三方写草稿三种情况。
4. **F062 让录制也有可确认的保存进度。** 追加帧时只更新内存计数，生成快照时记录截止帧，成功回调只能确认该快照。保存后第一条新帧再次标脏。离开页面前核对截止帧，失败时保留可重试数据。验证第 100 帧保存、第 850 帧返回并重开。
5. **F063 防止演示覆盖练习。** 保留用户文本和演示工程两条独立状态，切换演示不调用用户草稿的保存逻辑。自编课程按步骤保存待编辑表单。至少测试“输入代码 → 分步 → 退出重进”和“编辑第 1 步 → 第 2 步 → 第 1 步”。F064 的轨道锁也应在开放批量写入前修复。

### 快速修复

- [x] F059 在原生触摸绑定之前设置 Canvas 属性，增加构造契约测试。
- [x] F060 连接过程中动态响应陀螺仪开关，验证关闭后下一次请求已清零。
- [x] F065 复制场景恢复目标，检查点始终保留原 preview。
- [x] F066 用时间换算步进目标，断言上一步的时间不能大于当前时间。
- [x] F067 监视时为选中 Pass 建立浮点目标并检查读回类型。
- [x] F071 将无效题面和参考答案错误从学员评分中剥离。
- [x] F074 恢复未运行的草稿时等待手动运行。

### 看起来不好但实际合理的地方

- `mobile/src/platform/archive-backend.ts:117–136` 对二进制文件直接写入并校验长度。这里写的是未生效槽位，最后才替换索引。只因没给每个二进制文件再做一次重命名而判定非原子，会误解提交顺序。断电耐久性仍需单独验证。
- `mobile/src/gpu-runtime.ts:209–218` 的独立渲染实例共用设备且在 finally 释放。短时增加渲染资源是隔离调试和正式预览的成本。缺少真机内存曲线，不能据此判定泄漏。
- `mobile/src/delivery-plan.ts:1–16` 图集分页使用独立的纹理和像素预算，`shared/domain/hyaExport.ts:4–6` 仍按宽、高分别限制 2048。没有证据表明 HYA 又被限制到 1,048,576 像素。
- `mobile/src/platform/delivery.ts:66–69` 在内存里解析刚生成的 HYA 做校验，符合交付需求，未把任意外部 HYA 当作可编辑的 ShaderLab 工程。

### 复现证据与验证范围

| 检查 | 结果 |
|---|---|
| 构建和类型 | 本轮重新执行 `npm run typecheck`、`npm run build` 均成功，主应用组装 184 个文件。核对工作区已有的 Android、iOS bundle 中的触摸保护条件。本轮没有安装 App 或启动真机。 |
| 测试 | 以并发 2 逐组执行仓库 Node 测试，shared-application 111、shared-ui 17、web 519、mobile 102 项通过，0 项失败。`mobile/test/canvas-image-data.test.mjs:17` 限 macOS，当前 Windows 跳过。未发现专用覆盖率脚本，没有推算覆盖率。 |
| 归档 | 使用实际 ProjectArchive 和内存事务。恢复附件草稿再保存后，正式版令牌从 4 变为 10，草稿基准仍为 4。再保存报冲突。只改名称时，未正式保存的模型触发一次二进制写和一次删除，已正式保存的模型触发一次读取。没有把计数当作设备耗时。 |
| 输入与录制 | 模拟 Http 和传感器，关闭开关后的请求仍含 [1,2,3]，active 为 false。未发送真实请求。实际 NativeStudio 从 1 帧增长到 300 帧时修订号一直是 1。模拟工作台跨页转换，锁定轨道的 [16,19] 被替换为 [10,10]。 |
| GPU 和着色器 | 用 `mobile/test/gpu-frame-work.test.mjs:10–24` 的模拟设备捕获实际运行时和播放器的 uniform。验证了 F066、F068 的数值。直接调用 targetSpec 和 decodeReadback 确认 RGBA8 只有 width、height、pixels，访问 raw.slice 抛错。没有据此宣称真机像素一致。 |
| 教程 | 核对已安装桥接库、两端 bundle 及 Canvas 属性默认值。用模拟视图和渲染端口独立执行页面逻辑，复现演示覆盖草稿、表单切换丢值、重进自动编译、起始模板编译失败导致误判。`mobile/test/studio.test.mjs:142–149` 只核验模板和题目定义。键盘输入结论来自静态调用链。 |
| 依赖和配置 | `npm ls --offline --all` 返回 0，未报告依赖树问题。在线 `npm audit` 首次请求被网络沙箱阻止，随后自动审批拒绝向 npm 官方服务提交可能含私有包信息的依赖名称与版本。未绕过限制，CVE 状态未知。未安装 knip、madge、depcheck，未临时下载。 |

检查覆盖架构边界、跨端一致性、类型和输入契约、测试、依赖配置、性能与资源、错误处理、隐私和文档。安全检查限于本地代码和模拟输入。没有确认独立的依赖配置缺陷，未对历史问题重新做全套设备和浏览器验收。近期改动集中在原生端，Web 主要核对共享代码拆分和对应行为。

### 规模与变更热点

检查了根目录与两端清单、README、AUTHORING、两份架构决策、历史审计和近六个月的提交统计。`git log --oneline -200` 与近六个月均有 31 次提交。产品源码按 web/src、mobile/src、shared 的 domain、application、views、ports 统计，包含当前新增源码，排除第三方、生成物、类型声明和资源。本次统计 334 个文件、44,851 行。另有测试和脚本约 19,000 行。下表按行数和触及文件的提交数分别排序，未提交文件不计入提交次数，未追溯改名前的路径。

两列重合的是 Web runtime、main、glsl，以及移动端 pages 和 gpu-runtime。体量和修改频率只用于决定审查顺序。

| 排名 | 当前源码 | 行数 | 近六个月路径 | 提交数 |
|---|---|---:|---|---:|
| 1 | `shared/domain/tutorials/tutorialContent.ts` | 2458 | `web/src/main.ts` | 19 |
| 2 | `web/src/runtime.ts` | 1285 | `mobile/src/pages.ts` | 17 |
| 3 | `web/src/main.ts` | 1083 | `web/src/runtime.ts` | 14 |
| 4 | `mobile/src/pages.ts` | 984 | `web/src/codeEditor.ts` | 12 |
| 5 | `shared/domain/tutorials/advanced.ts` | 902 | `web/src/creationTools.ts` | 11 |
| 6 | `web/src/mediaExport.ts` | 803 | `web/src/productTools.ts` | 11 |
| 7 | `shared/views/tutorial-messages.ts` | 731 | `shared/views/i18n.ts` | 10 |
| 8 | `web/src/glsl.ts` | 698 | `web/src/recovery.ts` | 10 |
| 9 | `mobile/src/gpu-runtime.ts` | 649 | `web/src/wgsl.ts` | 10 |
| 10 | `web/src/tutorialLab.ts` | 575 | `mobile/src/gpu-runtime.ts` | 9 |
| 11 | `shared/views/japanese.ts` | 525 | `shared/application/application.ts` | 9 |
| 12 | `mobile/src/platform/study.ts` | 502 | `shared/application/project-archive.ts` | 9 |
| 13 | `mobile/src/experiments/gui-ui/view.ts` | 492 | `web/src/glsl.ts` | 8 |
| 14 | `web/src/tutorialPlots/advanced.ts` | 469 | `web/src/tutorialPage.ts` | 8 |
| 15 | `web/src/passGraph.ts` | 468 | `mobile/src/practice.ts` | 7 |
| 16 | `web/src/tutorialPlots/geometry.ts` | 465 | `shared/domain/model.ts` | 7 |
| 17 | `web/src/timeline.ts` | 453 | `web/src/storage.ts` | 7 |
| 18 | `web/src/tutorialPlots/scene.ts` | 451 | `mobile/src/platform/creation-tools.ts` | 6 |
| 19 | `mobile/src/experiments/gui-ui/page.ts` | 449 | `mobile/src/platform/product-tools.ts` | 6 |
| 20 | `web/src/portableEngineTargets.ts` | 440 | `shared/domain/parameters.ts` | 6 |

### 给维护者的开放问题

- 轨道锁是否也应约束整条时间轴的历史恢复？F064 只涉及同一工作台内录制转换对单轨的直接覆盖。
- HYA 校验是否需要在报告中区分“播放器能力差异”和“相同输入下的数值差异”？当前三帧报告只能反映固定时刻的观测结果，不能外推到整个动画。
- 对于开启模型旋转的场景，单指操作应始终控制相机，还是提供独立的材质交互模式？两种模式都应让用户知道记录的是屏幕坐标还是纹理坐标。

---

## 2026-12-26 · F053–F058 修复复测

六项均已修复。下方保留复审时的触发条件、行号和测试范围。

| ID | 修复 | 回归证据 |
|---|---|---|
| F053 | `restoreJournal.ts` 用整套分包的内容摘要识别任务。首次写入前保存 ID 映射，工程、历史和素材库与进度共用事务。跨库的附件只补缺，已有笔记保留。本地存储显示未完成进度。 | `studio-roundtrip.test.mjs` 验证历史提交失败回滚、附件失败、乱序重试。Chrome 的 `continuity-browser.mjs` 在附件写入后中断，重开数据库并重试，作品只有一个副本，重新编辑的附件未被覆盖。 |
| F054 | `storagePanel.ts` 显示备份总大小和包数。`backupRestore.ts` 逐包检查清单与 CRC，保留文件切片，逐项读取。取消整批 512 MiB 上限，保留单包、单工程和附件限制。 | `node --max-old-space-size=384 web/test/large-backup.mjs` 将 6 个 90 MiB 的磁盘 ZIP 倒序输入，恢复了 54 个工程。该测试用空白填充合法工程 JSON，使用内存归档后端，未测浏览器磁盘配额。 |
| F055 | `sceneSnapshot.ts` 共用版本、镜头、灯光、UV、模型和材质引用校验。导入预检复用 GLB 和 HDR 解析器。可选场景损坏时提示原因，保留工程与独立录制。 | `studio-roundtrip.test.mjs` 覆盖旧场景、缺失 UV、错误引用、损坏模型与环境贴图。Chrome 验证场景比较和 HDR 渲染。 |
| F056 | `authoring.ts` 区分构造器与函数调用，提取时按作用域生成可编辑形参。未知类型留空，应用前在临时副本上转换并校验模块。 | `refactor.test.mjs` 覆盖泛型、normalize、未知调用、同名遮蔽和多语言声明。`code-format-browser.mjs` 验证错误类型保留原文，修正后成功应用。 |
| F057 | `gpuProfiler.ts` 在诊断开关、编译提交和尺寸变化时清空统计，丢弃旧批次异步 GPU 回读。累计 30 个间隔后显示分位数与建议，最多保留 240 个间隔。 | `gpu-profiler.test.mjs` 验证快慢窗口隔离、关闭重开、样本阈值和过期 GPU 回读。 |
| F058 | 草稿旁的 `draft-meta/<序号>.json` 保存活动 Pass。恢复时按 `codeTabs` 校验，缺失或不可见时打开 Image。 | `studio-roundtrip.test.mjs` 覆盖 Buffer、Common、Sound、隐藏页签和旧 ZIP。Chrome 重开后核对 Buffer A。 |

恢复依赖同一浏览器站点的本地进度和原始分包。清除站点数据会移除进度。修改源文件或重新打包会生成不同的摘要。

## 2026-12-26 · 工作台、交付与教程复审（修复前基线）

基线为 `8b28c9c` 加本轮工作区。原报告 F001–F052 的处置状态保留在下方，历史行号对应当时版本。本节只列本轮查证的剩余问题。标记 NEW 表示本轮首次记录。S 指局部改动，M 指跨模块联调，L 指涉及持久化协议与中断恢复。

### 执行摘要

- 恢复流程会分别提交工程、历史、素材库和附件。中断后重试会创建另一套副本，优先处理 F053。
- 导出的整套分包有可能超过恢复上限，场景和草稿的恢复契约也有缺口，见 F054、F055、F058。
- 函数提取依赖词法推测类型，复杂表达式需人工核对，见 F056。
- 性能面板会把上一作品的帧间隔带入新作品，见 F057。
- 复审期间已修正 120 FPS 定位、场景图被平面图覆盖、撤销草稿时间倒退、收藏回滚、新备份分包缺失和跨端 Buffer 配置不一致。下文将代码证据与实测范围分开记录。

### 架构模型

`shared/domain` 负责 .hyshader 校验、参数动画与渲染规格。`shared/application` 持有当前会话、保存基线、撤销栈与双阶段编译。Web 与 NativeScript 共享工程语义和部分着色器处理逻辑，各自管理图形设备、输入和帧循环。与 G02、G07 两份 ADR 的单一会话模型一致。Web 的多标签页轮流激活一个会话，未激活的标签保留工程和保存基线。

Web 实时预览、离线导出和教程评测分别创建渲染实例。HYA 通过另一套播放器运行打包后的 WGSL。保存与恢复跨越工程归档、附件库、创作库和浏览器本地设置。对单个归档项的事务保护无法覆盖这些库的一整次恢复。

### 新发现

| ID | 类别 | 文件与行号 | 严重度 | 工作量 | 触发条件与影响 | 建议 |
|---|---|---|---|---|---|---|
| F053 NEW | 存储恢复 | `web/src/backupRestore.ts:86,171–196` | High | L | 工程先提交，随后才写历史、素材库、附件和笔记。若剩余空间不足或页面关闭，已提交的副本留下。重试时又分配新 ID，用户难以辨别哪套完整。原工程仍保留。 | 将批次与新旧 ID 映射、各阶段完成状态一起持久化。恢复失败时列出已完成项，重试复用这些 ID。 |
| F054 NEW | 资源与契约 | `web/src/storagePanel.ts:137–155,209–220`、`web/src/backupRestore.ts:49–76` | Medium | M | 写入端每约 96 MiB 分包，无合计容量提示。读取端要求同批分包齐全且总计不超过 512 MiB。六个约 90 MiB 分包即超过限制，分次选择也无法通过完整性校验。 | 生成时预报总量并提示限制，后续将按包处理和 F053 的断点恢复整合。 |
| F055 NEW | 类型与错误反馈 | `web/src/backupRestore.ts:102–118`、`web/src/runtime.ts:230–243,258–266` | Medium | M | 场景只校验 settings 为对象和附件长度。缺少 uv 的旧数据可被计为恢复成功，读取时访问 saved.uv.x 抛错后由可选场景的空 catch 忽略。用户只看到默认模型。 | 建立带版本的场景解析器，校验镜头、UV、材质与引用，按工程显示跳过原因。 |
| F056 NEW | 编辑器语义 | `web/src/authoring.ts:59–63`、`web/src/codeStructure.ts:157–181,219–223` | Medium | M | 提取函数时，`let n = normalize(p);` 的类型可能被推成 normalize。随后提取引用 n 的表达式，形参会变成 `n: normalize`。在构建产物调用 analyze 已复核该类型，直接应用该预览会使代码编译失败。 | 将构造器与普通函数分开。推不出类型时要求填写各形参类型，先验证临时代码再应用。 |
| F057 NEW | 性能诊断 | `web/src/runtime.ts:388–389,536–540,698`、`web/src/passGraph.ts:110–119` | Medium | S | 帧间隔样本跟随运行时。切换项目或关闭再打开诊断时只重置上一次采样时刻，最多 240 条旧样本仍参与 P95 和分辨率建议。新作品可能被错误建议降档。 | 以工程、编译代次和尺寸划分采样窗口，切换后先清空，满足最小样本量才显示建议。 |
| F058 NEW | 备份完整性 | `shared/application/project-archive.ts:308–333`、`web/src/backupRestore.ts:173–174` | Low | S | 草稿备份只传工程快照，恢复调用 draft 时没有传原活动 Pass。在 Buffer 页编辑并备份，跨设备恢复后默认打开 Image，代码仍在。 | 在草稿旁记录活动 Pass，恢复时校验页签存在，不存在才回退到 Image。 |

### 最优先的五项修复

1. **F053** 在第一笔写入前保存恢复清单。分别模拟历史写入失败、附件事务失败、重启后继续，验证只出现一个新 ID 且原作品不变。
2. **F054** 让导出和导入共用容量检查。先保证超限在下载前可见，再用六个分包验证顺序读取的内存上限。
3. **F055** 从场景加载器中提取校验函数给导入端复用。缺少 UV、非法方向、损坏模型分别测试，失败时仍可恢复独立的工程代码。
4. **F056** 给参数类型增加“未知”状态。用向量构造、normalize、用户函数返回值和同名遮蔽测试提取前后编译。
5. **F057** 把分位统计与当前编译代次绑定，构造慢、快两套连续样本，验证切换后无旧值。

### 快速修复

- [x] F057 重置统计窗口并延迟显示 P95 建议。
- [x] F054 在下载链接旁显示总大小，并完成逐包校验和按需读取。

### 看似有问题但实际合理

- `web/src/runtime.ts:750–793` 的 Image 纹理和写入视图使用不同的 sRGB / unorm 格式。前者便于作为场景颜色纹理读取，后者保证 Shader 写入值与像素回读一致。不能简单统一两者。
- `web/src/hyaSampling.ts:3–30` 在二维纹理基础层用 textureLoad 实现独立寻址与过滤。HYA v1 提供单个采样器，这样处理能保持现有播放器绑定布局。该兼容路径有明确的基础层范围。
- `shared/application/project-archive.ts:80–89,280,298` 自动裁剪与普通历史清理都排除置顶版本，保留其资源引用符合置顶语义，不应把这些引用当作孤立纹理删除。
- `web/src/lessonCheck.ts:39–70` 用固定输入、三个时刻和起始版本比较。默认输入下画面不可区分时还要求结构匹配，避免仅凭空白帧判定通过。此判据无法证明所有输入下的等价性。

### 本轮已处置与验证

- **RESOLVED** 撤销后的脏版本用新的写入时间，收藏同步至前后两个栈。见 `shared/application/application.ts:32–43,62–69`、`test/shared-application/application.test.mjs:253–282`。
- **RESOLVED** 新分包带批次与序号，恢复前检查连续性、末包和版本元数据。见 `web/src/storagePanel.ts:142–146`、`web/src/backupRestore.ts:53–76,143–157`、`web/test/studio-roundtrip.test.mjs:63–99`。旧 ZIP 缺少分包清单，不能追溯验证完整性。
- **RESOLVED** 120 FPS 定位、步进与循环共用选定帧率。离线场景在首帧及后续帧使用固定的场景快照。见 `web/src/runtime.ts:106–121,546–547,760`、`web/src/mediaExport.ts:99,283–301,373–385`。浏览器测试用纯红球体检查中心和背景，见 `web/test/production-flow-browser.mjs:44–95`。
- **RESOLVED** HYA 参考端复用同一陀螺仪样本，用预乘颜色计算透明像素差异。见 `web/src/hyaPreview.ts:97–119`、`web/src/delivery.ts:41–67`。
- **RESOLVED（代码与类型检查）** 原生渲染器和 Web 复用目标规格，原生缓存键也纳入动画签名。见 `shared/domain/bufferSpec.ts:1–15`、`mobile/src/gpu-runtime.ts:252–257,401–404,431–436,535`。没有真机渲染结果。

### 审计范围与限制

读取根 README、工作区清单、两份架构决策和上次报告。执行最近 200 条提交查询，当前历史共 28 条，并读取近六个月的提交统计。统计工作区 TypeScript、JavaScript 和 CSS，含测试约 5.7 万行，排除第三方与构建产物。对比大小与变更频率各前 20 名。交集包括移动页面、Web 启动入口和两端渲染器。另对归档恢复、媒体和图形通道做并行只读复核。

- 生产包验证通过，gzip 为 20,696,088 字节。与 `web/app/descriptor.json:117–119` 相比尚余 13,912 字节，未放宽预算。
- 运行 npm run typecheck、npm run check:boundaries、Web 的 app:check 和 git diff --check。四组单测合计 710 项通过，0 项失败，1 项跳过。共享应用 111、共享界面 17、Web 489、移动端 93。跳过的是 `mobile/test/canvas-image-data.test.mjs:17` 限定 macOS 的原生图像生命周期用例。移动端模拟设备测试原先缺少两个新模块，补齐真实函数后重跑移动端套件通过。
- 分阶段运行 Chrome 的 workbench、advanced、studio、recovery、tutorial-interactive、tutorial-plots、continuity、code-format、hya-export 与 production-flow 场景。另指定本机 Haiyue Engine 执行播放器集成测试，验证持续播放、陀螺仪、反馈和销毁后的实例数。实测覆盖 320–1440 px 六种布局、导出尺寸错误、2048² 与持续 HYA、WebGPU 设备恢复、九个教学项目编译、固定尺寸浮点反馈、参数驱动、120 FPS 定位、场景 PNG 与热图生成。没有逐一验证全部课程的不同解法、每种显卡或所有编码器组合。
- `npm audit --offline` 输出 0，离线结果无法证明远程公告库无风险。未安装 knip、madge、depcheck、ast-grep，未引入依赖。没有运行覆盖率采集或 iOS、Android 真机测试。其余配置、安全及文档维度没有可据此确认的新增高风险问题。

### 需要维护者判断

- 置顶版本是否需要项目级容量提醒。当前保留策略可能长期占用本地配额。
- 旧版 ZIP 没有分包清单，是否需要在恢复对话框中让用户选择仅抢救可读工程。
- HYA v1 的统一 Buffer 规格已在导出面板提示。独立尺寸、完整 mip 链和立方贴图过滤是否需要制定新的播放器扩展契约。

## 2026-12-25 · F039–F043 修复复测

本轮五项均为 **RESOLVED**。下方 P0–P4 复审记录保留修复前的触发条件和计时，行号以当时的工作区为准。

| 编号 | 修复内容 | 回归证据 |
|---|---|---|
| F039 RESOLVED | `web/src/storagePanel.ts:153–167` 单独读取场景和交互记录。读取失败时报告资源类型及作品 ID，继续生成主工程和其他附件。主归档错误仍向调用方抛出。 | `web/test/continuity-browser.mjs:193–209` 注入场景读取异常，核对遗漏提示、作品和输入录制，并解析 ZIP 校验 CRC。 |
| F040 RESOLVED | `shared/application/project-archive.ts:275`、`web/src/storage.ts:19,102–155` 在永久删除事务内登记唯一清理标记。启动及进入存储面板时复核作品是否重建，再按作品串行清理。场景和录制在同一事务删除，成功后仅确认对应标记。 | `web/test/continuity-browser.mjs:233–265` 在删除第二个附件时抛错，检查回滚、关闭并重开存储后的自动重试、重复执行和同 ID 重建保护。 |
| F041 RESOLVED | `web/src/runtime.ts:198–223,438–446,683–684` 设备恢复采用内存场景快照，用源数据重建模型和光照贴图，跳过打开项目时的本机设置加载。同步恢复 FOV、动画路径、UV、材质、主光和抗锯齿。 | `web/test/continuity-browser.mjs:90–135` 先保存默认设置，再切换模型、材质、HDR、FOV、灯光和棋盘格。主动销毁 WebGPU 设备，复核恢复结果。 |
| F042 RESOLVED | `web/src/authoring.ts:41–96,127–140` 对声明位置和名称建立索引，顺序匹配作用域，最多缓存三份源码分析结果。光标、通道、参数与 Common 内容独立更新。 | `web/test/authoring.test.mjs:38–66` 验证光标切换、遮蔽、同长度编辑、通道与 Common 变化，以及连续查询 2,000 个声明。 |
| F043 RESOLVED | `web/src/mediaExport.ts:95–101,137–159,178,252,349` 打开面板时固定工程、预设和录制，在准备、逐帧渲染和下载前检查会话及版本。变更时保留未完成项，用户可选择继续导出原版本。 | `web/test/advanced-browser.mjs:108–144` 在第二张 PNG 编码时通过文档 API 改源码，验证队列暂停、剩余数量、下载时机和继续后的实际像素。 |

本轮通过 Web 构建及应用校验、工作区类型检查和依赖边界检查。单元测试 701 项通过，0 失败，1 项仅限 macOS 的测试在 Windows 跳过。Chrome 中 continuity、advanced、studio、recovery 四组回归均通过。当前产物 gzip 20,665,011 B。清理中断通过事务异常与重新连接模拟，未进行物理断电测试。

补全性能按原有 34,889 字符样本测量。五轮分别改动首个变量名以强制重新分析，随后在同一文本末尾再次调用。每轮核对候选数量。修复前五次中位数 72 ms，本次新文本中位数 5.36 ms，缓存命中中位数 1.26 ms。该数据为本机 Node 测量，不含编辑器绘制和浏览器调度。

---

## 2026-12-25 · P0–P4 工作区复审（历史基线）

基线为 `83b4bb4` 和当前未提交的改动。沿用文末历史报告的 F001–F038 RESOLVED 状态。当时发现的五项问题已在后续复测中关闭，另有九项在首次交付前修正。

### 结论与架构

优先保障工程备份和清理的完整性，其次处理设备重建与导出队列的状态一致性。编辑器在大型 Shader 上也有可测量的补全延迟。上述五项中，F042 有计时数据，其余为可由调用顺序推出的风险，尚未注入断电、配额和 IPC 并发故障。

`shared/domain` 维护工程和动画规则，`shared/application` 管理编辑会话、草稿、历史和保存冲突。Web 与 NativeScript 共享领域约定并分别实现 GPU 与存储。Web 主编辑器和分屏共用一个工程，会话切换时销毁副编辑器。预览、历史对比与离线导出使用不同的 GPU 实例。现在存储跨越主归档、独立的场景和录制库以及教程的浏览器本地存储，单个归档事务无法覆盖它们。参见 `web/src/commandPanel.ts:30`、`web/src/historyComparison.ts:38`、`web/src/studioExtras.ts:4` 和 `web/src/storagePanel.ts:146`。

查阅 README、工作区清单、G02 和 G07 的架构决策与历次报告。检查了最近 200 条范围内实际存在的 27 个提交、半年变更统计和源码行数前 20 与修改次数前 20 的交集。审计初始工作树统计约 5.4 万行，覆盖 505 个源文件和测试，排除 vendor、依赖和构建结果。`mobile/src/pages.ts`、`web/src/main.ts`、`web/src/runtime.ts` 半年分别修改 17、15、10 次。下表按实际触发条件排序，未按文件长度评级。

### 修复前问题清单

| ID | 类别 | 文件与行号 | 严重度 | 成本 | 触发与影响 | 建议 |
|---|---|---|---|---|---|---|
| F039 RESOLVED | 备份可靠性 | `web/src/storagePanel.ts:157–160,202–204`、`web/src/studioExtras.ts:4–15` | Medium | S | 主工程已读取后，任一个附加库读请求失败就进入外层 catch，清空全部下载链接。即使工程没有录制，仍依赖此库可读。 | 分别捕获附加项读错误，列出遗漏的作品和资源种类，主归档失败仍明确报错。 |
| F040 RESOLVED | 跨库清理 | `web/src/storagePanel.ts:108–112`、`shared/application/project-archive.ts:270–275` | Medium | M | 先删除主记录再删除模型和录制。其间关闭页面或第二个库写失败，回收站没有可重试的入口，附件长期占用空间。 | 记录待清理 ID 和删除代次，启动后核验主记录仍不存在再重试。 |
| F041 RESOLVED | WebGPU 恢复 | `web/src/runtime.ts:204–226,415–439,667`、`web/src/main.ts:290–310` | Medium | M | 设备丢失时只保留部分预览字段，调整过的 FOV、灯光、模型、材质与相机路径未完整捕获。恢复时 commit 又发起异步读取，旧设置可能覆盖刚恢复的相机。 | 设备恢复显式使用内存场景，跳过常规打开作品的本机加载，重新创建 GPU 资源。 |
| F042 RESOLVED | 补全性能 | `web/src/codeEditor.ts:135–136`、`web/src/authoring.ts:41–58,72–99`、`web/src/assist.ts:96` | Medium | M | 每次补全重复扫描声明，再对每个候选逆序查找绑定。Node 中 2,000 个带类型声明的 34,889 字符输入单次补全耗时 64–82 ms，可能阻塞连续输入。 | 缓存文档版本对应的符号表，用名称索引和声明位置集合消除重复查找。 |
| F043 RESOLVED | 导出版本一致性 | `web/src/mediaExport.ts:101,151–159,427–436,475–483` | Medium | S | 队列保存了表单值和音频引用，执行每项时重新取当前工程，预设却来自开窗时的工程。通过 API 或桌面 IPC 切换工程或改源码，可使同批文件采用两个版本。 | 队列启动时固定会话和 revision，变更后暂停并保留未完成项，或为整批任务固定一个只读快照。 |

### 原修复建议

1. F039 在读取 scene 和 input 的位置分别封装可选读取，向测试后端注入一次读取失败，验证正常工程 ZIP 和遗漏清单都可用。
2. F040 在归档事务内写清理标记。在删除主记录和删除附件之间模拟重启，复核重试幂等和同 ID 作品重建。
3. F041 抽出场景快照的采集与应用逻辑。先保存视角 A，再调至 B，销毁设备并比较重建后的视角与材质。
4. F043 在每个任务准备、下载前各校验一次会话。通过 API 在两项之间打开另一作品，验证队列不会继续串用素材。
5. F042 分离符号提取与光标查询。基准文本为按行拼接的 `let n0:f32=1.;` 至 `let n1999:f32=1.;`，用同一文档末尾位置调用五次 completions。此次 500、1,000、2,000 声明的中位数分别为 7、19、72 ms，属于合成输入的本机耗时。

**低成本优先项**

- [x] F039 隔离可选附加库的读取失败。
- [x] F043 为每次运行绑定原始会话及版本。

### 本轮已修复

| ID | 已修内容 | 对应实现或回归 |
|---|---|---|
| F044 RESOLVED | PNG 提前返回导致队列只处理首项，改为传递明确的完成状态。 | `web/src/mediaExport.ts:355,482`、`web/test/advanced-browser.mjs:103–114` |
| F045 RESOLVED | for 初始化变量会被识别到循环外，F2 可能误改同名外部变量。 | `web/src/authoring.ts:23–31`、`web/test/authoring.test.mjs:26` |
| F046 RESOLVED | 格式化选区会删除首尾空白并拼接标识符。 | `web/src/authoring.ts:155`、`web/src/commandPanel.ts:78` |
| F047 RESOLVED | 分屏缺少项目查找、定义和重命名回调，已传入来源 Pass 和跳转目标。 | `web/src/commandPanel.ts:63`、`web/src/find.ts:10–24` |
| F048 RESOLVED | 更新同一时间的键会清掉控制点和缓动。 | `web/src/timeline.ts:222` |
| F049 RESOLVED | 场景录制持续累积且异常未释放流，增加 256 MiB 限制和停止清理。 | `web/src/materialPanel.ts:241–285` |
| F050 RESOLVED | 学习进度更新后阶段画廊持有旧集合。 | `web/src/tutorialPage.ts:266–267`、`web/src/lessonNotebook.ts:153` |
| F051 RESOLVED | 缺失资产表的快照可阻断其他正常工程备份。 | `shared/application/project-archive.ts:301–312`、`test/shared-application/project-archive.test.mjs:171` |
| F052 RESOLVED | 冲突另存后，排队中的旧会话草稿有机会继承其他窗口的新版本号。现在保留离场基线，未知旧会话使用空基线触发冲突检查。 | `web/src/main.ts:116–126,497`、`web/test/continuity-browser.mjs:134` |

### 看似有问题但应保留

- `web/src/historyComparison.ts:38–52` 依次在同一独立渲染器提交两个版本，避免给正在编辑的作品切换 Pass 或清空反馈。
- `web/src/hyaPreview.ts:84–93` 按显示帧间隔报告本机预览速度，用低分辨率首尾样本提示接缝。它不能预测另一台设备的 GPU 用时。
- `web/src/lessonChallenge.ts:14–25` 对目标语句做文本匹配，适用于课内定向练习。编译成功和语义等价需另行验证，界面明确标为目标代码检查。
- `mobile/test/canvas-image-data.test.mjs:17` 的原生图像释放测试仅在 macOS 启用，Windows 跳过有平台依据。

### 上轮验证与限制

- 通过工作区类型检查、依赖边界检查、Web 构建和应用产物验证。当前产物 41,261,834 B，gzip 20,663,847 B。为容纳新增功能，`web/app/descriptor.json:119` 的 gzip 预算从 20,650,000 B 调至 20,710,000 B。
- 分组运行单元测试，共 699 通过、0 失败、1 跳过。共享应用 108、共享 UI 17、Web 481、移动端 93。Chrome 运行了 studio、advanced、continuity、recovery、tutorial-interactive、tutorial-plots，覆盖 WebGPU 重建、两张 PNG、离线音视频、视频纹理帧序列、历史双画面和学习记录。测试分阶段运行，未逐项手测全部 UI。
- 仅执行 `npm audit --offline`，本机结果为 0，无法据此判定最新在线漏洞情况。未安装 knip、madge、depcheck，未取得覆盖率或移动端真机数据。静态边界、依赖配置与安全卫生检查未发现其他有充分证据的高危项。
- 尚待确认是否需要为备份中的 studio 附件提供专门的恢复入口，以及外部音轨是否需要允许用户额外指定裁切起点。当前外部音轨从文件开头开始，Sound 从选定工程时间开始，见 `web/src/mediaExport.ts:268–279`。

---

## 2026-12-25 修复与复测

本次复审的 **11 项均已修复**。下表对应修复后的代码。后文保留 `f74f93a` 的问题描述、原行号与复现方法。

| 编号 | 改动 | 验证 |
|---|---|---|
| F028 | `web/src/tutorialPage.ts:123` 与 `main.ts` 在重复进入同章时复用实验。 | Chrome 中分别点击顶部入口与当前目录项，检查代码、展开状态和撤销记录。 |
| F029 | `web/src/studioInput.ts:45` 按帧恢复三行键盘位图，向前跳帧合并短按，倒退只恢复目标帧。 | `web/test/studio.test.mjs` 覆盖短按、跳帧、重复读取、回退和离线复制。 |
| F030 | `shared/application/project-archive.ts:151` 合并本次变更的元数据，图库整理不再触发完整保存。 | 断言草稿内容、Pass、所有者、历史、缩略图、保存时间和并发收藏。 |
| F031 | `mobile/src/platform/archive-backend.ts:44` 兼容旧 JSON 归档，在非活动文件中完成写入后原子替换索引，清理失败可重试。 | NativeScript 文件和 Android 重命名替身覆盖第二次写入失败、发布失败、遗留暂存文件、旧文件占用、重启与多实例串行。 |
| F032 | `shared/application/creation-library.ts:68` 隔离无效数据，保留损坏键，读写错误继续抛出。两端列出遗漏，确认清理时再次校验。 | 错误 JSON、结构异常、ID 冲突、恢复后避免误删、存储失败均有测试。 |
| F033 | `web/src/videoTexture.ts:41` 等待视频定位和解码，`runtime.ts` 在反馈重放期间逐帧同步。无视频时不增加等待。 | Chrome 生成带短暂闪光的 WebM，定位到 1.2 秒后分别校验反馈峰值和当前帧。单测覆盖取消与帧序。 |
| F034 | `web/src/tutorialLab.ts:339` 检查上次运行版本，撤销后收起恢复原实验。暂停时播放器只唤醒一帧显示结果。 | Chrome 执行错误代码、暂停、撤销、收起，断言报错消除、控件恢复、暂停保持。 |
| F035 | `web/package.json` 与 `.github/workflows/static.yml:54` 接入两套教程浏览器回归，复用已有构建。 | 本地运行 `npm run test:tutorial -w ./web`。 |
| F036 | `shared/domain/creationLibrary.ts:9` 与应用层统一 200 项自定义素材上限，内置收藏写入 v1 可选字段，兼容旧包。 | 188、189、200、201 项边界，收藏迁移和旧包导入，Chrome 下载与重启。 |
| F037 | `web/src/tutorialFormula.ts:45` 注入图例索引，支持正文和图例混合检索。 | “体积 光程”“半亮宽度”“锯齿波”均命中对应章节。 |
| F038 | `scripts/editor-e2e/browserDriver.mjs:33` 等待 Chrome 正常退出，超时才终止本次子进程。仅对核验过的临时目录异步重试清理。 | 设置 `SHADERLAB_E2E_DEBUG=1` 核对退出状态和耗时。负载高时曾延迟退出，已补充迟到的退出事件处理，并清除本轮遗留目录。模拟延迟退出时只清理一次，最终复跑两套教程时均正常退出并删除了各自的临时目录。 |

分层检查、类型检查、生产构建和全量单测通过。共享应用 105 项、共享 UI 17 项、Web 477 项、移动端 93 项，共 692 项通过，1 项仅 macOS 执行。浏览器定向验证教程、工作台、视频纹理和素材库。未运行移动真机断电、iOS 原生文件系统和远端 CI。视频逐帧解码的开销随跳转距离增加。移动归档首次写入会创建新索引，旧版本无法识别新索引，降级前应从新版导出作品。

## 2026-12-25 复审基线 · f74f93a

基线为干净的 `main`，与 `origin/main` 同步。以下为修复前的审计快照。F001–F027 沿用历史 **RESOLVED** 状态，未发现需要重开的同一缺陷。历史中的依赖公告结论只代表当时的检查。F030 是另一条写入路径，F035 涉及上次接入 CI 之后新增的套件。

### 执行摘要

- **审计时新增 11 项，High 1 项、Medium 8 项、Low 2 项。** 优先保护临时代码、录制内容和草稿，再处理异常恢复与测试覆盖。本轮没有发现需要整体重写的依据。
- **F028** 重复点击当前教程入口就能清空未转存的编辑，章节地址保持不变。已在 Chrome 复现。
- **F029、F033** 录制器漏掉帧间短按，视频反馈工程在时间轴跳转时也可能从错误的历史画面继续。共同的验收标准是让同一输入在同一时刻得到一致的输出。
- **F030、F031** 移动端编辑作品元数据会让恢复提示消失。原生后端按文件替换，批量导入中途失败会留下部分结果。
- **F032、F036** 一条损坏记录可以阻断整个素材库。合法的 189 条自定义素材包也会被空库拒绝。
- **F034、F035、F037、F038** 教程编辑与诊断同步、自动回归、搜索和 Chrome 临时目录清理都有可局部落地的改进。
- 边界检查、类型检查、构建通过。默认测试 **683 通过、1 跳过、0 失败**。这些结果没有覆盖下方所有交互和设备情形。

### 实际架构与变更热点

`shared/domain` 管工程校验、参数与教程资料，`shared/application` 管会话修订、保存和编译提交。平台后端通过存储及预览端口接入。Web 与移动端共用部分编辑器视图，Web 的教程实验、代码编辑和动态图仍由浏览器实现。移动图库也有直接写归档的入口。这与 G02、G07 的分层基本吻合，风险集中在绕过编辑会话的写入与平台能否兑现相同的提交语义。参见 `docs/for-ai/adr/2026-10-16-g02-shared-application.md:7`、`docs/for-ai/adr/2026-10-17-g07-shared-editor-views.md:7`、`mobile/src/pages.ts:227–259`。

Web 入口切换页面，教程实验自行持有临时工程、播放器与 CodeMirror。工作台运行时按帧读取输入、管理双缓冲与时间轴，导出可以复用录制轨道。高频改动与大文件的交集包括 `web/src/main.ts:184–209`、`web/src/runtime.ts:99–139` 和 `mobile/src/pages.ts:227–259`。这些文件的优先检查点分别是路由生命周期、按帧状态和持久化边界。规模本身不计作缺陷。

### 发现清单

S 表示局部修复及回归，M 表示跨组件调整，L 表示涉及持久化协议或跨帧重放。严重度按用户影响、可恢复性和触发条件估计。表中“模拟”与“静态”分别表示有替身实验、仅核对代码路径。

| ID | 类别 | File:Line | 严重度 | 工作量 | 触发与影响 | 建议 |
|---|---|---|---|---|---|---|
| F028 RESOLVED | 教程 / 编辑生命周期 | `web/src/main.ts:184–185,205,660`、`web/src/tutorialPage.ts:126–131,190–203,384–392`、`web/src/tutorialLab.ts:357,424–428` | High | S | **Chrome 复现**。编辑圆形章节后再次点击顶部「教程」，地址仍为 `#tutorial/circle`，但编辑器被销毁，重开修改消失。目录中当前章节也走同一入口。提示只要求切换章节前转存。 | 先解析目标章节，命中当前章节时复用实验实例并处理抽屉和焦点。只在真正离开时释放。 |
| F029 RESOLVED | 录制 / 回放 / 导出 | `web/src/keyboardTexture.ts:10–28`、`web/src/studioInput.ts:38–54,74–76`、`web/src/runtime.ts:709,833,993–996`、`web/src/mediaExport.ts:195–196` | Medium | M | **Node 复现**。两次采样间完成空格按下和松开，实时三行 held/pressed/toggle 为 0/255/255，轨道两帧均为空数组，重放变为 0/0/0。开关状态可持续偏离，使用录制轨道的导出也受影响。 | 保存按键边沿或三行状态。明确跳帧、回退与单帧脉冲的重建规则。 |
| F030 RESOLVED | 移动图库 / 草稿 | `mobile/src/pages.ts:227,232–240,249–259`、`mobile/src/storage.ts:32–33`、`shared/application/project-archive.ts:72,82–84,146–156` | Medium | M | **内存归档复现**。有草稿时从图库整理文件夹，已保存版本获得新时间戳，完整 save 把较旧草稿移入 draft-checkpoint，重开不再提示恢复。代码暂时仍在有限历史中。 | 沿用收藏的元数据事务模式，只合并被修改的字段，保留草稿身份、源码、活动 Pass 和历史。 |
| F031 RESOLVED | 原生存储 / 事务契约 | `shared/ports/archive.ts:1–11`、`mobile/src/platform/archive-backend.ts:9–24`、`shared/application/creation-library.ts:13–16` | Medium | L | **模拟故障复现**。同一事务写两项，第二次 Android 文件重命名失败，调用报错，重建后端后第一项已经可读。单个文件原子替换没有覆盖整批写入。 | 先为多键导入增加可恢复的批次清单，最后切换可见版本，再回收旧数据。 |
| F032 RESOLVED | 素材库 / 错误隔离 | `shared/application/creation-library.ts:9–15`、`web/src/creationTools.ts:21,26`、`mobile/src/platform/creation-tools.ts:24,33` | Medium | M | **内存后端复现**。空库能列出 12 项，加入一条 `creation:item:broken = {}` 后，列举、保存合法项、导入和导出均抛“素材 ID 无效”。两端共用此逻辑。 | 统一逐条扫描，区分校验失败与存储故障，保留损坏键，让用户能读取正常项并处理坏项。 |
| F033 RESOLVED | 视频纹理 / 反馈定位 | `web/src/timeline.ts:103–109`、`web/src/runtime.ts:73–78,105–135,403,498,611,758–765`、`web/src/videoTexture.ts:40–44`、`web/README.md:41` | Medium | L | **静态确认时序缺口**。定位时视频先暂停归零，反馈逐帧重算期间没有同步推进视频，结束才设目标时间。正在 seek 的视频还会跳过纹理更新，最终一次重绘不能修复已累积的历史。 | 先对依赖视频的反馈链明确限制精确定位和循环，再按帧同步解码、上传与提交。保留无视频快路径。 |
| F034 RESOLVED | 教程 / 诊断一致性 | `web/src/tutorialLab.ts:128–137,322–339,355–364`、`web/src/tutorialPlayer.ts:46–55,101–106` | Medium | S | **Chrome 复现**。运行错误源码，撤销到原文但不再运行，收起代码后参数已解锁，错误仍留在页面。关闭条件只比较编辑内容和打开时的快照，没有核对上次运行的版本。 | 跟踪上次提交或失败的源码版本。回到原文且与最后运行不一致时恢复原实验，保留暂停状态。 |
| F035 RESOLVED | 测试 / CI | `web/package.json:20–23`、`test/shared-ui/legacy-browser.mjs:4`、`.github/workflows/static.yml:38–57`、`web/test/tutorial-interactive-browser.mjs:8`、`web/test/tutorial-plots-browser.mjs:9` | Medium | S | **脚本核对**。默认单测只选 `*.test.mjs`，默认浏览器清单和 Pages 检查也没有调用新增的两个教程浏览器套件。已有 tutorial-browser 不能替代它们。 | 增加复用现成构建的 `test:tutorial`，串入 Web 浏览器命令和 Pages verify。 |
| F036 RESOLVED | 素材库 / 容量规则 | `shared/application/creation-library.ts:9–15`、`shared/domain/creationLibrary.ts:24–31`、`README.md:74` | Medium | M | **边界复现**。189 条自定义函数能生成合法包，却在空库导入时报“不支持的素材包”。应用层先排除内置项计数，再把 12 个内置项带进 200 项的包校验。188 条可导入。 | 分开计算包大小和库容量，统一保存、导入和导出对内置项的处理，容量不足给出可操作的错误提示。 |
| F037 RESOLVED | 教程 / 搜索 | `web/src/tutorialPage.ts:147,230`、`shared/domain/tutorials/tutorialContent.ts:2444–2453`、`web/src/tutorialFormula.ts:50–54`、`web/src/tutorialPlots/advanced.ts:83,299`、`web/src/tutorialPlots/scene.ts:323` | Low | S | **Node 复现**。搜索“半亮宽度”“锯齿波”“光程”均漏掉对应图例所在章。新增讲解存在于 Web 绘图定义中，共享索引只收录原章节字段等。 | 搜索索引允许 Web 注入纯文本补充字段，对一次查询中的多词统一匹配。共享层不导入 Canvas。 |
| F038 RESOLVED | 测试资源 / Windows | `scripts/editor-e2e/browserDriver.mjs:46,63,213–228` | Low | S | **本轮观察**。Chrome 用例成功退出后清理独立 profile 出现 EPERM 警告，稍后可删除。现有代码已有重试，但失败只写警告。本轮目录已清理，没有证据表明这会关闭 Codex。 | 区分正常退出与强制终止，记录退出事件、耗时和清理失败状态，仅对本次生成且路径已核对的目录延迟重试。 |

### 最值得先修的五项

1. **F028，保住当前章节的编辑会话。** 在 `web/src/main.ts:184` 进入 `tutorial.hide()` 之前，先把 `tutorial`、显式章节 ID 和回退 ID 解析成实际目标。相同章节只关闭目录、定位标题，避免销毁实验。测试分别覆盖编辑区展开、收起两种状态，点击顶部入口和当前目录项后，验证修改、撤销栈及选中步骤保留。真正切换章节仍按现有提示处理。
2. **F029，为录制定义可重放的键盘样本。** 在 `web/src/studioInput.ts:74–76` 采集 `endFrame()` 前的 held、pressed、toggle。可按位存储，避免逐帧保存整张 RGBA 纹理。由 `KeyboardState` 提供统一读写方法。重复读取同一输出帧不得再次翻转开关，跨多个输入帧时要处理累计边沿。扩展 `web/test/studio.test.mjs:337–357`，增加同帧按下松开、低帧率、倒退和离线回放一致性用例。
3. **F030，分离作品整理和保存源码。** 给 `shared/application/project-archive.ts:146–156` 的字段级写入补一个受限的 library patch。用最新归档记录合并文件夹、标签和收藏差量，不能用弹窗打开时的工程快照覆盖后续保存。替换 `mobile/src/pages.ts:259` 的完整 save。回归用例先存 A、再写草稿 B，整理后应仍可恢复 B，读取保存版本仍为 A。
4. **F031，兑现批量事务的提交边界。** 在 `mobile/src/platform/archive-backend.ts:17–23` 先写新批次的暂存内容，全部成功后原子发布清单。重开时只读取已提交批次，延后清理旧文件。保留旧版本无清单文件的读取兼容。用第二次写入失败、清单切换前终止、切换后清理失败三种场景验收，重开只能看到完整旧批次或完整新批次。
5. **F032，允许从单条损坏中恢复。** 将 `shared/application/creation-library.ts:9–15` 的重复枚举提取为共享读取函数，返回有效项和不可读键。只隔离可以判定为坏记录的异常，I/O 失败继续向上传递。正常素材可浏览，导出时明确列出遗漏。不能可靠核算冲突和容量时保护写入，提供备份或移除坏项的路径。补测坏项与正常项并存、后端拒绝读取和同 ID 冲突。

### 低成本优先项

- [x] F028 在相同教程路由上保留现有实验对象，补点击当前章节回归。
- [x] F034 运行失败后撤销并收起，断言错误清除且有效预览恢复。只清空错误文字无法覆盖“上次运行成功但画面过期”的情况。
- [x] F035 统一运行 `node test/tutorial-interactive-browser.mjs` 与 `node test/tutorial-plots-browser.mjs`，沿用当前 Chrome 参数，避免重复构建。

### 看起来可疑但应该保留的设计

- `web/src/renderPlan.ts:4–12` 与 `web/src/runtime.ts:638–649` 对无历史依赖的 Pass 复用纹理。只有需要读上一帧的源才额外分配，给所有 Pass 强制双缓冲会增加显存占用。
- `web/src/tutorialPlayer.ts:46–59,90–113` 将准备、过期检查与释放串行化。匹配同一缓存键时只更新参数。这是防止异步结果乱序和重复编译的保护，F034 应在编辑会话补齐状态同步。
- `web/src/studioInput.ts:84,108,153–166` 断开音频时保留会话文件集合，`web/src/resources.ts:161–171` 允许再次选择和移除文件，`web/src/runtime.ts:553` 在更换工程时清空。保留列表有明确用途，录音轨道的释放需要单独验证。
- `shared/application/project-archive.ts:76–80,146–156` 先写记录再清理不再引用的资产，收藏只更新元数据。这些约束应在 F030、F031 的改动中保留。

### 待维护者确认

- `web/README.md:51` 的“停止”是否包括用户点击暂停？`web/src/workspace.ts:53` 经 `web/src/runtime.ts:602–609` 暂停播放时不会主动断开 Spectrum。隐藏页面、断开输入和销毁有释放路径，见 `web/src/runtime.ts:1065–1068`、`web/src/inputPanel.ts:151–152`、`web/src/studioInput.ts:117–123,153–164`。若要暂停即断开，请区分用户操作与定位中的内部暂停。若要保持监听，应明确展示采集中状态。本轮没有打开真实麦克风。
- F036 的 200 项是单包上限、用户自建素材上限，还是含内置项的总上限？无论沿用哪种口径，都应区分格式错误、空间不足与合并冲突。
- `web/src/tutorialSteps.ts:198–204,216–232` 和 `web/src/tutorialExperiments.ts:142–147,171–174` 依赖固定 WGSL 片段定位、替换。当前 87 章校验通过。若计划开放外部章节编写，再考虑稳定的教学片段标识和缺失时的降级提示。

### 证据、范围与限制

- 复核了既有报告、README、Web 和移动清单、`docs/for-ai/adr/` 两份架构决策、移动构建及语言文档，检查了工程状态、平台边界、渲染、存储、依赖配置、错误处理、测试、文档和资源回收。安全卫生仅做常规防御性检查，本轮没有新增已确认的安全漏洞结论。
- Windows，Node 24.19.0，npm 12.2.2。`npm run check:boundaries`、`npm run typecheck`、`npm run build` 和 `npm test` 均成功。共享应用 102、共享 UI 17、Web 474、移动端 90 项通过。另有 1 项仅 macOS 运行，见 `mobile/test/canvas-image-data.test.mjs:17`。未安装 knip、madge、depcheck、c8、nyc，无仓库覆盖率脚本，本轮不报告覆盖率。
- 另用独立 Chrome 会话在 `#tutorial/circle` 复现 F028、F034。F028 观察编辑前后路由、文本、展开状态和调参控件，F034 观察编译报错、撤销和收起后的错误节点。未重跑全部浏览器、移动真机、原生打包和跨平台视频解码套件。
- F029 使用现有构建产物在第 0 帧和 1/60 秒之间执行 down(32)、up(32)，核对实时与回放的三行纹理。F030 使用内存归档，F031 用 NativeScript 文件和 Android rename 替身模拟第二次提交失败，未进行设备断电测试。F032、F036 以独立内存素材库复现，F037 对照图例与实际搜索结果。
- `npm ls --all --offline` 返回 0 个依赖树问题。在线 `npm audit` 首次请求被沙箱拒绝，联网重试被自动审批拒绝，理由是向外部 npm registry 发送依赖元数据可能泄露私有包信息。**本轮没有获得最新漏洞公告结果**。没有安装或更新依赖。
- 检查 `git log --oneline -200`、`git log --stat --since="6 months ago"` 与按提交列出的文件名。下表统计 web、mobile、shared、scripts、test 的跟踪代码、样式、脚本和着色器测试夹具，排除依赖、构建产物与 vendored 代码。按换行符计 509 个文件、50,799 行。频次按近六个月触及该文件的提交计数，未追溯重命名前路径。

<details>
<summary>代码体量与变更频次各前 20 名</summary>

| 排名 | 文件 | 行数 | 文件 | 提交次数 |
|---|---|---:|---|---:|
| 1 | `shared/domain/tutorials/tutorialContent.ts` | 2455 | `mobile/src/pages.ts` | 16 |
| 2 | `web/src/runtime.ts` | 1074 | `web/src/main.ts` | 14 |
| 3 | `mobile/src/pages.ts` | 943 | `mobile/test/compiler-browser.mjs` | 10 |
| 4 | `shared/domain/tutorials/advanced.ts` | 902 | `shared/views/i18n.ts` | 10 |
| 5 | `web/src/main.ts` | 842 | `web/index.html` | 10 |
| 6 | `web/test/browser-smoke.mjs` | 749 | `web/src/wgsl.ts` | 10 |
| 7 | `shared/views/tutorial-messages.ts` | 731 | `web/styles.css` | 10 |
| 8 | `web/src/glsl.ts` | 698 | `web/src/runtime.ts` | 9 |
| 9 | `scripts/editor-e2e/browserDriver.mjs` | 614 | `mobile/src/gpu-runtime.ts` | 8 |
| 10 | `mobile/src/gpu-runtime.ts` | 550 | `web/src/codeEditor.ts` | 8 |
| 11 | `shared/views/japanese.ts` | 525 | `web/src/productTools.ts` | 8 |
| 12 | `mobile/src/experiments/gui-ui/view.ts` | 492 | `mobile/src/practice.ts` | 7 |
| 13 | `scripts/webgpu-gate/chrome-runner.mjs` | 486 | `scripts/check-boundaries.mjs` | 7 |
| 14 | `web/src/tutorialPlots/advanced.ts` | 469 | `web/src/glsl.ts` | 7 |
| 15 | `web/workbench.css` | 467 | `mobile/src/platform/product-tools.ts` | 6 |
| 16 | `web/src/tutorialPlots/geometry.ts` | 465 | `shared/application/application.ts` | 6 |
| 17 | `web/src/tutorialPlots/scene.ts` | 451 | `shared/views/editor-page.ts` | 6 |
| 18 | `mobile/src/experiments/gui-ui/page.ts` | 449 | `shared/views/japanese.ts` | 6 |
| 19 | `web/src/portableEngineTargets.ts` | 440 | `web/src/creationTools.ts` | 6 |
| 20 | `web/src/tutorialLab.ts` | 431 | `web/src/recovery.ts` | 6 |

</details>

---

## 历史审计与修复记录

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
