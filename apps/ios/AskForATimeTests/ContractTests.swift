import XCTest
@testable import AskForATime

/// The answers in apps/contract are checked against the real service by test/hosted.test.js.
/// Here the app proves it reads them.
final class ContractTests: XCTestCase {
    private func fixture(_ name: String) throws -> Data {
        let bundle = Bundle(for: ContractTests.self)
        let url = try XCTUnwrap(
            bundle.url(forResource: name, withExtension: "json", subdirectory: "contract")
                ?? bundle.url(forResource: name, withExtension: "json"),
            "missing fixture \(name)")
        return try Data(contentsOf: url)
    }

    func testReadsTheAccount() throws {
        let me = try JSONDecoder.service.decode(Me.self, from: fixture("app-me"))
        XCTAssertEqual(me.name, "sam")
        XCTAssertEqual(me.settings.days.first, "mon")
        XCTAssertEqual(me.devices.first?.thisDevice, true)
        XCTAssertNotNil(me.plan.renews)
    }

    func testReadsASignIn() throws {
        let signedIn = try JSONDecoder.service.decode(SignedIn.self, from: fixture("app-token"))
        XCTAssertTrue(signedIn.deviceKey.hasPrefix("d1."))
        XCTAssertEqual(signedIn.link.host(), "sam.askforatime.com")
    }

    func testReadsARefusal() throws {
        let body = try JSONDecoder.service.decode(APIErrorBody.self, from: fixture("app-error"))
        XCTAssertEqual(body.error.code, "unauthenticated")
    }

    func testWritesHoursTheWayTheServiceReadsThem() throws {
        let hours = Hours(zone: "Europe/Paris", days: ["mon"], start: "08:00", end: "12:00", lengths: [60])
        let json = try XCTUnwrap(String(data: JSONEncoder.service.encode(hours), encoding: .utf8))
        XCTAssertTrue(json.contains("\"lengths\":[60]"))
    }
}

final class SuggestionTests: XCTestCase {
    private func at(_ text: String) -> Date { ISO8601.plain.date(from: text)! }
    private func slot(_ text: String) -> Slot { Slot(start: at(text), end: at(text).addingTimeInterval(1800)) }

    func testSpreadsTheFirstTimesAcrossDays() {
        let zone = TimeZone(identifier: "UTC")!
        let slots = [
            slot("2027-01-04T09:00:00Z"), slot("2027-01-04T10:00:00Z"), slot("2027-01-04T11:00:00Z"),
            slot("2027-01-05T09:00:00Z"), slot("2027-01-06T14:00:00Z"), slot("2027-01-06T15:00:00Z"),
        ]
        let ordered = Suggestions.order(slots, zone: zone)
        XCTAssertEqual(Suggestions.page(ordered, 0).map(\.start),
                       [at("2027-01-04T09:00:00Z"), at("2027-01-05T09:00:00Z"), at("2027-01-06T14:00:00Z")])
        XCTAssertEqual(Suggestions.page(ordered, 1).map(\.start),
                       [at("2027-01-04T10:00:00Z"), at("2027-01-04T11:00:00Z"), at("2027-01-06T15:00:00Z")])
        XCTAssertTrue(Suggestions.page(ordered, 2).isEmpty)
    }

    func testPKCEChallengeMatchesTheServer() {
        // RFC 7636 appendix B.
        XCTAssertEqual(PKCE.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
                       "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    }
}
