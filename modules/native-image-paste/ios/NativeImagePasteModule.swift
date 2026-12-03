import ExpoModulesCore
import UIKit

private final class NativeImagePasteBridge {
  static let shared = NativeImagePasteBridge()

  var enabled = false
  var onImagePasted: (([String: Any]) -> Void)?
  private var installed = false

  func installIfNeeded() {
    guard !installed else { return }
    guard let rctTextViewClass: AnyClass = NSClassFromString("RCTUITextView") else { return }
    installed = true

    swizzle(
      on: rctTextViewClass,
      original: #selector(UIResponder.canPerformAction(_:withSender:)),
      replacement: #selector(UITextView.nizek_canPerformAction(_:withSender:))
    )
    swizzle(
      on: rctTextViewClass,
      original: #selector(UIResponderStandardEditActions.paste(_:)),
      replacement: #selector(UITextView.nizek_paste(_:))
    )
  }

  private func swizzle(on cls: AnyClass, original: Selector, replacement: Selector) {
    guard
      let originalMethod = class_getInstanceMethod(cls, original),
      let replacementMethod = class_getInstanceMethod(UITextView.self, replacement)
    else {
      return
    }

    // Add the replacement method directly onto RCTUITextView first so we only
    // exchange implementations on RCTUITextView and never mutate plain UITextView.
    let added = class_addMethod(
      cls,
      replacement,
      method_getImplementation(replacementMethod),
      method_getTypeEncoding(replacementMethod)
    )
    guard let targetReplacement = added ? class_getInstanceMethod(cls, replacement) : replacementMethod else {
      return
    }
    method_exchangeImplementations(originalMethod, targetReplacement)
  }

  func emitPastedImages(_ images: [UIImage]) {
    guard let emit = onImagePasted else { return }
    let cacheDir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    let pasteDir = cacheDir.appendingPathComponent("paste", isDirectory: true)
    try? FileManager.default.createDirectory(at: pasteDir, withIntermediateDirectories: true)

    DispatchQueue.global(qos: .userInitiated).async {
      for image in images {
        let data: Data
        let ext: String
        let mimeType: String
        if let png = image.pngData() {
          data = png
          ext = "png"
          mimeType = "image/png"
        } else if let jpg = image.jpegData(compressionQuality: 0.9) {
          data = jpg
          ext = "jpg"
          mimeType = "image/jpeg"
        } else {
          continue
        }

        let name = "pasted-\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(6)).\(ext)"
        let fileURL = pasteDir.appendingPathComponent(name)
        do {
          try data.write(to: fileURL, options: .atomic)
          let payload: [String: Any] = [
            "uri": fileURL.absoluteString,
            "name": name,
            "mimeType": mimeType,
            "size": data.count,
            "width": Int(image.size.width * image.scale),
            "height": Int(image.size.height * image.scale),
          ]
          DispatchQueue.main.async {
            emit(payload)
          }
        } catch {
          continue
        }
      }
    }
  }
}

extension UITextView {
  @objc func nizek_canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    if NativeImagePasteBridge.shared.enabled,
       action == #selector(UIResponderStandardEditActions.paste(_:)),
       UIPasteboard.general.hasImages {
      return true
    }
    return nizek_canPerformAction(action, withSender: sender)
  }

  @objc func nizek_paste(_ sender: Any?) {
    if NativeImagePasteBridge.shared.enabled,
       UIPasteboard.general.hasImages,
       !UIPasteboard.general.hasStrings {
      let images = UIPasteboard.general.images ?? []
      if !images.isEmpty {
        NativeImagePasteBridge.shared.emitPastedImages(images)
        return
      }
    }
    nizek_paste(sender)
  }
}

public final class NativeImagePasteModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NativeImagePaste")

    Events("onImagePasted")

    OnStartObserving {
      DispatchQueue.main.async {
        NativeImagePasteBridge.shared.installIfNeeded()
        NativeImagePasteBridge.shared.enabled = true
        NativeImagePasteBridge.shared.onImagePasted = { [weak self] payload in
          self?.sendEvent("onImagePasted", payload)
        }
      }
    }

    OnStopObserving {
      DispatchQueue.main.async {
        NativeImagePasteBridge.shared.enabled = false
        NativeImagePasteBridge.shared.onImagePasted = nil
      }
    }
  }
}
