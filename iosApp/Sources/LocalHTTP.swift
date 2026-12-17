import Foundation
import Network

final class LocalHTTP {
    let token = UUID().uuidString.lowercased()
    private let queue = DispatchQueue(label:"youmu.http",qos:.userInitiated)
    private let ui: URL, downloads: URL
    private var listener: NWListener?
    // A separate, short-lived LAN listener for only the selected TV. The normal app server stays loopback-only.
    private let castPeer:String?, castHost:String?, castCache:String?
    private var connections:[ObjectIdentifier:NWConnection]=[:]
    private var closed=false
    private let castExpiry=Date().addingTimeInterval(6*3600)
    private let mediaLock=NSLock()
    private struct Remote {let url:URL;let headers:[String:String];let hls:Bool;let playlist:String;let created:Date}
    private var remotes:[String:Remote]=[:], remoteKeys:[String:String]=[:]
    func register(url:URL,headers:[String:String],hls:Bool,playlist:String="")->String {
        mediaLock.lock();defer{mediaLock.unlock()}
        let key=jsonString([url.absoluteString,jsonString(headers),hls,playlist]);if let id=remoteKeys[key],remotes[id] != nil{return "\(base)/p/media/\(token)/\(id)/\(hls ? "stream.m3u8":"stream")"}
        if remotes.count>=8000 {let expired=remotes.sorted{$0.value.created<$1.value.created}.prefix(1000);for (id,_) in expired{remotes.removeValue(forKey:id)};remoteKeys=remoteKeys.filter{remotes[$0.value] != nil}}
        let id=UUID().uuidString.lowercased();remotes[id]=Remote(url:url,headers:headers,hls:hls,playlist:playlist,created:Date());remoteKeys[key]=id
        return "\(base)/p/media/\(token)/\(id)/\(hls ? "stream.m3u8":"stream")"
    }
    private func remote(_ id:String)->Remote?{mediaLock.lock();defer{mediaLock.unlock()};return remotes[id]}

