import Foundation
import JavaScriptCore
import CryptoKit
import Security

/// API-1 CommonJS execution isolated from the WKWebView / native UI bridge.
final class RuleEngine {
    private let shim: String, root: URL
    private var cache: [String:(Int64,Any)] = [:], sites:[String:String]=[:]
    init(root:URL) throws { self.root=root; guard let url=Bundle.main.url(forResource:"host_shim",withExtension:"js")else{throw AppleError("缺少规则运行时资源")};shim=try String(contentsOf:url,encoding:.utf8) }
    private func bytes(_ value:Any)->Data { if let o=value as? JSON{return Data(base64Encoded:o.s("__bytes")) ?? Data()};if let s=value as? String{return Data(s.utf8)};return Data((value as? [Int] ?? []).map{UInt8(truncatingIfNeeded:$0)}) }
    private func packed(_ data:Data)->JSON {["__bytes":data.base64EncodedString()]}
    private func stateFile(_ source:String)->URL{root.appendingPathComponent("rule-state-\(source).json")}
    private func state(_ source:String)->JSON{(try? decodeJSON(Data(contentsOf:stateFile(source)))) as? JSON ?? [:]}
    private func allowed(_ url:URL,_ mf:JSON)->Bool{let list=mf.a("hosts").compactMap{$0 as? String};guard !list.isEmpty else{return true};let h=url.host?.lowercased() ?? "";return list.contains{raw in let s=raw.lowercased().replacingOccurrences(of:"*.",with:"");return !s.isEmpty&&(h==s||h.hasSuffix("."+s))}}
    func run(source:String,manifest:JSON,script:String,fn:String,args:[Any],known:[String]=[]) throws -> Any {
        guard manifest.s("dialect") != "hghubx-v1" else{throw AppleError("iOS 尚未移植 HGhubX 规则")}
        guard let ctx=JSContext() else{throw AppleError("JavaScriptCore 初始化失败")}
        var exception:JSValue?
        ctx.exceptionHandler={_,value in exception=value}
        let native: @convention(block) (String,String)->String = { [weak self] op,raw in
            guard let self=self else{return jsonString(["__error":true,"message":"规则已关闭"])}
            do{return jsonString(try self.host(op,(try decodeJSON(Data(raw.utf8))) as? [Any] ?? [],source,manifest,fn,args,known))}
            catch{return jsonString(["__error":true,"message":error.localizedDescription])}
        }
        ctx.setObject(native,forKeyedSubscript:"__native" as NSString)
        ctx.evaluateScript("var __sourceId="+jsonString(source)+";\n"+shim)
        ctx.evaluateScript("var __exports=(function(){var module={exports:{}};var exports=module.exports;\n"+script+"\n;return module.exports;})()")
        if let e=exception{throw AppleError(e.toString() ?? "规则加载失败")}
        let keep=(["categories","catalogPage"].contains(fn)&&manifest.a("capabilities").contains{($0 as? String)=="catalogState"})
        if keep,let saved=state(source)["__catalog"] as? String {ctx.evaluateScript("if(typeof __exports.restoreCatalogState==='function')__exports.restoreCatalogState(JSON.parse("+jsonString(saved)+"));");exception=nil}
        let result=ctx.evaluateScript("JSON.stringify((function(){var f=__exports["+jsonString(fn)+"];if(typeof f!=='function')throw Error('规则未导出 '+"+jsonString(fn)+");var v=f.apply(__exports,"+jsonString(args)+");if(v&&typeof v.then==='function')throw Error('iOS 暂不支持异步规则');return v;})())")
        if let e=exception { if e.forProperty("loginRequired")?.toBool()==true {throw RuleLogin(message:e.forProperty("message")?.toString() ?? "需要验证")};throw AppleError(e.toString() ?? "规则执行失败") }
        if keep,let saved=ctx.evaluateScript("typeof __exports.catalogState==='function'?JSON.stringify(__exports.catalogState()):null")?.toString(),saved != "null",saved.utf8.count<=2*1024*1024{var s=state(source);s["__catalog"]=saved;try jsonData(s).write(to:stateFile(source),options:.atomic)}
        guard let raw=result?.toString(),raw != "undefined" else{return NSNull()};return try decodeJSON(Data(raw.utf8))
    }
    private func host(_ op:String,_ a:[Any],_ id:String,_ mf:JSON,_ fn:String,_ args:[Any],_ known:[String]) throws -> Any {
        func v(_ i:Int)->Any{i<a.count ? a[i]:NSNull()};func s(_ i:Int)->String{v(i) as? String ?? ""};func n(_ i:Int)->Int{(v(i) as? NSNumber)?.intValue ?? 0}
        switch op {
        case "fetch","fetchText","fetchPlaylist":
            var p=v(0) as? JSON ?? [:];if op=="fetchPlaylist"{p["method"]="GET";p["binary"]=false};let urls=[p.s("url")]+(op=="fetchText" ? p.a("mirrors").compactMap{$0 as? String}:[]);var last:Error=AppleError("请求地址为空")
            for raw in urls where !raw.isEmpty {do{let url=try httpURL(raw);guard op=="fetchPlaylist" || allowed(url,mf) else{throw AppleError("请求域名未声明")};var req=URLRequest(url:url,timeoutInterval:Double(max(1000,min(p.n("timeoutMs",15000),30000)))/1000);req.httpMethod=p.s("method",p["body"]==nil ? "GET":"POST");for (k,val) in p.o("headers"){req.setValue(String(describing:val),forHTTPHeaderField:k)};for (k,h) in [("referer","Referer"),("userAgent","User-Agent"),("cookie","Cookie")] where !p.s(k).isEmpty{req.setValue(p.s(k),forHTTPHeaderField:h)};if let body=p["body"],!(body is NSNull){req.httpBody=bytes(body)}
                let (data,response)=try BlockingHTTP.fetch(req,limit:max(1,min(p.n("maxBodyBytes",p.n("limit",10*1024*1024)),32*1024*1024)),follow:p.b("followRedirects",true),allow:{op=="fetchPlaylist" || self.allowed($0,mf)})
                let text=String(data:data,encoding:.utf8) ?? "";var hs:JSON=[:];for (k,val) in response.allHeaderFields{let key=String(describing:k);let a=[String(describing:val)];hs[key]=a;hs[key.lowercased()]=a}
                if response.statusCode>=400 && !p.b("anyStatus") && !(p.a("acceptStatus") as? [Int] ?? []).contains(response.statusCode){return ["__error":true,"message":"HTTP \(response.statusCode)","status":response.statusCode,"body":String(text.prefix(65536)),"blocked":[403,429].contains(response.statusCode)] as JSON}
                if let u=response.url{sites[id]="\(u.scheme ?? "https")://\(u.host ?? "")"}
                var result:JSON=["status":response.statusCode,"url":response.url?.absoluteString ?? raw,"headers":hs,"body":p.b("binary") ? packed(data) as Any:text as Any,"blocked":false,"oversized":false]
                if op=="fetchPlaylist"{guard text.trimmingCharacters(in:.whitespacesAndNewlines).hasPrefix("#EXTM3U") else{throw AppleError("无效 M3U8")};let duration=text.split(separator:"\n").filter{$0.hasPrefix("#EXTINF:")}.compactMap{Double($0.dropFirst(8).split(separator:",").first ?? "")}.reduce(0,+);result["playlist"]=text;result["durationMs"]=duration*1000};return result
            }catch{last=error}}
            throw last
        case "prepareWebMedia":var m=v(0) as? JSON ?? [:];m["sourceName"]=s(1);return m
        case "finishMedia","log","reportProgress","lock","unlock":return NSNull() // calls are serialized by the native backend
        case "reserve":return ["ticket":NSNull()]
        case "retries":return 3
        case "maxPages":return 500
        case "preferredSite":return sites[id] ?? ""
        case "sleep":Thread.sleep(forTimeInterval:Double(max(0,min(n(0),30000)))/1000);return NSNull()
        case "catalogContext":return ["more":fn=="catalogPage" && ((args.first as? Int) ?? 1)>1,"background":false]
        case "isKnown":return known.contains(s(0))
        case "loadState":return state(id)[s(0)] ?? ""
        case "saveState":var st=state(id);st[s(0)]=s(1);let data=try jsonData(st);guard data.count<=8*1024*1024 else{throw AppleError("规则状态超过限制")};try data.write(to:stateFile(id),options:.atomic);return NSNull()
        case "cacheGet":let key=id+":"+s(0);if let e=cache[key],e.0==0 || e.0>stamp(){return e.1};cache.removeValue(forKey:key);return NSNull()
        case "cacheSet":if cache.count>4096{cache.removeAll()};cache[id+":"+s(0)]=(n(2)>0 ? stamp()+Int64(n(2)):0,v(1));return NSNull()
        case "resolveUrl":guard let url=URL(string:s(1),relativeTo:URL(string:s(0)))?.absoluteURL else{throw AppleError("无效地址")};return url.absoluteString
        case "parseUrl":guard let u=URLComponents(string:s(0)) else{throw AppleError("无效地址")};return ["scheme":u.scheme ?? "","hostname":u.host ?? "","host":(u.host ?? "")+(u.port.map{":\($0)"} ?? ""),"port":u.port.map(String.init) ?? "","path":u.percentEncodedPath,"query":u.percentEncodedQuery ?? "","fragment":u.percentEncodedFragment ?? "","userInfo":u.user != nil,"href":s(0)] as JSON
        case "preserveIntegers":return s(0).replacingOccurrences(of:"(?<=[:,\\[])(\\s*)(-?\\d{16,})(?=\\s*[,\\]}])",with:"$1\"$2\"",options:.regularExpression)
        case "utf8Encode":return packed(Data(s(0).utf8))
        case "utf8Decode":return String(data:bytes(v(0)),encoding:.utf8) ?? ""
        case "base64Encode":return bytes(v(0)).base64EncodedString()
        case "base64Decode":var text=s(0).replacingOccurrences(of:"-",with:"+").replacingOccurrences(of:"_",with:"/");text+=String(repeating:"=",count:(4-text.count%4)%4);guard let data=Data(base64Encoded:text) else{throw AppleError("无效 Base64")};return packed(data)
        case "hexEncode":return bytes(v(0)).map{String(format:"%02x",$0)}.joined()
        case "hexDecode":let chars=Array(s(0));guard chars.count%2==0 else{throw AppleError("无效 hex")};var d=Data();for i in stride(from:0,to:chars.count,by:2){guard let b=UInt8(String(chars[i...i+1]),radix:16) else{throw AppleError("无效 hex")};d.append(b)};return packed(d)
        case "md5":return packed(Data(Insecure.MD5.hash(data:bytes(v(0)))))
        case "sha256":return packed(Data(SHA256.hash(data:bytes(v(0)))))
        case "sha512":return packed(Data(SHA512.hash(data:bytes(v(0)))))
        case "randomBytes":var d=Data(count:max(0,min(n(0),1024*1024)));if !d.isEmpty{let status=d.withUnsafeMutableBytes{SecRandomCopyBytes(kSecRandomDefault,$0.count,$0.baseAddress!)};guard status==errSecSuccess else{throw AppleError("随机数生成失败")}};return packed(d)
        case "aesGcmSeal":let box=try AES.GCM.seal(bytes(v(2)),using:SymmetricKey(data:bytes(v(0))),nonce:AES.GCM.Nonce(data:bytes(v(1))),authenticating:bytes(v(3)));return packed(box.ciphertext+box.tag)
        case "aesGcmOpen":let data=bytes(v(2));guard data.count>=16 else{throw AppleError("无效 GCM 数据")};let box=try AES.GCM.SealedBox(nonce:AES.GCM.Nonce(data:bytes(v(1))),ciphertext:data.dropLast(16),tag:data.suffix(16));return packed(try AES.GCM.open(box,using:SymmetricKey(data:bytes(v(0))),authenticating:bytes(v(3))))
        default:throw AppleError("iOS 尚未移植规则宿主接口：\(op)")
        }
    }
}
struct RuleLogin:LocalizedError {let message:String;var errorDescription:String?{message}}

