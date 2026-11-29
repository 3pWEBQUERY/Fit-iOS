import AuthenticationServices
import SwiftUI

/// Startseite ohne Konto: Konto erstellen, anmelden, mit Apple fortfahren oder
/// ohne Konto ausprobieren.
struct WelcomeView: View {
    @Environment(AppEnvironment.self) private var environment
    /// «Ohne Konto ausprobieren»: weiter ins Einrichten mit anonymem Konto.
    let onStartWithoutAccount: () -> Void

    @State private var model = AuthViewModel()
    @State private var sheet: AuthViewModel.Mode?

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    brand
                    Spacer(minLength: proxy.size.height * 0.34)
                    content
                }
                .padding(.horizontal, 24)
                .padding(.top, 12)
                .padding(.bottom, 20)
                .frame(minHeight: proxy.size.height, alignment: .bottom)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        // Als Hintergrund über den ganzen Bildschirm, auch unter Statusleiste
        // und Home-Indikator.
        .background { hero.ignoresSafeArea() }
        .environment(\.colorScheme, .dark)
        .sheet(item: $sheet) { mode in
            AuthSheet(mode: mode)
        }
    }

    // MARK: - Hintergrund

    private var hero: some View {
        GeometryReader { screen in
            Image("WelcomeHero")
                .resizable()
                .scaledToFill()
                .frame(width: screen.size.width, height: screen.size.height, alignment: .top)
                .clipped()
                .overlay {
                    // Dunkelt nach unten ab, damit Text und Knöpfe lesbar bleiben.
                    LinearGradient(
                        stops: [
                            .init(color: .black.opacity(0.4), location: 0),
                            .init(color: .clear, location: 0.2),
                            .init(color: .clear, location: 0.38),
                            .init(color: .black.opacity(0.82), location: 0.6),
                            .init(color: .black, location: 0.78),
                        ],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                }
        }
        .background(Color.black)
        .accessibilityHidden(true)
    }

    private var brand: some View {
        HStack(spacing: 10) {
            Circle()
                .trim(from: 0, to: 0.75)
                .stroke(Theme.ringGradient, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .frame(width: 26, height: 26)
                .accessibilityHidden(true)
            Text(environment.config.appName)
                .font(.title3.weight(.bold))
                .foregroundStyle(.white)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    // MARK: - Inhalt

    private var content: some View {
        VStack(alignment: .leading, spacing: 22) {
            VStack(alignment: .leading, spacing: 10) {
                Text("Iss bewusst.\nTrainiere stark.")
                    .font(.system(size: 40, weight: .heavy, design: .rounded))
                    .foregroundStyle(.white)
                    .minimumScaleFactor(0.7)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text("Essen, Wasser, Training und Gewicht an einem Ort. Funktioniert auch ohne Internet.")
                    .font(.body)
                    .foregroundStyle(.white.opacity(0.78))
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(spacing: 12) {
                Button {
                    sheet = .register
                } label: {
                    Text("Konto erstellen")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .foregroundStyle(.white)
                        .background(
                            LinearGradient(
                                colors: [Color(red: 0.39, green: 0.25, blue: 0.91), Color(red: 0.78, green: 0.2, blue: 0.56)],
                                startPoint: .leading,
                                endPoint: .trailing
                            ),
                            in: RoundedRectangle(cornerRadius: 16, style: .continuous)
                        )
                }

                SignInWithAppleButton(.continue) { request in
                    request.requestedScopes = []
                    request.nonce = model.prepareAppleNonce()
                } onCompletion: { result in
                    handleApple(result)
                }
                .signInWithAppleButtonStyle(.white)
                .frame(height: 54)
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .disabled(model.isWorking)

                Button {
                    sheet = .login
                } label: {
                    Text("Ich habe schon ein Konto")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .foregroundStyle(.white)
                        .background(.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .strokeBorder(.white.opacity(0.28), lineWidth: 1)
                        )
                }
            }

            if model.isWorking {
                HStack(spacing: 10) {
                    ProgressView().tint(.white)
                    Text("Anmeldung läuft …").foregroundStyle(.white.opacity(0.78))
                }
                .font(.subheadline)
                .frame(maxWidth: .infinity)
            }
            if let message = model.errorMessage {
                Label(message, systemImage: "exclamationmark.triangle.fill")
                    .font(.subheadline)
                    .foregroundStyle(Color(red: 1, green: 0.72, blue: 0.7))
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(spacing: 14) {
                Button("Ohne Konto ausprobieren", action: onStartWithoutAccount)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, minHeight: 44)

                Link(destination: environment.config.privacyURL) {
                    Text("Mit dem Fortfahren akzeptierst du die \(Text("Datenschutzerklärung").underline()).")
                        .font(.footnote)
                        .foregroundStyle(.white.opacity(0.62))
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                }
            }
        }
    }

    // MARK: - Mit Apple anmelden

    private func handleApple(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .success(let authorization):
            guard
                let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                let data = credential.identityToken,
                let token = String(data: data, encoding: .utf8)
            else {
                model.appleSignInFailed()
                return
            }
            Task { _ = await model.signInWithApple(identityToken: token, environment: environment) }
        case .failure(let error):
            // Abbrechen ist kein Fehler.
            if let authError = error as? ASAuthorizationError, authError.code == .canceled { return }
            model.appleSignInFailed()
        }
    }
}

/// Formular für «Konto erstellen» und «Anmelden».
struct AuthSheet: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    let mode: AuthViewModel.Mode

    @State private var model = AuthViewModel()
    @FocusState private var focus: Field?

    private enum Field {
        case email
        case password
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("E-Mail-Adresse", text: $model.email)
                        .keyboardType(.emailAddress)
                        .textContentType(.username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focus, equals: .email)
                        .submitLabel(.next)
                        .onSubmit { focus = .password }
                    SecureField("Passwort", text: $model.password)
                        .textContentType(mode == .register ? .newPassword : .password)
                        .focused($focus, equals: .password)
                        .submitLabel(.go)
                        .onSubmit { submit() }
                } footer: {
                    if mode == .register {
                        Text("Mindestens \(AuthViewModel.minimumPasswordLength) Zeichen. Mit dem Konto findest du deine Daten auf jedem Gerät wieder.")
                    }
                }

                if let message = model.errorMessage {
                    Section {
                        Label(message, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    Button(action: submit) {
                        HStack {
                            Spacer()
                            if model.isWorking {
                                ProgressView()
                            } else {
                                Text(mode.title).fontWeight(.semibold)
                            }
                            Spacer()
                        }
                    }
                    .disabled(!model.canSubmit(mode))
                } footer: {
                    if mode == .register {
                        Link("Datenschutzerklärung lesen", destination: environment.config.privacyURL)
                            .font(.footnote)
                    }
                }

                if mode == .login {
                    Section {
                        NavigationLink("Passwort vergessen?") {
                            PasswordResetView(email: model.email) { dismiss() }
                        }
                    }
                }
            }
            .navigationTitle(mode.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
            }
            .onAppear { focus = .email }
            .interactiveDismissDisabled(model.isWorking)
        }
    }

    private func submit() {
        Task {
            if await model.submit(mode, environment: environment) {
                dismiss()
            }
        }
    }
}

/// «Passwort vergessen»: Code per E-Mail anfordern, dann neues Passwort setzen.
struct PasswordResetView: View {
    @Environment(AppEnvironment.self) private var environment
    @State private var model = AuthViewModel()
    let onDone: () -> Void

    init(email: String, onDone: @escaping () -> Void) {
        self.onDone = onDone
        let prepared = AuthViewModel()
        prepared.email = email
        _model = State(initialValue: prepared)
    }

    var body: some View {
        Form {
            Section {
                TextField("E-Mail-Adresse", text: $model.email)
                    .keyboardType(.emailAddress)
                    .textContentType(.username)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .disabled(model.resetCodeSent)
                Button(model.resetCodeSent ? "Code erneut senden" : "Code senden") {
                    Task { await model.requestResetCode(environment: environment) }
                }
                .disabled(!model.isEmailValid || model.isWorking)
            } footer: {
                Text(
                    model.resetCodeSent
                        ? "Gibt es zu dieser Adresse ein Konto, ist ein sechsstelliger Code unterwegs. Er ist 15 Minuten gültig. Schau auch im Spam-Ordner nach."
                        : "Wir senden dir einen sechsstelligen Code an diese Adresse."
                )
            }

            if model.resetCodeSent {
                Section("Neues Passwort") {
                    TextField("Code aus der E-Mail", text: $model.resetCode)
                        .keyboardType(.numberPad)
                        .textContentType(.oneTimeCode)
                    SecureField("Neues Passwort", text: $model.newPassword)
                        .textContentType(.newPassword)
                    Button {
                        Task {
                            if await model.resetPassword(environment: environment) { onDone() }
                        }
                    } label: {
                        if model.isWorking {
                            ProgressView()
                        } else {
                            Text("Passwort ändern und anmelden").fontWeight(.semibold)
                        }
                    }
                    .disabled(!model.canResetPassword)
                }
            }

            if let message = model.errorMessage {
                Section {
                    Label(message, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.red)
                }
            }
        }
        .navigationTitle("Passwort vergessen")
        .navigationBarTitleDisplayMode(.inline)
    }
}