    private(set) var base = ""
    init(ui: URL, downloads: URL, castPeer:String?=nil, castHost:String?=nil, castCache:String?=nil) { self.ui=ui; self.downloads=downloads;self.castPeer=castPeer;self.castHost=castHost;self.castCache=castCache }
    func start(_ completion:@escaping (Result<URL,Error>)->Void) {
        do {
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = .hostPort(host:NWEndpoint.Host(castHost ?? "127.0.0.1"), port:.any)
            let server = try NWListener(using:params, on:.any); listener=server
            var reported=false
            server.stateUpdateHandler = { [weak self] state in
                guard let self=self,!reported else{return}
                switch state {
                case .ready:
                    guard let port=server.port else { reported=true;completion(.failure(AppleError("本地服务端口不可用")));return }
                    self.base="http://\(self.castHost ?? "127.0.0.1"):\(port.rawValue)";reported=true;completion(.success(URL(string:"\(self.base)/ui/\(self.token)/index.html")!))
                case .failed(let err): reported=true;completion(.failure(err))
                default:break
                }
            }
            server.newConnectionHandler = { [weak self] connection in
                guard let self=self,!self.closed else {connection.cancel();return}
                if let peer=self.castPeer {
                    guard case let .hostPort(host,_) = connection.endpoint, case let .ipv4(ip)=host, ip.debugDescription==peer, Date()<self.castExpiry,self.connections.count<12 else{connection.cancel();return}
                    let id=ObjectIdentifier(connection);self.connections[id]=connection
                    connection.stateUpdateHandler = { [weak self] state in switch state{case .cancelled,.failed: self?.connections.removeValue(forKey:id);default:break} }
                }
                connection.start(queue:self.queue);self.read(connection,Data())
            }
            server.start(queue:queue)
        } catch { completion(.failure(error)) }
    }
    func stop(){queue.async{self.closed=true;self.listener?.stateUpdateHandler=nil;self.listener?.cancel();self.listener=nil;self.connections.values.forEach{$0.cancel()};self.connections.removeAll()}}
    private func read(_ c:NWConnection,_ previous:Data) {
        c.receive(minimumIncompleteLength:1,maximumLength:8192){[weak self] data,_,done,error in
            guard let self=self else{c.cancel();return};var buffer=previous;buffer.append(data ?? Data())
            if let end=buffer.range(of:Data("\r\n\r\n".utf8)),let text=String(data:buffer[..<end.lowerBound],encoding:.utf8){self.handle(c,text)}
            else if done || error != nil || buffer.count>32768 {c.cancel()} else {self.read(c,buffer)}
        }
    }
    private func respond(_ c:NWConnection,_ status:String,_ type:String,_ body:Data,head:Bool=false,extra:String="") {
        var d=Data("HTTP/1.1 \(status)\r\nContent-Type: \(type)\r\nContent-Length: \(body.count)\r\nConnection: close\r\nCache-Control: no-store\r\n\(extra)\r\n".utf8);if !head{d.append(body)}
        c.send(content:d,completion:.contentProcessed{_ in c.cancel()})
    }
    private func notFound(_ c:NWConnection){respond(c,"404 Not Found","text/plain",Data())}
    private func handle(_ c:NWConnection,_ request:String){
        let lines=request.components(separatedBy:"\r\n"), first=lines.first?.split(separator:" ") ?? []
        guard first.count==3,first[0]=="GET" || first[0]=="HEAD",let parts=URLComponents(string:String(first[1])),castPeer==nil || (parts.host==nil && parts.query==nil && parts.fragment==nil) else{notFound(c);return}
        let head=first[0]=="HEAD", path=parts.path
        let headers=lines.dropFirst().reduce(into:[String:String]()){out,line in if let colon=line.firstIndex(of:":"){out[String(line[..<colon]).lowercased()]=line[line.index(after:colon)...].trimmingCharacters(in:.whitespaces)}}
        let prefix="/ui/\(token)/"
        if castPeer==nil,path.hasPrefix(prefix){
            let name=String(path.dropFirst(prefix.count));let candidate=ui.appendingPathComponent(name).standardizedFileURL.resolvingSymlinksInPath()
            guard candidate.path.hasPrefix(ui.resolvingSymlinksInPath().path+"/"),let data=try? Data(contentsOf:candidate),data.count<=24*1024*1024 else{notFound(c);return}
            let types=["html":"text/html; charset=utf-8","css":"text/css","js":"application/javascript","svg":"image/svg+xml","jpg":"image/jpeg","png":"image/png","wasm":"application/wasm"]
            respond(c,"200 OK",types[candidate.pathExtension] ?? "application/octet-stream",data,head:head);return
        }
        let cache="/p/cache/\(token)/"
        if path.hasPrefix(cache){
            let bits=path.dropFirst(cache.count).split(separator:"/");guard bits.count==2,UUID(uuidString:String(bits[0])) != nil,bits[1]=="media.mp4" else{notFound(c);return}
            guard castPeer==nil || castCache==String(bits[0]) else{notFound(c);return}
            let file=downloads.appendingPathComponent(String(bits[0])).appendingPathComponent("media.mp4");serveFile(c,file,headers["range"],head);return
        }
        let mediaPrefix="/p/media/\(token)/"
        if path.hasPrefix(mediaPrefix),castPeer==nil || castCache==nil {let bits=path.dropFirst(mediaPrefix.count).split(separator:"/");guard bits.count==2,let remote=remote(String(bits[0])) else{notFound(c);return};serveRemote(c,remote,headers["range"],head);return}
        // Images requested by the shared UI's px() helper. No arbitrary local-file reads.
        let q=(parts.queryItems ?? []).reduce(into:[String:String]()){$0[$1.name]=$1.value}
        if castPeer==nil,path=="/p",q["t"]==token,q["img"]=="1",let raw=q["u"],let url=try? httpURL(unb64(raw)){
            var req=URLRequest(url:url,timeoutInterval:15);req.setValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",forHTTPHeaderField:"User-Agent");if let r=q["r"],let ref=try? httpURL(unb64(r)){req.setValue(ref.absoluteString,forHTTPHeaderField:"Referer")}
            URLSession.shared.dataTask(with:req){[weak self] data,response,error in
                guard let self=self else{c.cancel();return};guard error==nil,let res=response as? HTTPURLResponse,(200..<300).contains(res.statusCode),let data=data,data.count<=12*1024*1024,let mime=res.mimeType,mime.hasPrefix("image/"),mime != "image/svg+xml" else{self.notFound(c);return}
                self.respond(c,"200 OK",mime,data,head:head)
            }.resume();return
        }
        notFound(c)
    }
    private func serveRemote(_ c:NWConnection,_ remote:Remote,_ range:String?,_ head:Bool){
        var req=URLRequest(url:remote.url,timeoutInterval:60);for(k,v) in remote.headers where !["host","content-length","connection","transfer-encoding","range","accept-encoding"].contains(k.lowercased()){req.setValue(v,forHTTPHeaderField:k)};req.setValue("identity",forHTTPHeaderField:"Accept-Encoding")
        if remote.hls || !remote.playlist.isEmpty {
            DispatchQueue.global(qos:.userInitiated).async{[weak self] in guard let self=self else{c.cancel();return};do{
                let text:String,baseURL:URL
                if remote.playlist.isEmpty{let (data,res)=try BlockingHTTP.fetch(req,limit:4*1024*1024);guard (200..<300).contains(res.statusCode),let decoded=String(data:data,encoding:.utf8)else{throw AppleError("无效播放列表")};text=decoded;baseURL=res.url ?? remote.url}else{text=remote.playlist;baseURL=remote.url}
                guard text.utf8.count<=4*1024*1024,text.trimmingCharacters(in:.whitespacesAndNewlines).hasPrefix("#EXTM3U") else{throw AppleError("无效 M3U8")}
                if self.castPeer != nil {
                    for line in text.components(separatedBy:.newlines) {
                        let upper=line.trimmingCharacters(in:.whitespaces).uppercased()
                        if upper.hasPrefix("#EXT-X-KEY:") || upper.hasPrefix("#EXT-X-SESSION-KEY:") {
                            guard upper.range(of:"(?:^|,)METHOD=(NONE|AES-128)(?:,|$)",options:.regularExpression) != nil || upper.range(of:":METHOD=(NONE|AES-128)(?:,|$)",options:.regularExpression) != nil, !upper.contains("KEYFORMAT=") || upper.contains("KEYFORMAT=\"IDENTITY\"") else {throw AppleError("电视不支持该媒体保护协议")}
                        }
                    }
                }
                let result=self.rewritePlaylist(text,baseURL,remote.headers);self.respond(c,"200 OK","application/vnd.apple.mpegurl",Data(result.utf8),head:head)
            }catch{self.respond(c,"502 Bad Gateway","text/plain",Data(),head:head)}};return
        }
        if let range=range{req.setValue(range,forHTTPHeaderField:"Range")};if head{req.httpMethod="HEAD"}
        RemoteStream(c,head:head).start(req)
    }
    private func rewritePlaylist(_ text:String,_ baseURL:URL,_ headers:[String:String])->String{
        func local(_ raw:String,_ nested:Bool)->String{guard let url=URL(string:raw,relativeTo:baseURL)?.absoluteURL,(try? httpURL(url.absoluteString)) != nil else{return raw};let same=url.scheme==baseURL.scheme&&url.host==baseURL.host&&url.port==baseURL.port;let safeHeaders=same ? headers:headers.filter{["user-agent","referer"].contains($0.key.lowercased())};return register(url:url,headers:safeHeaders,hls:nested || ["m3u8","hls"].contains(url.pathExtension.lowercased()))}
        let regex=try! NSRegularExpression(pattern:"URI=\"([^\"]+)\"");var variant=false
        return text.components(separatedBy:.newlines).map{raw in var line=raw.trimmingCharacters(in:.whitespaces);if line.hasPrefix("#"){if line.hasPrefix("#EXT-X-STREAM-INF:"){variant=true};let nested=line.hasPrefix("#EXT-X-MEDIA:") || line.hasPrefix("#EXT-X-I-FRAME-STREAM-INF:");for m in regex.matches(in:line,range:NSRange(line.startIndex...,in:line)).reversed(){if let r=Range(m.range(at:1),in:line){line.replaceSubrange(r,with:local(String(line[r]),nested))}};return line};guard !line.isEmpty else{return line};let r=local(line,variant);variant=false;return r}.joined(separator:"\n")
    }
    private func unb64(_ raw:String)->String{var s=raw.replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/");s+=String(repeating:"=",count:(4-s.count%4)%4);return Data(base64Encoded:s).flatMap{String(data:$0,encoding:.utf8)} ?? ""}
    private func serveFile(_ c:NWConnection,_ file:URL,_ range:String?,_ head:Bool){
        guard let attributes=try? FileManager.default.attributesOfItem(atPath:file.path),let size=(attributes[.size] as? NSNumber)?.int64Value,size>0,let handle=try? FileHandle(forReadingFrom:file) else{notFound(c);return}
        var start:Int64=0,end=size-1,partial=false
        if let range=range,range.hasPrefix("bytes="){
            let pieces=range.dropFirst(6).split(separator:"-",maxSplits:1,omittingEmptySubsequences:false)
            if pieces.count==2 { if pieces[0].isEmpty,let n=Int64(pieces[1]),n>0 {start=max(0,size-n);partial=true} else if let n=Int64(pieces[0]),n>=0{start=n;end=min(end,Int64(pieces[1]) ?? end);partial=true} }
            if !partial || start>end || start>=size {try? handle.close();respond(c,"416 Range Not Satisfiable","text/plain",Data(),extra:"Content-Range: bytes */\(size)\r\n");return}
        }
        let length=end-start+1
        do{try handle.seek(toOffset:UInt64(start))}catch{try? handle.close();notFound(c);return}
        let status=partial ? "206 Partial Content":"200 OK", contentRange=partial ? "Content-Range: bytes \(start)-\(end)/\(size)\r\n":""
        let header=Data("HTTP/1.1 \(status)\r\nContent-Type: video/mp4\r\nContent-Length: \(length)\r\nAccept-Ranges: bytes\r\n\(contentRange)Connection: close\r\n\r\n".utf8)
        c.send(content:header,completion:.contentProcessed{[weak self] error in if error != nil || head{try? handle.close();c.cancel()}else{self?.stream(c,handle,length)}})
    }
    private func stream(_ c:NWConnection,_ file:FileHandle,_ remaining:Int64){
        guard remaining>0,let data=try? file.read(upToCount:Int(min(remaining,256*1024))),!data.isEmpty else{try? file.close();c.cancel();return}
        c.send(content:data,completion:.contentProcessed{[weak self] error in if error != nil{try? file.close();c.cancel()}else{self?.stream(c,file,remaining-Int64(data.count))}})
    }
}

/// Forward bytes without holding an entire film in memory. Content-length/range preserved.
private final class RemoteStream:NSObject,URLSessionDataDelegate,@unchecked Sendable {
    private let connection:NWConnection,head:Bool
    private var session:URLSession?,chunked=false,started=false,broken=false
    init(_ connection:NWConnection,head:Bool){self.connection=connection;self.head=head}
    func start(_ request:URLRequest){let config=URLSessionConfiguration.ephemeral;config.httpCookieStorage=nil;config.httpShouldSetCookies=false;let s=URLSession(configuration:config,delegate:self,delegateQueue:nil);session=s;s.dataTask(with:request).resume()}
    private func send(_ data:Data)->Bool{let done=DispatchSemaphore(value:0);var ok=false;connection.send(content:data,completion:.contentProcessed{error in ok=error==nil;done.signal()});return done.wait(timeout:.now()+30) == .success && ok}
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,completionHandler:@escaping(URLSession.ResponseDisposition)->Void){guard let r=response as? HTTPURLResponse else{completionHandler(.cancel);return};let mime=r.mimeType ?? "application/octet-stream";guard !["text/html","image/svg+xml","application/javascript","text/javascript"].contains(mime) else{completionHandler(.cancel);return};let status=r.statusCode;let length=r.expectedContentLength;chunked=length<0 || (r.value(forHTTPHeaderField:"Content-Encoding") ?? "identity") != "identity";let size=chunked ? "Transfer-Encoding: chunked\r\n":"Content-Length: \(length)\r\n";let range=r.value(forHTTPHeaderField:"Content-Range").map{"Content-Range: \($0)\r\n"} ?? "";started=true;broken = !send(Data("HTTP/1.1 \(status) \(HTTPURLResponse.localizedString(forStatusCode:status))\r\nContent-Type: \(mime)\r\n\(size)\(range)Accept-Ranges: bytes\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n\r\n".utf8));completionHandler(broken ? .cancel:.allow)}
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data){guard !head,!broken else{return};var payload=data;if chunked{payload=Data("\(String(data.count,radix:16))\r\n".utf8);payload.append(data);payload.append(Data("\r\n".utf8))};if !send(payload){broken=true;dataTask.cancel()}}
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void){guard let url=request.url,(try? httpURL(url.absoluteString)) != nil else{completionHandler(nil);return};var r=request;if url.host != response.url?.host || url.scheme != response.url?.scheme || url.port != response.url?.port{r.setValue(nil,forHTTPHeaderField:"Cookie");r.setValue(nil,forHTTPHeaderField:"Authorization")};completionHandler(r)}
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){if !started{_ = send(Data("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8))}else if chunked && !head && !broken && error==nil{_ = send(Data("0\r\n\r\n".utf8))};connection.cancel();session.finishTasksAndInvalidate();self.session=nil}
}
