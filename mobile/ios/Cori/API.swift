import Foundation
import Security

struct Tokens: Decodable {
    let accessToken, refreshToken: String
}

enum Failure: Error {
    case response(Int), keychain, configuration
}

struct Vault {
    private let lookup: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "Cori") + ".refresh.v1",
        kSecAttrAccount as String: API.origin,
        kSecAttrSynchronizable as String: false
    ]

    func read() throws -> String? {
        var query = lookup
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let raw = item as? Data else { throw Failure.keychain }
        return String(data: raw, encoding: .utf8)
    }

    func save(_ token: String) throws {
        let attrs: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        var status = SecItemUpdate(lookup as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(lookup.merging(attrs) { _, next in next } as CFDictionary, nil)
        }
        if status != errSecSuccess { throw Failure.keychain }
    }

    func clear() throws {
        let status = SecItemDelete(lookup as CFDictionary)
        if status != errSecSuccess && status != errSecItemNotFound { throw Failure.keychain }
    }
}

final class RedirectPolicy: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

final class API {
    static let origin = Bundle.main.object(forInfoDictionaryKey: "CoriOrigin") as? String ?? ""
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        return URLSession(configuration: config, delegate: RedirectPolicy(), delegateQueue: nil)
    }()

    private func request(_ path: String, bearer: String?, socket: Bool = false) throws -> URLRequest {
        guard var origin = URLComponents(string: Self.origin), origin.host != nil,
              origin.user == nil, origin.password == nil, origin.query == nil,
              origin.fragment == nil, origin.path.isEmpty else { throw Failure.configuration }
        if origin.scheme != "https" {
            #if DEBUG && targetEnvironment(simulator)
            guard Self.origin == "http://127.0.0.1:8100" else { throw Failure.configuration }
            #else
            throw Failure.configuration
            #endif
        }
        if socket { origin.scheme = origin.scheme == "https" ? "wss" : "ws" }
        origin.path = path
        guard let url = origin.url else { throw Failure.configuration }
        var request = URLRequest(url: url)
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        if let bearer { request.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization") }
        return request
    }

    func call(_ path: String, bearer: String? = nil, body: [String: Any]? = nil,
              method: String? = nil, key: UUID? = nil) async throws -> Data {
        var request = try request(path, bearer: bearer)
        request.httpMethod = method ?? (body == nil ? "GET" : "POST")
        if let key { request.setValue(key.uuidString, forHTTPHeaderField: "Idempotency-Key") }
        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, result) = try await session.data(for: request)
        guard let http = result as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(http.statusCode) else { throw Failure.response(http.statusCode) }
        return data
    }

    func connect(_ token: String) throws -> URLSessionWebSocketTask {
        let task = session.webSocketTask(with: try request("/ws", bearer: token, socket: true))
        task.resume()
        return task
    }
}
