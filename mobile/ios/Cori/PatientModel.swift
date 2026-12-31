import CryptoKit
import SwiftUI
import UserNotifications

@MainActor
final class PatientModel: ObservableObject {
    @Published private(set) var home: Home?
    @Published private(set) var accesses: [Access] = []
    @Published private(set) var signedIn = false
    @Published private(set) var busy = false
    @Published private(set) var offline = false
    @Published private(set) var guideIndex = guide.count
    @Published var tab = 0
    @Published var message: String?

    private let api = API()
    private let vault = Vault()
    private var token: String?
    private var guideKey = ""
    private var foreground = false
    private var pending = false
    private var socket: URLSessionWebSocketTask?
    private var socketLoop: Task<Void, Never>?
    private var poll: Task<Void, Never>?
    private var pushToken: String?
    private var uploaded: String?
    private let patient = "/v1/patient"
    var canPush: Bool { Bundle.main.object(forInfoDictionaryKey: "EnablePush") as? String == "YES" }

    func resume() {
        guard !foreground else { return }
        foreground = true
        uploaded = nil
        if signedIn { sync() }
        else {
            run {
                if try self.vault.read() != nil {
                    self.signedIn = true
                    try await self.reload()
                }
            }
        }
        poll = Task {
            var attempts = 0
            while !Task.isCancelled {
                let wait = offline ? backoff(attempts) : 60_000
                attempts = offline ? attempts + 1 : 0
                do { try await Task.sleep(for: .milliseconds(wait)) } catch { break }
                if signedIn { sync() }
            }
        }
    }

    func pause() {
        foreground = false
        poll?.cancel()
        disconnect()
    }

    private func disconnect() {
        socketLoop?.cancel()
        socketLoop = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
    }

    private func connect() {
        guard foreground, let token, socketLoop == nil else { return }
        socketLoop = Task {
            var attempts = 0
            while !Task.isCancelled {
                do {
                    let channel = try api.connect(token)
                    socket = channel
                    while !Task.isCancelled {
                        // All frames invalidate the current snapshot, including the first handshake.
                        _ = try await channel.receive()
                        try Task.checkCancellation()
                        attempts = 0
                        sync()
                    }
                } catch {
                    if Task.isCancelled { break }
                    socket?.cancel(with: .goingAway, reason: nil)
                    do { try await Task.sleep(for: .milliseconds(backoff(attempts))) } catch { break }
                    attempts += 1
                    sync()
                }
            }
        }
    }

    // A single in-flight chain serializes refresh rotation, mutations and snapshot updates.
    private func run(refreshOnConflict: Bool = false, _ action: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true
        Task {
            defer {
                busy = false
                if pending && foreground && signedIn { pending = false; sync() }
            }
            do { try await action() }
            catch Failure.response(401), Failure.response(403) {
                let existing = signedIn
                do {
                    try clear()
                    message = existing ? "Sessão encerrada. Entre novamente." : "Verifique os dados do acesso de paciente."
                } catch { message = "O dispositivo não conseguiu remover a sessão. Revogue-a por outro acesso." }
            } catch Failure.response(409) {
                message = "Não foi possível aplicar a mudança. Confira o horário, o prazo e seus acessos."
                pending = pending || refreshOnConflict
            } catch Failure.response(422), Failure.response(400) {
                message = "Confira os dados e as regras do consultório."
            } catch Failure.response(429) {
                message = "Muitas tentativas. Aguarde um pouco."
            } catch Failure.configuration {
                message = "O endereço do consultório não está configurado nesta versão."
            } catch Failure.keychain {
                message = "Não foi possível acessar a sessão com segurança."
            } catch is URLError {
                offline = true
                message = "Conexão interrompida. Confira se houve alteração ao reconectar."
            } catch {
                message = "Não foi possível concluir. Confira a agenda antes de repetir."
            }
        }
    }

    private func accept(_ data: Data) throws {
        let pair = try CoriJSON.decode(Tokens.self, data)
        try vault.save(pair.refreshToken)
        token = pair.accessToken
        signedIn = true
        uploaded = nil
        disconnect()
    }

    func authenticate(_ identity: String, _ password: String, activate: Bool) {
        run {
            self.message = nil
            let body = [(activate ? "token" : "email"): identity.trimmingCharacters(in: .whitespacesAndNewlines),
                        "password": password]
            if activate {
                _ = try await self.api.call("/auth/activate", body: body)
                self.message = "Senha definida. Entre usando seu e-mail."
            } else {
                try self.accept(await self.api.call("/auth/login", body: body))
                try await self.reload()
            }
        }
    }

