import SwiftUI

private struct Prompt: Identifiable {
    let id = UUID()
    let title, details: String
    let choice: () -> Void
    init(_ title: String, _ details: String, _ choice: @escaping () -> Void) {
        self.title = title; self.details = details; self.choice = choice
    }
}

struct PatientTabs: View {
    @ObservedObject var model: PatientModel
    let home: Home
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var pending: Prompt?
    @State private var day = Date()
    @State private var filtering = false
    @AppStorage("push") private var localPush = false

    private var disabled: Bool { model.busy || model.offline }

    var body: some View {
        TabView(selection: $model.tab) {
            screen("Agenda", "calendar", 0) { agenda }
            screen("Respostas", "clock", 1) { replies }
            screen("Avisos", "bell", 2) { notices }
            screen("Conta", "person", 3) { account }
        }
        .onChange(of: model.tab) {
            model.sync()
        }
        .alert(item: $pending) { prompt in
            Alert(title: Text(prompt.title), message: Text(prompt.details),
                  primaryButton: .default(Text("Confirmar"), action: prompt.choice),
                  secondaryButton: .cancel(Text("Voltar")))
        }
    }

    private func screen<Content: View>(_ title: String, _ symbol: String, _ index: Int,
                                       @ViewBuilder content: () -> Content) -> some View {
        NavigationStack {
            List {
                if guide.indices.contains(model.guideIndex) { tutorial }
                if index < 2 { Text("Horários em \(home.timezone.replacingOccurrences(of: "_", with: " "))").font(.footnote) }
                content()
            }
            .navigationTitle(title)
            .toolbar {
                Button { model.sync() } label: { Label("Atualizar", systemImage: "arrow.clockwise") }
                    .disabled(model.busy)
            }
        }.tabItem { Label(title, systemImage: symbol) }.tag(index)
    }

