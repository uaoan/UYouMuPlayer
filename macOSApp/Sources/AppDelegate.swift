import AppKit
import WebKit
import UniformTypeIdentifiers

@main final class AppDelegate:NSObject,NSApplicationDelegate,NSWindowDelegate,DeviceHost {
    private let host=WebHost(backend:JVMBackend())
    private lazy var files=FileActions(host)
    private var window:NSWindow!, errorPanel:NSStackView?, pickerOpen=false
    static func main(){let app=NSApplication.shared;let delegate=AppDelegate();app.delegate=delegate;app.setActivationPolicy(.regular);app.run();withExtendedLifetime(delegate){}}
    func applicationDidFinishLaunching(_ notification:Notification){
        let window=NSWindow(contentRect:NSRect(x:0,y:0,width:1080,height:740),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false);window.title="优幕 1.0.9";window.minSize=NSSize(width:560,height:420);window.backgroundColor = .black;window.isReleasedWhenClosed=false;window.delegate=self;window.center();self.window=window
        host.deviceHost=self;let container=NSView();window.contentView=container;let web=host.web!;web.translatesAutoresizingMaskIntoConstraints=false;container.addSubview(web);NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo:container.leadingAnchor),web.trailingAnchor.constraint(equalTo:container.trailingAnchor),web.topAnchor.constraint(equalTo:container.topAnchor),web.bottomAnchor.constraint(equalTo:container.bottomAnchor)])
        host.showError={[weak self] message in self?.error(message)};host.uiReady={[weak self] in self?.errorPanel?.removeFromSuperview();self?.errorPanel=nil};window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true);host.start()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{true}
    func applicationWillTerminate(_ notification:Notification){host.stop()}
    func windowDidBecomeKey(_ notification:Notification){window.makeFirstResponder(host.web);host.web.evaluateJavaScript("window.dispatchEvent(new Event('resize'))",completionHandler:nil)}
    private func error(_ message:String){errorPanel?.removeFromSuperview();let label=NSTextField(wrappingLabelWithString:message);label.textColor = .white;label.alignment = .center;let button=NSButton(title:"重试",target:self,action:#selector(retry));let panel=NSStackView(views:[label,button]);panel.orientation = .vertical;panel.spacing=16;panel.translatesAutoresizingMaskIntoConstraints=false;guard let view=window.contentView else{return};view.addSubview(panel);NSLayoutConstraint.activate([panel.centerXAnchor.constraint(equalTo:view.centerXAnchor),panel.centerYAnchor.constraint(equalTo:view.centerYAnchor),label.widthAnchor.constraint(lessThanOrEqualTo:view.widthAnchor,multiplier:0.8)]);errorPanel=panel}
    @objc private func retry(){errorPanel?.removeFromSuperview();errorPanel=nil;host.retry()}
    private func choose(folder:Bool,multiple:Bool,types:[UTType]=[],completion:@escaping([URL])->Void){guard !pickerOpen else{completion([]);return};pickerOpen=true;let dialog=NSOpenPanel();dialog.canChooseDirectories=folder;dialog.canChooseFiles = !folder;dialog.allowsMultipleSelection=multiple;dialog.canCreateDirectories=folder;dialog.allowedContentTypes=types;dialog.beginSheetModal(for:window){[weak self] response in self?.pickerOpen=false;completion(response == .OK ? dialog.urls:[])}}
    private func save(name:String,data:Data,completion:@escaping(Result<Bool,Error>)->Void){guard !pickerOpen else{completion(.failure(AppleError("已有文件选择窗口打开")));return};pickerOpen=true;let dialog=NSSavePanel();dialog.nameFieldStringValue=URL(fileURLWithPath:name).lastPathComponent;dialog.beginSheetModal(for:window){[weak self] response in self?.pickerOpen=false;guard response == .OK,let url=dialog.url else{completion(.success(false));return};do{try data.write(to:url,options:.atomic);completion(.success(true))}catch{completion(.failure(error))}}}
    func device(_ method:String,_ p:JSON,_ reply:@escaping(JSON)->Void){switch method{
        case "device.pickFile":let multi=p.b("multiple"),accept=p.s("accept");reply(success(["pending":true]));choose(folder:false,multiple:multi,types:accept.contains(".zip") ? [.zip]:accept.contains(".json") && !multi ? [.json]:[]){[weak self] in self?.files.picked($0,multiple:multi)}
        case "device.importModuleFolders","device.importModuleZips":let folder=method.hasSuffix("Folders");reply(success());choose(folder:folder,multiple:true,types:folder ? []:[.zip]){[weak self] in self?.files.importModules($0,folders:folder)}
        case "device.exportModules":reply(success());files.exportModules(p){[weak self] result in DispatchQueue.main.async{guard let self=self else{return};switch result{case .success(let item):self.save(name:item.0,data:item.1){result in switch result{case .success(let ok):self.host.emit("moduleExported",ok ? ["ok":true]:["cancelled":true]);case .failure(let e):self.host.emit("moduleExported",["error":e.localizedDescription])}};case .failure(let e):self.host.emit("moduleExported",["error":e.localizedDescription])}}}
        case "device.saveBackup":reply(success());save(name:p.s("kind")=="layout" ? "调整界面.json":"优幕-观看记录-\(stamp()).json",data:Data(p.s("text").utf8)){[weak self] result in switch result{case .success(let ok):self?.host.emit("backupSaved",ok ? ["ok":true]:["cancelled":true]);case .failure(let e):self?.host.emit("backupSaved",["error":e.localizedDescription])}}
        case "device.exportLiveSources":reply(success());host.backend.request("apple.exportLiveSources",p){[weak self] result in DispatchQueue.main.async{guard let self=self else{return};let item=result.o("data");if result.b("ok"),let bytes=Data(base64Encoded:item.s("base64")){self.save(name:item.s("name","优幕-直播源.zip"),data:bytes){r in switch r{case .success(let ok):self.host.emit("liveSourcesExported",ok ? ["ok":true]:["cancelled":true]);case .failure(let e):self.host.emit("liveSourcesExported",["error":e.localizedDescription])}}}else{self.host.emit("liveSourcesExported",["error":result.s("error","导出失败")])}}}
        case "device.posterDiagnostics":host.backend.request("logs.posterDiagnostics",[:]){result in DispatchQueue.main.async{reply(result.b("ok") ? success(result["data"] ?? "暂无封面诊断"):result)}}
        case "device.pipState":reply(success(["on":false]))
        case "device.downloadUpdate","device.installUpdate":reply(fail("macOS 版本请前往官方发布页下载安装"))
        case "device.savePoster":do{let data=try files.poster(p);save(name:p.s("name","影视封面")+".png",data:data){[weak self] result in switch result{case .success(let ok):reply(success(ok));if ok{self?.host.emit("posterSaved",["ok":true])};case .failure(let e):reply(failure(e))}}}catch{reply(failure(error))}
        case "device.chooseDownloadFolder":choose(folder:true,multiple:false){[weak self] urls in guard let url=urls.first else{reply(success(NSNull()));return};self?.host.backend.request("apple.chooseDownloadFolder",["path":url.path],reply)}
        case "device.openCacheFolder":host.backend.request("downloads.path",[:]){result in DispatchQueue.main.async{if result.b("ok"),let path=result["data"] as? String{reply(NSWorkspace.shared.open(URL(fileURLWithPath:path)) ? success():fail("无法打开目录"))}else{reply(result)}}}
        case "device.copy":NSPasteboard.general.clearContents();reply(success(NSPasteboard.general.setString(p.s("text"),forType:.string)))
        case "device.openExternal":do{reply(NSWorkspace.shared.open(try httpURL(p.s("url"))) ? success():fail("无法打开链接"))}catch{reply(failure(error))}
        case "device.window":switch p.s("action"){case "state":reply(success(["nativeDecorated":true,"maximized":window.isZoomed]));return;case "minimize":window.miniaturize(nil);case "maximize":window.zoom(nil);case "close":window.performClose(nil);default:break};reply(success())
        case "device.fullscreen":if window.styleMask.contains(.fullScreen) != p.b("on"){window.toggleFullScreen(nil)};reply(success())
        case "device.exit":reply(success());NSApp.terminate(nil)
        case "device.volume","device.brightness":reply(success(["value":1]))
        case "device.keepScreenOn","device.orientation","device.systemBars","device.playerInsets","device.haptic":reply(success())
        case "device.takeShortcut":reply(success(NSNull()))
        default:reply(fail("macOS 尚未移植原生接口：\(method)"))
        }}
}
