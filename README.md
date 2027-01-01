# Haiyue ShaderLab

[在线页面](https://haiyuestudio.github.io/ShaderLab/)

独立的 Shader 创作工具，包含 Web / PWA / Electron 编辑器和使用 Native 能力的 iOS / Android 应用。

App 的「设置 → 界面语言」支持中文、English、日本語。首次启动按系统语言匹配，不支持的语言回退为英文；手动选择会保存在本机。界面、练习题目/提示、教程章节标题与学习目标提供三语，87 章教程正文保留中文并标注正文语言。切换显示语言不修改作品名称、Shader 源码、素材或练习记录。iOS 的相机和照片权限说明也提供三种语言，由系统选择对应版本。

- `web/`：从 Editor/shaderEditor 迁移的完整 Gallery、WGSL / GLSL / HLSL / TypeScript / Slang 编辑器、87 章教程、8 个平面示例和 24 个三维示例、API / IPC。
- `shared/`：工程领域、应用状态、actions/selectors、存储/编译端口，以及由 Web 和移动端共同使用的页面语义；领域与应用仍可无 UI 独立构建。
- `mobile/`：NativeScript 原生界面，Haiyue + Native WebGPU 在 Metal / Vulkan 上渲染，原生触摸与 OrbitControl。
- 同一份工程格式、GLSL 翻译器、WGSL 包装、Common、Buffer、键盘纹理和示例；通过 `.hyshader` 跨平台交换作品。

## Web

- 在工作台按 Ctrl / ⌘ + Shift + P 打开命令面板，可切换编程、调参、动画和调试布局。工作台重新打开时恢复已保存作品和本地草稿的标签、活动 Pass 与布局。标签可固定、拖动排序、关闭其他未固定标签。用 `Alt + [` 和 `Alt + ]` 切换作品，`Alt + Shift + T` 重新打开本次会话中最近关闭的标签。工程撤销包含代码、参数、通道与关键帧，最多保留 60 步。
- 在代码中点击 RGB 色块选色。按住 Alt 横向拖动数字可调值，同时按 Shift 可微调。一次拖动可一步撤销。编译报错时可预览可用的修复建议。选中代码后右键选择「收藏代码片段」，可一并保存识别出的同语言辅助函数和静态槽位参数。动态索引、宏和局部变量需手动检查。
- 在参数卡片「显示与映射」里设置单位、滑块曲线和由开关控制的显示条件。曲线改变滑块手感，Shader 读取的仍是实际参数值。
- 「导出 → 完整工程」会将当前工程、预览场景（含 GLB、HDR）和输入录制打包为 ZIP。可在另一台设备的 Web 工作台导入为新作品。只需交换源码、参数和通道资源时可继续用 `.hyshader`。相机与材质的改动随草稿保存，手动保存后更新正式场景。
- 在调试面板选择 Buffer，可设置独立尺寸与纹理格式。设备不支持 32 位浮点过滤时降为 16 位。像素监视支持最多四个 WGSL 标量表达式，历史快照最多 24 张、合计 32 MiB。
- 版本历史支持命名、标签和置顶。清理普通历史时保留置顶版本。恢复本工具生成的 ZIP 时请同时选择同一批次的全部分包。界面显示分包数与总大小，按包校验，整批可超过 512 MiB。中断后可在「本地存储」查看进度，重新选择原来的全部分包继续，也可放弃任务并选择是否将已恢复的副本移入回收站。工程恢复为新副本，已有学习笔记优先。新备份保留草稿活动页签，旧版缺失时打开 Image。损坏的可选场景会按作品提示并跳过。
- 「调试」可在 Pass 图中框选 Buffer、拖动节点或通过小地图定位。选择「异常总览」区分 NaN、无穷大、负值和过亮像素。实时画面可固定六个采样点并查看通道曲线。右键 WGSL 变量可临时显示灰度、方向或法线图。性能提示可跳转到源码，并按相同渲染配置比较历次采样。
- 教程有 9 个项目、27 个可单独运行的练习阶段。自测在四组尺寸、时间和输入下比较 GPU 输出，并标出误差最大的场景。有限采样无法证明任意输入下等价。函数实验室支持自定义表达式、叠加曲线和数值导数。笔记可跨章节搜索并导出 Markdown。
- 视频与序列帧支持文件名模板、资源预估和本机队列。重新打开同一作品的导出面板后，可使用入队时的快照重试未完成项。支持 WebCodecs VP8 的浏览器还可导出保留 Image 透明度的 WebM。
- 导出 HYA 时可启用工作台对比和差异热图。HYA v1 保留二维纹理基础层的过滤和寻址，不打包 mip 链。立方贴图沿用默认采样，Buffer 使用播放器尺寸和精度。批量导出可组合尺寸和参数预设，超出单包容量时自动拆分。交付包包含 HYA、封面、WebM 预览、参数说明和性能报告。可用录制的鼠标和陀螺仪数据做多时间点检测。

需要 Node.js 24.12 或更新版本。在本仓库根目录执行：

```sh
npm run ci:web
npm run preview
```

Web 独立安装只选择 Web 工作区，跳过安装脚本。日常验证可运行 `npm run typecheck:web`、`npm run test:web` 和 `npm run build`。移动端单独安装使用 `npm run ci:mobile`。两套工作区共用锁文件，切换安装模式会重建依赖目录。同时开发两端或需要完整 Electron 安装时，在根目录执行 `npm ci`。

默认地址 http://127.0.0.1:4176 。端口可通过 EDITOR_APP_PORT 更改。已有浏览器作品仍绑定原来的地址和存储命名空间；更换地址或迁往手机前，请导出工程。完整 Web / Electron 功能说明见 [web/README.md](web/README.md)。

使用 VS Code Live Server 等静态服务访问 `ShaderLab/web/index.html` 时，先在仓库根目录执行 `npm run build`。页面引用的 `web/web/main.js` 是 esbuild 生成的浏览器入口，不是重复拼错的路径；仅安装依赖、类型检查或打包 iOS 都不会生成它。看到该文件 404 时，完成 Web 构建后刷新原地址即可，保留原地址下的本地作品。

代码编辑区支持右键菜单“格式化代码”，主编辑器与练习场均可使用；也可按 Shift + Alt + F。支持 WGSL / GLSL / HLSL / TypeScript / Slang，整理缩进、换行和空格，保留注释、宏与续行，格式化可一次撤销。

## 三维着色与模型导入

在网页预览区的几何体列表选择「上传模型…」，也可以把模型和附件一起拖入预览。App 从几何体列表选文件，或在创作工作台打开「场景、UV 与手势」。App 会先显示可旋转的线框预览，确认后再替换当前模型。两端都在本地处理，导入中可取消。跨端传递推荐单个 GLB 或 ZIP。

### 文件与材质

- 支持 OBJ、GLB、glTF 2.0、STL 和带面的 PLY。ZIP 放一个模型和对应附件。按 glTF 或 OBJ、MTL 的相对路径查找附件，只有文件名唯一时才会按文件名回退。ZIP 最多 256 项，解压总量最多 32 MiB。单个源模型和合并后的 GLB 各限 32 MiB，合并后的几何体最多 50 万顶点、50 万三角面。
- OBJ 可带 MTL，支持 `usemtl`、`Kd` 和 `map_Kd`。glTF 支持外置 BIN、PNG、JPEG、WebP 附件和 Draco、Meshopt 压缩的静态三角网格。网页一起选取附件，App 按提示添加。不会自动访问外部链接。OBJ 和 PLY 多边形按扇形拆分，凹多边形请先三角化。
- 节点变换会烘焙到顶点并统一居中缩放，缺少法线或 UV 时自动生成。导入报告列出几何体规模、顶点属性、估算内存和警告。默认显示静态网格。Image 三维材质、Surface 和 Volume 均可选 glTF 动画片段，支持节点、骨骼和 Morph Target 动画，可调整速度、起点并选择循环、单次或往返。播放时自动使用原始网格。速度、起点和循环方式可直接调整，沿用当前网格和动画绑定。空间着色先应用 Morph 和骨骼矩阵，再执行 `mainVertex`。不会自动还原原软件完整材质。
- 在网页材质面板或 App「模型变换、材质与空间着色」调整位置、旋转、缩放、法线与 UV 投影。材质和子网格 ID 从 0 开始，-1 显示全部。可选择底色、法线、金属粗糙度、自发光或遮蔽贴图放入 Image 通道 0。普通 Image 支持 Basic、UV Grid 和 PBR 输出，可为 PBR Multi 分配不同 Pass。
- 可按名称筛选节点和材质，双击或双点部件可独显并适配视图，再次双击恢复。简化可选 75%、50%、25% 三档，实际三角面数量取决于边界和拓扑。导入模型的简化在后台线程运行，保留源模型，选择简化时停止动画。网页可拖动各轴的数值微调变换，展开 UV 图拖动偏移。大网格的 UV 图会抽样绘制。
- Image 三维材质支持 FXAA、SSAO、GTAO、轮廓和运动模糊，PBR 可开启主光阴影。Surface 和 Volume 可用环境贴图做反射和折射，也可以开启表面喷射、消散重组或点云效果。粒子从变形后的表面发射。使用 `mainVertex` 时会额外执行一次顶点绘制，把最终坐标留在 GPU 上供粒子采样。相机往返动画支持插入中间视角和选择缓动曲线。
- App 预览和两端媒体导出会按展开后的网格、动画轨道、骨骼、Morph 和粒子缓冲估算内存。实际峰值还受驱动、临时分配与设备影响。
- 切换内置几何体会保留导入文件，可在场景面板显式移除。跨端保存自定义模型请用完整工程包。`.hyshader` 只保存源码及内置几何体选择。空间着色可导出图像、帧序列或视频，当前 HYA 播放器缺少三维输入。

### WGSL 三维入口

在 Image 的第一行写入模式标记，或使用编辑器中的模式菜单。下面的代码沿顶点法线做周期位移，并用世界空间法线着色。

```wgsl
// @shaderlab surface
fn mainVertex(position:vec3f, normal:vec3f, uv:vec2f) -> vec3f {
  return position + .055 * normal * sin(12. * position.y + 3. * iTime);
}
fn mainImage(p:vec2f) -> vec4f {
  return vec4f(.5 + .5 * iWorldNormal, 1.);
}
```

- Surface 逐三角形着色，`mainImage` 收到 `iUV * iResolution.xy`。可选入口 `mainVertex` 接收模型变换后的位置、法线和 UV，返回世界空间位置。启用位移后片元法线由导数估算。
- `iLocalPosition` 为导入居中缩放后的局部坐标。`iPosition` 和 `iWorldPosition` 为世界坐标。另有 `iModelMatrix`、`iViewMatrix`、`iProjectionMatrix`、`iBoundsMin/Max`、`iUV1`、`iTangent`、`iBitangent`、`iVertexColor`、`iMaterialID`、`iSubmeshID`、`iLightDirection` 和 `iLightColor`。
- `// @shaderlab volume` 使用屏幕坐标，支持 HDR 辉光。沿 `iCameraPosition + t * iViewDirection` 在 `iVolumeRange.xy` 之间积分，按 `iSteps` 控制开销。原始球体和立方体使用解析求交，其他网格用可见表面和最远背面估计单段区间。推荐封闭、朝向一致的网格，凹形或分离网格可能填充空隙。`iSceneDepth` 是背面深度纹理，`iBackDepth` 为当前像素的非线性深度，`iScreenUV` 原点在左上。
- 体积分层默认关闭。选择双层或四层后，引擎依次取得沿视线的入射面和出射面，跳过分离网格之间的空隙。着色器以当前层的 `iVolumeRange` 调用 `mainImage`，返回直通 RGB 与不透明度，按从前到后的顺序合成。可读取 `iVolumeLayer`（从 0 开始）、`iVolumeLayerCount`（有效层数）与 `iVolumeRanges`（最多四段）。仅适合从外部观察的封闭、朝向一致、互不穿插的壳体。每层增加两次深度绘制和每像素 8 字节的深度缓冲，移动设备建议先试双层。
- 当 `iHover > .5` 时，可读取 `iHitPosition`、`iHitNormal`、`iHitUV`、`iHitDistance`、`iPreviousHitPosition` 和 `iHitVelocity`。静态模型使用射线拾取。Image 动画在指针事件时采样变形网格。Surface 和 Volume 有动画或 `mainVertex` 时，GPU 在当前帧使用同一顶点程序绘制光标处的像素。着色器可直接读取变形后的命中数据。录制按帧异步回填命中，停止录制、保存或回放时会等待未完成的读回。部件选择可能稍有延迟。包围盒和法线辅助线仍基于静态网格。App 轻触触发，长按拖动绘制，直接拖动旋转，双指平移和缩放。
- 网格检查可切换 UV、法线颜色、位置、深度、线框、顶点色、材质、地面网格、坐标轴、包围盒与法线方向。选 Shader 恢复作品。空间后期可调曝光、色调映射、辉光、反射、折射、菲涅尔边缘光与接触阴影。反射和折射优先使用环境贴图，未加载时使用程序化天空。SSR 默认关闭，增大强度后会额外渲染一次场景，按当前画面可见的颜色和深度追踪反射，超出屏幕或未命中时保留原着色结果。接触阴影用屏幕空间深度近似。

### 官方三维示例

在三维示例区可直接打开和编辑。先试试下面两个球体示例。

- **黑洞引力透镜**。拖动视角观察吸积盘在黑洞上下形成的弧形像，调整「光子环半径」和「吸积盘倾斜」。着色器用有限步数近似光线弯曲，适合观察视觉变化。
- **太阳风暴**。调整「噪声对比度」查看光球颗粒与热流，调低「黑子强度」可对照本影与半影。旋转球体能看到边缘的日珥。

已有 12 个示例之外，新增以下 12 个项目。

| 示例 | 适合尝试的操作 |
| --- | --- |
| 等离子闪电球 Pro、交互式能量护盾、触摸绘光 | 点击球面，拖动观察放电、冲击波和 Buffer A 轨迹 |
| 液态铬金属、音频生命体 | 修改顶点位移幅度，或接入音频频谱 |
| 全息扫描、数字消散、魔法符文方块 | 替换几何体，比较世界坐标、裁剪、顶点色与面朝向 |
| 熔岩雕塑、星云容器、黑洞引力透镜、水晶能量核心 | 尝试封闭模型，调整体积步数或观察折射光路 |

维护示例时，先运行 `npm run build` 和 `npm run test:gpu -w ./mobile`，再运行 `node scripts/space-demos.mjs` 同步网页发布文件和 App 封面。用 `node scripts/space-demos.mjs --check` 检查发布文件。

## 草稿、历史与编辑转换

Web 与 App 按作品分别保存恢复草稿，编辑停止 500 ms 后写入本机，切换作品时补写当前草稿。恢复草稿独立于“我的作品”的手动保存版本；Gallery 的“恢复草稿”可选择作品，打开有草稿的作品时也可选择恢复草稿或打开已保存版本。已保存版本不会被自动草稿覆盖，打开已保存版本也会保留原草稿。App 退出编辑页、进入后台时会补写；Web 在离开页面时尝试补写，浏览器强制结束前尚未提交的最后一次输入不能保证恢复。

每个作品保留最近 30 个手动保存或检查点版本，包含全部 Pass、三种语言源码、通道、素材与预览设置。Web 在作品栏进入“版本历史”，App 在代码页的“⋯ → 版本历史”进入。选择版本可对比当前 Pass 的代码，Web 还可切换页签、查看其他 Pass 和工程设置的变更；可以恢复整个工程，Web 也支持单独恢复一个 Pass、它的纹理通道或全局参数和预设。恢复前会先创建检查点。还原后的内容仍需手动保存。图片、视频和 Cubemap 以不可变素材文件复用，避免每个历史版本重复保存相同视频。

删除作品会移入 Gallery 的“回收站”，恢复时同时保留已保存版本、恢复草稿和历史记录。旧版浏览器作品、App 的 works 文件和单一草稿会迁移到新存储，迁移保留原始数据。历史、草稿和回收站均保存在当前设备/浏览器地址；`.hyshader` 导出当前工程，不携带本机历史。

完整编辑器切换语言时先展示只读代码对比与逐行差异，应用转换前创建检查点，取消保持原文不变。撤销转换一次即可同时还原代码和语言，转换期间的新编辑不能被迟到结果覆盖。撤销/重做按 Pass 和编辑会话隔离，普通连续输入合并，粘贴、替换和转换分别作为一次操作。

App 的“⋯ → 查找与替换”支持字面量查找、区分大小写、上一个/下一个、替换当前和全部替换；编译输出中的诊断可点击跳转到源码行。外接键盘支持 Ctrl / ⌘ + Z 撤销、Ctrl / ⌘ + Shift + Z（或 Ctrl / ⌘ + Y）重做、Ctrl / ⌘ + F 查找、Ctrl / ⌘ + S 保存、Ctrl / ⌘ + Enter 运行；替换使用 Ctrl + H 或 ⌘ + Option + F。原生编辑控件与输入法代理保持不变，输入法候选未确认时不会执行破坏当前组合输入的命令。Web 保留 CodeMirror 的查找替换与键盘操作。

## 参数、学习、作品库与展示

Web 新增了参数注释、时间轴与关键帧、跨 Pass 搜索、高清输出、浮点取色、性能与依赖图、UV 及材质预览。具体入口和支持范围见 [工作台工具](web/README.md#工作台工具)。

编辑器右上角「⋯ → 创作工具」（Web）或「⋯ → 参数与预设 / 画面与 Pass 调试 / 分享与展示」（App）提供以下能力。

- **陀螺仪**　在 Image、Buffer 或它们引用的 Common 中读取 `iGyro`，获取设备绕 X、Y、Z 轴的角速度（rad/s）。WGSL 为 `vec3f`，GLSL 为 `vec3`，HLSL 为 `float3`。它不占用 `iParams` 槽位。需要运动权限的浏览器请用 HTTPS 或 localhost 打开，在「参数与预设」中点击「启用陀螺仪」。无传感器、未授权或读数失效时返回零向量。
- **参数与预设**：定义最多 8 个滑块、颜色或开关，自动生成调整控件。三种语言统一读取 `iParams[0]` 到 `iParams[7]`：滑块和开关使用 `.x`（开关为 0/1），颜色使用 `.rgb`（0–1 RGB）。调整直接更新 uniform，不重新编译、不重置反馈；名称、范围、默认值、当前值及最多 20 个预设随工程、草稿和历史版本保存。删除参数不会重排其他槽位。Sound 中的参数随下一块音频合成生效。
- **学习路径**：颜色与坐标、距离场与形状、图案与变换、光照四条路线连接教程与练习。可标记学完章节后直接练习；提示逐层展开，记录运行次数与提示层数，显示重复未通过的知识点并推荐同路线下一题。仍以纯色代码开始；参考效果与输出可滑动叠加并点击取色，通过后可按开放任务转为自己的作品。
- **作品库**：按名称、描述、标签或文件夹搜索，按标签/文件夹/收藏筛选，按更新时间、名称或最早更新排序；支持复制作品。标签、文件夹和收藏随 `.hyshader` 传输。导入时，同 ID 的内容与本机不同会作为 `Imported` 新作品打开，保留两份内容；本阶段没有账号或云同步。
- **分享与展示**：复制无需服务器保存的只读播放链接，接收方可全屏播放或复制后创作。链接将完整的小工程编码在 URL 片段中，上限 36 KB 原始 JSON；大素材作品使用 `.hyshader` 文件分享。接收端需要本次更新后的网页版本。Web 的播放页隐藏编辑和保存入口。
- **短视频与序列帧**：Web 可按起点导出最长 60 秒、最高 1080p、15/24/25/30/60/120 FPS 的 Image 或三维场景画面，优先使用离线 WebM，回退至浏览器实时 WebM/MP4。App 在三维 Image 模式下可勾选「队列导出 · 完整 3D 场景」，按指定起点和分辨率离屏导出最长 60 秒的场景。移动端快捷录制支持横屏 640×360、竖屏 360×640、方形 512×512，1–10 秒、15/30 FPS。iOS / Android 使用原生 H.264 MP4 编码。PNG 序列打包为 ZIP，并带分辨率、帧率和帧数清单，上限 128 MB。Web 离线视频可选 Sound 或文件音轨，需要 WebCodecs。实时摄像头输入请使用系统录屏。App 导出结束后预览从头播放。
- **调试**：单独查看 Image / Buffer，点击像素读取左下角坐标、UV、RGBA 与 HEX；浮点 Buffer 显示为限制到 0–1 的预览。依赖面板区分当前帧输入和上一帧反馈。Web 支持时使用 GPU 时间戳统计各 Pass；不支持时显示 CPU 命令编码耗时。本版 App 显示明确标注的 CPU 命令编码耗时；原生 GPU 时间戳采样尚未启用，不把 CPU 时间当作 GPU 时间。

参数代码示例（先在参数面板添加一个滑块和一个颜色参数，再运行）：

```wgsl
fn mainImage(fragCoord: vec2f) -> vec4f {
  let uv = fragCoord / iResolution.xy;
  let pulse = 0.5 + 0.5 * sin(iTime * iParams[0].x + uv.x * 6.0);
  return vec4f(iParams[1].rgb * pulse, 1.0);
}
```

## 可复用素材与 Haiyue 接入（P2）

Web 编辑器「⋯ → 素材库」和 App「⋯ → 创作素材库」包含函数、效果模板、参数预设三个页签。提供 6 个 WGSL / GLSL / HLSL 函数、4 个带速度与颜色参数的效果模板、2 个参数预设；支持名称/说明/标签搜索及收藏筛选，也可保存自己的素材。

- **函数**：打开面板前选中编辑器中的辅助函数，或在面板内粘贴源码，保存当前语言版本。插入到当前页的模块顶部，重名时提示处理，一次撤销可还原。内置函数有三种语言版本；自存函数没有当前语言版本时不提供插入，避免混用语法。
- **效果模板**：保存完整工程，包括 Common、各 Pass、通道、素材、语言源码与参数。使用模板创建新 ID 的作品，保留原模板与原作品草稿。
- **参数预设**：保存参数定义与当前值，可跨作品复用。已有参数按「名称 + 类型」匹配，支持不同槽位；缺失、重名或超出当前范围时整次拒绝应用。空参数工程采用预设的槽位和定义。工程内的多组参数预设仍在 P1 参数面板管理。
- **迁移**：导出 / 导入 `.hylib` 素材包，最多 200 项自定义素材、64 MB。导出时单独记录内置收藏，不重复打包内置素材，仍可导入含内置素材的旧包。损坏记录会列出 ID 并跳过导出，确认删除前保留原记录。相同 ID 的不同内容另存为 `Imported` 副本，不覆盖本机素材。素材库保存在本机，与已保存作品、草稿、历史及回收站使用独立键空间；无需账号。

Web 和 App 编辑器均可从「⋯ → 导出到引擎」选择目标并导出 ZIP。每个包都包含原始 `.hyshader`、资源清单和接入说明；导出使用当前作品的快照，不会改写编辑器源码。

| 目标 | 使用方式 |
| --- | --- |
| Haiyue | 导入 `effect.mjs`，将组件加入宿主 ECS。包内还包含 WGSL 与类型声明。 |
| Three.js（WebGL 2） | 通过静态 HTTP 服务打开 `index.html`，或从 `effect.mjs` 导入 `loadShaderLabEffect()`。可以直接输出到 Three.js 的渲染目标。 |
| Unity 6 URP | 合并 `Assets`，再用 `GameObject → ShaderLab` 下的命令创建预览平面、材质和通道绑定。 |
| Godot 4 | 将 `shaderlab` 复制到项目根目录，打开或实例化包内的 `effect.tscn`。 |
| PlayCanvas（WebGL 2） | 通过静态 HTTP 服务打开 `index.html`，或将 `effect.mjs` 接入现有 `GraphicsDevice`。支持输出到 `RenderTarget`。 |
| Babylon.js（WebGL 2） | 通过静态 HTTP 服务打开 `index.html`，或将 `effect.mjs` 接入现有 `Scene`。支持输出到 `RenderTargetTexture`。 |

Three.js、Unity、Godot、PlayCanvas 和 Babylon.js 支持单个 Image Pass、Common、二维静态纹理、内置素材和八个参数槽。五个目标均支持 PNG 和 JPEG，Unity 以外的目标也支持 WebP。带有 Buffer、Sound、Cubemap 或实时通道的项目会在导出前指出对应的 Pass 和通道。

组件使用公开的 `@haiyue/engine/ecs` API，要求 Haiyue Engine 0.2.0，输出可供 `BasicMaterial.texture` 使用的纹理。支持 Image / Buffer A–D / Common、静态图片 / 立方体贴图 / 内置素材、8 槽参数与工程预设、鼠标输入、ECS 动画、暂停、重置、调整尺寸及释放资源。反馈 Buffer 保留当前/上一帧语义，格式为 `rgba16float`；与 Web 的 `rgba32float` 路径可能有精度差异。每帧在 `onTexture` 中更新材质纹理，避免持有交换前的旧纹理。

Web 的「导出 → 导出 HYA 素材」和 App 的「作品操作 → 导出 HYA 素材」可直接生成单个 `.hya` 文件。可设置画面宽高、播放时长和循环；勾选「持续播放（不限时长）」后，时间持续累加并保留反馈，直到播放器暂停或停止，此时无需填写时长或开启循环。定时循环回到起点时清空反馈。默认只打包实时 WGSL、参数与预设、Image / Buffer 和引用的静态纹理。勾选「附带完整工程」时会额外嵌入全部工程数据，可能包含未使用的素材。播放内容不包含 Sound、相机、视频或键盘实时输入。Web 支持直接预览本次生成的素材。HYA 包含多种动画类型，ShaderLab 不提供 HYA 重新导入。

HYA 使用当前 v3 容器及 `org.haiyue.shader-effect@1` 必需扩展。接收端需要本次同步更新的 Haiyue HYA Shader 播放能力：从 `@haiyue/extensions/animation` 调用 `createAnimationShaderEffects({device: engine.device})`，将其 `parse` 传给 HYA parser/asset loader，将 `runtimeExtensions` 传给 `Animation2DComponent`。普通 `Animation2DSystem` / `Animation2DRenderSystem` 驱动播放；通过 `shaders.instances` 中实例的 `setParameter()`、`applyPreset()` 和 `setMouse()` 实时交互。旧播放器会明确报告缺少必需扩展。Native 接收端通过扩展的 `loadTexture` 端口上传静态图片。

不限时长素材使用 `endBehavior: 'continue'`，需要配套的新版 HYA parser 和播放器；时间跨过工程的采样区间后仍继续推进，不会触发循环重置。旧 parser 会拒绝这个新增播放模式。

浏览器默认解码包内静态图片；Native 宿主注入 `loadTexture(device, asset)`，返回同设备的 `{texture,width,height,cube,owned}`。相机、视频、键盘实时纹理及 Sound 需要宿主接入，当前会在导出面板指出具体 Pass / Channel 并阻止导出；2D/3D 预览外壳和 MSAA 属于宿主。设备丢失后需重新创建组件。具体生命周期和单位见包内 README。

回归：`node web/test/product-p2-browser.mjs` 验证真实界面、HLSL 导出 ZIP、公开引擎 ECS、GPU 像素、反馈、立方体贴图及持久化；iPad 可用隔离验收参数 `--shaderlab-ui-check --shaderlab-p2-check`，报告写入 `Documents/shaderlab-p2.json`，普通启动不会运行测试。

## 官方示例

GitHub 示例在 Web 和 App 中显示为「官方示例」。网页版卡片只显示名称和分类，作者和更新日期保留在卡片的无障碍说明中。App 直接展示作者、更新日期及可选分类。打开后是可编辑副本，保存后进入「我的作品」。

1. 在「我的作品」或编辑页的作品操作中选择「投稿官方示例」，填写作者名称和可选分类。导出的 `*.example.json` 包含公开用的工程、素材、作者和导出当天的更新日期。
2. Fork `HaiyueStudio/ShaderLab`，把这一个文件加入 Fork 的 `web/examples/contributions/`，然后向官方仓库的 `main` 分支创建 Pull Request。更新已有示例时，替换仓库中对应的投稿文件以保留示例 ID。[GitHub Fork PR 指南](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request-from-a-fork)
3. PR 合并后，GitHub Pages 发布会生成示例清单，App 下次同步时会从同一个 Git 提交收录投稿。两端都沿用文件中的署名和更新日期。

### 自定义公开仓库

App 首次打开官方示例页时预填官方仓库，默认清单为 `web/examples/index.json`。可以在来源设置中输入其他公开仓库、分支、标签或提交号。其他仓库默认使用 `examples/index.json`。网络中断或新提交中有无效示例时，App 继续使用上一次的完整离线副本。

也可以用手工清单组织 `.hyshader` 文件。以下目录可同时用于 App 同步和网页加载。

```text
examples/
  index.json
  patterns/
    waves.hyshader
```

`examples/index.json`：

```json
{
  "format": "shaderlab-examples",
  "version": 1,
  "examples": [
    {
      "id": "waves",
      "path": "patterns/waves.hyshader",
      "category": "Patterns",
      "author": "Example Author",
      "updatedAt": "2026-05-12"
    }
  ]
}
```

- `id` 和 `path` 必须各自唯一，`path` 相对清单目录。`author`、`updatedAt` 和 `category` 可省略，旧记录会显示「未署名」及工程原有的更新日期。
- 已启用投稿的仓库在清单中填写 `"contributions": "contributions"`，并建立同名目录。手工条目与投稿合计最多 32 个示例，单文件上限 8 MiB，总计 24 MiB。
- Web 发布输出为 `web/pages-dist/`。本地运行 `npm run build` 后，在 `web/` 执行 `node ../scripts/run-editor-app-kit.mjs stage-pages` 生成站点清单和可编辑工程。浏览器默认加载相对站点路径的 `./examples/index.json`。

## GPU 绘画练习场

导航栏“练习场”提供 36 道独立题目，入门、进阶、挑战各 12 道，覆盖颜色、距离场几何、程序化图案和光照。可按难度、知识点与完成状态筛选，并搜索中英文题目。移动端从首页“练习场”进入。

每题都有明确参数、GPU 参考效果、起始代码、提示和可展开的 WGSL 参考解法。支持 WGSL / GLSL / HLSL / TypeScript / Slang 编写与转换，默认使用首选语言。点击“运行并对比”查看参考图、自己的输出与放大 4 倍的差异图；Web 支持 Ctrl / ⌘ + Enter。草稿、最佳分数和完成进度自动保存在当前设备，与 Gallery 作品分开。Web 可保存为作品；移动端可转入完整编辑器继续创作和保存。

评测比较实际 WebGPU 像素，不比较代码。在 128×128 和 256×256 下分别取时间为 0、鼠标为 0 的首帧；RGBA 均方根误差换算匹配分数，两次均须达到 98%，且任一通道误差超过 12/255 的像素占比不超过 2%。这是一套本机绘画练习评测，不上传代码或图片。

题库与评分位于 `shared/domain/practice.ts`，Web 与原生端共用。网页参考图现场渲染；原生题库的离线封面来自同一套着色器的真实 GPU 输出，进入题目运行时会重新生成参考图。修改题目后可执行 `node web/test/practice-browser.mjs --update-references` 更新 `mobile/src/assets/practice/` 中的封面；无此参数时验证现有封面。

## 手机与平板

手机在预览、代码、通道间切换；可用宽度至少 720、可用高度至少 420 时并排显示预览与代码。依据当前窗口实际尺寸响应旋转、软键盘和 iPad 分屏。iPhone / iPad 均启用横竖屏，Android 不锁定方向。

通道选择使用分类素材抽屉，支持图片、视频、立方体贴图和 Buffer 预览及对应文件上传；Web 与移动端共用素材分类及 Sound 输入限制。粘贴语言识别开关与语言选择同排，编译状态位于编译输出标题行。

GLSL 和 WGSL 使用原生 TextView 高亮；粘贴按钮自动识别语言，独立保留两份源码。可添加 Common / Buffer A–D / Sound，选择四个图片、立方体、视频、内置纹理或键盘输入。Buffer 可以切换为实际画面预览。支持原生图片/视频文件选择、工程导入导出、截图保存/分享、持续 Sound 播放和 WAV 导出。示例封面来自实际 Shader 渲染。

首页与 Web 共用全部 8 个示例：Aurora ribbons、Liquid chrome、Neon passage、Afterglow、Key light、Sliding city、Minefield、Local time · 时钟。卡片显示名称、分类和封面，按窗口宽度排列为 1–3 列，点击卡片任意位置即可进入示例并编辑。

Sliding city 支持在画布上向左、右、上、下滑动来移动图片块，每次手势最多移动一块；也可使用方向键 / WASD，R 重新打乱，按住空格查看原图。

Buffer A–D 和 Image 的通道支持“后置相机 / 前置相机 · 实时视频”。选中后运行并授权，可用 `channel0(fragCoord / iResolution.xy)` 采样 iChannel0 的相机画面；Image 也可接入 Buffer 的输出继续处理。`iChannelResolution` 和 `iChannelTime` 提供视频尺寸和采集时间。同一股相机流可供多个 Buffer 共用，同一作品使用一个方向的相机。暂停、隐藏预览、切后台或退出时会停止采集，播放或返回预览后恢复；不采集麦克风，工程仅保存相机选择。Web 需 HTTPS 或 localhost，移动端使用原生相机。

语言菜单支持 WGSL / GLSL / HLSL / TypeScript / Slang，Image / Buffer / Sound 可以在五种语言之间互转。TypeScript 使用静态 GPU 数值子集；Slang 使用随包官方编译器。语法、离线资源与 Common 的转换范围见 [五种语言支持](docs/shader-languages.md)。手动切换会转换当前页签的最新代码，成功后一起更新语言和代码；失败或转换期间发生编辑时保留原内容，不再恢复旧草稿或填入模板。WGSL/GLSL Common 也可转换为 HLSL；单独 WGSL Common → GLSL 及 HLSL Common 的反向转换尚不支持，会提示原因。转换为 GLSL 或 HLSL 时，Common 保持独立，Pass 只保留引用；编译时链接当前 Common，并按内容和通道类型缓存派生库。修改 Common 后重新运行即可生效。HLSL 生成由随包 Naga 完成，再用 Slang 2026.19 验证并转换为运行用 WGSL，整个过程可离线进行。用法、入口与兼容范围见 [HLSL 语言支持](docs/hlsl-support.md)。

只有点击保存才进入“我的作品”。自动恢复草稿存放在独立文件里。教程示例返回时沿导航栈回到对应章节。原生教程按 12 个阶段组织 87 章，首页显示学习进度与继续学习入口；阶段卡片随可用宽度排列为 1–4 列，只展示当前阶段的章节，并支持跨阶段搜索。正文使用居中的阅读栏，分开呈现学习目标、核心表达式、分步讲解、动手实验与延伸阅读。

[iOS / Android 构建说明](docs/mobile-build.md) 包含 Mac 打包、Xcode 签名、Android 环境和设备验收清单。

## 验证

完整回归需要先执行根目录的 `npm ci`。移动端要求 Node.js 24.15 以上的 24.x 版本或 Node.js 26 及以上版本。构建命令会为 NativeScript 临时选择 npm 11.21.3，详情见[原生构建说明](docs/mobile-build.md)。

```sh
npm run typecheck
npm test
npm run check:boundaries
npm run test:shared:fresh
npm run test:shared-ui:fresh
npm run build
node web/test/recovery-browser.mjs
node web/test/product-p1-browser.mjs
SHADERLAB_TEST_UI=legacy node web/test/structs-browser.mjs
npm run test:shared-ui:browser
npm run test:shared-ui:performance
npm run test:browser
npm run bundle:android
npm run bundle:ios
npm run test:compiler -w ./mobile
```

bundle 命令验证平台 JavaScript、原生桥接引用和随包资源，不生成 APK / IPA。真正的原生编译需要对应 SDK。

原生应用额外带 `--shaderlab-p1-check` 可在同一隔离目录验证参数跨语言 GPU 像素、原生面板、预设/标签保存和实际 H.264 编码。

原生应用使用 `--shaderlab-ui-check` 启动时，在 `ShaderLab-G07` 隔离目录验收 GPU、文件存储、草稿、版本、撤销和查找替换，不改动用户作品。遇到模拟器 WebKit 的 WASM 崩溃时，可额外传 `--shaderlab-p0-fixture-compiler` 只验收原生交互与持久化；报告会明确标记转换器为 fixture，这种运行不代表真实编译器通过，真实转换需通过浏览器与真机另行验证。

2026-10-16 的 [GLSL 渲染修复验收](review/glsl-rendering-2026-10-16/verification.json) 覆盖结构体矩阵更新与包含 `continue` 的循环更新；G01 目录保留修复前的历史记录。

共享应用层的结构、异步取消与验收范围见 [G02 记录](review/m24-ui/g02/README.md) 和 [架构决策](docs/for-ai/adr/2026-10-16-g02-shared-application.md)。

G07 默认启用共享工程信息、设置和预览工具栏；WebComponent 与 NativeScript 使用同一页面定义，CodeMirror/TextView 和 GPU Canvas 保留平台实现。见 [G07 验证记录](review/m24-ui/g07/README.md) 与 [页面架构决策](docs/for-ai/adr/2026-10-17-g07-shared-editor-views.md)。当前使用 npm 发布的 UI 和仓内锁定的私有 Native 预览包，尚未达到完整发布验收条件。Web 可用 `?ui=legacy` 回退；原页面浏览器回归由 `test:browser` 显式运行 legacy 路径，同时先验证共享页面。

## 依赖与迁移

Web 和移动端共用 npm 发布的 `@haiyue/ui@0.6.0`。当前私有 `@haiyue/native@0.1.4-p1.9` 的 peer 仍固定为旧版 UI 和 Core。根目录为该适配器指定项目使用的 UI 0.6.0 和 Core 9.1.4。升级 Native 后，若它已声明兼容范围，可移除相应覆盖并运行 `npm ls @haiyue/ui @nativescript/core` 检查解析结果。

NativeScript CLI 9.1.1 仍调用 `require('simple-git').default(dir)`。本地私有工作区 `scripts/native-git-compat` 为上游 `simple-git@4.3.0` 补充这一导出。CLI 原生支持 v4 后，可一并移除该工作区和对应的 override，并运行 `node --test mobile/test/toolchain.test.mjs` 验证 Git 状态读取和原生样式解析。

产品构建不引用相邻仓库源码。Engine/UI 使用公开包导出。尚未公开发布的 Editor 基础包、Native 桥接以私有 tarball 固定在 vendor/，Native 包内 provenance.json 记录来源文件哈希。Webpack 固定在与 @nativescript/webpack 5.0.44 兼容的 5.111.1；Canvas 2.1.18 两处桥接补丁按原文件 SHA256 验证后应用。

迁移文件及资源哈希见 [docs/migration-manifest.json](docs/migration-manifest.json)。Editor 的旧源码已从工作区构建列表移除，原目录保留迁移说明；本地原始目录暂存于 Editor/.migration-backups/shaderEditor-20261016，便于恢复生成物。
