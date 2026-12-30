// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "FincoCore",
    platforms: [.iOS("18.0"), .macOS(.v14)],
    products: [.library(name: "FincoCore", targets: ["FincoCore"])],
    targets: [
        .target(name: "FincoCore"),
        .testTarget(name: "FincoCoreTests", dependencies: ["FincoCore"]),
    ]
)
