import UIKit
import WebKit
import UniformTypeIdentifiers
import AVFoundation

@main final class AppDelegate:UIResponder,UIApplicationDelegate {
    var window:UIWindow?
    var orientationMask:UIInterfaceOrientationMask = .allButUpsideDown
    func application(_ application:UIApplication,didFinishLaunchingWithOptions launchOptions:[UIApplication.LaunchOptionsKey:Any]?=nil)->Bool{
        let window=UIWindow(frame:UIScreen.main.bounds);window.rootViewController=PlayerController();window.makeKeyAndVisible();self.window=window;return true
    }
    func application(_ application:UIApplication,supportedInterfaceOrientationsFor window:UIWindow?)->UIInterfaceOrientationMask{orientationMask}
}
final class PlayerController:UIViewController,DeviceHost,UIDocumentPickerDelegate {
    private let host=WebHost(backend:NativeCore())
    private lazy var files=FileActions(host)
    private var pickerCompletion:(([URL])->Void)?, saveCompletion:((Bool)->Void)?, saveTemp:URL?
    private var fullscreen=false, light=false
    private var initialBrightness:CGFloat?
    private var errorPanel:UIStackView?
    override func viewDidLoad(){super.viewDidLoad();view.backgroundColor = .black;host.deviceHost=self;let web=host.web!;web.translatesAutoresizingMaskIntoConstraints=false;view.addSubview(web)
        NSLayoutConstraint.activate([web.leadingAnchor.constraint(equalTo:view.leadingAnchor),web.trailingAnchor.constraint(equalTo:view.trailingAnchor),web.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor),web.bottomAnchor.constraint(equalTo:view.safeAreaLayoutGuide.bottomAnchor)])
        host.showError={[weak self] message in self?.error(message)};host.uiReady={[weak self] in self?.errorPanel?.removeFromSuperview();self?.errorPanel=nil};host.start()
        NotificationCenter.default.addObserver(self,selector:#selector(backgrounded),name:UIApplication.didEnterBackgroundNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(foregrounded),name:UIApplication.willEnterForegroundNotification,object:nil)
    }
    deinit{NotificationCenter.default.removeObserver(self);host.stop()}
    @objc private func backgrounded(){host.web.evaluateJavaScript("document.dispatchEvent(new Event('visibilitychange'))",completionHandler:nil)}
    @objc private func foregrounded(){host.web.evaluateJavaScript("window.dispatchEvent(new Event('resize'))",completionHandler:nil)}
    override var prefersStatusBarHidden:Bool{fullscreen}
    override var prefersHomeIndicatorAutoHidden:Bool{fullscreen}
    override var preferredStatusBarStyle:UIStatusBarStyle{light ? .darkContent:.lightContent}
    private func error(_ message:String){errorPanel?.removeFromSuperview();let label=UILabel();label.text=message;label.textColor = .white;label.numberOfLines=0;label.textAlignment = .center;let retry=UIButton(type:.system);retry.setTitle("重试",for:.normal);retry.addTarget(self,action:#selector(retryStartup),for:.touchUpInside);let panel=UIStackView(arrangedSubviews:[label,retry]);panel.axis = .vertical;panel.spacing=16;panel.translatesAutoresizingMaskIntoConstraints=false;view.addSubview(panel);NSLayoutConstraint.activate([panel.leadingAnchor.constraint(equalTo:view.leadingAnchor,constant:24),panel.trailingAnchor.constraint(equalTo:view.trailingAnchor,constant:-24),panel.centerYAnchor.constraint(equalTo:view.centerYAnchor)]);errorPanel=panel}
    @objc private func retryStartup(){errorPanel?.removeFromSuperview();errorPanel=nil;host.retry()}
    private func choose(_ types:[UTType],multiple:Bool,completion:@escaping([URL])->Void){guard pickerCompletion==nil,saveCompletion==nil,presentedViewController==nil else{completion([]);return};let picker=UIDocumentPickerViewController(forOpeningContentTypes:types,asCopy:false);picker.allowsMultipleSelection=multiple;picker.delegate=self;pickerCompletion=completion;present(picker,animated:true)}
    private func save(_ name:String,_ data:Data,completion:@escaping(Bool)->Void){guard pickerCompletion==nil,saveCompletion==nil,presentedViewController==nil else{completion(false);return};do{let dir=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString);try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true);let file=dir.appendingPathComponent(URL(fileURLWithPath:name).lastPathComponent);try data.write(to:file);let p=UIDocumentPickerViewController(forExporting:[file],asCopy:true);p.delegate=self;saveTemp=dir;saveCompletion=completion;present(p,animated:true)}catch{completion(false)}}
    func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]){if let cb=saveCompletion{saveCompletion=nil;cb(!urls.isEmpty);cleanup()}else{let cb=pickerCompletion;pickerCompletion=nil;cb?(urls)}}
    func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){if let cb=saveCompletion{saveCompletion=nil;cb(false);cleanup()}else{let cb=pickerCompletion;pickerCompletion=nil;cb?([])}}
    private func cleanup(){if let dir=saveTemp{try? FileManager.default.removeItem(at:dir)};saveTemp=nil}
    private func orientation(_ mode:String){let mask:UIInterfaceOrientationMask=mode=="landscape" ? .landscape:mode=="portrait" ? .portrait:.allButUpsideDown;(UIApplication.shared.delegate as? AppDelegate)?.orientationMask=mask;setNeedsUpdateOfSupportedInterfaceOrientations();view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations:mask)){_ in}}
    func device(_ method:String,_ p:JSON,_ reply:@escaping(JSON)->Void){switch method{
        case "device.pickFile":let multi=p.b("multiple"),accept=p.s("accept");let types:[UTType]=accept.contains(".zip") ? [.zip]:accept.contains(".json") && !multi ? [.json]:[.data];reply(success(["pending":true]));choose(types,multiple:multi){[weak self] in self?.files.picked($0,multiple:multi)}
        case "device.importModuleFolders","device.importModuleZips":let folder=method.hasSuffix("Folders");reply(success());choose(folder ? [.folder]:[.zip],multiple:true){[weak self] in self?.files.importModules($0,folders:folder)}
        case "device.exportModules":reply(success());files.exportModules(p){[weak self] result in DispatchQueue.main.async{guard let self=self else{return};switch result{case .success(let item):self.save(item.0,item.1){self.host.emit("moduleExported",$0 ? ["ok":true]:["cancelled":true])};case .failure(let e):self.host.emit("moduleExported",["error":e.localizedDescription])}}}
        case "device.exportThemeZip":reply(success());if let bytes=Data(base64Encoded:p.s("base64")){let raw=p.s("name","优幕-主题.zip");let nm=raw.hasSuffix(".zip") ? raw : raw+".zip";save(nm,bytes){[weak self] ok in self?.host.emit("themeExported",ok ? ["ok":true]:["cancelled":true])}}else{host.emit("themeExported",["error":"主题包编码无效"])}
        case "device.exportLiveSources":reply(success());host.backend.request("apple.exportLiveSources",p){[weak self] result in DispatchQueue.main.async{guard let self=self else{return};let item=result.o("data");if result.b("ok"),let bytes=Data(base64Encoded:item.s("base64")){self.save(item.s("name","优幕-直播源.zip"),bytes){self.host.emit("liveSourcesExported",$0 ? ["ok":true]:["cancelled":true])}}else{self.host.emit("liveSourcesExported",["error":result.s("error","导出失败")])}}}
        case "device.saveBackup":reply(success());save(p.s("kind")=="layout" ? "调整界面.json":"优幕-观看记录-\(stamp()).json",Data(p.s("text").utf8)){[weak self] ok in self?.host.emit("backupSaved",ok ? ["ok":true]:["cancelled":true])}
        case "device.savePoster":do{let data=try files.poster(p);save("影视封面.png",data){[weak self] ok in reply(success(ok));if ok{self?.host.emit("posterSaved",["ok":true])}}}catch{reply(failure(error))}
        case "device.copy":UIPasteboard.general.string=p.s("text");reply(success())
        case "device.openExternal":do{let url=try httpURL(p.s("url"));UIApplication.shared.open(url,options:[:]){reply($0 ? success():fail("无法打开链接"))}}catch{reply(failure(error))}
        case "device.haptic":UIImpactFeedbackGenerator(style:.light).impactOccurred();reply(success())
        case "device.keepScreenOn":UIApplication.shared.isIdleTimerDisabled=p.b("on");reply(success())
        case "device.brightness":let v=(p["value"] as? NSNumber)?.doubleValue ?? -1;if v>=0{if initialBrightness==nil{initialBrightness=UIScreen.main.brightness};UIScreen.main.brightness=CGFloat(max(0,min(1,v)))}else if let original=initialBrightness{UIScreen.main.brightness=original;initialBrightness=nil};reply(success(["value":UIScreen.main.brightness]))
        case "device.volume":let value=(p["value"] as? NSNumber)?.doubleValue ?? -1;if value<0{reply(success(["value":AVAudioSession.sharedInstance().outputVolume]))}else{reply(fail("iOS 系统音量请使用音量键或控制中心"))}
        case "device.systemBars":light=p.b("light");setNeedsStatusBarAppearanceUpdate();reply(success())
        case "device.playerInsets":reply(success(["top":0,"bottom":0]))
        case "device.orientation":orientation(p.s("mode"));reply(success())
        case "device.fullscreen":fullscreen=p.b("on");setNeedsStatusBarAppearanceUpdate();setNeedsUpdateOfHomeIndicatorAutoHidden();reply(success())
        case "device.takeShortcut":reply(success(NSNull()))
        case "device.pipState":reply(fail("iOS 自定义后台画中画尚未接通"))
        case "device.exit":reply(fail("iOS 不支持应用主动退出，请使用系统手势"))
        case "device.openCacheFolder":reply(fail("缓存位于 iOS 应用沙盒，不能直接打开系统目录"))
        default:reply(fail("iOS 尚未移植原生接口：\(method)"))
        }}
}
