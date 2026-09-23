// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Morph",
    platforms: [
        .macOS(.v14)
    ],
    targets: [
        .executableTarget(
            name: "Morph",
            path: "Sources/Morph"
        )
    ]
)
