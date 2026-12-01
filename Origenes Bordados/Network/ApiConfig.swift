//
//  ApiConfig.swift
//  Origenes Bordados
//
//  Created by Facultad de Contaduría y Administración on 01/12/26.
//

import Foundation

struct ApiConfig {
    let baseURL: URL
    let timeout: TimeInterval
    let isLoggingEnabled: Bool // Se activa solo para debugear, en producción debe estar desactivado, vulnerabilidad de seguridad
    
    init (baseURL: URL, timeout: TimeInterval = 30, isLoggingEnabled: Bool = ApiConfig.isDebugBuild) {
        self.baseURL = baseURL
        self.timeout = timeout
        self.isLoggingEnabled = isLoggingEnabled
    }
}

extension ApiConfig {
    static let projectId = "origenes-bordados-f3013"
    static let region = "us-central1"
    
    static var production: ApiConfig {
        ApiConfig(baseURL: URL(string: "https://\(projectId)-dot-\(region).cloudfunctions.net")!)
    }
    
    static var isDebugBuild: Bool {
        #if DEBUG
                return true
        #else
                return false
        #endif
    }
    
}
