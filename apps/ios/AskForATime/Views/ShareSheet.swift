import LinkPresentation
import SwiftUI
import UIKit

/// The system share sheet, so the owner sends from Messages, WhatsApp or mail in their own voice.
struct ShareSheet: UIViewControllerRepresentable {
    var outgoing: Outgoing

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [ShareItem(outgoing)], applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

/// The text to send, and a header with Tim and what it is. Plain text alone gets a generic icon.
final class ShareItem: NSObject, UIActivityItemSource {
    private let text: String
    private let header = LPLinkMetadata()

    @MainActor init(_ outgoing: Outgoing) {
        text = outgoing.text
        header.title = outgoing.title
        // The sheet shows this link's host under the title.
        header.originalURL = outgoing.url
        header.url = outgoing.url
        if let icon = Self.icon() { header.iconProvider = NSItemProvider(object: icon) }
    }

    func activityViewControllerPlaceholderItem(_ controller: UIActivityViewController) -> Any { text }

    func activityViewController(_ controller: UIActivityViewController,
                                itemForActivityType type: UIActivity.ActivityType?) -> Any? { text }

    func activityViewControllerLinkMetadata(_ controller: UIActivityViewController) -> LPLinkMetadata? { header }

    @MainActor static func icon() -> UIImage? {
        let renderer = ImageRenderer(content: Tim(mood: .asking, size: 104).frame(width: 120, height: 120).background(Brand.sky))
        renderer.scale = 3
        return renderer.uiImage
    }
}
