import XCTest

final class PatientFlowTests: XCTestCase {
    func testLoginAndRecoveryNavigation() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.buttons["Entrar"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Entrar"].isEnabled)
        app.buttons["Ativar ou recuperar acesso"].tap()
        XCTAssertTrue(app.secureTextFields["Código de ativação"].exists)
        XCTAssertFalse(app.buttons["Definir senha"].isEnabled)
        app.buttons["Voltar para entrar"].tap()
        XCTAssertTrue(app.textFields["E-mail"].exists)
    }
}
