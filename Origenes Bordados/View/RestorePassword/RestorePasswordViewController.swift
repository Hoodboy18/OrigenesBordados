//
//  RestorePasswordViewController.swift
//  Origenes Bordados
//
//  Created by Facultad de Contaduría y Administración on 29/09/26.
//

import UIKit

/// Recuperar contraseña: Firebase envía un correo con un enlace para crear una contraseña nueva.
class RestorePasswordViewController: UIViewController {

    // MARK: - Outlets
    @IBOutlet private weak var scrollView: UIScrollView!
    @IBOutlet private weak var scrollBottomConstraint: NSLayoutConstraint!
    @IBOutlet private weak var backButton: UIButton!
    @IBOutlet private weak var patternView: TalaveraPatternView!
    @IBOutlet private weak var titleLabel: UILabel!
    @IBOutlet private weak var subtitleLabel: UILabel!
    @IBOutlet private weak var noticeView: NoticeView!
    @IBOutlet private weak var emailField: FormFieldView!
    @IBOutlet private weak var sendButton: UIButton!
    @IBOutlet private weak var backToLoginButton: UIButton!

    // MARK: - Properties
    private let presenter: RestorePasswordPresenter

    // MARK: - Init
    init(presenter: RestorePasswordPresenter) {
        self.presenter = presenter
        super.init(nibName: "RestorePasswordViewController", bundle: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    // MARK: - Lifecycle
    override func viewDidLoad() {
        super.viewDidLoad()
        setupView()
        presenter.viewDidLoad()
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        navigationController?.setNavigationBarHidden(true, animated: animated)
    }

    private func setupView() {
        view.backgroundColor = Theme.Color.background
        followKeyboard()

        backButton.applyBackButtonStyle()
        titleLabel.applyTitleStyle()
        subtitleLabel.applyBodyStyle()
        emailField.textField.returnKeyType = .send
        emailField.textField.delegate = self
        emailField.textField.addTarget(self, action: #selector(textDidChange), for: .editingChanged)
        view.addGestureRecognizer(DismissKeyboardTapGesture(hostView: view))
    }

    /// El scroll termina donde empieza el teclado, así el botón nunca queda tapado.
    private func followKeyboard() {
        scrollBottomConstraint.isActive = false
        scrollView.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor).isActive = true
    }

    // MARK: - Actions
    @objc private func textDidChange() {
        presenter.emailDidChange(emailField.text)
    }

    @IBAction func requestReset(_ sender: UIButton) {
        view.endEditing(true)
        presenter.requestReset(email: emailField.text)
    }

    @IBAction func goBack(_ sender: UIButton) {
        presenter.goBackToLogin()
    }

    @IBAction func backToLogin(_ sender: UIButton) {
        presenter.goBackToLogin()
    }
}

// MARK: - RestorePasswordView
extension RestorePasswordViewController: RestorePasswordView {
    func fillEmail(_ email: String) {
        emailField.text = email
    }

    func showEmailError(message: String?) {
        emailField.setError(message)
    }

    func setSendButton(title: String, isEnabled: Bool) {
        sendButton.configuration?.title = title
        sendButton.isEnabled = isEnabled
        sendButton.accessibilityLabel = title
    }

    func manageLoader(_ isLoading: Bool) {
        isLoading ? showLoader() : hideLoader()
    }

    func showSentNotice(_ message: String) {
        noticeView.show(message)
    }

    func showBackToLoginButton(_ isVisible: Bool) {
        backToLoginButton.isHidden = !isVisible
    }

    func showErrorMessage(_ message: String) {
        let alert = UIAlertController(title: "No pudimos enviar el enlace", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Aceptar", style: .default))
        present(alert, animated: true)
    }
}

// MARK: - UITextFieldDelegate
extension RestorePasswordViewController: UITextFieldDelegate {
    func textFieldDidEndEditing(_ textField: UITextField) {
        presenter.emailDidEndEditing(emailField.text)
    }

    func textFieldShouldReturn(_ textField: UITextField) -> Bool {
        textField.resignFirstResponder()
        if sendButton.isEnabled { requestReset(sendButton) }
        return true
    }
}
