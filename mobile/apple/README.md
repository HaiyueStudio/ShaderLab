# ShaderLab 的 iOS 扩展

NativeScript 的 iOS 构建会使用 `mobile/src/platform/launch.ios.ts`。它处理系统打开的 `.hyshader`、主屏幕长按菜单、作品名称索引、编辑器拖放和快捷指令请求。Spotlight 默认关闭，可在作品库中开启。当前工程没有自动添加 Swift 源码、扩展 target、签名或 App Groups 配置。

## 在 Mac 上接入

先按项目现有流程生成 iOS 工程，用 Xcode 打开工作区。在 NativeScript 重新生成平台目录后，检查下列设置是否保留。建议把可重复的配置保存在版本管理中的构建脚本或项目模板里。

1. 把 [ShaderLabAction.swift](ShaderLabAction.swift) 加入主 App 的 Compile Sources。只勾选主 App target。快捷指令使用 iOS 16 及以上的 App Intents。执行时会把 `new` 或 `learn` 存入主 App 的 UserDefaults 并发送通知。App 启动或返回前台时也会检查这个值。
2. 为桌面小组件创建 Widget Extension，部署版本选择 iOS 15 或更高。使用支持 iOS 17 SDK 的 Xcode。把 [ShaderLabWidget.swift](ShaderLabWidget.swift) 只加入扩展 target，移除模板生成的重复入口，确保该扩展只有一个 `@main`。在主 App 的构建阶段确认嵌入扩展。
3. 需要小组件时，在主 App 和扩展的 Signing & Capabilities 中启用相同的 App Group。默认标识为 `group.studio.haiyue.shaderlab`。如果所用开发者账户需要其他标识，同步调整 Swift 小组件和 `launch.ios.ts` 中的两处配置，并为两个 target 配置相应的签名。
4. 在真机上检查系统「快捷指令」与桌面组件列表。仅执行 webpack 打包不会编译 Swift 或安装扩展。没有可访问的共享容器时，App 隐藏更新及清除桌面快照的操作。

## 真机验收

- 完全退出 App 后，在「文件」打开一个 `.hyshader`，确认显示源代码，手动运行后可另存。已打开其他工程时再次发起请求，确认原编辑内容保留，返回作品库后继续打开。
- 在 iPad 分屏下分别拖入图片、GLB 和工程。验证取消、更换贴图、无效模型提示和离开编辑器后的回调处理。用 Pencil 改变笔压、倾角并抬笔，检查 `iPencil` 清零。
- 开启 Spotlight，保存、改名、移入回收站后分别搜索。关闭后确认本 App 的索引被清除。再分别从桌面长按菜单、快捷指令冷启动和前台启动，确认每个请求只执行一次。
- 在「作品操作」中更新桌面快照，确认组件显示所选 Image 画面。清除快照后检查占位图。组件只读取共享容器内的 `snapshot.png`，不运行着色器。它请求约 30 分钟后更新，实际时间由系统决定。删除作品不会自动清除已选快照。
- 用「整库备份」把文件保存到 iCloud Drive，在另一设备从工程包恢复，核对草稿、场景附件、历史和回收站。该流程需要用户选择文件。
