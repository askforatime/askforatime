import XCTest
@testable import AskForATime

/// A bundled font that can't be found falls back to the system's without a word, so check here.
final class BrandTests: XCTestCase {
    func testDrawsWithTheBrandFonts() {
        XCTAssertEqual(Brand.bundled(Brand.headingFace, 16, 800)?.fontName, "Baloo2-ExtraBold")
        XCTAssertEqual(Brand.bundled(Brand.bodyFace, 16, 400)?.fontName, "Nunito-Regular")
        XCTAssertEqual(Brand.bundled(Brand.bodyFace, 16, 800)?.fontName, "Nunito-ExtraBold")
    }

    func testGoogleButtonHasItsOwnFontAndLogo() {
        XCTAssertEqual(UIFont(name: Brand.googleFace, size: 18)?.fontName, "GoogleSans-Medium")
        XCTAssertNotNil(UIImage(named: "GoogleG"))
    }
}
