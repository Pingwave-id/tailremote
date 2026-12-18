import AVFoundation
import SwiftUI
import UIKit

struct QRScannerScreen: View {
    @Environment(\.dismiss) private var dismiss
    let onCode: (String) -> Bool
    @State private var cameraState: CameraState = .checking
    @State private var message: String?

    private enum CameraState: Equatable {
        case checking
        case ready
        case denied
        case unavailable
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if cameraState == .ready {
                ScannerViewControllerRepresentable { code in
                    if onCode(code) {
                        return true
                    }
                    message = "Not a TailRemote address."
                    return false
                }
                .ignoresSafeArea()
            }
            VStack(spacing: 0) {
                HStack {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.headline)
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(.black.opacity(0.55), in: Circle())
                    }
                    .accessibilityLabel("Close")
                    Spacer()
                }
                Spacer()
                switch cameraState {
                case .checking:
                    ProgressView()
                        .tint(.white)
                case .denied, .unavailable:
                    VStack(spacing: 12) {
                        Image(systemName: "camera.fill")
                            .font(.largeTitle)
                        Text(cameraState == .denied ? "Allow camera access to scan QR codes." : "No camera available on this device.")
                            .multilineTextAlignment(.center)
                        if cameraState == .denied {
                            Button("Open Settings") {
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    UIApplication.shared.open(url)
                                }
                            }
                            .buttonStyle(.borderedProminent)
                        }
                    }
                    .foregroundStyle(.white)
                    .padding(24)
                case .ready:
                    Text(message ?? "Scan the QR code shown in TailRemote")
                        .font(.footnote)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(.black.opacity(0.6), in: Capsule())
                        .padding(.bottom, 28)
                }
            }
            .padding()
        }
        .preferredColorScheme(.dark)
        .onAppear(perform: prepareCamera)
    }

    private func prepareCamera() {
        guard cameraState == .checking else { return }
        let update: (CameraState) -> Void = { state in
            DispatchQueue.main.async {
                cameraState = state
            }
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            update(AVCaptureDevice.default(for: .video) == nil ? .unavailable : .ready)
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                if granted {
                    update(AVCaptureDevice.default(for: .video) == nil ? .unavailable : .ready)
                } else {
                    update(.denied)
                }
            }
        default:
            update(.denied)
        }
    }
}

private struct ScannerViewControllerRepresentable: UIViewControllerRepresentable {
    let onCode: (String) -> Bool

    func makeUIViewController(context: Context) -> ScannerViewController {
        let controller = ScannerViewController()
        controller.onCode = onCode
        return controller
    }

    func updateUIViewController(_ uiViewController: ScannerViewController, context: Context) {
        uiViewController.onCode = onCode
    }
}

private final class ScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Bool)?

    private let session = AVCaptureSession()
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var isConfigured = false
    private var isFinishing = false
    private var lastRejected: (code: String, date: Date)?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        configureSession()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        startSession()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        stopSession()
    }

    private func configureSession() {
        guard !isConfigured,
              let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else { return }
        session.beginConfiguration()
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        if session.canAddOutput(output) {
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            if output.availableMetadataObjectTypes.contains(.qr) {
                output.metadataObjectTypes = [.qr]
            }
        }
        session.commitConfiguration()
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.addSublayer(layer)
        previewLayer = layer
        isConfigured = true
    }

    private func startSession() {
        guard isConfigured, !session.isRunning else { return }
        let session = self.session
        DispatchQueue.global(qos: .userInitiated).async {
            session.startRunning()
        }
    }

    private func stopSession() {
        guard session.isRunning else { return }
        let session = self.session
        DispatchQueue.global(qos: .userInitiated).async {
            session.stopRunning()
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !isFinishing,
              let object = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              object.type == .qr,
              let code = object.stringValue else { return }
        if let last = lastRejected, last.code == code, Date().timeIntervalSince(last.date) < 1.5 {
            return
        }
        if onCode?(code) == true {
            isFinishing = true
            stopSession()
        } else {
            lastRejected = (code, Date())
        }
    }
}
