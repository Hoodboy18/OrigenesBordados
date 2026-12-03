//
//  RestorePasswordPresenter.swift
//  Origenes Bordados
//
//  Created by Mario Jasso on 15/10/26.
//

import Foundation

// MARK: - Protocolo de la vista
protocol RestorePasswordView: AnyObject {
    func fillEmail(_ email: String)
    func showEmailError(message: String?)
    func setSendButton(title: String, isEnabled: Bool)
    func manageLoader(_ isLoading: Bool)
    /// Aviso de éxito en la misma pantalla.
    func showSentNotice(_ message: String)
    func showBackToLoginButton(_ isVisible: Bool)
    func showErrorMessage(_ message: String)
}

// MARK: - Presenter
final class RestorePasswordPresenter {

    weak var view: RestorePasswordView?
    private let validator: LoginValidatorProtocol
    private let authRepository: AuthRepositoryProtocol
    private let onBackToLogin: () -> Void
    private let prefilledEmail: String?

    /// Segundos de espera entre un envío y otro (evita saturar y el límite de Firebase).
    private let cooldown: Int
    private var remainingSeconds = 0
    private var cooldownTask: Task<Void, Never>?
    private var hasSent = false
    private var emailTouched = false
    private var currentEmail = ""

    init(prefilledEmail: String?,
         validator: LoginValidatorProtocol,
         authRepository: AuthRepositoryProtocol,
         onBackToLogin: @escaping () -> Void,
         cooldown: Int = 60) {
        self.prefilledEmail = prefilledEmail
        self.validator = validator
        self.authRepository = authRepository
        self.onBackToLogin = onBackToLogin
        self.cooldown = cooldown
    }

    deinit {
        cooldownTask?.cancel()
    }

    func viewDidLoad() {
        view?.showBackToLoginButton(false)
        if let prefilledEmail, !prefilledEmail.isEmpty {
            view?.fillEmail(prefilledEmail)
        }
        emailDidChange(prefilledEmail ?? "")
    }

    // MARK: - Validación
    func emailDidEndEditing(_ email: String) {
        emailTouched = true
        view?.showEmailError(message: emailMessage(email))
    }

    func emailDidChange(_ email: String) {
        currentEmail = email
        if emailTouched {
            view?.showEmailError(message: emailMessage(email))
        }
        updateSendButton()
    }

    // MARK: - Envío
    func requestReset(email: String) {
        emailTouched = true
        guard validator.validateEmail(email) == nil else {
            view?.showEmailError(message: emailMessage(email))
            updateSendButton()
            return
        }
        guard remainingSeconds == 0 else { return }

        let email = email.trimmingCharacters(in: .whitespaces)
        view?.manageLoader(true)
        Task { @MainActor [weak self] in
            guard let self = self else { return }
            do {
                try await self.authRepository.sendPasswordReset(email: email)
                self.view?.manageLoader(false)
                self.hasSent = true
                self.view?.showSentNotice(
                    "Si existe una cuenta con \(email), te enviamos un enlace para crear una contraseña nueva. Revisa también tu carpeta de spam."
                )
                self.view?.showBackToLoginButton(true)
                self.startCooldown()
            } catch {
                self.view?.manageLoader(false)
                if case .invalidEmail? = error as? AuthError {
                    self.view?.showEmailError(message: error.localizedDescription)
                } else {
                    self.view?.showErrorMessage(error.localizedDescription)
                }
            }
        }
    }

    func goBackToLogin() {
        onBackToLogin()
    }

    // MARK: - Espera para reenviar
    private func startCooldown() {
        cooldownTask?.cancel()
        remainingSeconds = cooldown
        updateSendButton()
        let seconds = cooldown
        cooldownTask = Task { @MainActor [weak self] in
            for _ in 0..<seconds {
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                guard let self, !Task.isCancelled else { return }
                self.remainingSeconds = max(0, self.remainingSeconds - 1)
                self.updateSendButton()
            }
        }
    }

    private func updateSendButton() {
        let isValid = validator.validateEmail(currentEmail) == nil
        if remainingSeconds > 0 {
            view?.setSendButton(title: "Reenviar enlace en \(remainingSeconds) s", isEnabled: false)
        } else {
            view?.setSendButton(title: hasSent ? "Reenviar enlace" : "Enviar enlace", isEnabled: isValid)
        }
    }

    private func emailMessage(_ email: String) -> String? {
        switch validator.validateEmail(email) {
        case .none: return nil
        case .empty: return "Escribe el correo de tu cuenta."
        default: return "Ingresa un correo válido, por ejemplo nombre@correo.com."
        }
    }
}
