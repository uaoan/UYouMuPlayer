import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
#if canImport(FoundationXML)
import FoundationXML
#endif

/// iOS control point; requests are serialized by NativeCore's queue.
final class AppleDLNA {
    struct Service { let type:String; let url:URL }
    struct Renderer { let id:String; let peer:String; let name:String; let av:Service; let rc:Service? }
    private var devices=[String:Renderer](), current:Renderer?, relay:LocalHTTP?, title="", rate="1"
    private let ui:URL, downloads:URL
    private let scan:()throws->[JSON], fetch:(URLRequest)throws->(Data,HTTPURLResponse)
    init(ui:URL,downloads:URL,scan:@escaping()throws->[JSON]=SSDPDiscovery.discover,fetch:@escaping(URLRequest)throws->(Data,HTTPURLResponse)=CastHTTP.fetch){self.ui=ui;self.downloads=downloads;self.scan=scan;self.fetch=fetch}
    func close(){relay?.stop();relay=nil;current=nil;title="";rate="1"}
    func discover() throws -> [JSON] {
        let candidates=try scan();devices.removeAll();if let d=current{devices[d.id]=d}
        var errors=[Error]();for c in candidates.prefix(12){do{if let d=try describe(c.s("location"),peer:c.s("peer")){devices[d.id]=d}}catch{errors.append(error)}}
        if devices.isEmpty,!errors.isEmpty{throw AppleError("发现局域网设备，但无法读取投屏服务：\(errors[0].localizedDescription)")}
        return devices.values.sorted{$0.name<$1.name}.map{["id":$0.id,"name":$0.name,"volume":$0.rc != nil]}
    }
    func manual(_ raw:String)throws->[JSON]{
        guard let u=URL(string:raw),let peer=u.host,SSDPDiscovery.location(raw,peer:peer) != nil else{throw AppleError("请输入电视的局域网 UPnP 设备描述 HTTP 地址（包含端口和路径）")}
        guard let d=try describe(raw,peer:peer) else{throw AppleError("该地址不是支持 DLNA 投屏的设备描述")};devices[d.id]=d;return [["id":d.id,"name":d.name,"volume":d.rc != nil]]
    }
    private func describe(_ location:String,peer:String)throws->Renderer?{
        guard let url=SSDPDiscovery.location(location,peer:peer)else{return nil}
        let xml=try fetchXML(URLRequest(url:url,timeoutInterval:4))
        guard let device=xml.all("device").first(where:{$0.field("deviceType").contains(":MediaRenderer:")})else{return nil}
        let baseRaw=xml.field("URLBase"),base=baseRaw.isEmpty ? url:SSDPDiscovery.location(baseRaw,peer:peer)
        guard let base=base else{return nil}
        let services=(device.children.first(where:{$0.name=="serviceList"})?.children ?? []).compactMap{node -> Service? in
            let type=node.field("serviceType"),control=node.field("controlURL")
            guard type.range(of:"^urn:schemas-upnp-org:service:(AVTransport|RenderingControl):[0-9]+$",options:.regularExpression) != nil,!control.isEmpty,let resolved=URL(string:control,relativeTo:base)?.absoluteURL,let safe=SSDPDiscovery.location(resolved.absoluteString,peer:peer)else{return nil};return Service(type:type,url:safe)
        }
        guard let av=services.first(where:{$0.type.contains(":AVTransport:")})else{return nil};let name=device.field("friendlyName");return Renderer(id:url.absoluteString,peer:peer,name:name.isEmpty ? peer:name,av:av,rc:services.first(where:{$0.type.contains(":RenderingControl:")}))
    }
    private func fetchXML(_ req:URLRequest)throws->CastXML.Node{
        let (data,res)=try fetch(req)
        guard (200..<300).contains(res.statusCode)else{let code=(try? CastXML.parse(data).all("errorCode").first?.value) ?? nil;throw AppleError("设备拒绝请求（HTTP \(res.statusCode)\(code.map{" / UPnP \($0)"} ?? "")）")}
        if data.isEmpty{return CastXML.Node("empty")};return try CastXML.parse(data)
    }
    private func soap(_ service:Service,_ action:String,_ args:[(String,String)])throws->CastXML.Node{
        var req=URLRequest(url:service.url,timeoutInterval:6);req.httpMethod="POST";req.setValue("text/xml; charset=utf-8",forHTTPHeaderField:"Content-Type");req.setValue("\"\(service.type)#\(action)\"",forHTTPHeaderField:"SOAPACTION")
        let fields=([("InstanceID","0")]+args).map{"<\($0.0)>\(CastXML.escape($0.1))</\($0.0)>"}.joined()
        req.httpBody=Data("<?xml version=\"1.0\" encoding=\"utf-8\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:\(action) xmlns:u=\"\(service.type)\">\(fields)</u:\(action)></s:Body></s:Envelope>".utf8)
        return try fetchXML(req)
    }
    private func av(_ d:Renderer,_ action:String,_ args:[(String,String)]=[])throws->CastXML.Node{try soap(d.av,action,args)}
    private func summary(_ d:Renderer)->JSON{["active":true,"device":d.name,"deviceId":d.id,"title":title,"rate":rate,"volumeSupported":d.rc != nil]}
    func load(_ p:JSON,cacheID:String?)throws->JSON{
        guard let d=devices[p.s("device")] ?? (p.s("device").isEmpty ? current:nil)else{throw AppleError("请先选择投屏设备")}
        var nextRelay:LocalHTTP?,url:String,hls=p.b("hls")
        do{
            if cacheID != nil || p.b("relay") {
                let local=try SSDPDiscovery.localAddress(for:d.peer)
                let r=LocalHTTP(ui:ui,downloads:downloads,castPeer:d.peer,castHost:local,castCache:cacheID);nextRelay=r
                let sem=DispatchSemaphore(value:0);var started:Result<URL,Error>?;r.start{started=$0;sem.signal()}
                guard sem.wait(timeout:.now()+8) == .success,let result=started else{throw AppleError("媒体中转服务启动超时")};_ = try result.get()
                if let id=cacheID{url="\(r.base)/p/cache/\(r.token)/\(id)/media.mp4";hls=false}else{
                    let media=p.o("media");guard media["cencKey"]==nil,media["hlsKey"]==nil else{throw AppleError("电视不支持该媒体保护协议")};let remote=try httpURL(media.s("url"));var headers=media.o("headers").mapValues{String(describing:$0)};if !media.s("referer").isEmpty{headers["Referer"]=media.s("referer")};hls=media.b("hls") || !media.s("playlist").isEmpty || remote.pathExtension.lowercased()=="m3u8";url=r.register(url:remote,headers:headers,hls:hls,playlist:media.s("playlist"))
                }
            }else{let u=try httpURL(p.s("url"));guard let host=u.host,host != "localhost",!host.hasPrefix("127."),host != "::1",host != "[::1]",u.fragment==nil,p.s("url").count<=8192 else{throw AppleError("当前媒体地址无法直接投屏")};url=u.absoluteString}
            let nextTitle=String(p.s("title").prefix(300)),mime=hls ? "application/vnd.apple.mpegurl":"video/mp4"
            let meta="<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"1\" parentID=\"0\" restricted=\"1\"><dc:title>\(CastXML.escape(nextTitle))</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo=\"http-get:*:\(mime):*\">\(CastXML.escape(url))</res></item></DIDL-Lite>"
            _=try av(d,"SetAVTransportURI",[("CurrentURI",url),("CurrentURIMetaData",meta)]);_=try av(d,"Play",[("Speed","1")]);relay?.stop();relay=nextRelay;current=d;title=nextTitle;rate="1";return summary(d)
        }catch{nextRelay?.stop();throw error}
    }
    func status()throws->JSON{guard let d=current else{return ["active":false]};var result=summary(d)
        let pos=try av(d,"GetPositionInfo");result["position"]=CastXML.seconds(pos.deep("RelTime"));result["duration"]=CastXML.seconds(pos.deep("TrackDuration"))
        let state=try av(d,"GetTransportInfo");result["state"]=state.deep("CurrentTransportState");let speed=state.deep("CurrentSpeed");if !speed.isEmpty{result["rate"]=speed}
        if let rc=d.rc,let v=try? soap(rc,"GetVolume",[("Channel","Master")]){result["volume"]=Int(v.deep("CurrentVolume")) ?? 0};return result
    }
    func command(_ p:JSON)throws->Bool{guard let d=current else{throw AppleError("没有正在投屏的设备")};switch p.s("action"){
        case "play":_=try av(d,"Play",[("Speed",rate)])
        case "pause":_=try av(d,"Pause")
        case "stop":defer{close()};_=try av(d,"Stop")
        case "seek":let seconds=Double(p.s("value")) ?? 0;_=try av(d,"Seek",[("Unit","REL_TIME"),("Target",CastXML.time(seconds))])
        case "volume":guard let rc=d.rc else{throw AppleError("设备不支持远程音量")};_=try soap(rc,"SetVolume",[("Channel","Master"),("DesiredVolume",String(max(0,min(100,p.n("value",50)))))])
        case "rate":let speed=p.s("value");guard ["1/2","3/4","1","5/4","3/2","2","3"].contains(speed)else{throw AppleError("无效倍速")};_=try av(d,"Play",[("Speed",speed)]);rate=speed
        default:throw AppleError("未知投屏操作")};return true
    }
}
