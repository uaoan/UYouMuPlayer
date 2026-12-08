import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

// Linux-only stand-ins for Apple-only socket/listener APIs. Controller and XML/HTTP code below are real.
#if !canImport(Darwin)
extension SSDPDiscovery {
    static func discover() throws -> [JSON] { [] }
    static func localAddress(for peer:String) throws -> String { "192.168.1.2" }
}
final class LocalHTTP {
    let base="http://192.168.1.2:12345", token="test-token"
    static var last:LocalHTTP?; var stopped=false
    init(ui:URL,downloads:URL,castPeer:String?=nil,castHost:String?=nil,castCache:String?=nil){Self.last=self;precondition(castPeer=="192.168.1.20" && castHost=="192.168.1.2")}
    func start(_ cb:(Result<URL,Error>)->Void){cb(.success(URL(string:base)!))}
    func stop(){stopped=true}
    func register(url:URL,headers:[String:String],hls:Bool,playlist:String="")->String{precondition(headers["Referer"]=="https://example.org/");return base+"/p/media/"+token+"/test/stream.m3u8"}
}
#endif
@main struct AppleCastProtocolTest {
    static func main() throws {
        let peer="192.168.1.20", loc="http://\(peer):1400/device.xml"
        let reply=Data("HTTP/1.1 200 OK\r\nLOCATION: \(loc)\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n".utf8)
        precondition(SSDPDiscovery.response(reply,peer:peer)?.absoluteString==loc)
        precondition(SSDPDiscovery.response(reply,peer:"192.168.1.21")==nil)
        for host in ["127.0.0.1","8.8.8.8","192.168.1.256","192.168.001.1","172.32.0.1"]{precondition(!SSDPDiscovery.isLAN(host))}
        precondition(SSDPDiscovery.location("http://user@\(peer)/x",peer:peer)==nil)
        precondition(SSDPDiscovery.location("http://\(peer)/x#y",peer:peer)==nil)
        precondition(SSDPDiscovery.response(Data("HTTP/1.1 404 Bad\r\nLOCATION: \(loc)".utf8),peer:peer)==nil)
        print("PASS SSDP response parsing, LAN IPv4 validation and same-peer URL isolation")
        let xml="""
        <root xmlns="urn:schemas-upnp-org:device-1-0"><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>电视 &amp; 音箱</friendlyName><serviceList><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/av</controlURL></service><service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service></serviceList></device></root>
        """
        let parsed=try CastXML.parse(Data(xml.utf8));precondition(parsed.all("device").first?.field("friendlyName")=="电视 & 音箱")
        precondition((try? CastXML.parse(Data("<!DOCTYPE root [<!ENTITY e SYSTEM 'file:///etc/passwd'>]><root>&e;</root>".utf8)))==nil)
        precondition(CastXML.time(3723.5)=="01:02:03" && CastXML.seconds("01:02:03.5")==3723.5 && CastXML.time(.infinity)=="00:00:00")
        print("PASS namespace XML, entity rejection, escaping and playback time conversion")
        #if !canImport(Darwin)
        var actions=[String](),rejectPlay=false
        let core=AppleDLNA(ui:URL(fileURLWithPath:"/tmp/ui"),downloads:URL(fileURLWithPath:"/tmp/dl"),scan:{[["location":loc,"peer":peer],["location":"http://8.8.8.8/x","peer":peer]]},fetch:{req in
            precondition(req.url?.host==peer)
            let a=req.value(forHTTPHeaderField:"SOAPACTION")?.components(separatedBy:"#").last?.replacingOccurrences(of:"\"",with:"") ?? "describe";actions.append(a)
            let payload=String(data:req.httpBody ?? Data(),encoding:.utf8) ?? ""
            var status=200,result="<Response/>"
            if a=="describe"{result=xml}
            if a=="SetAVTransportURI"{precondition(payload.contains("CurrentURI") && payload.contains("DIDL-Lite"));precondition(payload.contains("example.org") || payload.contains("192.168.1.2:12345"))}
            if a=="Seek"{precondition(payload.contains("00:01:03"))}
            if a=="SetVolume"{precondition(payload.contains("<DesiredVolume>100</DesiredVolume>"))}
            if a=="GetPositionInfo"{result="<Response><RelTime>00:01:03</RelTime><TrackDuration>00:03:00</TrackDuration></Response>"}
            if a=="GetTransportInfo"{result="<Response><CurrentTransportState>PLAYING</CurrentTransportState><CurrentSpeed>1</CurrentSpeed></Response>"}
            if a=="GetVolume"{result="<Response><CurrentVolume>42</CurrentVolume></Response>"}
            if a=="Play" && rejectPlay{status=500;result="<Fault><errorCode>701</errorCode></Fault>"}
            return (Data(result.utf8),HTTPURLResponse(url:req.url!,statusCode:status,httpVersion:"HTTP/1.1",headerFields:nil)!)
        })
        let devices=try core.discover();precondition(devices.count==1 && devices[0].s("name")=="电视 & 音箱")
        let manual=try core.manual(loc);precondition(manual.count==1)
        let result=try core.load(["device":loc,"url":"https://example.org/video.mp4","title":"A & B"],cacheID:nil);precondition(result.b("active"))
        let state=try core.status();precondition(state.s("state")=="PLAYING" && state.n("position")==63 && state.n("duration")==180 && state.n("volume")==42)
        for (action,value) in [("pause",0),("seek",63),("volume",120)] { _=try core.command(["action":action,"value":value]) }
        _=try core.command(["action":"rate","value":"3/2"])
        _=try core.command(["action":"stop"]);let stopped=try core.status();precondition(!stopped.b("active"))
        print("PASS controller discovery, manual device, SOAP load/play/status/pause/seek/volume/rate/stop with mocked TV")
        _=try core.load(["device":loc,"relay":true,"media":["url":"https://example.org/a.m3u8","hls":true,"referer":"https://example.org/"]],cacheID:nil)
        let first=LocalHTTP.last!;rejectPlay=true
        precondition((try? core.load(["device":loc],cacheID:"cache-id"))==nil);precondition(LocalHTTP.last!.stopped && !first.stopped)
        rejectPlay=false;_=try core.load(["device":loc],cacheID:"cache-id");precondition(first.stopped);let last=LocalHTTP.last!;_=try core.command(["action":"stop"]);precondition(last.stopped)
        print("PASS relay selection, local-cache URI and cleanup on successful replacement, failed load and stop (mock listener)")
        #endif
    }
}
