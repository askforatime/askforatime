import XCTest
@testable import AskForATime

/// What the built app tells the App Store. A file left out of the target fails here, not at upload.
final class StoreAnswersTests: XCTestCase {
    private let app = Bundle(for: AppModel.self)

    func testItUsesOnlyExemptEncryption() {
        XCTAssertEqual(app.object(forInfoDictionaryKey: "ITSAppUsesNonExemptEncryption") as? Bool, false)
    }

    /// An iPad app that shares its screen must turn every way, or the upload is refused.
    func testItTurnsEveryWayOnAniPad() throws {
        let plist = try Data(contentsOf: app.bundleURL.appending(path: "Info.plist"))
        let info = try XCTUnwrap(PropertyListSerialization.propertyList(from: plist, format: nil) as? [String: Any])
        XCTAssertEqual(Set(info["UISupportedInterfaceOrientations~ipad"] as? [String] ?? []),
                       ["UIInterfaceOrientationPortrait", "UIInterfaceOrientationPortraitUpsideDown",
                        "UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"])
    }

    func testThePrivacyManifestIsInTheApp() throws {
        let file = try XCTUnwrap(app.url(forResource: "PrivacyInfo", withExtension: "xcprivacy"))
        let manifest = try XCTUnwrap(PropertyListSerialization.propertyList(from: Data(contentsOf: file), format: nil) as? [String: Any])
        XCTAssertEqual(manifest["NSPrivacyTracking"] as? Bool, false)
        XCTAssertEqual((manifest["NSPrivacyTrackingDomains"] as? [String])?.count, 0)
        XCTAssertEqual((manifest["NSPrivacyAccessedAPITypes"] as? [Any])?.count, 0)
        // Keep these in step with "What we collect" in docs/legal/privacy.md.
        let collected = try XCTUnwrap(manifest["NSPrivacyCollectedDataTypes"] as? [[String: Any]])
        XCTAssertEqual(Set(collected.compactMap { $0["NSPrivacyCollectedDataType"] as? String }),
                       ["NSPrivacyCollectedDataTypeEmailAddress", "NSPrivacyCollectedDataTypeName",
                        "NSPrivacyCollectedDataTypeUserID", "NSPrivacyCollectedDataTypeOtherUserContent",
                        "NSPrivacyCollectedDataTypeOtherDataTypes"])
        for type in collected {
            XCTAssertEqual(type["NSPrivacyCollectedDataTypeLinked"] as? Bool, true)
            XCTAssertEqual(type["NSPrivacyCollectedDataTypeTracking"] as? Bool, false)
            XCTAssertEqual(type["NSPrivacyCollectedDataTypePurposes"] as? [String],
                           ["NSPrivacyCollectedDataTypePurposeAppFunctionality"])
        }
    }
}
