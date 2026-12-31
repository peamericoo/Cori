import SwiftUI
import UserNotifications

private let pushChanged = Notification.Name("Cori.pushChanged")

final class Delegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        let device = token.map { String(format: "%02x", $0) }.joined()
        NotificationCenter.default.post(name: pushChanged, object: device)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: pushChanged, object: nil)
    }
}

@main
struct CoriApp: App {
    @UIApplicationDelegateAdaptor(Delegate.self) var delegate
    @Environment(\.scenePhase) private var phase
    @StateObject private var model = PatientModel()

    var body: some Scene {
        WindowGroup {
            ZStack {
                PatientRoot(model: model)
                    .environment(\.locale, Locale(identifier: "pt_BR"))
                    .privacySensitive()
                    .accessibilityHidden(phase != .active)
                if phase != .active {
                    Color(uiColor: .systemBackground).ignoresSafeArea()
                    Owl(9)
                }
            }
            .onChange(of: phase, initial: true) {
                if phase == .active { model.resume() } else { model.pause() }
            }
            .onReceive(NotificationCenter.default.publisher(for: pushChanged)) {
                model.received($0.object as? String)
            }
        }
    }
}

struct Owl: View {
    let pose: Int
    let size: CGFloat
    init(_ pose: Int, size: CGFloat = 112) { self.pose = pose; self.size = size }
    var body: some View {
        Image("cori\(pose)").resizable().scaledToFit()
            .frame(width: size, height: size).accessibilityHidden(true)
    }
}

private struct Login: View {
    @ObservedObject var model: PatientModel
    @State private var activation = false
    @State private var identity = ""
    @State private var password = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Owl(activation ? 4 : 0)
                Text(activation ? "Defina sua senha" : "Bem-vindo ao Cori")
                    .font(.system(.largeTitle, design: .serif, weight: .semibold)).accessibilityAddTraits(.isHeader)
                if activation {
                    Text("Solicite ao consultório um código de uso único. Use uma senha de pelo menos 12 caracteres.")
                    SecureField("Código de ativação", text: $identity).textContentType(.oneTimeCode)
                } else {
                    Text("Entre para acompanhar suas consultas e avisos.")
                    TextField("E-mail", text: $identity).textContentType(.username)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.emailAddress)
                }
                SecureField(activation ? "Nova senha" : "Senha", text: $password)
                    .textContentType(activation ? .newPassword : .password)
                Button {
                    model.authenticate(identity, password, activate: activation)
                    password = ""
                    if activation { identity = "" }
                } label: {
                    Text(activation ? "Definir senha" : "Entrar").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(identity.isEmpty || password.count < (activation ? 12 : 1) || model.busy)
                Button(activation ? "Voltar para entrar" : "Ativar ou recuperar acesso") {
                    identity = ""; password = ""; activation.toggle()
                }.disabled(model.busy)
            }
            .controlSize(.large).textFieldStyle(.roundedBorder).padding(24).frame(maxWidth: 560)
        }
    }
}

private struct PatientRoot: View {
    @Environment(\.colorScheme) private var scheme
    @ObservedObject var model: PatientModel

    var body: some View {
        VStack(spacing: 0) {
            if model.busy { ProgressView("Atualizando").padding(6) }
            if model.offline { Text("Sem conexão · as informações podem estar desatualizadas.").padding(10) }
            if let message = model.message {
                HStack {
                    Owl(model.offline ? 7 : 2, size: 44)
                    Text(message)
                    Spacer()
                    Button { model.message = nil } label: { Image(systemName: "xmark.circle").frame(width: 44, height: 44) }
                        .accessibilityLabel("Dispensar")
                }.padding(.horizontal).onAppear { UIAccessibility.post(notification: .announcement, argument: message) }
            }
            if let home = model.home {
                PatientTabs(model: model, home: home)
                    .id(home.patientId)
            } else if model.signedIn {
                ContentUnavailableView {
                    Label("Buscando sua agenda", systemImage: "calendar")
                } description: { Text("Conferindo o acesso ao consultório.") } actions: {
                    Button("Tentar de novo") { model.sync() }.disabled(model.busy)
                    Button("Sair") { model.logout() }.disabled(model.busy)
                }
            } else { Login(model: model) }
        }
        .tint(scheme == .dark ? Color(red: 0.55, green: 0.85, blue: 0.80) : Color(red: 0.06, green: 0.45, blue: 0.42))
    }
}
