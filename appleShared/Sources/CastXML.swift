import Foundation
#if canImport(FoundationXML)
import FoundationXML
#endif

final class CastXML:NSObject,XMLParserDelegate {
    final class Node {
        let name:String;var text="",children=[Node]();init(_ name:String){self.name=name}
        var value:String{text.trimmingCharacters(in:.whitespacesAndNewlines)}
        func field(_ key:String)->String{children.first(where:{$0.name==key})?.value ?? ""}
        func all(_ key:String)->[Node]{(name==key ? [self]:[])+children.flatMap{$0.all(key)}}
        func deep(_ key:String)->String{all(key).first?.value ?? ""}
    }
    private let root=Node("root");private var stack=[Node](),count=0,invalid=false
    static func parse(_ data:Data)throws->Node{
        guard data.count<=512*1024,let text=String(data:data,encoding:.utf8),!text.contains("\0"),!text.uppercased().contains("<!DOCTYPE"),!text.uppercased().contains("<!ENTITY")else{throw AppleError("不安全的设备 XML")}
        let reader=CastXML(),parser=XMLParser(data:data);reader.stack=[reader.root];parser.shouldProcessNamespaces=true;parser.shouldResolveExternalEntities=false;parser.delegate=reader
        guard parser.parse(),!reader.invalid,let result=reader.root.children.first else{throw AppleError("设备 XML 无效")};return result
    }
    func parser(_ parser:XMLParser,didStartElement elementName:String,namespaceURI:String?,qualifiedName:String?,attributes attributeDict:[String:String]){count+=1;guard count<=10000,stack.count<64 else{invalid=true;parser.abortParsing();return};let n=Node(elementName);stack.last?.children.append(n);stack.append(n)}
    func parser(_ parser:XMLParser,foundCharacters string:String){stack.last?.text+=string}
    func parser(_ parser:XMLParser,didEndElement elementName:String,namespaceURI:String?,qualifiedName:String?){if stack.count>1{stack.removeLast()}}
    static func escape(_ s:String)->String{s.replacingOccurrences(of:"&",with:"&amp;").replacingOccurrences(of:"<",with:"&lt;").replacingOccurrences(of:">",with:"&gt;").replacingOccurrences(of:"\"",with:"&quot;").replacingOccurrences(of:"'",with:"&apos;")}
    static func seconds(_ s:String)->Double{let a=s.split(separator:":").compactMap{Double($0)};guard a.count==3,a.allSatisfy({$0.isFinite && $0>=0})else{return 0};return a[0]*3600+a[1]*60+a[2]}
    static func time(_ n:Double)->String{let s=Int(n.isFinite ? max(0,min(359999,n)):0);return String(format:"%02d:%02d:%02d",s/3600,s%3600/60,s%60)}
}

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
/// Limited HTTP responses, no redirects or ambient cookies for device control.
final class CastHTTP:NSObject,URLSessionDataDelegate,@unchecked Sendable {
    private var body=Data(),response:HTTPURLResponse?,error:Error?;private let done=DispatchSemaphore(value:0)
    static func fetch(_ req:URLRequest)throws->(Data,HTTPURLResponse){
        let handler=CastHTTP(),cfg=URLSessionConfiguration.ephemeral;cfg.httpShouldSetCookies=false;cfg.httpCookieStorage=nil;cfg.connectionProxyDictionary=[:];cfg.timeoutIntervalForRequest=req.timeoutInterval;cfg.timeoutIntervalForResource=req.timeoutInterval
        let session=URLSession(configuration:cfg,delegate:handler,delegateQueue:nil);defer{session.invalidateAndCancel()};session.dataTask(with:req).resume()
        guard handler.done.wait(timeout:.now()+req.timeoutInterval+1) == .success else{throw AppleError("设备连接超时，请检查局域网权限和网络")};if let e=handler.error{throw e};guard let r=handler.response else{throw AppleError("设备无响应")};return (handler.body,r)
    }
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,completionHandler:@escaping(URLSession.ResponseDisposition)->Void){self.response=response as? HTTPURLResponse;completionHandler(response.expectedContentLength>512*1024 ? .cancel:.allow)}
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data){if body.count+data.count>512*1024{dataTask.cancel();return};body.append(data)}
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void){completionHandler(nil)}
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){self.error=error;done.signal()}
}
