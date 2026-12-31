import Foundation

enum CoriJSON {
    static func decode<T: Decodable>(_ type: T.Type, _ data: Data) throws -> T {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        decoder.dateDecodingStrategy = .custom { value in
            let container = try value.singleValueContainer()
            let raw = try container.decode(String.self)
            let formatter = ISO8601DateFormatter()
            if raw.contains(".") { formatter.formatOptions.insert(.withFractionalSeconds) }
            guard let date = formatter.date(from: raw) else {
                throw DecodingError.dataCorruptedError(in: container, debugDescription: "Instante inválido")
            }
            return date
        }
        return try decoder.decode(type, from: data)
    }
}

extension Date {
    func formatted(in zone: TimeZone, timeOnly: Bool = false) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "pt_BR")
        format.timeZone = zone
        format.dateFormat = timeOnly ? "HH:mm" : "EEE, dd MMM yyyy · HH:mm"
        return format.string(from: self)
    }
}

struct Visit: Decodable, Identifiable {
    let id: String
    let scheduledStartAt, scheduledEndAt: Date
    let status, locationMode, updatedAt: String
    var start: Date { scheduledStartAt }
    let patientResponse: String?
    var proposed: Bool { status == "scheduled" || status == "rescheduled" }
    var canConfirm: Bool { proposed && patientResponse == nil }
    var state: String {
        if proposed && patientResponse == "declined" { return "Horário recusado" }
        return ["scheduled": "Agendada", "rescheduled": "Reagendada", "completed": "Realizada",
         "canceled": "Cancelada", "confirmed": "Confirmada", "no_show": "Falta"][status]
            ?? "Consulte o consultório"
    }
    var place: String {
        ["online": "Online", "presential": "Presencial", "hybrid": "Híbrida"][locationMode] ?? "A combinar"
    }
}

struct Notice: Decodable, Identifiable {
    let id, title: String
    let openedAt: Date?
}

struct Access: Decodable, Identifiable {
    let id: String
    let expiresAt: Date
    let current: Bool
}

struct Home: Decodable {
    let patientId, patientName, timezone: String
    let practiceName: String?
    let sessions: [Visit]
    let notifications: [Notice]
    let pushEnabled: Bool

    var zone: TimeZone { TimeZone(identifier: timezone) ?? .gmt }
    func upcoming(at date: Date) -> [Visit] {
        sessions.filter { $0.start > date && ($0.proposed || $0.status == "confirmed") }
            .sorted { $0.start < $1.start }
    }
}

func backoff(_ attempt: Int) -> Int {
    let limit = min(60_000, 1_500 << min(max(attempt, 0), 6))
    return .random(in: limit / 2...limit)
}

let guide = [
    ("Sou a Cori", "Posso mostrar como acompanhar suas consultas. Você pode pular agora e rever este guia em Conta.", 1),
    ("Sua próxima consulta", "A psicóloga marca sua consulta. Confira o dia e o horário em Agenda.", 2),
    ("Respostas", "Confirme ou recuse cada proposta. Se precisar de outro horário, a psicóloga faz a mudança.", 3),
    ("Seus avisos", "Consulte as atualizações aqui. Em Conta, escolha se quer receber avisos neste aparelho.", 4),
    ("Tudo pronto", "Este aplicativo é para a organização de consultas. Não é um canal de urgência ou atendimento contínuo.", 6)
]

struct GuideStep {
    let index: Int
    let tab: Int
    init(_ stored: Int) {
        index = min(max(stored, 0), guide.count)
        tab = [0, 0, 1, 2, 3, 0][index]
    }
}
