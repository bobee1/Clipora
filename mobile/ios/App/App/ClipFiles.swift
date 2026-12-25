import UIKit
import WebKit
import Capacitor

/// Clipora for iPhone and iPad (step 142): Capacitor's view controller, with Clipora's file plugin. The editor is the
/// same as the website, served from the app's own files, so it opens and edits offline.
class ClipViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ClipFilesPlugin())
        view.backgroundColor = UIColor(red: 0x10 / 255.0, green: 0x11 / 255.0, blue: 0x15 / 255.0, alpha: 1)
        webView?.isOpaque = false
        webView?.backgroundColor = view.backgroundColor
        #if DEBUG
        SelfCheck.startIfAsked(self)
        #endif
    }
}

/// Saving and sharing what Clipora makes. A WKWebView can't save a download made in the page, so the page sends the
/// file here in pieces (begin, append, then save or share). save puts it in the app's Documents folder, which the
/// Files app shows as On My iPhone (or iPad) > Clipora; share opens the share sheet. Files wait in the app's
/// temporary folder until then, and are cleared when the app starts.
@objc(ClipFilesPlugin)
public class ClipFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ClipFilesPlugin"
    public let jsName = "ClipFiles"
    public let pluginMethods: [CAPPluginMethod] = {
        var m: [CAPPluginMethod?] = [
            CAPPluginMethod(name: "begin", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "append", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise)
        ]
        #if DEBUG
        m += [
            CAPPluginMethod(name: "report", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "presented", returnType: CAPPluginReturnPromise),
            CAPPluginMethod(name: "dismissPresented", returnType: CAPPluginReturnPromise)
        ]
        #endif
        return m.compactMap { $0 }
    }()

    private let fm = FileManager.default
    private var exportsDir: URL { fm.temporaryDirectory.appendingPathComponent("exports", isDirectory: true) }
    private var documents: URL { fm.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    override public func load() {
        try? fm.removeItem(at: exportsDir)
    }

    /// A plain file name: no folders, nothing the Files app won't take.
    static func safeName(_ name: String?) -> String {
        var n = (name ?? "").components(separatedBy: CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)).joined(separator: "_")
        n = n.trimmingCharacters(in: .whitespaces)
        if n.isEmpty || n == "." || n == ".." || n.hasPrefix(".") { n = "Clipora file" + n }
        return n.count > 120 ? String(n.suffix(120)) : n
    }

    private func file(_ call: CAPPluginCall) -> URL? {
        let id = call.getString("id") ?? ""
        guard id.range(of: "^[0-9a-f-]{36}$", options: .regularExpression) != nil else { return nil }
        let dir = exportsDir.appendingPathComponent(id, isDirectory: true)
        guard let list = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil), list.count == 1 else { return nil }
        return list[0]
    }

    @objc func begin(_ call: CAPPluginCall) {
        let id = UUID().uuidString.lowercased()
        let dir = exportsDir.appendingPathComponent(id, isDirectory: true)
        do {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            guard fm.createFile(atPath: dir.appendingPathComponent(Self.safeName(call.getString("name"))).path, contents: nil) else {
                throw CocoaError(.fileWriteUnknown)
            }
            call.resolve(["id": id])
        } catch {
            call.reject("Couldn't make room for the file.")
        }
    }

    @objc func append(_ call: CAPPluginCall) {
        guard let f = file(call), let text = call.getString("data"), let data = Data(base64Encoded: text) else {
            call.reject("That file is gone.")
            return
        }
        do {
            let h = try FileHandle(forWritingTo: f)
            defer { try? h.close() }
            try h.seekToEnd()
            try h.write(contentsOf: data)
            let size = (try? fm.attributesOfItem(atPath: f.path))?[.size] as? Int ?? 0
            call.resolve(["size": size])
        } catch {
            call.reject("Couldn't write the file: \(error.localizedDescription)")
        }
    }

    /// Moves the file into Documents (Files > On My iPhone > Clipora), adding " 2", " 3"... if the name is taken.
    @objc func save(_ call: CAPPluginCall) {
        guard let f = file(call) else {
            call.reject("That file is gone.")
            return
        }
        let base = f.deletingPathExtension().lastPathComponent
        let ext = f.pathExtension
        var dest = documents.appendingPathComponent(f.lastPathComponent)
        var n = 2
        while fm.fileExists(atPath: dest.path) {
            dest = documents.appendingPathComponent(ext.isEmpty ? "\(base) \(n)" : "\(base) \(n).\(ext)")
            n += 1
        }
        do {
            try fm.moveItem(at: f, to: dest)
            try? fm.removeItem(at: f.deletingLastPathComponent())
            call.resolve(["folder": "Clipora", "name": dest.lastPathComponent])
        } catch {
            call.reject("Couldn't save the file: \(error.localizedDescription)")
        }
    }

    /// Opens the share sheet with the file. The file stays in the temporary folder until the app next starts.
    @objc func share(_ call: CAPPluginCall) {
        guard let f = file(call) else {
            call.reject("That file is gone.")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let vc = self?.bridge?.viewController else {
                call.reject("The share sheet couldn't open.")
                return
            }
            let sheet = UIActivityViewController(activityItems: [f], applicationActivities: nil)
            if let pop = sheet.popoverPresentationController { // iPad: the sheet points at the middle of the screen
                pop.sourceView = vc.view
                pop.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 1, height: 1)
                pop.permittedArrowDirections = []
            }
            vc.present(sheet, animated: true) { call.resolve() }
        }
    }

    /// The app's version and the system's, for Settings > App.
    @objc func info(_ call: CAPPluginCall) {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
        DispatchQueue.main.async {
            #if DEBUG
            let build = "test"
            #else
            let build = "release"
            #endif
            call.resolve(["version": version, "ios": UIDevice.current.systemVersion, "device": UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone", "build": build])
        }
    }

    @objc func discard(_ call: CAPPluginCall) {
        if let f = file(call) { try? fm.removeItem(at: f.deletingLastPathComponent()) }
        call.resolve()
    }

    #if DEBUG
    // For the self-check only (test builds): its lines, what is on screen, and closing it.
    @objc func report(_ call: CAPPluginCall) {
        SelfCheck.write(call.getString("line") ?? "")
        call.resolve()
    }

    @objc func presented(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            let p = self?.bridge?.viewController?.presentedViewController
            call.resolve(["name": p.map { String(describing: type(of: $0)) } ?? ""])
        }
    }

    @objc func dismissPresented(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.bridge?.viewController?.presentedViewController?.dismiss(animated: false) { call.resolve() } ?? call.resolve()
        }
    }
    #endif
}