    private var tutorial: some View {
        let index = model.guideIndex
        let page = guide[index]
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading))
            : AnyLayout(HStackLayout())
        return Section {
            VStack(alignment: .leading, spacing: 10) {
                layout {
                    Owl(page.2, size: 68).id(index)
                    VStack(alignment: .leading) {
                        Text("Passo \(index + 1) de \(guide.count)").font(.footnote)
                        Text(page.0).font(.system(.title2, design: .serif, weight: .medium))
                    }
                }
                Text(page.1)
                ProgressView(value: Double(index + 1), total: Double(guide.count))
                layout {
                    if index > 0 {
                        Button("Voltar") { model.showGuide(index - 1) }.frame(minHeight: 44)
                    }
                    if !typeSize.isAccessibilitySize { Spacer() }
                    Button(index == guide.count - 1 ? "Concluir" : "Avançar") {
                        model.showGuide(index + 1)
                    }.buttonStyle(.borderedProminent)
                }
                if index < guide.count - 1 {
                    Button("Pular guia") { model.showGuide(guide.count) }.frame(minHeight: 44)
                }
            }
            .buttonStyle(.borderless)
            .animation(reduced ? nil : .easeOut(duration: 0.2), value: index)
            .onChange(of: index) {
                UIAccessibility.post(notification: .announcement, argument: page.0 + ". " + page.1)
            }
        }.listRowBackground(Color.accentColor.opacity(0.10))
    }

    private func matchesDay(_ date: Date) -> Bool {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = home.zone
        return calendar.isDate(date, inSameDayAs: day)
    }

    @ViewBuilder private var agenda: some View {
        let visible = home.sessions.filter { !filtering || matchesDay($0.start) }
        let next = home.upcoming(at: Date()).filter { !filtering || matchesDay($0.start) }
        let past = visible.filter { visit in !next.contains(where: { $0.id == visit.id }) }
        Section {
            Toggle("Filtrar por data", isOn: $filtering)
            if filtering {
                DatePicker("Calendário", selection: $day, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .environment(\.timeZone, home.zone)
            }
        }
        if visible.isEmpty && filtering { Text("Não há consultas nesta data.") }
        else if next.isEmpty && !filtering { Text("Nenhuma consulta agendada.") }
        ForEach(next) { visit in
            let date = visit.start.formatted(in: home.zone)
            Section(visit.id == next.first?.id ? "Próxima consulta" : "Agendada") {
                VStack(alignment: .leading, spacing: 6) {
                    Text(date).font(.system(.title2, design: .serif, weight: .semibold))
                    Text("\(visit.state) · \(visit.place) · até \(visit.scheduledEndAt.formatted(in: home.zone, timeOnly: true))")
                }.padding(.vertical, 6)
                if visit.canConfirm {
                    Button {
                        pending = Prompt("Confirmar presença?", date) {
                            model.change("sessions/\(visit.id)/actions", body: ["action": "confirm", "expected_updated_at": visit.updatedAt])
                        }
                    } label: { Label("Confirmar presença", systemImage: "checkmark.circle") }.disabled(disabled)
                    Button {
                        pending = Prompt("Recusar horário?", date + " · A psicóloga receberá sua resposta.") {
                            model.change("sessions/\(visit.id)/actions", body: ["action": "decline", "expected_updated_at": visit.updatedAt])
                        }
                    } label: { Label("Recusar horário", systemImage: "xmark.circle") }.disabled(disabled)
                }
            }
        }
        if !past.isEmpty {
            Section("Histórico") {
                ForEach(past.sorted { $0.start > $1.start }) { visit in
                    VStack(alignment: .leading) {
                        Text(visit.start.formatted(in: home.zone))
                        Text("\(visit.state) · \(visit.place)").foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    @ViewBuilder private var replies: some View {
        let pendingVisits = home.upcoming(at: Date()).filter { $0.canConfirm }
        if pendingVisits.isEmpty { Text("Nenhuma proposta pendente.") }
        ForEach(pendingVisits) { visit in
            Button("Ver na agenda · " + visit.start.formatted(in: home.zone)) {
                day = visit.start
                filtering = true
                model.tab = 0
            }
        }
    }

    @ViewBuilder private var notices: some View {
        if home.notifications.isEmpty { Text("Sem avisos por enquanto.") }
        ForEach(home.notifications) { notice in
            if notice.openedAt == nil {
                Button {
                    model.change("notifications/\(notice.id)/open")
                } label: { Label("Marcar como lido · \(notice.title)", systemImage: "envelope") }
                    .disabled(disabled)
            } else { Label("Lido · \(notice.title)", systemImage: "envelope.open") }
        }
    }

    @ViewBuilder private var account: some View {
        Section {
            Text(home.patientName).font(.title2)
            Text(home.practiceName ?? "Consultório")
            Button { model.showGuide(0) } label: { Label("Rever guia da Cori", systemImage: "questionmark.circle") }
        }
        Section("Comunicação") {
            Text("Os avisos no aparelho são discretos e podem atrasar. Consulte a agenda para verificar mudanças.")
            if model.canPush {
                if !home.pushEnabled || !localPush {
                    Button("Permitir avisos neste aparelho") { model.setPush(true) }.disabled(disabled)
                }
            } else { Text("Envio para aparelhos indisponível nesta versão. Use a aba Avisos.") }
            if home.pushEnabled {
                Button("Desativar avisos em todos os aparelhos") {
                    pending = Prompt("Desativar avisos?", "A central do app continuará disponível.") {
                        model.setPush(false)
                    }
                }.disabled(disabled)
            }
        }
        Section("Acessos") {
            ForEach(model.accesses) { item in
                let expiry = item.expiresAt.formatted(in: home.zone)
                if item.current { Text("Este aparelho · vence em \(expiry)") }
                else {
                    Button("Encerrar acesso que vence em \(expiry)") {
                        pending = Prompt("Encerrar outro acesso?", "Será necessário entrar de novo naquele aparelho.") {
                            model.revoke(item.id)
                        }
                    }.disabled(disabled)
                }
            }
            Button(role: .destructive) {
                pending = Prompt("Encerrar sessão?", "Sua agenda será removida deste aparelho.") { model.logout() }
            } label: { Label("Sair deste aparelho", systemImage: "rectangle.portrait.and.arrow.right") }
                .disabled(model.busy)
        }
        Section("Privacidade") {
            Text("O consultório avaliará o pedido. Uma solicitação não elimina registros automaticamente.")
            privacy("acesso", "access")
            privacy("correção", "correction")
            privacy("exclusão", "deletion")
        }
    }

    private func privacy(_ label: String, _ kind: String) -> some View {
        Button("Solicitar \(label)") {
            pending = Prompt("Enviar pedido de \(label)?", home.practiceName ?? "Consultório") {
                model.change("privacy", body: ["kind": kind], success: "Solicitação registrada.")
            }
        }.disabled(disabled)
    }
}
