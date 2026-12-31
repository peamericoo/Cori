import XCTest
@testable import Cori

final class AgendaTests: XCTestCase {
    func testOffsetAndFraction() throws {
        let payload = """
        {"patient_id":"a","patient_name":"Teste","practice_name":"Consultório",
         "timezone":"America/Sao_Paulo","push_enabled":false,"notifications":[],
         "sessions":[
           {"id":"1","scheduled_start_at":"2026-08-05T12:30:00.000001Z",
            "scheduled_end_at":"2026-08-05T13:20:00Z","updated_at":"2026-08-05T12:00:00.123456Z","status":"scheduled","location_mode":"online"},
           {"id":"2","scheduled_start_at":"2026-08-05T09:30:00-03:00",
            "scheduled_end_at":"2026-08-05T10:20:00-03:00","updated_at":"2026-08-05T12:00:00Z","status":"canceled","location_mode":"presential"}]}
        """
        let home = try CoriJSON.decode(Home.self, Data(payload.utf8))
        XCTAssertEqual(home.upcoming(at: .distantPast).map(\.id), ["1"])
        XCTAssertEqual(home.sessions.first?.start.formatted(in: home.zone, timeOnly: true), "09:30")
        XCTAssertTrue(home.upcoming(at: .distantFuture).isEmpty)
        XCTAssertEqual(home.sessions.first?.updatedAt, "2026-08-05T12:00:00.123456Z")
    }

    func testKeychainRoundtripAndRemovalOnFreshSimulator() throws {
        let vault = Vault()
        guard try vault.read() == nil else {
            XCTFail("Este teste exige um simulador sem sessão prévia.")
            return
        }
        defer { try? vault.clear() }
        try vault.save("synthetic-session-only")
        XCTAssertEqual(try Vault().read(), "synthetic-session-only")
        try vault.clear()
        XCTAssertNil(try Vault().read())
    }

    func testGuideMapsSavedStepToTabAndSupportsSkippingAndReplay() {
        XCTAssertEqual((0..<guide.count).map { GuideStep($0).tab }, [0, 0, 1, 2, 3])
        XCTAssertEqual(GuideStep(guide.count).tab, 0)
        XCTAssertEqual(GuideStep(99).index, guide.count)
        XCTAssertEqual(GuideStep(-1).index, 0)
    }

    func testRetryBounds() {
        for n in 0...100 {
            XCTAssertTrue((750...60_000).contains(backoff(n)))
        }
    }
}
