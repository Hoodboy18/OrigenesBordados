//
//  Endpoint.swift
//  Origenes Bordados
//
//  Created by Facultad de Contaduría y Administración on 01/12/26.
//

import Foundation

protocol Endpoint {
    associatedtype Response: Decodable
    var path: String { get }
    var method: HTTPMethod { get }
    var queryItems: [URLQueryItem]? { get }
    var body: (any Encodable)? { get }
    var requiresAuth: Bool { get } //este lo puso para su banca en línea
}

extension Endpoint {
    var queryItems: [URLQueryItem]? { nil }
    var body: (any Encodable)? { nil }
    var requiresAuth: Bool { true }
}
