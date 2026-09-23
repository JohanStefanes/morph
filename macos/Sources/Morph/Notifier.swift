import Foundation
import UserNotifications

/// Native notifications for alerts the web page raises (reminders, timers). The page's own
/// Notification API isn't available inside WKWebView, and the panel is usually hidden.
@MainActor
enum Notifier {
    private static var authorized = false

    static func post(title: String, body: String) {
        if authorized { return deliver(title: title, body: body) }
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { granted, _ in
            Task { @MainActor in
                authorized = granted
                if granted { deliver(title: title, body: body) }
            }
        }
    }

    private static func deliver(title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }
}