    private func authorized(_ path: String, _ body: [String: Any]? = nil, _ method: String? = nil) async throws -> Data {
        let key = body != nil || method != nil ? UUID() : nil
        if let token {
            do { return try await api.call(path, bearer: token, body: body, method: method, key: key) }
            catch Failure.response(401) { /* rotate once */ }
        }
        guard let refresh = try vault.read() else { throw Failure.response(401) }
        try accept(await api.call("/auth/refresh", body: ["refresh_token": refresh]))
        return try await api.call(path, bearer: token, body: body, method: method, key: key)
    }

    private func reload() async throws {
        let snapshot = try CoriJSON.decode(Home.self, await authorized(patient + "/home"))
        guard TimeZone(identifier: snapshot.timezone) != nil else { throw Failure.configuration }
        if snapshot.patientId != home?.patientId {
            let digest = SHA256.hash(data: Data(snapshot.patientId.utf8))
            guideKey = "guide.v1." + digest.map { String(format: "%02x", $0) }.joined()
            showGuide(UserDefaults.standard.integer(forKey: guideKey))
        }
        home = snapshot
        offline = false
        connect()
        if tab == 3 { try await loadSessions() }
        if !snapshot.pushEnabled {
            disablePush()
        } else if canPush && UserDefaults.standard.bool(forKey: "push") {
            if let pushToken {
                if uploaded != pushToken {
                    _ = try await authorized(patient + "/devices", ["platform": "ios", "token": pushToken], "PUT")
                    uploaded = pushToken
                    connect()
                }
            } else {
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    func showGuide(_ index: Int) {
        let step = GuideStep(index)
        guideIndex = step.index
        UserDefaults.standard.set(guideIndex, forKey: guideKey)
        tab = step.tab
    }

    func sync() {
        if busy { pending = true }
        else if signedIn { run { try await self.reload() } }
    }

    func change(_ path: String, body: [String: Any] = [:], method: String = "POST",
                success: String = "Alteração registrada.") {
        run(refreshOnConflict: true) {
            self.message = nil
            _ = try await self.authorized(self.patient + "/" + path, body, method)
            self.message = success
            try await self.reload()
        }
    }

    private func loadSessions() async throws {
        accesses = try CoriJSON.decode([Access].self, await authorized("/auth/sessions"))
        connect()
    }

    func revoke(_ id: String) {
        run(refreshOnConflict: true) {
            _ = try await self.authorized("/auth/sessions/" + id, nil, "DELETE")
            try await self.loadSessions()
            self.message = "Sessão encerrada."
        }
    }

    private func disablePush() {
        if UserDefaults.standard.bool(forKey: "push") {
            UIApplication.shared.unregisterForRemoteNotifications()
            UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        }
        UserDefaults.standard.removeObject(forKey: "push")
        pushToken = nil
        uploaded = nil
    }

    func setPush(_ enabled: Bool) {
        guard enabled else {
            disablePush()
            change("preferences", body: ["push_enabled": false], method: "PUT")
            return
        }
        guard canPush else { return }
        run {
            let center = UNUserNotificationCenter.current()
            guard try await center.requestAuthorization(options: [.alert, .sound]) else {
                self.message = "Permissão negada. Seus avisos continuam disponíveis aqui."
                return
            }
            _ = try await self.authorized(self.patient + "/preferences", ["push_enabled": true], "PUT")
            UserDefaults.standard.set(true, forKey: "push")
            try await self.reload()
        }
    }

    func received(_ device: String?) {
        guard signedIn, UserDefaults.standard.bool(forKey: "push") else { return }
        guard let device else {
            message = "Falha no registro. Veja seus avisos no app."
            return
        }
        pushToken = device
        sync()
    }

    private func clear() throws {
        disconnect()
        token = nil
        home = nil
        signedIn = false
        pending = false
        offline = false
        accesses = []
        guideIndex = guide.count
        tab = 0
        disablePush()
        try vault.clear()
    }

    func logout() {
        run {
            let refresh = try? self.vault.read()
            try self.clear()
            self.message = "Sessão encerrada neste aparelho."
            if refresh == nil { self.message = "Você saiu daqui. A revogação remota não foi confirmada." }
            if let refresh {
                do { _ = try await self.api.call("/auth/logout", body: ["refresh_token": refresh]) }
                catch { self.message = "Você saiu daqui. A revogação remota não foi confirmada." }
            }
        }
    }
}
