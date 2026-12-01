//
//  APIClient.swift
//  Origenes Bordados
//
//  Cliente HTTP (URLSession) para la API de Orígenes Bordados en Cloud Functions.
//  Todas las respuestas de la API tienen el mismo formato:
//    { "success": true,  "data": {...}, "error": null, "meta": null }
//    { "success": false, "data": null,  "error": { "code": "...", "message": "...", "details": [...] }, "meta": null }
//

import Foundation
import FirebaseAuth

enum APIConfig {
    /// URL pública de la API (función "api" en us-central1).
    static let baseURL = URL(string: "https://us-central1-origenes-bordados-f3013.cloudfunctions.net/api")!
    /// Segundos máximos de espera por respuesta.
    static let timeout: TimeInterval = 15
}

/// Error de la API ya traducido para mostrarse al usuario.
struct APIError: LocalizedError, Equatable {
    /// Código homologado de la API (VALIDATION_ERROR, NOT_FOUND, CONFLICT...) o NETWORK / INVALID_RESPONSE.
    let code: String
    let status: Int
    let message: String
    let details: [FieldIssue]

    struct FieldIssue: Decodable, Equatable {
        let field: String
        let message: String
    }

    var errorDescription: String? {
        // En errores de validación, el detalle del primer campo es más útil que el mensaje general.
        if code == "VALIDATION_ERROR", let first = details.first {
            return first.message
        }
        return message
    }

    static let network = APIError(code: "NETWORK", status: 0,
                                  message: "No pudimos conectar con el servidor. Revisa tu conexión a internet e inténtalo de nuevo.",
                                  details: [])
    static let invalidResponse = APIError(code: "INVALID_RESPONSE", status: 0,
                                          message: "El servidor respondió algo inesperado. Inténtalo de nuevo más tarde.",
                                          details: [])
}

/// Forma homologada de las respuestas.
private struct Envelope<T: Decodable>: Decodable {
    let success: Bool
    let data: T?
    let error: ErrorBody?
}

private struct ErrorBody: Decodable {
    let code: String
    let message: String
    let details: [APIError.FieldIssue]?
}

/// Para respuestas en las que no se necesita leer `data`.
struct EmptyData: Decodable {}

//revisar, este el profesor apenas lo empezó a implementar

protocol APIClientProtocol {
    func send<Response: Decodable>(_ method: String, _ path: String, body: Encodable?) async throws -> Response
}

final class APIClient: APIClientProtocol {
    private let session: URLSession
    private let baseURL: URL
    private let auth: Auth

    init(session: URLSession = .shared, baseURL: URL = APIConfig.baseURL, auth: Auth = Auth.auth()) {
        self.session = session
        self.baseURL = baseURL
        self.auth = auth
    }

    func send<Response: Decodable>(_ method: String, _ path: String, body: Encodable? = nil) async throws -> Response {
        var request = URLRequest(url: baseURL.appendingPathComponent(path), timeoutInterval: APIConfig.timeout)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        // Token de Firebase del cliente (JWT). Hoy la API está abierta, pero así ya funciona cuando se vuelva privada.
        if let token = try? await auth.currentUser?.getIDToken() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            print("API \(method) \(path) sin respuesta: \(error)")
            throw APIError.network
        }
        guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }

        if (200..<300).contains(http.statusCode) {
            guard let envelope = try? JSONDecoder().decode(Envelope<Response>.self, from: data),
                  envelope.success, let value = envelope.data else {
                print("API \(method) \(path) respuesta no reconocida (\(http.statusCode))")
                throw APIError.invalidResponse
            }
            return value
        }

        // Errores homologados de la API.
        if let envelope = try? JSONDecoder().decode(Envelope<EmptyData>.self, from: data), let error = envelope.error {
            print("API \(method) \(path) → \(http.statusCode) \(error.code): \(error.message)")
            throw APIError(code: error.code, status: http.statusCode, message: error.message, details: error.details ?? [])
        }
        print("API \(method) \(path) → \(http.statusCode) sin cuerpo reconocible")
        throw APIError.invalidResponse
    }
}
