import AVFoundation
import SwiftUI
import UIKit
import VisionKit

/// Barcode-Scanner: VisionKit, wo verfügbar, sonst AVFoundation. Im Simulator
/// und ohne Kamerazugriff bleibt die manuelle Eingabe.
struct BarcodeScannerSheet: View {
    let onCode: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var manualCode = ""
    @State private var cameraDenied = false

    private var manualBarcode: String? { Identifiers.normalizeBarcode(manualCode) }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                scanner
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.black)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Barcode von Hand eingeben")
                        .font(.subheadline.weight(.medium))
                    HStack {
                        TextField("z. B. 7610200337450", text: $manualCode)
                            .keyboardType(.numberPad)
                            .textFieldStyle(.roundedBorder)
                            .accessibilityLabel("Barcode")
                        Button("Suchen") {
                            if let manualBarcode { onCode(manualBarcode) }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(manualBarcode == nil)
                    }
                }
                .padding(16)
                .background(.bar)
            }
            .navigationTitle("Barcode scannen")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
            }
            .task {
                let status = AVCaptureDevice.authorizationStatus(for: .video)
                if status == .notDetermined {
                    cameraDenied = !(await AVCaptureDevice.requestAccess(for: .video))
                } else {
                    cameraDenied = status != .authorized
                }
            }
        }
    }

    @ViewBuilder
    private var scanner: some View {
        #if targetEnvironment(simulator)
        hint("Im Simulator gibt es keine Kamera. Gib den Barcode unten von Hand ein.", systemImage: "desktopcomputer")
        #else
        if cameraDenied {
            VStack(spacing: 12) {
                hint("Ohne Kamerazugriff kann die App keine Barcodes scannen.", systemImage: "camera.fill")
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    Link("Einstellungen öffnen", destination: url)
                }
            }
        } else if DataScannerViewController.isSupported, DataScannerViewController.isAvailable {
            DataScannerRepresentable(onCode: onCode)
        } else {
            LegacyScannerRepresentable(onCode: onCode)
        }
        #endif
    }

    private func hint(_ text: String, systemImage: String) -> some View {
        VStack(spacing: 12) {
            Image(systemName: systemImage).font(.largeTitle)
            Text(text).multilineTextAlignment(.center)
        }
        .foregroundStyle(.white)
        .padding(32)
    }
}

/// VisionKit-Scanner (iOS 16+, Geräte mit Neural Engine).
private struct DataScannerRepresentable: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let controller = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.ean13, .ean8, .upce, .code128])],
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
            isHighlightingEnabled: true
        )
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {
        // Erst starten, wenn SwiftUI den Controller eingebunden hat.
        if !controller.isScanning {
            try? controller.startScanning()
        }
    }

    static func dismantleUIViewController(_ controller: DataScannerViewController, coordinator: Coordinator) {
        controller.stopScanning()
    }

    func makeCoordinator() -> Coordinator { Coordinator(onCode: onCode) }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        private let onCode: (String) -> Void
        private var delivered = false

        init(onCode: @escaping (String) -> Void) {
            self.onCode = onCode
        }

        func dataScanner(_ dataScanner: DataScannerViewController, didAdd addedItems: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !delivered else { return }
            for item in addedItems {
                if case .barcode(let barcode) = item, let value = barcode.payloadStringValue,
                   let normalized = Identifiers.normalizeBarcode(value) {
                    delivered = true
                    dataScanner.stopScanning()
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    onCode(normalized)
                    return
                }
            }
        }
    }
}

/// Rückfall auf AVFoundation für Geräte ohne VisionKit-Scanner.
private struct LegacyScannerRepresentable: UIViewControllerRepresentable {
    let onCode: (String) -> Void

    func makeUIViewController(context: Context) -> LegacyScannerController {
        LegacyScannerController(onCode: onCode)
    }

    func updateUIViewController(_ controller: LegacyScannerController, context: Context) {}
}

private final class LegacyScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let onCode: (String) -> Void
    private let session = AVCaptureSession()
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var delivered = false

    init(onCode: @escaping (String) -> Void) {
        self.onCode = onCode
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) wird nicht verwendet")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input)
        else { return }
        session.addInput(input)

        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { return }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        let wanted: [AVMetadataObject.ObjectType] = [.ean13, .ean8, .upce, .code128]
        output.metadataObjectTypes = wanted.filter { output.availableMetadataObjectTypes.contains($0) }

        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(layer)
        previewLayer = layer
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        let session = session
        DispatchQueue.global(qos: .userInitiated).async {
            if !session.isRunning { session.startRunning() }
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        let session = session
        DispatchQueue.global(qos: .userInitiated).async {
            if session.isRunning { session.stopRunning() }
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !delivered,
              let object = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              let value = object.stringValue,
              let normalized = Identifiers.normalizeBarcode(value)
        else { return }
        delivered = true
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        onCode(normalized)
    }
}
