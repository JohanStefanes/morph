import Carbon
import AppKit

/// Registers a global hotkey via the Carbon HotKey API. This does not
/// require Accessibility permission, unlike CGEventTap-based approaches.
@MainActor
final class HotKey {
    /// Human-readable description of whichever combo actually got
    /// registered, for display in the menu.
    private(set) var description: String = ""

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandler: EventHandlerRef?
    private let action: () -> Void

    private static let signature: OSType = 0x4D4F5250 // 'MORP'
    private static let hotKeyID = UInt32(1)

    init(action: @escaping () -> Void) {
        self.action = action
        register()
    }

    // Note: no explicit teardown in `deinit` — `HotKey` lives for the whole
    // app lifetime and the OS reclaims the Carbon handler/hotkey on exit.

    private func register() {
        installHandlerIfNeeded()

        // Try Option+Space first, then fall back to Control+Option+Space.
        let optionSpace = (keyCode: UInt32(kVK_Space), modifiers: UInt32(optionKey), label: "\u{2325}Space")
        let controlOptionSpace = (keyCode: UInt32(kVK_Space), modifiers: UInt32(optionKey | controlKey), label: "\u{2303}\u{2325}Space")

        if tryRegister(optionSpace.keyCode, optionSpace.modifiers) {
            description = optionSpace.label
        } else if tryRegister(controlOptionSpace.keyCode, controlOptionSpace.modifiers) {
            description = controlOptionSpace.label
        } else {
            description = "unavailable"
            NSLog("Morph: could not register any global hotkey")
        }
    }

    private func tryRegister(_ keyCode: UInt32, _ modifiers: UInt32) -> Bool {
        var ref: EventHotKeyRef?
        let id = EventHotKeyID(signature: Self.signature, id: Self.hotKeyID)
        let status = RegisterEventHotKey(keyCode, modifiers, id, GetApplicationEventTarget(), 0, &ref)
        if status == noErr {
            hotKeyRef = ref
            return true
        }
        return false
    }

    private func installHandlerIfNeeded() {
        guard eventHandler == nil else { return }
        var eventType = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let callback: EventHandlerUPP = { _, eventRef, userData in
            guard let userData, let eventRef else { return noErr }
            var hkID = EventHotKeyID()
            GetEventParameter(eventRef, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &hkID)
            if hkID.id == HotKey.hotKeyID {
                let hotKey = Unmanaged<HotKey>.fromOpaque(userData).takeUnretainedValue()
                Task { @MainActor in hotKey.action() }
            }
            return noErr
        }
        let selfPtr = Unmanaged.passUnretained(self).toOpaque()
        InstallEventHandler(GetApplicationEventTarget(), callback, 1, &eventType, selfPtr, &eventHandler)
    }
}
