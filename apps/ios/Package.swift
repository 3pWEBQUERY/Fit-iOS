// swift-tools-version: 5.10
//
// Nur für Tests der plattformunabhängigen App-Logik ohne Xcode
// (`swift test` unter macOS oder Linux). Die App selbst wird über
// `project.yml` (XcodeGen) gebaut und kompiliert dieselben Dateien direkt.

import PackageDescription

let package = Package(
    name: "FitCore",
    defaultLocalization: "de",
    platforms: [.iOS(.v17), .macOS(.v14)],
    targets: [
        .target(
            name: "FitCore",
            path: "Fit",
            sources: ["Models/Domain", "Models/Sync", "Services/Core"]
        ),
        .testTarget(
            name: "FitCoreTests",
            dependencies: ["FitCore"],
            path: "FitTests",
            sources: ["Core"],
            resources: [.copy("Fixtures")]
        ),
    ]
)