#if DEBUG
/// The check that GitHub runs on the simulator (step 142). With CLIPORA_SELFCHECK=1 in the environment, a test build
/// runs Library/selfcheck.js (copied there by the check) in the page once it has loaded, and writes the lines it
/// reports to Library/selfcheck.log. Release builds have none of this.
enum SelfCheck {
    static var library: URL { FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0] }
    static var log: URL { library.appendingPathComponent("selfcheck.log") }

    static func write(_ line: String) {
        let data = Data((line + "\n").utf8)
        if let h = try? FileHandle(forWritingTo: log) {
            try? h.seekToEnd()
            try? h.write(contentsOf: data)
            try? h.close()
        } else {
            try? data.write(to: log)
        }
    }

    static func startIfAsked(_ vc: CAPBridgeViewController) {
        guard ProcessInfo.processInfo.environment["CLIPORA_SELFCHECK"] == "1",
              let script = try? String(contentsOf: library.appendingPathComponent("selfcheck.js"), encoding: .utf8) else { return }
        try? FileManager.default.removeItem(at: log)
        write("note: self-check started")
        func tryRun(_ left: Int) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                guard let web = vc.webView else { return }
                web.evaluateJavaScript("document.readyState === 'complete' && !!window.Capacitor") { r, _ in
                    if (r as? Bool) == true {
                        web.evaluateJavaScript(script) { _, _ in }
                    } else if left > 0 {
                        tryRun(left - 1)
                    } else {
                        write("FAIL the page didn't load within 120 s")
                        write("DONE")
                    }
                }
            }
        }
        tryRun(120)
    }
}
#endif
