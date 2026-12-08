import Foundation
#if canImport(Darwin)
import Darwin
#endif

/// Only IPv4 LAN peers are accepted, never arbitrary URLs from discovery packets.
enum SSDPDiscovery {
    static func isLAN(_ host: String) -> Bool {
        let fields = host.split(separator: ".", omittingEmptySubsequences: false)
        let b = fields.compactMap { UInt8($0) }
        guard fields.count == 4, b.count == 4, b.map({String($0)}).joined(separator:".") == host else { return false }
        return b[0] == 10 || (b[0] == 172 && (16...31).contains(b[1])) || (b[0] == 192 && b[1] == 168)
    }
    static func location(_ raw: String, peer: String) -> URL? {
        guard isLAN(peer), let u = URL(string: raw), u.scheme?.lowercased() == "http", u.host == peer, u.user == nil, u.password == nil, u.fragment == nil, u.port.map({(1...65535).contains($0)}) ?? true else { return nil }
        return u
    }
    static func response(_ data: Data, peer: String) -> URL? {
        guard data.count <= 8192, let text = String(data: data, encoding: .utf8) else { return nil }
        let lines = text.components(separatedBy: .newlines)
        guard lines.first?.uppercased().hasPrefix("HTTP/1.1 200 ") == true || lines.first?.uppercased().trimmingCharacters(in:.whitespacesAndNewlines) == "HTTP/1.1 200" else { return nil }
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":"), line[..<colon].trimmingCharacters(in:.whitespaces).lowercased() == "location" else { continue }
            return location(line[line.index(after:colon)...].trimmingCharacters(in:.whitespacesAndNewlines),peer:peer)
        }
        return nil
    }
    static let routeHint = "无法访问局域网。请允许优幕的本地网络权限，确认同一 Wi-Fi；虚拟机请使用能访问电视所在局域网的网络模式，然后重试。"
    #if canImport(Darwin)
    private static func address(_ ip: String, _ port: UInt16) -> sockaddr_in {
        var a = sockaddr_in(); a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); a.sin_family = sa_family_t(AF_INET); a.sin_port = port.bigEndian
        _ = ip.withCString { inet_pton(AF_INET,$0,&a.sin_addr) }; return a
    }
    private static func withAddress<T>(_ a: inout sockaddr_in, _ fn: (UnsafePointer<sockaddr>,socklen_t)->T) -> T {
        withUnsafePointer(to:&a) { $0.withMemoryRebound(to:sockaddr.self,capacity:1) { fn($0,socklen_t(MemoryLayout<sockaddr_in>.size)) } }
    }
    private static func ip(_ a: in_addr) -> String {
        var a=a, buf=[CChar](repeating:0,count:Int(INET_ADDRSTRLEN)); _ = inet_ntop(AF_INET,&a,&buf,socklen_t(buf.count)); return String(cString:buf)
    }
    static func interfaces() -> [String] {
        var head: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&head)==0, let first=head else{return []}; defer{freeifaddrs(first)}
        var result=[String](), cursor:UnsafeMutablePointer<ifaddrs>?=first
        while let item=cursor {
            let v=item.pointee; cursor=v.ifa_next
            guard let a=v.ifa_addr, a.pointee.sa_family==sa_family_t(AF_INET), (v.ifa_flags & UInt32(IFF_UP)) != 0, (v.ifa_flags & UInt32(IFF_LOOPBACK)) == 0, (v.ifa_flags & UInt32(IFF_MULTICAST)) != 0 else{continue}
            let host=a.withMemoryRebound(to:sockaddr_in.self,capacity:1){ip($0.pointee.sin_addr)}
            if isLAN(host),!result.contains(host){result.append(host)}
        };return result
    }
    /// The kernel selects the actual interface to the chosen receiver for the media relay.
    static func localAddress(for peer:String) throws -> String {
        guard isLAN(peer) else{throw AppleError("设备地址不在局域网")}
        let fd=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);guard fd>=0 else{throw AppleError(routeHint)};defer{Darwin.close(fd)}
        var target=address(peer,1900)
        guard withAddress(&target,{Darwin.connect(fd,$0,$1)})==0 else{throw AppleError(routeHint)}
        var local=sockaddr_in(),len=socklen_t(MemoryLayout<sockaddr_in>.size)
        let rc=withUnsafeMutablePointer(to:&local){$0.withMemoryRebound(to:sockaddr.self,capacity:1){getsockname(fd,$0,&len)}}
        let host=ip(local.sin_addr);guard rc==0,isLAN(host) else{throw AppleError(routeHint)};return host
    }
    static func discover() throws -> [JSON] {
        let ips=interfaces();guard !ips.isEmpty else{throw AppleError(routeHint)}
        var fds=[Int32]();defer{fds.forEach{Darwin.close($0)}}
        var sent=false,lastError:Int32=0
        let targets=["urn:schemas-upnp-org:device:MediaRenderer:1","urn:schemas-upnp-org:service:AVTransport:1","urn:schemas-upnp-org:device:MediaRenderer:2","urn:schemas-upnp-org:service:AVTransport:2"]
        for host in ips.prefix(16) {
            let fd=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);if fd<0{lastError=errno;continue};fds.append(fd)
            var local=address(host,0),iface=local.sin_addr,ttl:UInt8=2
            guard withAddress(&local,{Darwin.bind(fd,$0,$1)})==0, setsockopt(fd,IPPROTO_IP,IP_MULTICAST_IF,&iface,socklen_t(MemoryLayout<in_addr>.size))==0 else{lastError=errno;continue}
            _=setsockopt(fd,IPPROTO_IP,IP_MULTICAST_TTL,&ttl,socklen_t(MemoryLayout<UInt8>.size)); _=fcntl(fd,F_SETFL,O_NONBLOCK)
            var dest=address("239.255.255.250",1900)
            for st in targets {
                let msg=Data("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: \(st)\r\n\r\n".utf8)
                let n=msg.withUnsafeBytes{bytes in withAddress(&dest){sendto(fd,bytes.baseAddress,msg.count,0,$0,$1)}}
                if n==msg.count{sent=true}else{lastError=errno}
            }
        }
        guard sent else{throw AppleError("\(routeHint)（UDP \(lastError)）" )}
        let deadline=ProcessInfo.processInfo.systemUptime+3.2;var out=[JSON](),seen=Set<String>();var buffer=[UInt8](repeating:0,count:8192)
        while ProcessInfo.processInfo.systemUptime<deadline && out.count<32 {
            for fd in fds {
                for _ in 0..<16 {
                    var peer=sockaddr_in(),len=socklen_t(MemoryLayout<sockaddr_in>.size)
                    let n=buffer.withUnsafeMutableBytes{bytes in withUnsafeMutablePointer(to:&peer){$0.withMemoryRebound(to:sockaddr.self,capacity:1){recvfrom(fd,bytes.baseAddress,bytes.count,MSG_DONTWAIT,$0,&len)}}}
                    if n<=0{break};let host=ip(peer.sin_addr)
                    if let url=response(Data(buffer.prefix(n)),peer:host),seen.insert(url.absoluteString).inserted{out.append(["location":url.absoluteString,"peer":host]);if out.count>=32{return out}}
                }
            };Thread.sleep(forTimeInterval:0.025)
        };return out
    }
    #endif
}
