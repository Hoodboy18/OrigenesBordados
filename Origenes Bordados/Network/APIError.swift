//
//  APIError.swift
//  Origenes Bordados
//
//  Created by Facultad de Contaduría y Administración on 01/12/26.
//


import Foundation

enum ApiError: LocalizedError, Equatable {
    case unauthorized, expired, invalidBody
    case notFound //definir errores especiificos de nuestros EndPoints //
    case network(URLError)
    case decoding(String)
    case invalidURL
    case missingToken
    case unknown
}
