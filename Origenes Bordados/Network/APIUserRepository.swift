//
//  APIUserRepository.swift
//  Origenes Bordados
//
//  Guarda y lee el perfil del cliente a través de la API (Cloud Functions), en lugar de
//  escribir directo a Firestore. Cumple el mismo UserRepositoryProtocol, así los presenters no cambian.
//

import Foundation

/// Lo que la API recibe y devuelve en /users.
private struct UserPayload: Codable {
    var id: String?
    let name: String
    let lastName: String
    let email: String
    let phone: String
}

final class APIUserRepository: UserRepositoryProtocol {
    private let client: APIClientProtocol

    init(client: APIClientProtocol = APIClient()) {
        self.client = client
    }

    /// POST /users crea el perfil; si ya existe (409 CONFLICT) se actualiza con PUT /users/{id}.
    func save(_ user: UserProfile) async throws {
        let payload = UserPayload(id: user.id, name: user.name, lastName: user.lastName,
                                  email: user.email, phone: user.phone)
        do {
            let _: UserPayload = try await client.send("POST", "users", body: payload)
        } catch let error as APIError where error.code == "CONFLICT" {
            var update = payload
            update.id = nil
            let _: UserPayload = try await client.send("PUT", "users/\(user.id)", body: update)
        }
    }

    /// GET /users/{id}; si no existe (404) devuelve nil.
    func fetch(userId: String) async throws -> UserProfile? {
        do {
            let payload: UserPayload = try await client.send("GET", "users/\(userId)", body: nil)
            return UserProfile(id: payload.id ?? userId, name: payload.name, lastName: payload.lastName,
                               email: payload.email, phone: payload.phone)
        } catch let error as APIError where error.code == "NOT_FOUND" {
            return nil
        }
    }
}
