import SwiftUI
import WidgetKit
import UIKit

private struct Snapshot: TimelineEntry {
    let date: Date
    let image: UIImage?
}

private struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Snapshot { Snapshot(date: Date(), image: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Snapshot) -> Void) {
        completion(load())
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Snapshot>) -> Void) {
        let entry = load()
        completion(Timeline(entries: [entry], policy: .after(entry.date.addingTimeInterval(30 * 60))))
    }
    private func load() -> Snapshot {
        let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.studio.haiyue.shaderlab")
        let image = folder.flatMap { UIImage(contentsOfFile: $0.appendingPathComponent("snapshot.png").path) }
        return Snapshot(date: Date(), image: image)
    }
}

private struct Artwork: View {
    let entry: Snapshot
    var body: some View {
        if #available(iOS 17.0, *) {
            content.containerBackground(for: .widget) { Color.black }
        } else {
            content.background(Color.black)
        }
    }
    private var content: some View {
        GeometryReader { proxy in
            ZStack(alignment: .bottomLeading) {
                LinearGradient(colors: [.indigo,.black],startPoint: .topLeading,endPoint: .bottomTrailing)
                if let image = entry.image {
                    Image(uiImage: image)
                        .resizable().scaledToFill()
                        .frame(width: proxy.size.width,height: proxy.size.height)
                        .clipped().privacySensitive()
                        .accessibilityLabel("ShaderLab 作品快照")
                }
                Text("ShaderLab").font(.caption.bold()).foregroundColor(.white)
                    .padding(6).background(.black.opacity(0.6),in: Capsule()).padding(8)
            }
        }
    }
}

@main
struct ShaderLabWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "studio.haiyue.shaderlab.snapshot", provider: Provider()) {
            Artwork(entry: $0)
        }
        .configurationDisplayName("ShaderLab")
        .description("在 ShaderLab 的作品操作中选择一张预览快照。")
        .supportedFamilies([.systemSmall,.systemMedium,.systemLarge])
    }
}
