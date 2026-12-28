import AppIntents
import Foundation
import WidgetKit

// Add to ShaderLab (host app target). The optional widget has its own target.
@available(iOS 16.0, *)
struct ShaderLabAction: AppIntent {
    static let title: LocalizedStringResource = "打开 ShaderLab"
    static let description = IntentDescription("新建着色器或打开教程。")
    static var openAppWhenRun: Bool { true }

    @Parameter(title: "操作")
    var destination: ShaderDestination

    @MainActor
    func perform() async throws -> some IntentResult {
        UserDefaults.standard.set(destination.rawValue, forKey: "studio.shaderlab.pendingIntent")
        NotificationCenter.default.post(name: Notification.Name("ShaderLabIntentReady"), object: nil)
        return .result()
    }
}

@available(iOS 16.0, *)
enum ShaderDestination: String, AppEnum {
    case new, learn
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "操作")
    static let caseDisplayRepresentations: [ShaderDestination: DisplayRepresentation] = [
        .new: "新建 Shader", .learn: "继续学习"
    ]
}

@available(iOS 16.0, *)
struct ShaderLabShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: ShaderLabAction(),
                    phrases: ["在 \(.applicationName) 中\(.$destination)"],
                    shortTitle: "ShaderLab 创作与学习",
                    systemImageName: "wand.and.stars")
    }
}
