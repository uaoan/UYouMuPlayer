import Foundation

typealias JSON = [String: Any]
struct AppleError: LocalizedError { let message: String; var errorDescription: String? { message }; init(_ message: String) { self.message = message } }
func jsonData(_ value: Any) throws -> Data { try JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed, .sortedKeys]) }
func jsonString(_ value: Any) -> String { (try? jsonData(value)).flatMap { String(data: $0, encoding: .utf8) } ?? "null" }
func decodeJSON(_ data: Data) throws -> Any { try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) }
func success(_ value: Any = true) -> JSON { ["ok": true, "data": value] }
func failure(_ error: Error) -> JSON { ["ok": false, "error": error.localizedDescription] }
func fail(_ message: String) -> JSON { failure(AppleError(message)) }
func stamp() -> Int64 { Int64(Date().timeIntervalSince1970 * 1000) }
func appData() throws -> URL {
    let dir = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("YouMuPlayer", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
}
func httpURL(_ string: String) throws -> URL {
    guard let url = URL(string: string.hasPrefix("//") ? "https:" + string : string), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil, url.user == nil, url.password == nil else { throw AppleError("无效 HTTP(S) 地址") }
    return url
}
extension Dictionary where Key == String, Value == Any {
    func s(_ key: String, _ fallback: String = "") -> String { if let v = self[key] as? String { return v }; if let v = self[key] as? NSNumber { return v.stringValue }; return fallback }
    func n(_ key: String, _ fallback: Int = 0) -> Int { (self[key] as? NSNumber)?.intValue ?? Int(s(key)) ?? fallback }
    func b(_ key: String, _ fallback: Bool = false) -> Bool { (self[key] as? Bool) ?? fallback }
    func o(_ key: String) -> JSON { self[key] as? JSON ?? [:] }
    func a(_ key: String) -> [Any] { self[key] as? [Any] ?? [] }
}
protocol AppleBackend: AnyObject {
    func start(_ completion: @escaping (Result<URL, Error>) -> Void)
    func request(_ method: String, _ params: JSON, _ completion: @escaping (JSON) -> Void)
    func stop()
}
