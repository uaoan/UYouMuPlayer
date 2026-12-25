import Foundation

/// Reuses the real desktop core (downloads, rule engine, proxy, viewing data, LAN, DLNA).
/// Only the AppKit/WebKit host is platform-specific; no SWT or Windows executables are loaded.
final class JVMBackend: AppleBackend {
    private let queue = DispatchQueue(label: "youmu.macos.core")
    private var process: Process?, input: FileHandle?, output: FileHandle?
    private var pending: [Int: (JSON) -> Void] = [:], seq = 0
    private var buffer = Data(), starting: ((Result<URL,Error>) -> Void)?
    func start(_ completion: @escaping (Result<URL,Error>) -> Void) {
        queue.async {
            do {
                let root = Bundle.main.resourceURL!, backend = root.appendingPathComponent("BackendBundle"), runtime = backend.appendingPathComponent("runtime/bin/java"), ui = root.appendingPathComponent("WebUI")
                guard FileManager.default.isExecutableFile(atPath: runtime.path) else { throw AppleError("macOS 后台未构建。请先运行 macOSApp/build-backend.sh，再构建 Xcode 工程。") }
                let proc = Process(), stdin = Pipe(), stdout = Pipe()
                proc.executableURL = runtime; proc.arguments = ["-Xverify:none", "-Xms64m", "-Xmx1536m", "-cp", backend.appendingPathComponent("lib/*").path, "com.umovie.apple.MainKt", try appData().path, ui.path]
                proc.standardInput = stdin; proc.standardOutput = stdout; proc.standardError = FileHandle.standardError
                self.starting = completion; self.input = stdin.fileHandleForWriting; self.output = stdout.fileHandleForReading; self.process = proc
                stdout.fileHandleForReading.readabilityHandler = { [weak self] handle in
                    let data = handle.availableData
                    guard !data.isEmpty else { return }
                    guard let owner=self else{return};owner.queue.async { owner.consume(data) }
                }
                proc.terminationHandler = { [weak self] _ in guard let owner=self else{return};owner.queue.async { owner.ended() } }
                try proc.run()
                self.queue.asyncAfter(deadline: .now()+20) { if let start = self.starting { self.starting = nil; start(.failure(AppleError("macOS 后台启动超时"))); self.stop() } }
            } catch { self.starting = nil; completion(.failure(error)) }
        }
    }
    private func consume(_ data: Data) {
        buffer.append(data)
        while let newline = buffer.firstIndex(of: 10) {
            let line = Data(buffer[..<newline]); buffer.removeSubrange(...newline)
            guard let json = (try? decodeJSON(line)) as? JSON else { continue }
            if json.b("ready"), let url = URL(string: json.s("url")), url.host == "127.0.0.1" { let start = starting; starting = nil; start?(.success(url)) }
            else if let cb = pending.removeValue(forKey: json.n("id")) { cb(json.o("result")) }
        }
    }
    private let discoveryQueue=DispatchQueue(label:"youmu.macos.ssdp",qos:.userInitiated)
    func request(_ method: String, _ params: JSON, _ completion: @escaping (JSON) -> Void) {
        if method=="cast.discover" {
            discoveryQueue.async { do { let found=try SSDPDiscovery.discover();self.sendRequest("apple.castDiscover",["candidates":found],completion) } catch {completion(failure(error))} };return
        }
        sendRequest(method,params,completion)
    }
    private func sendRequest(_ method:String,_ params:JSON,_ completion:@escaping(JSON)->Void) {
        queue.async {
            guard self.process?.isRunning == true, let input = self.input else { completion(fail("macOS 后台未运行")); return }
            self.seq += 1; let id = self.seq; self.pending[id] = completion
            do { var data = try jsonData(["id": id,"method":method,"params":params]); data.append(10); try input.write(contentsOf:data) }
            catch { self.pending.removeValue(forKey:id)?(failure(error)) }
            self.queue.asyncAfter(deadline:.now()+180) { self.pending.removeValue(forKey:id)?(fail("后台请求超时")) }
        }
    }
    private func ended() {
        output?.readabilityHandler = nil; output = nil; input = nil; process = nil
        let start=starting; starting=nil; start?(.failure(AppleError("macOS 后台进程退出")))
        let callbacks=pending.values; pending.removeAll(); callbacks.forEach { $0(fail("macOS 后台进程退出")) }
    }
    func stop() { queue.async { try? self.input?.close(); if self.process?.isRunning == true { self.process?.terminate() } } }
}