/// Bounded request body, redirect policy and timeout for synchronous rule APIs. Never runs on main thread.
final class BlockingHTTP:NSObject,URLSessionDataDelegate,@unchecked Sendable {
    private let limit:Int,follow:Bool,allow:(URL)->Bool,done=DispatchSemaphore(value:0)
    private var data=Data(),response:HTTPURLResponse?,error:Error?
    private init(_ limit:Int,_ follow:Bool,_ allow:@escaping(URL)->Bool){self.limit=limit;self.follow=follow;self.allow=allow}
    static func fetch(_ request:URLRequest,limit:Int=8*1024*1024,follow:Bool=true,allow:@escaping(URL)->Bool={_ in true}) throws -> (Data,HTTPURLResponse) {
        let delegate=BlockingHTTP(limit,follow,allow),cfg=URLSessionConfiguration.ephemeral;cfg.timeoutIntervalForResource=request.timeoutInterval+5;cfg.httpCookieStorage=nil;cfg.httpShouldSetCookies=false;cfg.httpAdditionalHeaders=["User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"]
        let session=URLSession(configuration:cfg,delegate:delegate,delegateQueue:nil),task=session.dataTask(with:request);task.resume();defer{session.invalidateAndCancel()}
        guard delegate.done.wait(timeout:.now()+request.timeoutInterval+6) == .success else{throw AppleError("请求超时")}
        if let error=delegate.error{throw error};guard let response=delegate.response else{throw AppleError("服务器无响应")};return(delegate.data,response)
    }
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,completionHandler:@escaping(URLSession.ResponseDisposition)->Void){self.response=response as? HTTPURLResponse;if response.expectedContentLength>Int64(limit){error=AppleError("响应过大");completionHandler(.cancel)}else{completionHandler(.allow)}}
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data){if self.data.count+data.count>limit{error=AppleError("响应过大");dataTask.cancel()}else{self.data.append(data)}}
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void){guard follow else{completionHandler(nil);return};guard let u=request.url,(try? httpURL(u.absoluteString)) != nil,allow(u) else{error=AppleError("重定向地址未声明");completionHandler(nil);return};completionHandler(request)}
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){if self.error==nil{self.error=error};done.signal()}
}
