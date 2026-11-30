import CoreHaptics
import UIKit
import WebKit

/// The iPhone side of the panel's phone bridge (`window.Android` in PanelShim.js): a tap's haptic (readied when a
/// finger touches down, since the Taptic Engine falls idle within seconds and the first haptic after a pause lags), the
/// vibration pattern the panel plays when a session starts waiting or finishes, this phone's battery, and the
/// night screen's brightness.
final class DeviceBridge: NSObject, WKScriptMessageHandler {
    static let messageName = "phoneboxDevice"

    weak var webView: WKWebView?
    private let tap = UIImpactFeedbackGenerator(style: .light)
    private var engine: CHHapticEngine?
    /// The brightness the panel asked for (nil: the phone's own setting), and the screen and setting it replaced,
    /// kept so Forget and teardown can give the phone its own setting back after the web view is gone.
    private var requested: CGFloat?
    private var replaced: (screen: UIScreen, brightness: CGFloat)?
    private var observers: [NSObjectProtocol] = []

    override init() {
        super.init()
        UIDevice.current.isBatteryMonitoringEnabled = true
        let center = NotificationCenter.default
        for name in [UIDevice.batteryLevelDidChangeNotification, UIDevice.batteryStateDidChangeNotification] {
            observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.pushBattery()
            })
        }
        // The night screen's brightness belongs to the panel on screen: another app gets the phone's own back.
        observers.append(center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.restoreBrightness()
        })
        observers.append(center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.applyBrightness()
        })
    }

    deinit {
        observers.forEach(NotificationCenter.default.removeObserver)
        restoreBrightness()
    }

    /// The battery as `bridge.battery()` returns it on Android: `{"level":0…100 or -1,"plugged":bool}`.
    static func batteryJSON() -> String {
        let device = UIDevice.current
        let level = device.batteryLevel < 0 ? -1 : Int((device.batteryLevel * 100).rounded())
        let plugged = device.batteryState == .charging || device.batteryState == .full
        return "{\"level\":\(level),\"plugged\":\(plugged)}"
    }

    /// Sets the first battery reading before the panel's scripts run.
    static func batteryScript() -> String {
        "window.__phoneboxBattery = '\(batteryJSON())';"
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              let call = body["call"] as? String else { return }
        switch call {
        case "prepare":
            tap.prepare()
        case "haptic":
            tap.impactOccurred()
        case "buzz":
            buzz(body["pattern"] as? String ?? "")
        case "brightness":
            let value = (body["value"] as? Double) ?? -1
            requested = value >= 0 ? CGFloat(min(1, value)) : nil
            applyBrightness()
        default:
            return
        }
    }

    /// Plays an Android vibration pattern ("wait,on,off,on,…" in milliseconds) on the Taptic Engine.
    private func buzz(_ pattern: String) {
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return }
        let steps = pattern.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
        var events: [CHHapticEvent] = []
        var time = 0.0
        for (index, milliseconds) in steps.enumerated() {
            let seconds = max(0, milliseconds) / 1000
            if index % 2 == 1, seconds > 0 {
                events.append(CHHapticEvent(
                    eventType: .hapticContinuous,
                    parameters: [
                        CHHapticEventParameter(parameterID: .hapticIntensity, value: 1),
                        CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.4),
                    ],
                    relativeTime: time,
                    duration: seconds
                ))
            }
            time += seconds
        }
        guard !events.isEmpty else { return }
        do {
            let engine = try self.engine ?? CHHapticEngine()
            if self.engine == nil {
                engine.isAutoShutdownEnabled = true
                engine.resetHandler = { [weak self] in self?.engine = nil }
                self.engine = engine
            }
            try engine.start()
            try engine.makePlayer(with: CHHapticPattern(events: events, parameters: [])).start(atTime: CHHapticTimeImmediate)
        } catch {
            print("[device] buzz failed: \(error)")
        }
    }

    private func pushBattery() {
        webView?.evaluateJavaScript(Self.batteryScript())
    }

    private var screen: UIScreen? { webView?.window?.windowScene?.screen }

    private func applyBrightness() {
        guard let screen else { return }
        if let requested {
            if replaced == nil { replaced = (screen, screen.brightness) }
            screen.brightness = requested
        } else {
            restoreBrightness()
        }
    }

    private func restoreBrightness() {
        guard let replaced else { return }
        replaced.screen.brightness = replaced.brightness
        self.replaced = nil
    }
}
