import Foundation
import WebKit

protocol DeviceHost: AnyObject {
    func device(_ method:String,_ params:JSON,_ reply:@escaping(JSON)->Void)
}
final class WeakScriptHandler:NSObject,WKScriptMessageHandler {
    weak var host:WebHost?
    init(_ host:WebHost){self.host=host}
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){host?.receive(message)}
}
/// Both Apple targets execute the same production UI assets, not screenshots or mock pages.
final class WebHost:NSObject,WKNavigationDelegate,WKUIDelegate {
    let backend:AppleBackend
    private(set) var web:WKWebView!
    private var uiURL:URL?, ready=false, starting=false
    weak var deviceHost:DeviceHost?
    var showError:((String)->Void)?, uiReady:(()->Void)?
    init(backend:AppleBackend){self.backend=backend;super.init()
        let config=WKWebViewConfiguration();config.defaultWebpagePreferences.allowsContentJavaScript=true;config.mediaTypesRequiringUserActionForPlayback=[]
        #if os(iOS)
        config.allowsInlineMediaPlayback=true;config.allowsPictureInPictureMediaPlayback=true
        #endif
        let script="window.__bridge={post:function(m,p,i){window.webkit.messageHandlers.youmu.postMessage({method:m,params:p,id:i});}};"
        config.userContentController.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,forMainFrameOnly:true));config.userContentController.add(WeakScriptHandler(self),name:"youmu")
        web=WKWebView(frame:.zero,configuration:config);web.navigationDelegate=self;web.uiDelegate=self
        #if os(iOS)
        web.isOpaque=false;web.backgroundColor = .black;web.scrollView.backgroundColor = .black;web.scrollView.contentInsetAdjustmentBehavior = .never;web.scrollView.showsHorizontalScrollIndicator=false;web.scrollView.showsVerticalScrollIndicator=false
        #else
        if #available(macOS 12.0,*){web.underPageBackgroundColor = .black}
        #endif
    }
    func start(){guard !starting else{return};starting=true;backend.start{[weak self] result in DispatchQueue.main.async{guard let self=self else{return};self.starting=false;switch result{case .success(let url):self.uiURL=url;self.ready=false;self.web.load(URLRequest(url:url));case .failure(let error):self.showError?(error.localizedDescription)}}}}
    func retry(){if let url=uiURL{ready=false;web.load(URLRequest(url:url))}else{start()}}
    func stop(){web.configuration.userContentController.removeScriptMessageHandler(forName:"youmu");backend.stop()}
    func emit(_ event:String,_ data:JSON){DispatchQueue.main.async{[weak self] in self?.web.evaluateJavaScript("window.__emit&&window.__emit(\(jsonString(event)),\(jsonString(jsonString(data))))",completionHandler:nil)}}
    private func trusted(_ url:URL?)->Bool{guard let base=uiURL,let url=url else{return false};return url.scheme==base.scheme&&url.host==base.host&&url.port==base.port&&url.path==base.path}
    func receive(_ message:WKScriptMessage){guard message.frameInfo.isMainFrame,trusted(message.frameInfo.request.url),let body=message.body as? JSON,let id=body["id"] as? Int,let method=body["method"] as? String,method.count<=100,let raw=body["params"] as? String,raw.utf8.count<=96*1024*1024,let params=(try? decodeJSON(Data(raw.utf8))) as? JSON else{return}
        let reply:(JSON)->Void = {[weak self] value in DispatchQueue.main.async{self?.web.evaluateJavaScript("window.__resolve&&window.__resolve(\(id),\(jsonString(jsonString(value))))",completionHandler:nil)}}
        if method=="device.uiReady"{if !ready{ready=true;uiReady?()};reply(success());return}
        if method.hasPrefix("device."){if let host=deviceHost{host.device(method,params,reply)}else{reply(fail("原生宿主未就绪"))}}
        else if method.hasPrefix("apple."){reply(fail("此接口仅供原生宿主调用"))}
        else{backend.request(method,params,reply)}
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){if action.targetFrame?.isMainFrame != false && !trusted(action.request.url){decisionHandler(.cancel);return};decisionHandler(.allow)}
    func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){if (error as NSError).code != NSURLErrorCancelled{showError?(error.localizedDescription)}}
    func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){showError?(error.localizedDescription)}
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){retry()}
}
