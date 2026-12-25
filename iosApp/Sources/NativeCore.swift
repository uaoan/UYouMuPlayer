import Foundation
import ZIPFoundation
import CryptoKit

/// iOS-native backend. JSON field names are kept compatible with the existing shared UI.
/// Unsupported methods return errors, never simulated successful operations.
final class NativeCore: NSObject, AppleBackend, URLSessionDownloadDelegate, @unchecked Sendable {
    private let queue=DispatchQueue(label:"youmu.ios.core",qos:.userInitiated)
    // Discovery and ordinary network requests do not mutate rule/module state. Keep their
    // requests off the serial rule queue, so a slow remote index cannot block all browsing.
    private let discoveryQueue=DispatchQueue(label:"youmu.ios.discovery",qos:.userInitiated)
    private let networkQueue=DispatchQueue(label:"youmu.ios.network",qos:.userInitiated)
    private var root:URL!, downloadRoot:URL!, server:LocalHTTP!, rules:RuleEngine!
    private var cast:AppleDLNA!
    private var downloads:[JSON]=[], running:[String:URLSessionDownloadTask]=[:], taskIDs:[Int:String]=[:], timing:[String:(Int64,Int64)]=[:], resumeData:[String:Data]=[:]
    private lazy var session:URLSession={let cfg=URLSessionConfiguration.default;cfg.timeoutIntervalForResource=24*3600;return URLSession(configuration:cfg,delegate:self,delegateQueue:nil)}()
    func start(_ completion:@escaping(Result<URL,Error>)->Void){queue.async{do{
        self.root=try appData();self.downloadRoot=self.root.appendingPathComponent("downloads",isDirectory:true);try FileManager.default.createDirectory(at:self.downloadRoot,withIntermediateDirectories:true)
        self.rules=try RuleEngine(root:self.root);self.downloads=self.list("downloads")
        for i in self.downloads.indices {if ["queued","downloading"].contains(self.downloads[i].s("status")){self.downloads[i]["status"]="paused";self.downloads[i]["speed"]=0}}
        try self.save("downloads",self.downloads);let ui=Bundle.main.resourceURL!.appendingPathComponent("WebUI");self.cast=AppleDLNA(ui:ui,downloads:self.downloadRoot);self.server=LocalHTTP(ui:ui,downloads:self.downloadRoot);self.server.start(completion)
    }catch{completion(.failure(error))}}}
    func stop(){queue.async{self.running.values.forEach{$0.cancel()};self.session.invalidateAndCancel();self.cast?.close();self.server?.stop()}}
    func request(_ method:String,_ params:JSON,_ completion:@escaping(JSON)->Void){
        let target=method.hasPrefix("category.") ? discoveryQueue : (["net.request","app.remoteConfig","app.updateLog","modules.probe","noticeImage.read","noticeImage.write","logvar.search","logvar.episodes","logvar.comments","logvar.episodeStats"].contains(method) || method.hasPrefix("cloudBackup.")) ? networkQueue : queue
        target.async{do{completion(success(try self.handle(method,params)))}catch let e as RuleLogin{completion(["ok":false,"error":e.message,"loginRequired":true])}catch{completion(failure(error))}}
    }
    private func file(_ name:String)->URL{root.appendingPathComponent(name+".json")}
    private func read(_ name:String)->Any?{try? decodeJSON(Data(contentsOf:file(name)))}
    private func obj(_ name:String)->JSON{read(name) as? JSON ?? [:]}
    private func list(_ name:String)->[JSON]{read(name) as? [JSON] ?? []}
    private func save(_ name:String,_ value:Any)throws{try jsonData(value).write(to:file(name),options:.atomic)}
    private func fetch(_ raw:String,limit:Int=8*1024*1024)throws->Data{let u=try httpURL(raw);let (data,res)=try BlockingHTTP.fetch(URLRequest(url:u,timeoutInterval:30),limit:limit,allow:{(try? httpURL($0.absoluteString)) != nil});guard (200..<300).contains(res.statusCode)else{throw AppleError("HTTP \(res.statusCode)")};return data}
    private func text(_ data:Data)throws->String{guard let t=String(data:data,encoding:.utf8)else{throw AppleError("文本不是 UTF-8")};return t}
    private func modules()->[JSON]{list("modules")}
    private func module(_ id:String)throws->JSON{guard let m=modules().first(where:{$0.o("manifest").s("id")==id})else{throw AppleError("视频源未安装")};return m}
    private func install(_ manifest:JSON,_ main:String)throws->JSON{
        let id=manifest.s("id");guard id.range(of:"^[a-z0-9_-]{1,64}$",options:.regularExpression) != nil,!manifest.s("name").isEmpty,!manifest.s("version").isEmpty,manifest.n("api",1)==1,["js","quickjs"].contains(manifest.s("runtime","js")),manifest.s("dialect") != "hghubx-v1",!main.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,main.utf8.count<=8*1024*1024 else{throw AppleError("不兼容的 API-1 规则或清单无效")}
        var entries=modules();if let i=entries.firstIndex(where:{$0.o("manifest").s("id")==id}){entries[i]["manifest"]=manifest;entries[i]["main"]=main}else{entries.append(["manifest":manifest,"main":main,"enabled":true])};try save("modules",entries);return ["id":id,"name":manifest.s("name"),"version":manifest.s("version")]
    }
    private func installFiles(_ mf:String,_ main:String)throws->JSON{guard let manifest=try decodeJSON(Data(mf.utf8)) as? JSON else{throw AppleError("清单格式无效")};return try install(manifest,main)}
    private func importBundle(_ data:Data)throws->JSON{
        guard data.count<=32*1024*1024 else{throw AppleError("ZIP 超过 32MB")};let archive=try Archive(data:data,accessMode:.read);var pairs:[String:[String:String]]=[:],order:[String]=[],total=0,count=0
        for e in archive{count+=1;guard count<=2000,e.uncompressedSize<=8*1024*1024 else{throw AppleError("ZIP 条目超限")};let path=e.path.replacingOccurrences(of:"\\",with:"/"),bits=path.split(separator:"/",omittingEmptySubsequences:true);guard !path.hasPrefix("/"),!bits.contains(".."),!bits.contains(".") else{throw AppleError("ZIP 路径无效")};guard e.type == .file,let last=bits.last,["manifest.json","main.js"].contains(last) else{continue};let parent=bits.dropLast().joined(separator:"/");if pairs[parent]==nil{pairs[parent]=[:];order.append(parent)};guard pairs[parent]?[String(last)]==nil else{throw AppleError("ZIP 存在重复模块文件")};var content=Data();_ = try archive.extract(e,consumer:{chunk in total+=chunk.count;guard total<=64*1024*1024,content.count+chunk.count<=8*1024*1024 else{throw AppleError("解压超过限制")};content.append(chunk)});pairs[parent]?[String(last)]=try text(content)}
        guard !pairs.isEmpty, pairs.count<=500 else{throw AppleError("无有效模块")};var installed:[JSON]=[],failed:[JSON]=[];for name in order {do{guard let pair=pairs[name],let mf=pair["manifest.json"],let main=pair["main.js"]else{throw AppleError("缺少模块文件")};installed.append(try installFiles(mf,main))}catch{failed.append(["id":name,"error":error.localizedDescription])}};return ["installed":installed,"failed":failed]
    }
    private func installText(_ raw:String)throws->Any{let t=raw.trimmingCharacters(in:.whitespacesAndNewlines);if !t.hasPrefix("{"){return try installURL(t)};guard let data=try decodeJSON(Data(t.utf8)) as? JSON else{throw AppleError("模块格式无效")};var mf=data.o("manifest");if let rt=mf["runtime"] as? JSON{mf["runtime"]=rt.s("kind")};guard let js=["main","script","code","mainJs"].compactMap({data[$0] as? String}).first else{throw AppleError("缺少内联规则")};return try install(mf,js)}
    private func installURL(_ raw:String)throws->Any{let u=try httpURL(raw.hasPrefix("http") ? raw:"https://"+raw);if u.pathExtension.lowercased()=="zip"{let r=try importBundle(fetch(u.absoluteString,limit:32*1024*1024));guard let first=(r["installed"] as? [JSON])?.first else{throw AppleError("ZIP 没有成功安装的模块")};return first};if u.pathExtension=="json",u.lastPathComponent != "manifest.json"{return try installText(text(fetch(u.absoluteString)))};let base=["manifest.json","main.js"].contains(u.lastPathComponent) ? u.deletingLastPathComponent():u;return try installFiles(text(fetch(base.appendingPathComponent("manifest.json").absoluteString)),text(fetch(base.appendingPathComponent("main.js").absoluteString)))}
    private func source(_ id:String,_ fn:String,_ args:[Any],known:[String]=[])throws->Any{let m=try module(id);guard m.b("enabled",true)else{throw AppleError("模块已停用")};return try rules.run(source:id,manifest:m.o("manifest"),script:m.s("main"),fn:fn,args:args,known:known)}
    private func viewing()->JSON{["format":"youmu-viewing-backup","schema":1,"exportedAt":stamp(),"history":list("history"),"favorites":list("favorites"),"progress":obj("progress")]}
    private func backup(_ prefix:String,_ value:Any)throws->String{let name="\(prefix)-\(stamp()).json";let dir=root.appendingPathComponent("backups");try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true);try jsonData(value).write(to:dir.appendingPathComponent(name),options:.atomic);return name}
    private func backups(_ prefix:String)->[URL]{let dir=root.appendingPathComponent("backups");return ((try? FileManager.default.contentsOfDirectory(at:dir,includingPropertiesForKeys:nil)) ?? []).filter{$0.lastPathComponent.range(of:"^\(prefix)-[0-9]+\\.json$",options:.regularExpression) != nil}.sorted{$0.lastPathComponent>$1.lastPathComponent}}
    private func backupURL(_ prefix:String,_ name:String)throws->URL{guard let url=backups(prefix).first(where:{$0.lastPathComponent==name})else{throw AppleError("备份不存在")};return url}
    private func layout()->JSON{let s=obj("settings");return s["uiLayoutV1"] as? JSON ?? ["format":"youmu-layout","schema":1,"groups":JSON(),"buttons":JSON()]}
    private func importLayout(_ data:JSON)throws{guard data.s("format")=="youmu-layout",data.n("schema")==1,data["groups"] is JSON,data["buttons"] is JSON,try jsonData(data).count<=1024*1024 else{throw AppleError("布局格式无效")};var s=obj("settings");s["uiLayoutV1"]=data;try save("settings",s)}
    private func importViewing(_ p:JSON)throws->JSON{let raw=p.s("text");guard raw.utf8.count<=8*1024*1024,let data=try decodeJSON(Data(raw.utf8)) as? JSON,data.s("format")=="youmu-viewing-backup",data.n("schema")==1,let h=data["history"] as? [JSON],let f=data["favorites"] as? [JSON],let progress=data["progress"] as? JSON,h.count<=50000,f.count<=50000,progress.count<=100000,(h+f).allSatisfy({!$0.s("dramaId").isEmpty})else{throw AppleError("备份格式无效")};let name=try backup("viewing",viewing());let replace=p.b("replace")
        func merge(_ old:[JSON],_ new:[JSON])->[JSON]{var out:[JSON]=[];var index:[String:Int]=[:];for x in (replace ? new:old+new){let id=x.s("dramaId");if let i=index[id]{if x.n("updatedAt",x.n("addedAt"))>=out[i].n("updatedAt",out[i].n("addedAt")){out[i]=x}}else{index[id]=out.count;out.append(x)}};return out}
        let mh=merge(list("history"),h),mf=merge(list("favorites"),f);var mp=replace ? JSON():obj("progress");for (k,v) in progress{guard let item=v as? JSON,!k.isEmpty,let pos=item["position"] as? NSNumber,let dur=item["duration"] as? NSNumber,pos.doubleValue.isFinite,dur.doubleValue.isFinite,pos.doubleValue>=0,dur.doubleValue>=0 else{throw AppleError("播放进度无效")};if replace || item.n("updatedAt")>=mp.o(k).n("updatedAt"){mp[k]=item}};try save("history",mh);try save("favorites",mf);try save("progress",mp);return ["history":mh.count,"favorites":mf.count,"progress":mp.count,"backupPath":name]
    }
    private func resolve(_ p:JSON)throws->Any{let c=p.o("chapter");return try source(p.s("source"),"resolveMedia",[["source":p.s("source"),"dramaId":p.s("dramaId"),"dramaTitle":p.s("dramaTitle"),"chapter":c,"index":c.n("currentEpisode",p.n("index",1)),"downloadQuality":0]])}
    private func handle(_ method:String,_ p:JSON)throws->Any{
        switch method{
        case "app.info":return ["platform":"ios","name":"优幕","version":"1.0.9","proxyBase":server.base,"proxyToken":server.token,"dataDir":root.path,"nativeWindowDecorations":true]
        case "settings.all":return obj("settings")
        case "settings.get":return obj("settings")[p.s("key")] ?? NSNull()
        case "settings.set":let key=p.s("key");var s=obj("settings");s[key]=p["value"];try save("settings",s);noteUserThemeSetting(key,p["value"]);if key=="downloadThreads"{pump()};return true
        case "themes.list":return listThemes()
        case "themes.css":return try themeCss(p.s("id"))
        case "themes.install":
            guard let bytes=Data(base64Encoded:p.s("base64")) else{throw AppleError("主题 ZIP 无效")}
            return try installThemeZip(bytes,fallbackId:nil,fallbackName:nil,source:"local")
        case "themes.installCss":
            let cssRaw=p.s("css");let nm=String((p.s("name").isEmpty ? "自定义主题" : p.s("name")).prefix(60))
            guard !cssRaw.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{throw AppleError("主题样式为空")}
            let cid="th_"+String(UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased().prefix(12))
            let cssClean=cssRaw.replacingOccurrences(of:"__THEME_ID__",with:cid)
            let meta:JSON=["format":"youmu-theme","schema":1,"id":cid,"name":nm,"desc":"导入的 CSS 主题","version":"1.0.9","entry":"theme.css","source":"local","installedAt":stamp(),"downloaded":true,"packageName":nm]
            let dir=themeDir(cid);try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
            try Data(cssClean.utf8).write(to:dir.appendingPathComponent("theme.css"),options:.atomic);try jsonData(meta).write(to:dir.appendingPathComponent("theme.json"),options:.atomic);return meta
        case "themes.export":
            guard let id=validThemeId(p.s("id")),FileManager.default.fileExists(atPath:themeDir(id).appendingPathComponent("theme.css").path) else{throw AppleError("主题未安装，无法导出")}
            let cssData=try Data(contentsOf:themeDir(id).appendingPathComponent("theme.css"))
            let metaData=(try? Data(contentsOf:themeDir(id).appendingPathComponent("theme.json"))) ?? Data("{}".utf8)
            let metaObj=(try? decodeJSON(metaData)) as? JSON ?? [:];let nm=metaObj.s("name").isEmpty ? id : metaObj.s("name")
            let archive=try Archive(accessMode:.create)
            try archive.addEntry(with:"theme.json",type:.file,uncompressedSize:Int64(metaData.count),compressionMethod:.deflate,provider:{pos,sz in metaData.subdata(in:Int(pos)..<Int(pos)+sz)})
            try archive.addEntry(with:"theme.css",type:.file,uncompressedSize:Int64(cssData.count),compressionMethod:.deflate,provider:{pos,sz in cssData.subdata(in:Int(pos)..<Int(pos)+sz)})
            guard let zip=archive.data else{throw AppleError("主题打包失败")};return ["name":"优幕-\(nm).zip","base64":zip.base64EncodedString()]
        case "themes.installUrl":
            let raw=p.s("url").trimmingCharacters(in:.whitespacesAndNewlines)
            guard let u=try? httpURL(raw),u.scheme?.lowercased()=="https" else{throw AppleError("主题下载地址必须使用 HTTPS")}
            return try installThemeZip(try fetch(raw,limit:8*1024*1024),fallbackId:nil,fallbackName:nil,source:raw)
        case "themes.delete":
            guard let id=validThemeId(p.s("id")) else{throw AppleError("主题 ID 无效")}
            guard !Self.builtinThemes.contains(id) else{throw AppleError("内置主题不可删除")}
            let dir=themeDir(id);guard FileManager.default.fileExists(atPath:dir.path) else{throw AppleError("主题未安装")}
            try FileManager.default.removeItem(at:dir)
            var s=obj("settings")
            if s.s("appearance")==id{s["appearance"]="studio";try save("settings",s);noteUserThemeSetting("appearance","studio")}
            return true
        case "home.snapshot.get":return obj("home-snapshot")
        case "home.snapshot.save":let snapshot=p.o("snapshot");guard try jsonData(snapshot).count<=2*1024*1024 else{throw AppleError("首页缓存过大")};try save("home-snapshot",snapshot);return true
        case "danmaku.fetch":return try fetchDanmaku(p)
        case "index.list":return try repositoryState(true)
        case "category.list":return try categoryList(p)
        case "category.filters":return try animeRequest("search_category",["type":"anime"])
        case "modules.installIndex","modules.update","modules.reinstallIndex":return try repositoryInstall(p,allowDowngrade:method=="modules.reinstallIndex",force:method != "modules.installIndex")
        case "modules.checkUpdates":
            if modules().isEmpty{return [JSON]()};return try repositoryState(p.b("force")).filter{$0.b("hasUpdate")}.map{["id":$0.s("id"),"name":$0.s("name"),"current":$0.s("installedVersion"),"latest":$0.s("version")]}
        case "liveSources.list":return list("live-sources")
        case "liveSources.save":
            var rows=list("live-sources");let id=p.s("id"),idx=rows.firstIndex{$0.s("id")==id};guard id.isEmpty || (id.hasPrefix("user-") && idx != nil) else{throw AppleError("默认源不可编辑")};let item=try liveChecked(p,id.isEmpty ? "user-"+UUID().uuidString.lowercased():id);guard !rows.enumerated().contains(where:{$0.offset != idx && liveSame($0.element,item)})else{throw AppleError("此直播源已存在")};if let idx=idx{rows[idx]=item}else{rows.append(item)};return try livePersist(rows)
        case "liveSources.delete":let ids=p.a("ids") as? [String] ?? [];guard ids.allSatisfy({$0.hasPrefix("user-")})else{throw AppleError("默认源不可删除")};return try livePersist(list("live-sources").filter{!ids.contains($0.s("id"))})
        case "liveSources.import":return try liveImport(Data(p.s("text").utf8))
        case "liveSources.export":return try liveExport(p)
        case "liveSources.importZip":
            guard let bytes=Data(base64Encoded:p.s("base64")),bytes.count<=8*1024*1024 else{throw AppleError("ZIP 无效或过大")};let archive=try Archive(data:bytes,accessMode:.read);let entries=Array(archive.prefix(2));guard entries.count==1,let entry=entries.first,entry.path=="live-sources.json",entry.type == .file,entry.uncompressedSize<=8*1024*1024 else{throw AppleError("无效直播源 ZIP")};var data=Data();_ = try archive.extract(entry,consumer:{chunk in guard data.count+chunk.count<=8*1024*1024 else{throw AppleError("ZIP 解压超限")};data.append(chunk)});return try liveImport(data)
        case "apple.exportLiveSources":
            let data=try jsonData(liveExport(p)),archive=try Archive(accessMode:.create);try archive.addEntry(with:"live-sources.json",type:.file,uncompressedSize:Int64(data.count),compressionMethod:.deflate,provider:{position,size in data.subdata(in:Int(position)..<Int(position)+size)});guard let bytes=archive.data else{throw AppleError("ZIP 创建失败")};return ["name":"优幕-直播源.zip","base64":bytes.base64EncodedString()]
        case "modules.list":return modules().map{m -> JSON in var v=m.o("manifest");v["enabled"]=m.b("enabled",true);v["installed"]=true;v["displayName"]=m.s("displayName",v.s("name"));return v}
        case "modules.installFiles","modules.replaceFiles":if method=="modules.replaceFiles"{guard let mf=try decodeJSON(Data(p.s("manifest").utf8)) as? JSON,mf.s("id")==p.s("id")else{throw AppleError("不能修改模块 ID")};_ = try module(p.s("id"))};return try installFiles(p.s("manifest"),p.s("main"))
        case "modules.installText":return try installText(p.s("text"))
        case "modules.installUrl":return try installURL(p.s("url"))
        case "modules.installZip","modules.importBundle":guard let d=Data(base64Encoded:p.s("base64"))else{throw AppleError("ZIP 无效")};let r=try importBundle(d);if method=="modules.installZip"{guard let first=(r["installed"] as? [JSON])?.first else{throw AppleError("ZIP 没有有效模块")};return first};return r
        case "modules.readFiles":let m=try module(p.s("id"));return ["manifest":jsonString(m.o("manifest")),"main":m.s("main")]
        case "modules.enable","modules.uninstall","modules.edit","modules.reorder":var entries=modules();let id=p.s("id");if method=="modules.reorder"{let order=p.a("ids") as? [String] ?? [];entries.sort{(order.firstIndex(of:$0.o("manifest").s("id")) ?? Int.max)<(order.firstIndex(of:$1.o("manifest").s("id")) ?? Int.max)}}else{guard let i=entries.firstIndex(where:{$0.o("manifest").s("id")==id})else{throw AppleError("模块不存在")};switch method{case "modules.enable":entries[i]["enabled"]=p.b("enabled",true);case "modules.edit":entries[i]["displayName"]=p.s("name");default:entries.remove(at:i)}};try save("modules",entries);return true
        case "apple.exportModules":let ids=p.a("ids") as? [String] ?? [];guard !ids.isEmpty,ids.count<=500 else{throw AppleError("请选择模块")};let archive=try Archive(accessMode:.create);for id in Set(ids){let m=try module(id);for (name,content) in [("manifest.json",jsonString(m.o("manifest"))),("main.js",m.s("main"))]{let d=Data(content.utf8);try archive.addEntry(with:id+"/"+name,type:.file,uncompressedSize:Int64(d.count),compressionMethod:.deflate,provider:{position,size in d.subdata(in:Int(position)..<Int(position)+size)})}};guard let data=archive.data,data.count<=32*1024*1024 else{throw AppleError("ZIP 超限")};return ["name":"优幕-视频源.zip","base64":data.base64EncodedString()]
        case "source.categories":return try source(p.s("source"),"categories",[p.b("force")])
        case "source.catalog":var a:[Any]=[p.n("page",1),p.s("category")];if !p.o("filters").isEmpty{a.append(p.o("filters"))};return try source(p.s("source"),"catalogPage",a,known:p.a("knownIds") as? [String] ?? [])
        case "source.search":let q=p.s("query");if !q.isEmpty{try searchHistory(q,false)};return try source(p.s("source"),"search",[p.n("page",1),q])
        case "source.detail":return try source(p.s("source"),"detail",[p.s("sourceId")])
        case "source.resolve":return try resolve(p)
        case "source.hasCapability":return try module(p.s("source")).o("manifest").a("capabilities").contains{($0 as? String)==p.s("capability")}
        case "source.cover":let m=try module(p.s("source"));guard m.o("manifest").a("capabilities").contains(where:{($0 as? String)=="cover"})else{return NSNull()};let d=p.o("drama");return try source(p.s("source"),"coverAddress",[d,p.s("sourceId",d.s("sourceId",d.s("id").components(separatedBy:":").dropFirst().joined(separator:":")))])
        case "source.account":do{return try source(p.s("source"),"account",[p.s("command"),p.o("input")])}catch let e as AppleError where e.message.contains("未导出"){return ["supported":false]}
        case "history.list","fav.list":let name=method.hasPrefix("history") ? "history":"favorites",q=p.s("query").lowercased();return list(name).filter{q.isEmpty||$0.s("title").lowercased().contains(q)||$0.s("sourceName").lowercased().contains(q)}
        case "history.upsert","fav.add":let name=method.hasPrefix("history") ? "history":"favorites";var item=p.o("item");guard !item.s("dramaId").isEmpty else{throw AppleError("影视 ID 为空")};var a=list(name);if let old=a.first(where:{$0.s("dramaId")==item.s("dramaId")}){item=old.merging(item){_,new in new}};item[method.hasPrefix("history") ? "updatedAt":"addedAt"]=stamp();a.removeAll{$0.s("dramaId")==item.s("dramaId")};a.insert(item,at:0);try save(name,a);return true
        case "history.remove","fav.remove","history.clear","fav.clear","history.reorder","fav.reorder":let name=method.hasPrefix("history") ? "history":"favorites";let ids=p.a("ids") as? [String] ?? [];var a=list(name);if method.hasSuffix("clear"){a=[]}else if method.hasSuffix("remove"){a.removeAll{ids.contains($0.s("dramaId"))}}else{a.sort{(ids.firstIndex(of:$0.s("dramaId")) ?? Int.max)<(ids.firstIndex(of:$1.s("dramaId")) ?? Int.max)}};try save(name,a);return true
        case "fav.contains":return list("favorites").contains{$0.s("dramaId")==p.s("dramaId")}
        case "progress.get":return obj("progress")[p.s("key")] ?? NSNull()
        case "progress.all":return obj("progress")
        case "progress.set":var a=obj("progress");a[p.s("key")]=p.o("value");try save("progress",a);return true
        case "searchHistory.list":return read("search-history") ?? [String]()
        case "searchHistory.add","searchHistory.remove":try searchHistory(p.s("query"),method.hasSuffix("remove"));return true
        case "searchHistory.clear":try save("search-history",[String]());return true
        case "layout.export":return layout()
        case "layout.import":try importLayout(p.o("data"));return true
        case "layout.backup":return try backup("layout",layout())
        case "layout.backups":return backups("layout").map{$0.lastPathComponent}
        case "layout.restore":guard let d=try decodeJSON(Data(contentsOf:backupURL("layout",p.s("name")))) as? JSON else{throw AppleError("备份无效")};try importLayout(d);return true
        case "data.export":return viewing()
        case "data.backup":return try backup("viewing",viewing())
        case "data.backups":return backups("viewing").map{u -> JSON in let attr=(try? FileManager.default.attributesOfItem(atPath:u.path)) ?? [:];return ["name":u.lastPathComponent,"size":attr[.size] ?? 0,"time":Int64(((attr[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)*1000)]}
        case "data.readBackup":return try text(Data(contentsOf:backupURL("viewing",p.s("name"))))
        case "data.import":return try importViewing(p)
        case "data.fetch":let url=try httpURL(p.s("url"));guard url.scheme=="https" else{throw AppleError("仅支持 HTTPS 备份")};return try text(fetch(url.absoluteString))
        case "data.upload":let url=try httpURL(p.s("url"));guard url.scheme=="https" else{throw AppleError("仅支持 HTTPS 备份")};var r=URLRequest(url:url,timeoutInterval:30);r.httpMethod="PUT";r.httpBody=try jsonData(viewing());r.setValue("application/json",forHTTPHeaderField:"Content-Type");let (_,response)=try BlockingHTTP.fetch(r,follow:false);guard (200..<300).contains(response.statusCode)else{throw AppleError("上传失败 HTTP \(response.statusCode)")};return url.absoluteString
        case "app.remoteConfig":return try remoteConfig()
        case "app.updateLog":return try decodeJSON(fetch("https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/update_log.json"))
        case "downloads.list":return downloads.map{t -> JSON in var d=t;d["partialPlayable"]=false;if !t.s("collectionId").isEmpty,let first=downloads.first(where:{$0.s("id")==t.s("collectionCoverId")}) ?? downloads.filter({$0.s("collectionId")==t.s("collectionId")}).min(by:{$0.n("collectionOrder")<$1.n("collectionOrder")}){var drama=first.o("drama");drama["title"]=t.s("collectionTitle");d["collectionDrama"]=drama;d["collectionSource"]=first.s("source")};return d}
        case "downloads.path":return downloadRoot.path
        case "downloads.add":return try addDownloads(p)
        case "downloads.action":try downloadAction(p);return true
        case "downloads.merge":return try mergeDownloads(p)
        case "downloads.play":guard let t=downloads.first(where:{$0.s("id")==p.s("id")}),t.s("status")=="completed",FileManager.default.fileExists(atPath:mediaFile(t.s("id")).path)else{throw AppleError("本地视频尚未完成或文件不存在")};return ["url":"\(server.base)/p/cache/\(server.token)/\(t.s("id"))/media.mp4","hls":false,"partial":false]
        case "proxy.prepare","proxy.url":let url=try httpURL(p.s("url"));let hls=p.b("hls") || !p.s("playlist").isEmpty || ["m3u8","hls"].contains(url.pathExtension.lowercased());var headers=p.o("headers").mapValues{String(describing:$0)};if !p.s("referer").isEmpty{headers["Referer"]=p.s("referer")};let local=server.register(url:url,headers:headers,hls:hls,playlist:p.s("playlist"));return method=="proxy.url" ? local as Any:["url":local,"hls":hls] as JSON
        case "cast.discover":return try cast.discover()
        case "cast.manual":return try cast.manual(p.s("location"))
        case "cast.load":let id=p.s("cacheId");if !id.isEmpty {guard UUID(uuidString:id) != nil,downloads.contains(where:{$0.s("id")==id && $0.s("status")=="completed"}),FileManager.default.fileExists(atPath:mediaFile(id).path)else{throw AppleError("本地视频尚未完成或文件不存在")}};return try cast.load(p,cacheID:id.isEmpty ? nil:id)
        case "cast.status":return try cast.status()
        case "cast.command":return try cast.command(p)
        case "proxy.speed":return NSNull()
        case "net.request":let url=try httpURL(p.s("url"));var req=URLRequest(url:url,timeoutInterval:Double(max(1000,min(p.n("timeoutMs",15000),60000)))/1000);req.httpMethod=p.s("method","GET");for(k,v) in p.o("headers"){req.setValue(String(describing:v),forHTTPHeaderField:k)};if !p.s("body").isEmpty{req.httpBody=Data(p.s("body").utf8)};let (d,r)=try BlockingHTTP.fetch(req,limit:32*1024*1024);return ["status":r.statusCode,"body":try text(d),"finalUrl":r.url?.absoluteString ?? url.absoluteString]
        case "noticeImage.read":return ["png":(noticeImageRead(p.n("slot"),p.s("url")) ?? NSNull()) as Any] as JSON
        case "noticeImage.write":return try noticeImageWrite(p.n("slot"),p.s("url"),p.s("png"))
        case "modules.probe":return try probeModule(p.s("id"))
        case "logvar.settings":return logvarSettings()
        case "logvar.configure":return try logvarConfigure(p)
        case "logvar.status":return logvarStatus()
        case "logvar.download":throw AppleError("iOS 端暂不提供本地 Node 运行环境，请在弹幕设置中填写远程服务地址")
        case "logvar.cancel":return true
        case "logvar.start":return try logvarStart(p.b("force"))
        case "logvar.stop":return true
        case "logvar.search":return try logvarSearch(p)
        case "logvar.episodes":return try logvarEpisodes(p)
        case "logvar.comments":return try logvarComments(p)
        case "logvar.episodeStats":return try logvarEpisodeStats(p)
        case "logvar.match":return try logvarMatch(p)
        case "cloudBackup.status":return cloudBackupStatus()
        case "cloudBackup.login":return try cloudBackupLogin(p.s("username"),p.s("password"))
        case "cloudBackup.logout":return cloudBackupLogout()
        case "cloudBackup.list":return try cloudBackupList()
        case "cloudBackup.backup":return try cloudBackupBackup(p.o("selected"),p.b("overwrite",true))
        case "cloudBackup.restore":return try cloudBackupRestore(p.s("fileId"))
        case "cloudBackup.setAuto":return cloudBackupSetAuto(p.b("enabled"))
        case "cloudBackup.autoBackup":return cloudBackupAutoBackup()
        case "downloads.migration.status":return ["active":false,"supported":false]
        case "downloads.migration.start","downloads.migration.cancel":throw AppleError("缓存迁移仅支持 Windows 桌面端")
        case "kernels.list":return [JSON]()
        case "kernels.install","kernels.remove","kernels.select":throw AppleError("内核加速仅支持 Windows 桌面端")
        default:throw AppleError("iOS 暂未移植接口：\(method)")
        }
    }
    // MARK: - Shared UI network contracts (same endpoints/shape as Kotlin Core)
    private static let configBase = "https://pub-eb04bc07615c478999ef6ea4cc366e3b.r2.dev/json/%E4%BC%98%E5%B9%95/"
    private func jsonRequest(_ raw:String, body:JSON?=nil, referer:String="", fresh:Bool=false, limit:Int=4*1024*1024)throws->Any {
        let url=try httpURL(raw)
        var request=URLRequest(url:url,cachePolicy:fresh ? .reloadIgnoringLocalCacheData:.useProtocolCachePolicy,timeoutInterval:20)
        request.setValue("application/json",forHTTPHeaderField:"Accept")
        request.setValue("zh-CN,zh;q=0.9",forHTTPHeaderField:"Accept-Language")
        request.setValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",forHTTPHeaderField:"User-Agent")
        if fresh {request.setValue("no-cache, no-store, max-age=0",forHTTPHeaderField:"Cache-Control");request.setValue("no-cache",forHTTPHeaderField:"Pragma")}
        if !referer.isEmpty {request.setValue(referer,forHTTPHeaderField:"Referer")}
        if let body=body {request.httpMethod="POST";request.httpBody=try jsonData(body);request.setValue("application/json",forHTTPHeaderField:"Content-Type")}
        let (data,response)=try BlockingHTTP.fetch(request,limit:limit)
        guard (200..<300).contains(response.statusCode) else {throw AppleError("HTTP \(response.statusCode)")}
        let rawText=try text(data).trimmingCharacters(in:.whitespacesAndNewlines).replacingOccurrences(of:"^\u{FEFF}",with:"",options:.regularExpression)
        guard !rawText.contains("异常请求") else {throw AppleError("豆瓣接口请求受限，请稍后重试")}
        return try decodeJSON(Data(rawText.utf8))
    }
    private func queryURL(_ base:String,_ values:[String:String])throws->String {
        guard var parts=URLComponents(string:base) else {throw AppleError("无效接口地址")}
        parts.queryItems=values.sorted{$0.key<$1.key}.map{URLQueryItem(name:$0.key,value:$0.value)}
        guard let url=parts.url else {throw AppleError("无效查询参数")};return url.absoluteString
    }
    private var categoryCache:[String:(Date,JSON)] = [:]
    private var categoryLastRequest=Date.distantPast
    private func categoryRequest(_ url:String,body:JSON?=nil,referer:String="")throws->JSON {
        let key=url+"\n"+(body.map{jsonString($0)} ?? "")
        if let saved=categoryCache[key],Date().timeIntervalSince(saved.0)<90 {return saved.1}
        let wait=1.2-Date().timeIntervalSince(categoryLastRequest);if wait>0{Thread.sleep(forTimeInterval:wait)};categoryLastRequest=Date()
        guard let result=try jsonRequest(url,body:body,referer:referer) as? JSON else{throw AppleError("分类接口返回格式无效")}
        if categoryCache.count>=100{categoryCache.removeAll()};categoryCache[key]=(Date(),result);return result
    }
    private func animeRequest(_ path:String,_ body:JSON)throws->JSON {
        let result=try categoryRequest("https://api.anifun.cn/ac/v1/wiki/anime/"+path,body:body)
        guard result.n("code",-1)==0 else{throw AppleError(result.s("msg","动画接口返回错误"))};return result.o("data")
    }
    private func categoryList(_ p:JSON)throws->JSON {
        func str(_ key:String)->String {String(p.s(key).trimmingCharacters(in:.whitespacesAndNewlines).prefix(100))}
        func arr(_ key:String)->[String]{str(key).components(separatedBy:",").filter{!$0.isEmpty && $0 != "全部"}}
        let page=max(1,min(200,p.n("page",1))),type=str("type")
        if type=="anime" {
            let sort=["updatedAt","releaseTime","compositeScore","compositePopularity"].contains(str("sort")) ? str("sort"):"updatedAt"
            let body:JSON=["type":"anime","countries":arr("country"),"styles":arr("style"),"years":arr("year"),"quarters":arr("quarter"),"months":[String](),"progressStatuses":str("status").components(separatedBy:",").compactMap{Int($0)},"animeKinds":arr("kind"),"keyword":"","userFollow":"全部","workCollect":"","sort":sort,"order":"desc","page":["num":page,"size":28]]
            let data=try animeRequest("search",body),raw=data.a("list") as? [JSON] ?? []
            let items=raw.map{ x -> JSON in ["id":x.s("moduleId")+":"+x.s("id"),"title":x.s("name"),"cover":x.s("thumbnail"),"rate":x["compositeScore"] ?? NSNull(),"subtitle":x.s("animeKind")] }
            return ["items":items,"hasMore":raw.count==28,"page":page]
        }
        guard ["movie","tv"].contains(type) else{throw AppleError("未知影视分类")}
        let sort=["S","U","T","R"].contains(str("sort")) ? str("sort"):"S",genre=str("genre"),country=str("country"),year=str("year"),kind=str("kind"),platform=str("platform")
        let vendors=["腾讯视频":"tencent","爱奇艺":"iqiyi","优酷":"youku","哔哩哔哩":"bilibili","咪咕视频":"migu_video"],vendor=vendors[platform]
        guard platform.isEmpty || vendor != nil else{throw AppleError("豆瓣没有该平台的筛选数据")}
        var tags:[String]=[];let years=year.components(separatedBy:",")
        if years.count==2,let y=Int(years[0]){tags.append(years[0]==years[1] ? years[0] : y<1960 ? "更早" : y>=2000 ? "\(y)年代":"\(y%100)年代")}
        if !genre.isEmpty{tags.append(genre)};if !country.isEmpty{tags.append(country=="香港" ? "中国香港":country=="台湾" ? "中国台湾":country)};if type=="tv" && !kind.isEmpty{tags.append(kind)};if tags.isEmpty{tags.append(type=="tv" ? "电视剧":"豆瓣高分")}
        let size=vendor==nil ? 20:100,start=(page-1)*size
        do {
            let url=try queryURL("https://m.douban.com/rexxar/api/v2/\(type)/recommend",["start":String(start),"count":String(size),"sort":sort,"tags":tags.joined(separator:","),"uncollect":"false","score_range":"0,10"])
            let data=try categoryRequest(url,referer:type=="tv" ? "https://movie.douban.com/tv/":"https://movie.douban.com/explore")
            guard let rows=data["items"] as? [JSON] else{throw AppleError("豆瓣列表结构异常")}
            let items=rows.compactMap{ x -> JSON? in
                if x.s("card")=="doulist"{return nil}
                if let vendor=vendor,!(x.a("vendor_icons") as? [String] ?? []).contains(where:{($0 as NSString).lastPathComponent==vendor+".png"}){return nil}
                let pic=x.o("pic"),large=pic.s("large");return ["id":x.s("id"),"title":x.s("title"),"cover":large.isEmpty ? pic.s("normal"):large,"rate":x.o("rating")["value"] ?? NSNull(),"subtitle":x.s("card_subtitle")]
            }
            return ["items":items,"hasMore":!rows.isEmpty && start+rows.count<data.n("total",start+rows.count),"page":page]
        }catch{if vendor != nil || error.localizedDescription.contains("请求受限"){throw error}}
        let url=try queryURL("https://movie.douban.com/j/new_search_subjects",["sort":sort,"range":"0,10","tags":type=="tv" ? (kind.isEmpty ? "电视剧":kind):"电影","start":String((page-1)*20),"genres":genre,"countries":country,"year_range":year])
        let data=try categoryRequest(url,referer:"https://movie.douban.com/explore")
        guard let rows=data["data"] as? [JSON] else{throw AppleError("豆瓣列表结构异常")}
        let items=rows.map{ x -> JSON in ["id":x.s("id"),"title":x.s("title"),"cover":x.s("cover"),"rate":x["rate"] ?? NSNull()] }
        return ["items":items,"hasMore":rows.count==20,"page":page]
    }
    private func validVersion(_ s:String)->Bool{s.range(of:"^v?[0-9]+(\\.[0-9]+)*$",options:.regularExpression) != nil}
    private func compareVersion(_ a:String,_ b:String)->Int {
        func parts(_ s:String)->[String]{(s.hasPrefix("v") ? String(s.dropFirst()):s).components(separatedBy:".")}
        let x=parts(a),y=parts(b);for i in 0..<max(x.count,y.count){let l=Int64(i<x.count ? x[i]:"0") ?? 0,r=Int64(i<y.count ? y[i]:"0") ?? 0;if l != r{return l<r ? -1:1}};return 0
    }
    private var repositorySnapshot:[JSON]?, repositoryAt=Date.distantPast
    private func repository(_ force:Bool)throws->[JSON] {
        if !force,let cached=repositorySnapshot,Date().timeIntervalSince(repositoryAt)<600{return cached}
        repositorySnapshot=nil
        let base=Self.configBase+"index.json";var result:Any?,last:Error?
        for url in [base+"?_youmu_refresh="+UUID().uuidString,base] {do{result=try jsonRequest(url,fresh:true);break}catch{last=error}}
        guard let result=result else{throw last ?? AppleError("无法获取最新模块索引")}
        let rows:[Any];if let a=result as? [Any]{rows=a}else if let obj=result as? JSON,obj.n("format",1)==1,let a=obj["modules"] as? [Any]{rows=a}else{throw AppleError("索引缺少 modules 数组")}
        guard rows.count<=10000 else{throw AppleError("索引条目过多")}
        var seen:[String:JSON]=[:],order:[String]=[],conflicts=Set<String>(),warnings:[String]=[]
        for (i,value) in rows.enumerated(){guard let row=value as? JSON,let id=row["id"] as? String,let version=row["version"] as? String,id.range(of:"^[a-z0-9_-]{1,64}$",options:.regularExpression) != nil,validVersion(version) else{warnings.append("第 \(i+1) 项 ID 或版本无效");continue}
            if let old=seen[id]{let fingerprint:(JSON)->String={r in jsonString([r.s("repo"),r.s("tag"),r.o("sha256").s("manifest.json"),r.o("sha256").s("main.js")])};if compareVersion(old.s("version"),version)==0 && fingerprint(old) != fingerprint(row){conflicts.insert(id);warnings.append("\(id) 同版本文件地址冲突")}else if compareVersion(old.s("version"),version)<0{seen[id]=row;conflicts.remove(id)};warnings.append("\(id) 重复条目")}
            else{seen[id]=row;order.append(id)}
        }
        var clean=order.filter{!conflicts.contains($0)}.compactMap{seen[$0]};guard rows.isEmpty || !clean.isEmpty else{throw AppleError("仓库没有可用模块")}
        if !clean.isEmpty && !warnings.isEmpty{clean[0]["repositoryWarnings"]=Array(warnings.prefix(100))}
        repositorySnapshot=clean;repositoryAt=Date();return clean
    }
    private func repositoryState(_ force:Bool)throws->[JSON]{try repository(force).map{ row -> JSON in
        var r=row;let installed=modules().first{$0.o("manifest").s("id")==row.s("id")};r["installed"]=installed != nil;r["hasUpdate"]=false
        if let installed=installed{let version=installed.o("manifest").s("version"),cmp=compareVersion(version,row.s("version"));r["installedVersion"]=version;r["enabled"]=installed.b("enabled",true);r["hasUpdate"]=cmp<0;r["versionMismatch"]=cmp != 0;r["needsDowngrade"]=cmp>0};return r
    }}
    private func repositoryInstall(_ p:JSON,allowDowngrade:Bool,force:Bool)throws->JSON {
        let id=p.s("id"),expected=p.s("version")
        guard let row=try repository(force).first(where:{$0.s("id")==id}) else{throw AppleError("索引中没有该模块")}
        let version=row.s("version");if !expected.isEmpty && compareVersion(expected,version) != 0{throw AppleError("仓库版本已变化，请刷新后确认")};if allowDowngrade && expected.isEmpty{throw AppleError("重装必须确认索引版本")}
        if let installed=try? module(id),!allowDowngrade,compareVersion(version,installed.o("manifest").s("version"))<0{throw AppleError("请确认按索引重装旧版本")}
        let refs=row.o("sha256")
        func direct(_ name:String)throws->URL?{let ref=refs.s(name).trimmingCharacters(in:.whitespacesAndNewlines);if ref.isEmpty || ref.range(of:"^[0-9a-fA-F]{64}$",options:.regularExpression) != nil{return nil};let url=try httpURL(ref);guard url.fragment==nil else{throw AppleError("无效模块文件地址")};return url}
        let mfURL=try direct("manifest.json"),jsURL=try direct("main.js"),repo=row.s("repo"),tag=row.s("tag")
        let bases:[String];if mfURL != nil && jsURL != nil{bases=[""]}else{guard repo.range(of:"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$",options:.regularExpression) != nil,tag.range(of:"^[A-Za-z0-9_.-]+$",options:.regularExpression) != nil,!repo.components(separatedBy:"/").contains(".."),tag != ".." else{throw AppleError("仓库地址无效")};bases=["https://fastly.jsdelivr.net/gh/\(repo)@\(tag)/","https://raw.githubusercontent.com/\(repo)/\(tag)/","https://cdn.jsdelivr.net/gh/\(repo)@\(tag)/"]}
        func download(_ name:String,_ url:URL?,_ base:String,_ limit:Int)throws->Data{
            let raw=url?.absoluteString ?? base+name;var request=URLRequest(url:try httpURL(raw),cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:20);request.setValue("no-cache",forHTTPHeaderField:"Cache-Control")
            let (bytes,response)=try BlockingHTTP.fetch(request,limit:limit);guard (200..<300).contains(response.statusCode) else{throw AppleError("HTTP \(response.statusCode): \(name)")}
            let hash=refs.s(name);if url==nil && !hash.isEmpty{let actual=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined();guard actual.lowercased()==hash.lowercased() else{throw AppleError("\(name) SHA-256 校验失败")}};return bytes
        }
        var last:Error?;for base in bases{do{
            let data=try download("manifest.json",mfURL,base,1024*1024);guard let mf=try decodeJSON(data) as? JSON,mf.s("id")==id,validVersion(mf.s("version")),compareVersion(mf.s("version"),version)==0 else{throw AppleError("索引与清单 ID 或版本不一致")}
            let js=try text(download("main.js",jsURL,base,8*1024*1024));guard !js.trimmingCharacters(in:.whitespacesAndNewlines).hasPrefix("<") else{throw AppleError("main.js 返回网页而非规则")};return try install(mf,js)
        }catch{last=error}}
        throw last ?? AppleError("安装模块失败")
    }
    private func remoteConfig()throws->JSON {
        guard let data=try jsonRequest(Self.configBase+"app.json",fresh:true,limit:512*1024) as? JSON else{throw AppleError("公告配置无效")}
        let update=data.o("update"),url=update.s("iosUrl"),valid=(try? httpURL(url))?.scheme=="https",version="1.0.9"
        return ["currentVersion":version,"notice":data.o("notice"),"update":update,"url":valid ? url:"","newer":valid && validVersion(update.s("version")) && compareVersion(update.s("version"),version)>0,"direct":false,"theme":applyRemoteTheme(data)]
    }
    // MARK: - Theme packages & remote theme switching
    private static let builtinThemes:Set<String>=["studio","classic","glass","bloom","mono","aurora","paper","noir","retro","tide","silk","orbit","prism","canvas","zenith"]
    private var themesRoot:URL{root.appendingPathComponent("themes",isDirectory:true)}
    private func validThemeId(_ raw:String)->String?{let id=raw.trimmingCharacters(in:.whitespacesAndNewlines);return id.range(of:"^[A-Za-z0-9_-]{1,48}$",options:.regularExpression) != nil ? id:nil}
    private func themeDir(_ id:String)->URL{themesRoot.appendingPathComponent(id,isDirectory:true)}
    private func listThemes()->[JSON]{
        let fm=FileManager.default;let dirs:[URL]=(try? fm.contentsOfDirectory(at:themesRoot,includingPropertiesForKeys:nil)) ?? []
        var out:[JSON]=[]
        for d in dirs{
            guard let id=validThemeId(d.lastPathComponent),fm.fileExists(atPath:d.appendingPathComponent("theme.css").path),let info=(try? decodeJSON(Data(contentsOf:d.appendingPathComponent("theme.json")))) as? JSON else{continue}
            var meta=info;meta["id"]=id;meta["downloaded"]=true;out.append(meta)
        }
        return out.sorted{$0.n("installedAt")<$1.n("installedAt")}
    }
    private func themeCss(_ raw:String)throws->String{
        guard let id=validThemeId(raw) else{throw AppleError("主题 ID 无效")}
        let f=themeDir(id).appendingPathComponent("theme.css");guard let d=try? Data(contentsOf:f),d.count<=4*1024*1024 else{throw AppleError("主题未安装")}
        return try text(d)
    }
    private func installThemeZip(_ data:Data,fallbackId:String?,fallbackName:String?,source:String)throws->JSON{
        guard data.count<=8*1024*1024 else{throw AppleError("主题包超过 8 MB")}
        let archive=try Archive(data:data,accessMode:.read);var files:[String:Data]=[:];var total=0;var count=0
        for e in archive{
            count+=1;guard count<=200,e.uncompressedSize<=4*1024*1024 else{throw AppleError("主题包条目超限")};guard e.type == .file else{continue}
            let path=e.path.replacingOccurrences(of:"\\",with:"/"),bits=path.split(separator:"/",omittingEmptySubsequences:true)
            guard !path.hasPrefix("/"),!bits.contains("..") else{throw AppleError("主题包路径无效")}
            guard let last=bits.last,["theme.json","theme.css"].contains(String(last)) else{continue}
            let key=String(last);guard files[key]==nil else{throw AppleError("主题包存在重复文件")}
            var content=Data();_ = try archive.extract(e,consumer:{chunk in total+=chunk.count;guard total<=16*1024*1024,content.count+chunk.count<=4*1024*1024 else{throw AppleError("主题包解压超限")};content.append(chunk)});files[key]=content
        }
        guard let cssData=files["theme.css"] else{throw AppleError("主题包缺少 theme.css")}
        let css=try text(cssData);guard !css.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{throw AppleError("主题样式为空")}
        var manifest:JSON=[:];if let md=files["theme.json"],let obj=(try? decodeJSON(md)) as? JSON{manifest=obj}
        guard let id=validThemeId(manifest.s("id")) ?? validThemeId(fallbackId ?? "") else{throw AppleError("主题 ID 无效")}
        let manifestName=manifest.s("name").trimmingCharacters(in:.whitespacesAndNewlines),remoteName=(fallbackName ?? "").trimmingCharacters(in:.whitespacesAndNewlines)
        let displayName = !remoteName.isEmpty ? String(remoteName.prefix(60)) : (!manifestName.isEmpty ? String(manifestName.prefix(60)) : id)
        let desc = manifest.s("desc").trimmingCharacters(in:.whitespacesAndNewlines)
        var meta:JSON=["format":"youmu-theme","schema":1,"id":id,"name":displayName,"desc":desc.isEmpty ? "已下载主题":String(desc.prefix(200)),"version":manifest.s("version").isEmpty ? "1.0.8":manifest.s("version"),"entry":"theme.css","source":source,"installedAt":stamp(),"downloaded":true]
        if !manifestName.isEmpty{meta["packageName"]=manifestName}
        let dir=themeDir(id);try FileManager.default.createDirectory(at:dir,withIntermediateDirectories:true)
        try cssData.write(to:dir.appendingPathComponent("theme.css"),options:.atomic);try jsonData(meta).write(to:dir.appendingPathComponent("theme.json"),options:.atomic);return meta
    }
    private func normalizedThemeColor(_ raw:String)->String?{
        let v=raw.trimmingCharacters(in:.whitespacesAndNewlines).lowercased();if v.isEmpty{return nil}
        if v.contains("浅") || v.contains("light"){return "light"};if v.contains("深") || v.contains("dark"){return "dark"};if v.contains("系统") || v.contains("system") || v.contains("auto") || v.contains("自动"){return "system"};return nil
    }
    private func noteUserThemeSetting(_ key:String,_ value:Any?){
        var s=obj("settings");guard s.b("remoteThemeActive") else{return}
        if key=="appearance",let v=value as? String,!v.isEmpty,v != s.s("remoteThemeId"){s["remoteThemePrevAppearance"]=v;try? save("settings",s)}
        else if key=="theme",let v=value as? String,v != s.s("remoteThemeAppliedColor",s.s("theme","system")){s["remoteThemePrevColor"]=v;try? save("settings",s)}
    }
    private func applyRemoteTheme(_ data:JSON)->JSON{
        guard let cfg=data["theme"] as? JSON else{return [:]}
        var out=cfg;let settings=obj("settings")
        if cfg.b("themeSwitch"){
            out["applied"]=false
            guard let id=validThemeId(cfg.s("currentTheme")) else{out["error"]="远程主题 ID 无效";return out}
            let pkg=cfg.o("theme"),url=pkg.s("download").trimmingCharacters(in:.whitespacesAndNewlines),name=pkg.s("name").trimmingCharacters(in:.whitespacesAndNewlines)
            var installed=FileManager.default.fileExists(atPath:themeDir(id).appendingPathComponent("theme.css").path) || (url.isEmpty && Self.builtinThemes.contains(id)),targetId=id,errorMessage:String?=nil
            if !url.isEmpty{do{
                let u=try httpURL(url);guard u.scheme?.lowercased()=="https" else{throw AppleError("主题下载地址必须使用 HTTPS")}
                let meta=try installThemeZip(try fetch(url,limit:8*1024*1024),fallbackId:id,fallbackName:name,source:url);targetId=validThemeId(meta.s("id")) ?? id;installed=true
            }catch{errorMessage=error.localizedDescription}}
            out["installed"]=installed;if let e=errorMessage{out["error"]=e};guard installed else{return out}
            let color=normalizedThemeColor(cfg.s("color"));var s=settings
            if !s.b("remoteThemeActive"){s["remoteThemePrevAppearance"]=s.s("appearance","studio");s["remoteThemePrevColor"]=s.s("theme","system")}
            s["appearance"]=targetId;if let c=color{s["theme"]=c}
            s["remoteThemeActive"]=true;s["remoteThemeId"]=targetId;s["remoteThemeColor"]=cfg.s("color");s["remoteThemeAppliedColor"]=color ?? s.s("theme","system")
            do{try save("settings",s);out["applied"]=true;out["targetTheme"]=targetId;out["targetColor"]=color ?? s.s("theme","system")}catch{out["error"]=error.localizedDescription}
            return out
        }
        if settings.b("remoteThemeActive"){
            let prevAppearance=settings.s("remoteThemePrevAppearance","studio"),prevColor=settings.s("remoteThemePrevColor","system");var s=settings
            s["appearance"]=prevAppearance;s["theme"]=prevColor;s["remoteThemeActive"]=false
            for k in ["remoteThemeId","remoteThemeColor","remoteThemeAppliedColor"]{s.removeValue(forKey:k)}
            do{try save("settings",s);out["restored"]=true;out["targetTheme"]=prevAppearance;out["targetColor"]=prevColor}catch{out["error"]=error.localizedDescription}
        }else{out["restored"]=false}
        return out
    }
    private func liveChecked(_ p:JSON,_ id:String)throws->JSON {
        let name=p.s("name").trimmingCharacters(in:.whitespacesAndNewlines),url=p.s("url").trimmingCharacters(in:.whitespacesAndNewlines),content=p.s("text")
        guard !name.isEmpty,name.count<=160,(!url.isEmpty) != (!content.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty),content.utf8.count<=8*1024*1024,url.count<=8192 else{throw AppleError("直播源名称或数据无效")}
        if !url.isEmpty{_ = try httpURL(url)};return ["id":id,"name":name,"url":url,"text":content]
    }
    private func liveSame(_ a:JSON,_ b:JSON)->Bool{!a.s("url").isEmpty ? a.s("url")==b.s("url"):b.s("url").isEmpty && a.s("text")==b.s("text")}
    private func livePersist(_ rows:[JSON])throws->[JSON]{guard rows.count<=500,try jsonData(rows).count<=8*1024*1024-1024 else{throw AppleError("直播源总量超过限制")};try save("live-sources",rows);return rows}
    private func liveImport(_ data:Data)throws->[JSON]{guard data.count<=8*1024*1024,let root=try decodeJSON(data) as? JSON,root.s("format")=="youmu-live-sources",root.n("schema")==1,let incoming=root["sources"] as? [JSON],(1...500).contains(incoming.count) else{throw AppleError("直播源备份格式无效")};var rows=list("live-sources");for raw in incoming{let checked=try liveChecked(raw,"user-"+UUID().uuidString.lowercased());if !rows.contains(where:{liveSame($0,checked)}){rows.append(checked)}};return try livePersist(rows)}
    private func liveExport(_ p:JSON)throws->JSON{let ids=p.a("ids") as? [String] ?? [],rows=list("live-sources").filter{ids.contains($0.s("id"))};guard !rows.isEmpty else{throw AppleError("请选择自定义直播源")};return ["format":"youmu-live-sources","schema":1,"sources":rows]}
    private func fetchDanmaku(_ p:JSON)throws->[JSON]{
        let id=p.s("source");guard let m=try? module(id),m.b("enabled",true),m.o("manifest").a("capabilities").contains(where:{($0 as? String)=="danmaku"})else{return []}
        let episode=p.n("episode",1),title=p.s("title");let task:JSON=["dramaId":p.s("dramaId"),"chapter":p.o("chapter"),"title":title,"dramaTitle":title,"source":id,"index":episode,"episode":episode]
        guard let ids=try source(id,"danmakuIds",[task]) as? JSON else{return []};let raw=try source(id,"danmaku",[ids["series"] ?? NSNull(),ids["video"] ?? NSNull(),0,p.n("durationMs")]);let items=(raw as? [JSON]) ?? ((raw as? JSON)?.a("items") as? [JSON]) ?? ((raw as? JSON)?.a("comments") as? [JSON]) ?? []
        return items.prefix(100000).compactMap{ item -> JSON? in
            guard let text=["text","content","message","m"].map({item.s($0)}).first(where:{!$0.isEmpty})else{return nil}
            var t=Double(item.s("timeMs")).map{$0/1000} ?? Double(item.s("time",item.s("t","0"))) ?? 0;if item["timeMs"]==nil && t>100000{t/=1000};guard t.isFinite else{return nil}
            let mode=item.s("mode"),color=item.s("color").trimmingCharacters(in:.whitespacesAndNewlines);var c:Int?;if color.hasPrefix("#"){let h=String(color.dropFirst());c=Int(h.count==3 ? h.map{String($0)+String($0)}.joined():h,radix:16)}else if color.lowercased().hasPrefix("0x"){c=Int(color.dropFirst(2),radix:16)}else{c=Int(color) ?? (color.count==6 ? Int(color,radix:16):nil)};return ["text":text,"t":t,"mode":Int(mode) ?? (mode=="top" ? 5:mode=="bottom" ? 4:1),"color":c.map{(0...0xffffff).contains($0) ? $0:16777215} ?? 16777215]
        }
    }
    private func searchHistory(_ q:String,_ remove:Bool)throws{var a=read("search-history") as? [String] ?? [];a.removeAll{$0==q};if !remove && !q.isEmpty{a.insert(q,at:0)};try save("search-history",Array(a.prefix(100)))}
    private func mediaFile(_ id:String)->URL{downloadRoot.appendingPathComponent(id).appendingPathComponent("media.mp4")}
    private func addDownloads(_ p:JSON)throws->JSON{let d=p.o("drama"),source=p.s("source"),cid=p.s("collectionId");guard !source.isEmpty,!d.isEmpty else{throw AppleError("影视信息无效")};let members=downloads.filter{$0.s("collectionId")==cid};let collection=cid.isEmpty ? nil:members.first(where:{$0.s("source")==source&&$0.o("drama").s("id")==d.s("id")});guard cid.isEmpty || collection != nil else{throw AppleError("原始影视不属于合集")};var order=(members.map{$0.n("collectionOrder")}.max() ?? -1)+1,count=0
        for (i,c) in (p.a("chapters") as? [JSON] ?? []).prefix(500).enumerated(){let key=jsonString([source,d.s("id",d.s("title")),c.s("id",c.s("title",String(i+1)))]);if let idx=downloads.firstIndex(where:{$0.s("key")==key}){if ["paused","error"].contains(downloads[idx].s("status")){downloads[idx]["status"]="queued";count+=1};continue};var t:JSON=["id":UUID().uuidString.lowercased(),"key":key,"source":source,"drama":d,"chapter":c,"index":c.n("currentEpisode",i+1),"status":"queued","bytes":0,"total":0,"speed":0,"progress":0,"storageRoot":downloadRoot.path];if let group=collection{t["collectionId"]=cid;t["collectionTitle"]=group.s("collectionTitle");t["collectionCoverId"]=group.s("collectionCoverId");t["collectionOrder"]=order;order+=1};downloads.append(t);count+=1};try save("downloads",downloads);pump();return ["added":count]
    }
    private func mergeDownloads(_ p:JSON)throws->JSON{let ids=(p.a("ids") as? [String] ?? []).reduce(into:[String]()){if !$0.contains($1){$0.append($1)}};guard ids.count>=2,ids.allSatisfy({id in downloads.contains{$0.s("id")==id&&$0.s("status")=="completed"}}),let first=downloads.first(where:{$0.s("id")==ids[0]})else{throw AppleError("只能合并已完成缓存")};let cid=UUID().uuidString.lowercased(),title=p.s("title",first.o("drama").s("title"));for (order,id) in ids.enumerated(){if let i=downloads.firstIndex(where:{$0.s("id")==id}){downloads[i]["collectionId"]=cid;downloads[i]["collectionTitle"]=String(title.prefix(200));downloads[i]["collectionCoverId"]=ids[0];downloads[i]["collectionOrder"]=order}};try save("downloads",downloads);return ["id":cid,"count":ids.count]}
    private func downloadAction(_ p:JSON)throws{let ids=p["ids"] as? [String] ?? downloads.map{$0.s("id")};for id in ids{guard let i=downloads.firstIndex(where:{$0.s("id")==id})else{continue};switch p.s("action"){case "pause":if ["queued","downloading"].contains(downloads[i].s("status")){downloads[i]["status"]="paused";downloads[i]["speed"]=0;running[id]?.cancel()};case "resume":if ["paused","error"].contains(downloads[i].s("status")){downloads[i]["status"]="queued"};case "delete":running[id]?.cancel();downloads.remove(at:i);try? FileManager.default.removeItem(at:mediaFile(id).deletingLastPathComponent());default:throw AppleError("未知下载操作")}};try save("downloads",downloads);pump()}
    private func pump(){let maxJobs=max(1,min(obj("settings").n("downloadThreads",2),5));while running.count<maxJobs,let i=downloads.firstIndex(where:{$0.s("status")=="queued"&&running[$0.s("id")]==nil}){let t=downloads[i],id=t.s("id"),d=t.o("drama"),c=t.o("chapter");do{guard let media=try resolve(["source":t.s("source"),"dramaId":d.s("id"),"dramaTitle":d.s("title"),"chapter":c,"index":t.n("index",1)]) as? JSON else{throw AppleError("未解析到视频地址")};let url=try httpURL(media.s("url"));guard !media.b("hls"),media.s("playlist").isEmpty,!["m3u8","hls"].contains(url.pathExtension.lowercased()),media.s("cencKey").isEmpty,media.s("hlsKey").isEmpty else{throw AppleError("iOS 暂未移植 HLS 或专用媒体缓存")};var req=URLRequest(url:url,timeoutInterval:60);for(k,v) in media.o("headers"){req.setValue(String(describing:v),forHTTPHeaderField:k)};let credentials=media.o("credentials");for (k,h) in [("referer","Referer"),("userAgent","User-Agent"),("cookie","Cookie"),("origin","Origin")]{let val=credentials.s(k,media.s(k));if !val.isEmpty{req.setValue(val,forHTTPHeaderField:h)}};let task=session.downloadTask(with:req);running[id]=task;taskIDs[task.taskIdentifier]=id;downloads[i]["status"]="downloading";downloads[i]["type"]="mp4";downloads[i]["bytes"]=0;downloads[i]["total"]=0;downloads[i]["progress"]=0;downloads[i]["speed"]=0;timing[id]=(stamp(),0);try save("downloads",downloads);task.resume()}catch{downloads[i]["status"]="error";downloads[i]["error"]=error.localizedDescription;try? save("downloads",downloads)}}}
    func urlSession(_ session:URLSession,downloadTask:URLSessionDownloadTask,didWriteData bytesWritten:Int64,totalBytesWritten:Int64,totalBytesExpectedToWrite:Int64){queue.async{guard let id=self.taskIDs[downloadTask.taskIdentifier],let i=self.downloads.firstIndex(where:{$0.s("id")==id&&$0.s("status")=="downloading"})else{return};let now=stamp(),last=self.timing[id] ?? (now,0);self.downloads[i]["bytes"]=totalBytesWritten;self.downloads[i]["total"]=max(0,totalBytesExpectedToWrite);self.downloads[i]["progress"]=totalBytesExpectedToWrite>0 ? min(100,Double(totalBytesWritten)*100/Double(totalBytesExpectedToWrite)):0;if now-last.0>=500{self.downloads[i]["speed"]=max(0,(totalBytesWritten-last.1)*1000/max(1,now-last.0));self.timing[id]=(now,totalBytesWritten)}}}
    func urlSession(_ session:URLSession,downloadTask:URLSessionDownloadTask,didFinishDownloadingTo location:URL){queue.sync{guard let id=taskIDs[downloadTask.taskIdentifier],let i=downloads.firstIndex(where:{$0.s("id")==id&&$0.s("status")=="downloading"})else{return};do{guard let r=downloadTask.response as? HTTPURLResponse,(200..<300).contains(r.statusCode),!(r.mimeType ?? "").contains("html"),!(r.mimeType ?? "").contains("mpegurl")else{throw AppleError("媒体服务器未返回视频")};let handle=try FileHandle(forReadingFrom:location);let header=try handle.read(upToCount:12) ?? Data();try handle.close();guard header.count>=12, String(data:header.dropFirst(4).prefix(4),encoding:.ascii)=="ftyp" else{throw AppleError("iOS 当前仅支持普通 MP4 文件缓存")};let dest=mediaFile(id);try FileManager.default.createDirectory(at:dest.deletingLastPathComponent(),withIntermediateDirectories:true);if FileManager.default.fileExists(atPath:dest.path){try FileManager.default.removeItem(at:dest)};try FileManager.default.moveItem(at:location,to:dest);let size=(try FileManager.default.attributesOfItem(atPath:dest.path)[.size] as? NSNumber)?.int64Value ?? 0;guard size>0 else{throw AppleError("空视频文件")};downloads[i]["status"]="completed";downloads[i]["progress"]=100;downloads[i]["bytes"]=size;downloads[i]["total"]=size;downloads[i]["speed"]=0;try save("downloads",downloads)}catch{downloads[i]["status"]="error";downloads[i]["error"]=error.localizedDescription;try? save("downloads",downloads)}}}
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){queue.async{guard let id=self.taskIDs.removeValue(forKey:task.taskIdentifier)else{return};self.running.removeValue(forKey:id);self.timing.removeValue(forKey:id);if let i=self.downloads.firstIndex(where:{$0.s("id")==id&&$0.s("status")=="downloading"}){self.downloads[i]["status"]="error";self.downloads[i]["error"]=error?.localizedDescription ?? "下载未完成";self.downloads[i]["speed"]=0;try? self.save("downloads",self.downloads)};self.pump()}}
}


// MARK: - iOS network ports: cloud backup (Lanzou), notice images, source probe, LogVar remote API
fileprivate func iosRx(_ pattern:String,_ options:NSRegularExpression.Options=[]) -> NSRegularExpression { (try? NSRegularExpression(pattern:pattern,options:options)) ?? (try! NSRegularExpression(pattern:"(?!)")) }
fileprivate func iosRxFirst(_ text:String,_ pattern:String,_ group:Int=1,_ options:NSRegularExpression.Options=[]) -> String? {
    let ns=text as NSString;guard let m=iosRx(pattern,options).firstMatch(in:text,range:NSRange(location:0,length:ns.length)),group < m.numberOfRanges else{return nil}
    let r=m.range(at:group);return r.location == NSNotFound ? nil:ns.substring(with:r)
}
fileprivate func iosDecodeEntities(_ s:String)->String {
    s.replacingOccurrences(of:"&amp;",with:"&").replacingOccurrences(of:"&lt;",with:"<").replacingOccurrences(of:"&gt;",with:">").replacingOccurrences(of:"&quot;",with:"\"").replacingOccurrences(of:"&nbsp;",with:" ").replacingOccurrences(of:"&#0?39;",with:"'",options:.regularExpression)
}
fileprivate func iosStripComments(_ html:String)->String { html.replacingOccurrences(of:"<!--[\\s\\S]*?-->",with:"",options:.regularExpression).replacingOccurrences(of:"/\\*[\\s\\S]*?\\*/",with:"",options:.regularExpression) }
fileprivate func iosFormEncode(_ fields:[String:String])->String {
    var c=URLComponents();c.queryItems=fields.keys.sorted().map{URLQueryItem(name:$0,value:fields[$0]!)};return c.percentEncodedQuery ?? fields.map{"\($0.key)=\($0.value)"}.joined(separator:"&")
}
fileprivate func iosURLEncode(_ s:String)->String { var c=URLComponents();c.queryItems=[URLQueryItem(name:"v",value:s)];let q=c.percentEncodedQuery ?? "";return q.hasPrefix("v=") ? String(q.dropFirst(2)):"" }
fileprivate func iosResolveUrl(_ base:String,_ rel:String)->String {
    let r=rel.trimmingCharacters(in:.whitespacesAndNewlines);if r.hasPrefix("http://") || r.hasPrefix("https://") {return r};if r.hasPrefix("//"){return "https:"+r}
    if let b=URL(string:base),let u=URL(string:r,relativeTo:b){return u.absoluteURL.absoluteString};return r
}
fileprivate func iosSizeToBytes(_ text:String)->Int64 {
    let m=text.replacingOccurrences(of:",",with:"").trimmingCharacters(in:.whitespacesAndNewlines)
    guard let r=iosRxFirst(m,"^([\\d.]+)\\s*([BKMGTP]?)",1,[.caseInsensitive]),let n=Double(r) else{return 0}
    let unit=(iosRxFirst(m,"^([\\d.]+)\\s*([BKMGTP]?)",2,[.caseInsensitive]) ?? "").uppercased()
    let exponents:[String:Double]=["K":1,"M":2,"G":3,"T":4,"P":5];let e=exponents[unit] ?? 0;return Int64((n*Foundation.pow(1024.0,e)).rounded())
}

final class IOSLanzouResponse { let status:Int;let data:Data;let headers:[String:String];let url:String
    init(_ status:Int,_ data:Data,_ headers:[String:String],_ url:String){self.status=status;self.data=data;self.headers=headers;self.url=url}
    var text:String {String(data:data,encoding:.utf8) ?? ""}
    func header(_ name:String)->String? {headers.first{$0.key.lowercased()==name.lowercased()}?.value}
}

/// Swift port of shared LanzouClient for iOS cloud backup.
final class IOSLanzouClient {
    static let UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    static let origin="https://pc.woozooo.com"
    static let doupload="https://pc.woozooo.com/doupload.php"
    static let mydisk="https://pc.woozooo.com/mydisk.php?item=files&action=index"
    static let loginURL="https://up.woozooo.com/mlogin.php"
    static let uploadURL="https://pc.woozooo.com/html5up.php"
    static let pos=[15,35,29,24,33,16,1,38,10,9,19,31,40,27,22,23,25,13,6,11,39,18,20,8,14,21,32,26,2,30,7,4,17,5,3,28,34,37,12,36]
    static let seed="3000176000856006061501533003690027800375"
    private let sessionURL:URL
    var cookies:[String:String]=[:], uid="", vei="", username="", lastErrorCode=""
    init(_ sessionURL:URL){self.sessionURL=sessionURL;loadSession()}
    var isLoggedIn:Bool {!(cookies["ylogin"] ?? "").isEmpty || !(cookies["phpdisk_info"] ?? "").isEmpty}
    private func loadSession(){guard let d=try? Data(contentsOf:sessionURL),let o=(try? decodeJSON(d)) as? JSON else{return};if let c=o["cookies"] as? JSON{for(k,v) in c{let s=String(describing:v);if !s.isEmpty{cookies[k]=s}}};uid=o.s("uid");vei=o.s("vei");username=o.s("username")}
    private func saveSession(){let o:JSON=["cookies":cookies,"uid":uid,"vei":vei,"username":username];try? jsonData(o).write(to:sessionURL,options:.atomic)}
    func clearSession(){cookies=[:];uid="";vei="";username="";lastErrorCode="";try? FileManager.default.removeItem(at:sessionURL)}
    private func cookieHeader(_ extra:String?=nil)->String{cookies.filter{!$0.value.isEmpty}.map{"\($0.key)=\($0.value)"}.joined(separator:"; ")}
    static func extractArg1(_ text:String)->String? {guard text.contains("acw_sc__v2") else{return nil};return iosRxFirst(text,"arg1\\s*=\\s*'([0-9A-Fa-f]{10,})'")}
    static func acwScV2(_ arg1:String)->String {
        let chars=Array(arg1);guard chars.count>=2 else{return ""};var out=[Character?](repeating:nil,count:pos.count)
        for(i,ch) in chars.enumerated(){var p=pos.firstIndex(of:i+1);if p==nil{p=pos.count-1};out[p!]=ch}
        let scrambled=out.compactMap{$0};let seedChars=Array(seed);let sc=scrambled;let len=min(sc.count,seedChars.count);var res="";var i=0
        while i+1<len {let a=UInt8(String(sc[i...i+1]),radix:16) ?? 0;let b=UInt8(String(seedChars[i...i+1]),radix:16) ?? 0;res += String(format:"%02x",a ^ b);i += 2}
        return res
    }
    private func absorb(_ raw:String?){
        guard let raw=raw,!raw.isEmpty else{return}
        for part in raw.components(separatedBy:", ") {let first=part.components(separatedBy:";").first ?? "";if let eq=first.firstIndex(of:"="){let n=String(first[..<eq]).trimmingCharacters(in:.whitespaces);let v=String(first[first.index(after:eq)...]).trimmingCharacters(in:.whitespaces);if !n.isEmpty{cookies[n]=v}}}
    }
    private func execute(_ url:String,_ method:String="GET",_ headers:[String:String]=[:],_ form:[String:String]?=nil,_ body:Data?=nil,_ contentType:String?=nil,_ follow:Bool=true,_ timeout:TimeInterval=30,_ maxBytes:Int=64*1024*1024)throws->IOSLanzouResponse {
        guard let u=URL(string:url) else{throw AppleError("无效蓝奏云地址")}
        var req=URLRequest(url:u,timeoutInterval:timeout);req.httpMethod=method;req.setValue(Self.UA,forHTTPHeaderField:"User-Agent");req.setValue("zh-CN,zh;q=0.9,en;q=0.8",forHTTPHeaderField:"Accept-Language")
        for(k,v) in headers where !v.isEmpty{req.setValue(v,forHTTPHeaderField:k)}
        if let b=body{req.httpBody=b;if let ct=contentType{req.setValue(ct,forHTTPHeaderField:"Content-Type")}}
        else if let f=form,method != "GET"{let enc=iosFormEncode(f);req.httpBody=Data(enc.utf8);req.setValue("application/x-www-form-urlencoded; charset=UTF-8",forHTTPHeaderField:"Content-Type")}
        let fetched:(Data,HTTPURLResponse)
        do{fetched=try BlockingHTTP.fetch(req,limit:maxBytes,follow:follow,allow:{_ in true})}catch let e as AppleError{if e.message.contains("超时"){throw AppleError("请求蓝奏云超时，请检查网络后重试")};throw AppleError("无法连接蓝奏云：\(e.message)")}catch{throw AppleError("无法连接蓝奏云：\(error.localizedDescription)")}
        let data=fetched.0,resp=fetched.1
        var setCookies:[String]=[];for(k,v) in resp.allHeaderFields where String(describing:k).lowercased()=="set-cookie"{setCookies.append(String(describing:v))}
        if setCookies.isEmpty,let single=resp.value(forHTTPHeaderField:"Set-Cookie"){setCookies.append(single)}
        for sc in setCookies{absorb(sc)}
        var hs:[String:String]=[:];for(k,v) in resp.allHeaderFields{hs[String(describing:k)]=String(describing:v)}
        let res=IOSLanzouResponse(resp.statusCode,data,hs,resp.url?.absoluteString ?? url)
        if isLoggedIn{saveSession()}
        return res
    }
    private func requestText(_ url:String,_ method:String="GET",_ headers:[String:String]=[:],_ form:[String:String]?=nil,_ follow:Bool=true,_ sendSession:Bool=true,_ cookieOverride:String?=nil,_ persistSession:Bool=true,_ maxRetries:Int=4,_ timeout:TimeInterval=30,_ handleWaf:Bool=true)throws->IOSLanzouResponse {
        for _ in 0..<maxRetries {
            var h=headers;if h["Referer"] == nil{h["Referer"]=Self.origin+"/mydisk.php"}
            let cookie=cookieOverride ?? (sendSession ? cookieHeader():"");if !cookie.isEmpty{h["Cookie"]=cookie}
            let res=try execute(url,method,h,form,nil,nil,follow,timeout)
            if let arg1=Self.extractArg1(res.text),handleWaf{cookies["acw_sc__v2"]=Self.acwScV2(arg1);continue}
            if isLoggedIn && persistSession && cookieOverride == nil{saveSession()}
            return res
        }
        lastErrorCode="WAF_BLOCKED";throw AppleError("被蓝奏云人机校验拦截，请稍后重试")
    }
    private func parseJSON(_ text:String,_ label:String)throws->JSON {guard let obj=(try? decodeJSON(Data(text.utf8))) as? JSON else{throw AppleError("\(label)返回了无法解析的内容：\(String(text.prefix(120)))")};return obj}
    private func jsMap(_ text:String)->[String:String] {
        var out:[String:String]=[:];guard let re=try? NSRegularExpression(pattern:"(['\"])([A-Za-z_$][\\w$]*)\\1\\s*:\\s*(['\"])([^'\"]*)\\3") else{return out}
        let ns=text as NSString;for m in re.matches(in:text,range:NSRange(location:0,length:ns.length)) where m.numberOfRanges>4{out[ns.substring(with:m.range(at:2))]=ns.substring(with:m.range(at:4))};return out
    }
    func login(_ user:String,_ pass:String)throws->JSON {
        let u=user.trimmingCharacters(in:.whitespacesAndNewlines);guard !u.isEmpty && !pass.isEmpty else{throw AppleError("请输入蓝奏云账号和密码")}
        clearSession();let form=["task":"3","uid":u,"pwd":pass,"setSessionId":"","setSig":"","setScene":"","setTocen":"","formhash":""]
        let res=try requestText(Self.loginURL,"POST",["Origin":Self.origin,"Referer":Self.origin+"/"],form,false,true,nil,false)
        guard let data=(try? decodeJSON(Data(res.text.utf8))) as? JSON else{throw AppleError("登录接口返回异常，请稍后重试")}
        guard data.n("zt",-1) == 1 else{let msg=data.s("info");clearSession();throw AppleError(msg.isEmpty ? "账号或密码错误":msg)}
        guard isLoggedIn else{clearSession();throw AppleError("登录响应中缺少会话凭证，请稍后重试")}
        uid=(data["id"] == nil || data["id"] is NSNull) ? "":data.s("id");username=data.s("username");if username.isEmpty{username=u}
        do{try loadUidVei()}catch{if uid.isEmpty{uid=cookies["ylogin"] ?? ""}}
        if username.isEmpty{username=u};saveSession();return ["loggedIn":true,"username":username,"uid":uid]
    }
    func logout(){_ = try? requestText(Self.origin+"/account.php?action=logout",false,false);clearSession()}
    private func loadUidVei()throws {
        let res=try requestText(Self.mydisk,false,false);if (300..<400).contains(res.status){throw AppleError("登录状态已失效，请重新登录")}
        let html=iosStripComments(res.text);let map=jsMap(html);var u=map["uid"] ?? ""
        if u.isEmpty{u=iosRxFirst(html,"[?&]uid=(\\d+)") ?? iosRxFirst(html,"\\buid\\s*[=:]\\s*['\"]?(\\d+)") ?? ""}
        if u.isEmpty{u=cookies["ylogin"] ?? ""};let v=map["vei"] ?? "";if !u.isEmpty{uid=u};if !v.isEmpty{vei=v}
    }
    private func ensureLogin()throws {guard isLoggedIn else{lastErrorCode="NOT_LOGGED_IN";throw AppleError("尚未登录蓝奏云，请先登录账号")}}
    private func doupload(_ params:[String:String])throws->JSON {
        try ensureLogin();var qs:[String]=[];if !uid.isEmpty{qs.append("uid="+iosURLEncode(uid))};if !vei.isEmpty{qs.append("vei="+iosURLEncode(vei))}
        let url=qs.isEmpty ? Self.doupload:Self.doupload+"?"+qs.joined(separator:"&")
        let res=try requestText(url,"POST",["X-Requested-With":"XMLHttpRequest","Origin":Self.origin,"Referer":Self.origin+"/mydisk.php?item=files&action=index"],params)
        let data=try parseJSON(res.text,"doupload.php");if data.n("zt",-1)==9{lastErrorCode="AUTH_EXPIRED";throw AppleError("登录状态已失效，请重新登录")};return data
    }
    private func folderList(_ folderId:String)throws->[JSON] {
        let data=try doupload(["task":"47","folder_id":folderId]);let arr=data["text"] as? [JSON] ?? []
        return arr.compactMap{o -> JSON? in guard o["fol_id"] != nil,!(o["fol_id"] is NSNull)else{return nil};return ["id":o.s("fol_id"),"name":iosDecodeEntities(o.s("name"))]}
    }
    private func fileList(_ folderId:String)throws->[JSON] {
        var out:[JSON]=[];var pg=1
        for _ in 0..<60 {
            let data=try doupload(["task":"5","folder_id":folderId,"pg":String(pg)]);let arr=data["text"] as? [JSON] ?? []
            for raw in arr{guard raw["id"] != nil,!(raw["id"] is NSNull)else{continue};let name=iosDecodeEntities(raw.s("name_all").isEmpty ? raw.s("name"):raw.s("name_all"));let sizeText=raw.s("size").replacingOccurrences(of:",",with:"").trimmingCharacters(in:.whitespacesAndNewlines);out.append(["id":raw.s("id"),"name":name,"size":sizeText.isEmpty ? "0 B":sizeText,"sizeBytes":iosSizeToBytes(sizeText),"time":raw.s("time")])}
            if !(data.s("info")=="1" && !arr.isEmpty){break};pg += 1
        }
        return out
    }
    func ensureFolder(_ name:String)throws->JSON {
        try ensureLogin();let clean=name.replacingOccurrences(of:"[\\\\/:*?\"<>|\\r\\n\\t]",with:"",options:.regularExpression).replacingOccurrences(of:"\\s+",with:"_",options:.regularExpression).trimmingCharacters(in:.whitespaces)
        if let e=try folderList("-1").first(where:{$0.s("name")==clean}){return e}
        let data=try doupload(["task":"2","parent_id":"-1","folder_name":clean,"folder_description":"优幕云备份中心"])
        if data.n("zt",-1) != 1{let msg=data.s("info").isEmpty ? data.s("inf"):data.s("info");throw AppleError("创建云备份文件夹失败：\(msg)")}
        let t=data.s("text");if !t.isEmpty && t.range(of:"^\\d+$",options:.regularExpression) != nil{return ["id":t,"name":clean]}
        if let again=try folderList("-1").first(where:{$0.s("name")==clean}){return again};throw AppleError("已创建云备份文件夹，但未获取到文件夹 ID")
    }
    func deleteFile(_ fileId:String)throws {let data=try doupload(["task":"6","file_id":fileId]);if data.n("zt",-1) != 1{let msg=data.s("info").isEmpty ? data.s("inf"):data.s("info");throw AppleError("删除云端旧备份失败：\(msg)")}}
    func listFolder(_ folderId:String)throws->JSON {["id":folderId,"files":try fileList(folderId)]}
    private func uploadFile(_ folderId:String,_ fileName:String,_ bytes:Data)throws->JSON {
        try ensureLogin();guard !bytes.isEmpty else{throw AppleError("文件内容为空")}
        let name=fileName.replacingOccurrences(of:"[\\\\/:*?\"<>|\\r\\n]",with:"_",options:.regularExpression)
        var qs:[String]=[];if !uid.isEmpty{qs.append("uid="+iosURLEncode(uid))};if !vei.isEmpty{qs.append("vei="+iosURLEncode(vei))}
        let url=qs.isEmpty ? Self.uploadURL:Self.uploadURL+"?"+qs.joined(separator:"&");let b="----YoumuBoundary"+UUID().uuidString
        func field(_ k:String,_ v:String)->Data {Data(("--\(b)\r\nContent-Disposition: form-data; name=\"\(k)\"\r\n\r\n\(v)\r\n").utf8)}
        var body=Data();body.append(field("task","1"));body.append(field("vie","2"));body.append(field("ve","2"));body.append(field("id","WU_FILE_0"));body.append(field("name",name));body.append(field("folder_id_bb_n",folderId))
        body.append(Data(("--\(b)\r\nContent-Disposition: form-data; name=\"upload_file\"; filename=\"\(name)\"\r\nContent-Type: application/octet-stream\r\n\r\n").utf8));body.append(bytes);body.append(Data("\r\n--\(b)--\r\n".utf8))
        let res=try requestText(url,"POST",["Origin":Self.origin,"X-Requested-With":"XMLHttpRequest","Referer":Self.origin+"/mydisk.php?item=files&action=index"],nil,true,true,nil,false,3,150,true,body,"multipart/form-data; boundary=\(b)")
        let data=try parseJSON(res.text,"html5up.php");if data.n("zt",-1)==9{lastErrorCode="AUTH_EXPIRED";throw AppleError("登录状态已失效，请重新登录")}
        if data.n("zt",-1) != 1{let msg=data.s("info").isEmpty ? (data.s("inf").isEmpty ? data.s("text"):data.s("inf")):data.s("info");throw AppleError("上传到蓝奏云失败：\(msg.isEmpty ? "未知原因":msg)")}
        let arr=data["text"] as? [JSON];let raw=arr?.first;return ["id":raw?.s("id") ?? "","name":(raw?.s("name_all") ?? "").isEmpty ? name:(raw?.s("name_all") ?? name)]
    }
    func upload(_ folderId:String,_ fileName:String,_ bytes:Data)throws->JSON {try uploadFile(folderId,fileName,bytes)}
    private func shareInfo(_ fileId:String)throws->String {
        let data=try doupload(["task":"22","file_id":fileId]);guard let info=data["info"] as? JSON else{throw AppleError("获取分享信息失败：文件不存在或已取消分享")}
        let fId=info.s("f_id");if fId.isEmpty || fId=="i"{throw AppleError("获取分享信息失败：文件不存在或已取消分享")}
        var base=info.s("is_newd");if base.isEmpty{base=info.s("new_url")};base=base.trimmingCharacters(in:CharacterSet(charactersIn:"/"));if base.isEmpty{throw AppleError("获取分享信息失败：未返回分享域名")}
        return base+"/"+fId
    }
    private func parseAjaxCall(_ src:String)->(String,[String:String])? {
        if src.isEmpty{return nil};var vars:[String:String]=[:]
        if let re=try? NSRegularExpression(pattern:"var\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:'([^']*)'|\"([^\"]*)\"|(-?\\d+(?:\\.\\d+)?))") {
            let ns=src as NSString
            for m in re.matches(in:src,range:NSRange(location:0,length:ns.length)) where m.numberOfRanges>4{let n=ns.substring(with:m.range(at:1));if vars[n] != nil{continue};var v="";for g in [2,3,4] where m.range(at:g).location != NSNotFound{v=ns.substring(with:m.range(at:g));break};vars[n]=v}
        }
        guard let url=iosRxFirst(src,"\\burl\\s*:\\s*['\"]([^'\"]*ajax[^'\"]*\\.php[^'\"]*)['\"]",1,[.caseInsensitive]) ?? iosRxFirst(src,"['\"]([^'\"]*\\/?ajax(?:files?|m)?\\.php\\?file=\\d+[^'\"]*)['\"]",1,[.caseInsensitive]) else{return nil}
        guard let dataSrc=iosRxFirst(src,"\\bdata\\s*:\\s*\\{([\\s\\S]*?)\\}") else{return nil}
        var data:[String:String]=[:]
        if let re=try? NSRegularExpression(pattern:"(['\"]?)([A-Za-z_$][\\w$]*)\\1\\s*:\\s*(?:'([^']*)'|\"([^\"]*)\"|([A-Za-z_$][\\w$]*)|(-?\\d+(?:\\.\\d+)?))") {
            let ns=dataSrc as NSString
            for m in re.matches(in:dataSrc,range:NSRange(location:0,length:ns.length)) where m.numberOfRanges>6{let key=ns.substring(with:m.range(at:2));var v=""
                for g in [3,4,6] where m.range(at:g).location != NSNotFound{v=ns.substring(with:m.range(at:g));break}
                if v.isEmpty && m.range(at:5).location != NSNotFound{v=vars[ns.substring(with:m.range(at:5))] ?? ""};data[key]=v}
        }
        return data.isEmpty ? nil:(url,data)
    }
    private func postShare(_ ajaxUrl:String,_ data:[String:String],_ shareOrigin:String,_ referer:String)throws->JSON {
        let res=try requestText(ajaxUrl,"POST",["Origin":shareOrigin,"X-Requested-With":"XMLHttpRequest","Referer":referer],data,true,false)
        return try parseJSON(res.text,"分享下载接口")
    }
    func resolveDownload(_ fileId:String)throws->JSON {
        try ensureLogin();let share=try shareInfo(fileId);guard let u=URL(string:share),let scheme=u.scheme,let host=u.host else{throw AppleError("分享链接格式不正确")}
        let shareOrigin=scheme+"://"+host;let pageRes=try requestText(share,true,false);let page=iosStripComments(pageRes.text)
        if page.range(of:"取消分享|文件不存在|来晚了|已被删除",options:.regularExpression) != nil && !page.contains("pwdload") && !page.contains("passwddiv"){throw AppleError("分享链接已失效或文件不存在")}
        if page.contains("pwdload") || page.contains("passwddiv"){throw AppleError("该文件设置了提取码，无法自动下载")}
        guard let iframeSrc=iosRxFirst(page,"<iframe[^>]*src=[\"']([^\"']+)[\"']",1,[.caseInsensitive]) else{throw AppleError("分享页中未找到下载页参数，蓝奏云接口可能已改版")}
        let iframeUrl=iosResolveUrl(share,iframeSrc);let innerRes=try requestText(iframeUrl,true,false);let inner=iosStripComments(innerRes.text)
        var linkInfo:JSON?
        if let call=parseAjaxCall(inner){linkInfo=try postShare(iosResolveUrl(iframeUrl,call.0),call.1,shareOrigin,iframeUrl)}
        else {
            guard let fnUrlRaw=iosRxFirst(inner,"var\\s+domain[12]\\s*=\\s*'([^']*(?:ajaxfile|ajaxm)\\.php\\?file=\\d+[^']*)'"),let sign=iosRxFirst(inner,"var\\s+wp_sign\\s*=\\s*'([^']*)'"),let ajaxdata=iosRxFirst(inner,"var\\s+ajaxdata\\s*=\\s*'([^']*)'") else{throw AppleError("下载内页结构无法识别，蓝奏云接口可能已改版")}
            let fnUrl=iosResolveUrl(shareOrigin,fnUrlRaw);linkInfo=try postShare(fnUrl,["action":"downprocess","websignkey":ajaxdata,"signs":ajaxdata,"sign":sign,"websign":"2","kd":"1","ves":"1"],shareOrigin,iframeUrl)
        }
        guard let info=linkInfo else{throw AppleError("获取下载地址失败")};if info.n("zt",1) != 1{let msg=info.s("inf").isEmpty ? (info.s("info").isEmpty ? "未知原因":info.s("info")):info.s("inf");throw AppleError("获取下载地址失败：\(msg)")}
        let direct=try resolveDirectUrl(info.s("dom"),info.s("url"),share);return ["url":direct.0,"fakeUrl":direct.1]
    }
    private func resolveDirectUrl(_ dom:String,_ urlPart:String,_ referer:String)throws->(String,String) {
        let base=dom.trimmingCharacters(in:CharacterSet(charactersIn:"/"));guard !base.isEmpty && !urlPart.isEmpty else{throw AppleError("蓝奏云未返回有效的下载地址")}
        let fakeUrl=base+"/file/"+urlPart;var acw=cookies["acw_sc__v2"] ?? ""
        for _ in 0..<4 {
            let cookie="down_ip=1"+(acw.isEmpty ? "":"; acw_sc__v2="+acw)
            let res=try requestText(fakeUrl,"GET",["Referer":referer.isEmpty ? Self.origin+"/":referer],nil,false,true,cookie,false,1,30,false)
            if [301,302,303,307,308].contains(res.status){guard let loc=res.header("Location") else{throw AppleError("下载页重定向缺少 Location")};return (iosResolveUrl(fakeUrl,loc),fakeUrl)}
            let body=iosStripComments(res.text);if let arg1=Self.extractArg1(body){acw=Self.acwScV2(arg1);continue}
            guard let file=iosRxFirst(body,"['\"]file['\"]\\s*:\\s*['\"]([^'\"]+)['\"]"),let sign=iosRxFirst(body,"['\"]sign['\"]\\s*:\\s*['\"]([^'\"]+)['\"]") else{throw AppleError("无法解析下载验证页，蓝奏云接口可能已改版")}
            Thread.sleep(forTimeInterval:2.0)
            let vres=try requestText(base+"/file/ajax.php","POST",["Origin":base,"X-Requested-With":"XMLHttpRequest","Referer":fakeUrl],["file":file,"el":"2","sign":sign],true,false,cookie,false,1,30,false)
            if let arg1=Self.extractArg1(vres.text){acw=Self.acwScV2(arg1);continue}
            let vjson=try parseJSON(vres.text,"下载验证接口");let direct=vjson.s("url");if direct.isEmpty{let msg=vjson.s("inf").isEmpty ? vjson.s("msg"):vjson.s("inf");throw AppleError("下载验证未通过：\(msg.isEmpty ? "未知原因":msg)")};return (direct,fakeUrl)
        }
        throw AppleError("下载直链解析被人机校验拦截，请稍后重试")
    }
    func downloadBytes(_ fileId:String)throws->Data {
        let r=try resolveDownload(fileId);let direct=r.s("url"),fake=r.s("fakeUrl")
        let res=try execute(direct,"GET",["User-Agent":Self.UA,"Accept-Language":"zh-CN,zh;q=0.9","Referer":fake.isEmpty ? Self.origin+"/":fake],nil,nil,nil,true,150,64*1024*1024)
        guard (200..<300).contains(res.status) else{throw AppleError("下载云端备份失败（HTTP \(res.status)）")};guard res.data.count<=64*1024*1024 else{throw AppleError("云端备份文件超过 64MB")};return res.data
    }
    private func requestText(_ url:String,_ sendSession:Bool,_ follow:Bool)throws->IOSLanzouResponse {try requestText(url,"GET",[:],nil,follow,sendSession,nil,true,4,30,true)}
    private func requestText(_ url:String,_ method:String,_ headers:[String:String],_ form:[String:String]?,_ follow:Bool,_ sendSession:Bool,_ cookieOverride:String?,_ persist:Bool,_ retries:Int,_ timeout:TimeInterval,_ handleWaf:Bool,_ body:Data?,_ contentType:String?)throws->IOSLanzouResponse {
        var lastError:Error?;for _ in 0..<retries{
            var h=headers;if h["Referer"] == nil{h["Referer"]=Self.origin+"/mydisk.php"}
            let cookie=cookieOverride ?? (sendSession ? cookieHeader():"");if !cookie.isEmpty{h["Cookie"]=cookie}
            let res:IOSLanzouResponse
            do{res=try execute(url,method,h,form,body,contentType,follow,timeout)}catch{lastError=error;continue}
            if let arg1=Self.extractArg1(res.text),handleWaf{cookies["acw_sc__v2"]=Self.acwScV2(arg1);continue}
            if isLoggedIn && persist && cookieOverride == nil{saveSession()};return res
        }
        lastErrorCode="WAF_BLOCKED";throw lastError ?? AppleError("被蓝奏云人机校验拦截，请稍后重试")
    }
}

extension NativeCore {
    // MARK: notice images
    private var iosNoticeDir:URL {root.appendingPathComponent("notice-images",isDirectory:true)}
    private func iosValidNoticeUrl(_ url:String)->Bool {url.count<=8192 && (url.hasPrefix("https://") || url.hasPrefix("http://"))}
    func noticeImageRead(_ slot:Int,_ url:String)->String? {
        guard (0..<16).contains(slot),iosValidNoticeUrl(url) else{return nil};let f=iosNoticeDir.appendingPathComponent("\(slot).json")
        guard let d=try? Data(contentsOf:f),d.count<=9*1024*1024,let o=(try? decodeJSON(d)) as? JSON,o.s("url")==url else{return nil};let png=o.s("png");return png.isEmpty ? nil:png
    }
    func noticeImageWrite(_ slot:Int,_ url:String,_ png:String)throws->Bool {
        guard (0..<16).contains(slot) else{throw AppleError("公告图片数量超出缓存限制")};guard iosValidNoticeUrl(url) else{throw AppleError("无效图片地址")};guard png.count<=11_184_812,let data=Data(base64Encoded:png) else{throw AppleError("无效图片缓存")}
        let sig:[UInt8]=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];guard data.count>=24,data.count<=8*1024*1024,Array(data.prefix(8))==sig else{throw AppleError("无效图片缓存")}
        try FileManager.default.createDirectory(at:iosNoticeDir,withIntermediateDirectories:true);try jsonData(["url":url,"png":png]).write(to:iosNoticeDir.appendingPathComponent("\(slot).json"),options:.atomic);return true
    }

    // MARK: source probe
    func probeModule(_ id:String)throws->JSON {
        let m=try module(id),mf=m.o("manifest");var result:JSON=["id":id]
        var u=mf.s("baseUrl");if !(u.hasPrefix("https://") || u.hasPrefix("http://")){
            u="";for rawHost in mf.a("hosts"){guard let host=rawHost as? String else{continue};if host.contains(".") && !host.hasPrefix("*.") && !host.hasPrefix("127."){u="https://"+host+"/";break}}
        }
        if !u.isEmpty,let url=URL(string:u){
            var req=URLRequest(url:url,timeoutInterval:10);req.setValue("bytes=0-262143",forHTTPHeaderField:"Range");req.setValue("identity",forHTTPHeaderField:"Accept-Encoding")
            do{let t0=Date();let (d,r)=try BlockingHTTP.fetch(req,limit:1024*1024,allow:{_ in true});let elapsed=max(0.001,Date().timeIntervalSince(t0));let bytes=min(d.count,262144);result["latencyMs"]=Int(elapsed*1000);result["http"]=r.statusCode;result["bytes"]=bytes;result["bytesPerSecond"]=Int64(Double(bytes)/elapsed);result["reachable"]=(200..<300).contains(r.statusCode)}catch{result["networkError"]=error.localizedDescription}
        }
        do{let t0=Date();let catsRaw=try source(id,"categories",[false]);let catList=(catsRaw as? [JSON]) ?? []
            let cid=catList.first(where:{$0["id"] != nil})?.s("id") ?? "";let page=try source(id,"catalogPage",[1,cid]);let items:[JSON]=(page as? [JSON]) ?? ((page as? JSON)?.a("items") as? [JSON]) ?? []
            result["catalogMs"]=Int(Date().timeIntervalSince(t0)*1000);result["catalogOk"]=true;result["catalogCount"]=items.count
        }catch{result["catalogOk"]=false;result["catalogError"]=error.localizedDescription}
        return result
    }

    // MARK: LogVar remote client config/settings
    private var logvarConfigFile:URL {root.appendingPathComponent("logvar-config.json")}
    private var logvarMatchFile:URL {root.appendingPathComponent("logvar-matches.json")}
    private func logvarRaw()->JSON {(try? Data(contentsOf:logvarConfigFile)).flatMap{(try? decodeJSON($0)) as? JSON} ?? [:]}
    func logvarSettings()->JSON {let c=logvarRaw();return ["enabled":c.b("enabled"),"remote":c.s("remote"),"token":c.s("token"),"dual":c.b("dual",true),"sha256":c.s("sha256")]}
    func logvarConfigure(_ p:JSON)throws->JSON {
        var c=logvarSettings();for k in ["enabled","remote","token","dual","sha256"]{if let v=p[k]{c[k]=v}}
        var remote=c.s("remote").trimmingCharacters(in:.whitespacesAndNewlines);while remote.hasSuffix("/"){remote.removeLast()}
        if !remote.isEmpty{guard let u=URL(string:remote),["http","https"].contains(u.scheme?.lowercased() ?? ""),u.host != nil,u.user == nil,u.password == nil,u.query == nil,u.fragment == nil else{throw AppleError("服务地址必须为 HTTP(S) 地址，不含账号、查询参数或片段")}}
        let token=c.s("token").trimmingCharacters(in:.whitespacesAndNewlines);guard token.count<=256 && !token.contains("/") && token != "." && token != ".." else{throw AppleError("TOKEN 无效")}
        let sha=c.s("sha256").trimmingCharacters(in:.whitespacesAndNewlines).lowercased();guard sha.isEmpty || sha.range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil else{throw AppleError("SHA-256 必须为 64 位十六进制字符")}
        c["remote"]=remote;c["token"]=token;c["sha256"]=sha;try jsonData(c).write(to:logvarConfigFile,options:.atomic);return c
    }
    func logvarStatus()->JSON {
        let c=logvarSettings();let remote=c.s("remote");let valid=(try? httpURL(remote))?.host != nil && !remote.isEmpty
        return ["installed":valid,"phase":valid ? "ready":"unsupported","component":"remote","componentIndex":0,"abi":"ios","nodeVersion":"","bundledNodeVersion":"","usesBundledNode":false,"logvarVersion":"remote","received":0,"total":0,"speed":0,"percent":NSNull(),"error":valid ? "":"请在弹幕设置中填写远程服务地址","serviceError":"","starting":false,"nodeAvailable":valid,"launchReady":valid]
    }
    func logvarStart(_ force:Bool)throws->Bool {let c=logvarSettings();guard c.b("enabled") else{throw AppleError("弹幕匹配已关闭")};guard !c.s("remote").isEmpty else{throw AppleError("iOS 端请在弹幕设置中填写远程服务地址（无需本地 Node）")};return true}
    private func logvarEnc(_ s:String)->String {var c=URLComponents();c.queryItems=[URLQueryItem(name:"v",value:s)];let q=c.percentEncodedQuery ?? "";return q.hasPrefix("v=") ? String(q.dropFirst(2)).replacingOccurrences(of:"+",with:"%20"):""}
    private func logvarApi(_ provider:String,_ path:String,_ timeout:TimeInterval=75)throws->Any {
        guard ["logvar","dandan"].contains(provider) else{throw AppleError("未知弹幕来源")};let c=logvarSettings();guard c.b("enabled") else{throw AppleError("弹幕匹配已关闭")}
        let url:String
        if provider=="dandan"{guard c.b("dual",true) else{throw AppleError("弹弹Play 已关闭")};let p=path.hasPrefix("/api") ? String(path.dropFirst(4)):path;url="https://api.danmaku.weeblify.app/ddp/v1?path="+logvarEnc(p)}
        else{if c.s("remote").isEmpty{throw AppleError("请在弹幕设置中填写远程服务地址")};let base=c.s("remote").trimmingCharacters(in:CharacterSet(charactersIn:"/"));let token=c.s("token")=="87654321" ? "":c.s("token");url=base+(token.isEmpty ? "":"/"+logvarEnc(token))+path}
        var req=URLRequest(url:try httpURL(url),timeoutInterval:timeout);req.setValue("application/json",forHTTPHeaderField:"Accept")
        let (d,r)=try BlockingHTTP.fetch(req,limit:24*1024*1024,allow:{_ in true});guard (200..<300).contains(r.statusCode) else{throw AppleError("弹幕接口 HTTP \(r.statusCode)")}
        let raw=String(data:d,encoding:.utf8) ?? "";let parsed=try decodeJSON(Data(raw.replacingOccurrences(of:"^\u{FEFF}",with:"",options:.regularExpression).utf8))
        if let obj=parsed as? JSON,obj["success"] != nil && !obj.b("success",true){throw AppleError(obj.s("errorMessage").isEmpty ? "弹幕接口返回失败":obj.s("errorMessage"))};return parsed
    }
    func logvarSearch(_ p:JSON)throws->[JSON] {
        let q=p.s("keyword").trimmingCharacters(in:.whitespacesAndNewlines);guard !q.isEmpty && q.count<=250 else{throw AppleError("搜索词无效")};let provider=p.s("provider","logvar")
        guard let data=try logvarApi(provider,"/api/v2/search/anime?keyword="+logvarEnc(q)) as? JSON else{throw AppleError("搜索结果格式无效")}
        let list=data["animes"] as? [JSON] ?? [];var out:[JSON]=[]
        for o in list.prefix(300){var id=o.s("bangumiId");if id.isEmpty{id=o.s("animeId")};if id.isEmpty || id=="null"{continue};var image="";for k in ["imageUrl","coverUrl","poster","cover","image"]{let v=o.s(k);if v.hasPrefix("https://") || v.hasPrefix("http://") || v.hasPrefix("//"){image=v;break}}
            out.append(["id":id,"provider":provider,"title":o.s("animeTitle"),"source":o.s("source").isEmpty ? o.s("site"):o.s("source"),"type":o.s("typeDescription").isEmpty ? o.s("type"):o.s("typeDescription"),"episodeCount":o.n("episodeCount"),"imageUrl":image])}
        return out
    }
    private func logvarImageUrl(_ o:JSON)->String {for k in ["imageUrl","coverUrl","poster","cover","image"]{let v=o.s(k);if v.hasPrefix("https://") || v.hasPrefix("http://") || v.hasPrefix("//"){return v}};return ""}
    func logvarEpisodes(_ p:JSON)throws->[JSON] {
        guard let data=try logvarApi(p.s("provider"),"/api/v2/bangumi/"+logvarEnc(p.s("id"))) as? JSON else{throw AppleError("剧集格式无效")}
        let bangumi=data["bangumi"] as? JSON ?? data;var list=bangumi["episodes"] as? [JSON] ?? []
        for i in list.indices{if logvarImageUrl(list[i]).isEmpty{let img=logvarImageUrl(bangumi);if !img.isEmpty{list[i]["imageUrl"]=img}}};return list
    }
    private func logvarMetadataObjects(_ o:JSON?,_ depth:Int=0)->[JSON] {guard let o=o,depth<=3 else{return []};var out=[o];for k in ["data","metadata","meta","statistics","stats","episode","video"]{if let child=o[k] as? JSON{out += logvarMetadataObjects(child,depth+1)}};return out}
    private func logvarNumeric(_ o:JSON?,_ keys:[String])->Double? {guard let o=o else{return nil};for k in keys{let raw=o[k];if let n=raw as? NSNumber{let v=n.doubleValue;if v.isFinite && v>=0{return v}};if let s=raw as? String,let v=Double(s.trimmingCharacters(in:.whitespaces)),v.isFinite && v>=0{return v}};return nil}
    private func logvarCommentCount(_ o:JSON?,_ commentResponse:Bool=false)->Double? {let objs=logvarMetadataObjects(o);if let v=objs.compactMap({logvarNumeric($0,["commentCount","danmakuCount","danmuCount","totalComments","totalDanmaku"])}).first{return v};if commentResponse{return objs.compactMap({logvarNumeric($0,["totalCount","count"])}).first};return nil}
    private func logvarDuration(_ o:JSON?,_ commentResponse:Bool=false)->Double? {let objs=logvarMetadataObjects(o);for x in objs{for k in ["videoDuration","duration","durationSeconds","videoDurationSeconds"]{let raw=x[k];if let n=raw as? NSNumber{let v=n.doubleValue;if v.isFinite && v>0{return v}};if let s=raw as? String{let t=s.trimmingCharacters(in:.whitespaces);if let v=Double(t),v.isFinite && v>0{return v};let parts=t.split(separator:":").map{Double($0)};if (2...3).contains(parts.count) && parts.allSatisfy({$0 != nil && $0!.isFinite && $0!>=0}) && parts.dropFirst().allSatisfy({$0!<60}){var sec=0.0;for v in parts{sec=sec*60+(v ?? 0)};if sec>0{return sec}}}};if let ms=logvarNumeric(x,["videoDurationMs","durationMs","durationMillis"]),ms>0{return ms/1000}};return nil}
    private func logvarActualComments(_ data:Any)->[JSON]? {if let a=data as? [JSON]{return a};if let o=data as? JSON{for x in logvarMetadataObjects(o){if let c=(x["comments"] as? [JSON]) ?? (x["danmaku"] as? [JSON]) ?? (x["danmus"] as? [JSON]) ?? (x["data"] as? [JSON]){return c}}};return nil}
    func logvarEpisodeStats(_ p:JSON)throws->JSON {
        let data=try logvarApi(p.s("provider"),"/api/v2/comment/"+logvarEnc(p.s("episodeId"))+(p.s("provider")=="dandan" ? "?withRelated=true&chConvert=0":"?format=json&duration=true"),15)
        let obj=data as? JSON;let count=logvarCommentCount(obj,true) ?? logvarActualComments(data).map{Double($0.count)};let dur=logvarDuration(obj,true)
        return ["commentCount":count ?? NSNull(),"videoDuration":dur ?? NSNull()]
    }
    func logvarComments(_ p:JSON)throws->[JSON] {
        let provider=p.s("provider");let data=try logvarApi(provider,"/api/v2/comment/"+logvarEnc(p.s("episodeId"))+(provider=="dandan" ? "?withRelated=true&chConvert=0":"?format=json&duration=true"),75)
        let list=logvarActualComments(data) ?? [];var out:[JSON]=[]
        for o in list.prefix(100000){let raw=o["p"];let parts=(raw as? String)?.split(separator:",",omittingEmptySubsequences:false).map(String.init);let po=raw as? JSON
            var t:Double?=nil;if let s=parts?.first{t=Double(s)};if t == nil{t=logvarNumeric(po,["time","t"]) ?? logvarNumeric(o,["time","t"])}
            let text=o.s("m").isEmpty ? (o.s("text").isEmpty ? o.s("content"):o.s("text")):o.s("m");guard let tt=t,tt.isFinite,tt>=0,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{continue}
            var mode=1;if let s=parts?.dropFirst().first,let m=Int(s){mode=m}else if let n=po?["mode"] as? NSNumber{mode=n.intValue}else if let n=o["mode"] as? NSNumber{mode=n.intValue}
            var color="";if let c=parts?.dropFirst(2).first{color=c}else{color=po?.s("color") ?? o.s("color")};let cleaned=color.replacingOccurrences(of:"#",with:"").replacingOccurrences(of:"0x",with:"");var rgb=Int(cleaned,radix:16) ?? Int(color) ?? 0xffffff;if !(0...0xffffff).contains(rgb){rgb=0xffffff}
            out.append(["t":tt,"text":text.trimmingCharacters(in:.whitespacesAndNewlines),"mode":mode,"color":rgb])}
        return out
    }
    func logvarMatch(_ p:JSON)throws->Any {
        let key=p.s("key");guard !key.isEmpty && key.count<=2048 else{throw AppleError("影视标识无效")}
        var all:JSON = ((try? Data(contentsOf:logvarMatchFile)).flatMap{(try? decodeJSON($0)) as? JSON}) ?? [:]
        if let value=p["value"]{if value is NSNull{all.removeValue(forKey:key)}else if let v=value as? JSON{let len=(try? jsonData(v).count) ?? 0;guard len<=16000 else{throw AppleError("匹配记录过大")};all[key]=v}else{all.removeValue(forKey:key)};try jsonData(all).write(to:logvarMatchFile,options:.atomic)}
        if let hit=all[key]{return hit};return NSNull()
    }

    // MARK: Cloud backup (Lanzou)
    private var cloudFolderName:String {"优幕云备份"}
    private var cloudFileName:String {"优幕云备份.zip"}
    private var cloudLegacyName:String {"优幕云备份.json"}
    private var cloudBackupEntry:String {"优幕云备份.json"}
    private var cloudMetaURL:URL {root.appendingPathComponent("cloud-backup-meta.json")}
    private var cloudSessionURL:URL {root.appendingPathComponent("lanzou-session.json")}
    private func cloudMeta()->JSON {(try? Data(contentsOf:cloudMetaURL)).flatMap{(try? decodeJSON($0)) as? JSON} ?? [:]}
    private func saveCloudMeta(_ o:JSON){try? jsonData(o).write(to:cloudMetaURL,options:.atomic)}
    private func newLanzou()->IOSLanzouClient {IOSLanzouClient(cloudSessionURL)}
    private func cloudZip(_ jsonBytes:Data)throws->Data {let a=try Archive(accessMode:.create);try a.addEntry(with:cloudBackupEntry,type:.file,uncompressedSize:Int64(jsonBytes.count),compressionMethod:.deflate,provider:{p,s in jsonBytes.subdata(in:Int(p)..<Int(p)+s)});guard let d=a.data else{throw AppleError("备份压缩失败")};return d}
    private func cloudUnpack(_ bytes:Data)throws->Data {
        guard bytes.count>=2,bytes[0]==0x50,bytes[1]==0x4b else{return bytes}
        guard bytes.count<=64*1024*1024 else{throw AppleError("云端备份超过 64MB")};let a=try Archive(data:bytes,accessMode:.read);var named:Data?,first:Data?
        for e in a{guard e.type == .file,e.path.lowercased().hasSuffix(".json") else{continue};var d=Data();var total=d.count;_ = try a.extract(e,consumer:{c in total += c.count;guard total<=64*1024*1024 else{throw AppleError("云端备份解压后超过 64MB")};d.append(c)});if e.path==cloudBackupEntry{named=d}else if first == nil{first=d}}
        guard let out=named ?? first else{throw AppleError("压缩包中没有找到备份数据")};return out
    }
    private func cloudStatus()->JSON {
        let c=newLanzou(),m=cloudMeta();return ["loggedIn":c.isLoggedIn,"username":c.username,"uid":c.uid,"folderName":cloudFolderName,"fileName":cloudFileName,"lastBackupAt":m.n("lastBackupAt"),"lastSize":m.n("size"),"lastParts":m["parts"] as? JSON ?? [:],"autoBackup":m.b("autoBackup")]
    }
    func cloudBackupStatus()->JSON {cloudStatus()}
    func cloudBackupLogin(_ username:String,_ password:String)throws->JSON {
        let c=newLanzou();_ = try c.login(username,password);let folder=try c.ensureFolder(cloudFolderName);var m=cloudMeta();m["folderId"]=folder.s("id");m["username"]=c.username;saveCloudMeta(m)
        var s=cloudStatus();s["folderId"]=folder.s("id");return s
    }
    func cloudBackupLogout()->JSON {let c=newLanzou();c.logout();var m=cloudMeta();m["autoBackup"]=false;saveCloudMeta(m);return cloudStatus()}
    func cloudBackupList()throws->JSON {
        let c=newLanzou();guard c.isLoggedIn else{throw AppleError("请先登录蓝奏云账号")};let folder=try c.ensureFolder(cloudFolderName);let files=(try c.listFolder(folder.s("id")))["files"] as? [JSON] ?? []
        let sorted=files.sorted{ a,b in let am=(a.s("name")==cloudFileName || a.s("name")==cloudLegacyName),bm=(b.s("name")==cloudFileName || b.s("name")==cloudLegacyName);if am != bm{return am};return a.s("time")>b.s("time")}
        let m=cloudMeta();return ["folder":["id":folder.s("id"),"name":folder.s("name")],"files":sorted,"lastBackupAt":m.n("lastBackupAt"),"lastParts":m["parts"] as? JSON ?? [:]]
    }
    func cloudBackupSetAuto(_ enabled:Bool)->JSON {var m=cloudMeta();m["autoBackup"]=enabled;saveCloudMeta(m);return ["autoBackup":enabled]}
    private func cloudLiveAll()->JSON {["format":"youmu-live-sources","schema":1,"sources":list("live-sources")]}
    private func cloudModulesZip()throws->Data? {
        let ids=modules().map{$0.o("manifest").s("id")}.filter{!$0.isEmpty};guard !ids.isEmpty else{return nil};let a=try Archive(accessMode:.create)
        for id in ids.prefix(500){let m=try module(id);for(name,content) in [("manifest.json",jsonString(m.o("manifest"))),("main.js",m.s("main"))]{let d=Data(content.utf8);try a.addEntry(with:id+"/"+name,type:.file,uncompressedSize:Int64(d.count),compressionMethod:.deflate,provider:{p,s in d.subdata(in:Int(p)..<Int(p)+s)})}}
        guard let out=a.data,out.count<=32*1024*1024 else{throw AppleError("视频源数据超过备份大小限制")};return out
    }
    private func cloudCapture(_ selected:JSON,_ base:JSON?)throws->(JSON,JSON,JSON) {
        let src=selected.b("sources"),liveOn=selected.b("liveSources"),hist=selected.b("history"),fav=selected.b("favorites");guard src || liveOn || hist || fav else{throw AppleError("请至少选择一项要备份的内容")}
        let baseParts=base?["parts"] as? JSON;let keepSources=src || (base != nil && (baseParts?.b("sources") == true || base?["modulesBase64"] != nil || base?["tvbox"] != nil))
        let keepLive=liveOn || (base != nil && (baseParts?.b("liveSources") == true || base?["liveSources"] is JSON))
        var parts:JSON=[:];if src || keepSources{parts["sources"]=true};if liveOn || keepLive{parts["liveSources"]=true};if hist{parts["history"]=true};if fav{parts["favorites"]=true}
        var payload:JSON=["format":"youmu-cloud-backup","schema":1,"exportedAt":stamp(),"appVersion":"1.0.9","parts":parts];var summary:JSON=[:]
        if src {
            if let zip=try cloudModulesZip(){guard zip.count<=32*1024*1024 else{throw AppleError("视频源数据超过备份大小限制")};payload["modulesBase64"]=zip.base64EncodedString();payload["modulesCount"]=min(modules().count,500);summary["modules"]=min(modules().count,500)}else{summary["modules"]=0}
            let s=obj("settings");if let tv=s["tvboxV1"] as? JSON{payload["tvbox"]=tv;summary["tvbox"]=(tv["customLinks"] as? [Any])?.count ?? 0}else{summary["tvbox"]=0}
        }else if keepSources,let base=base {
            let mb=base.s("modulesBase64");if !mb.isEmpty && mb.count<=48*1024*1024{payload["modulesBase64"]=mb;payload["modulesCount"]=base.n("modulesCount")};summary["modules"]=base.n("modulesCount");if let tv=base["tvbox"] as? JSON{payload["tvbox"]=tv;summary["tvbox"]=(tv["customLinks"] as? [Any])?.count ?? 0}else{summary["tvbox"]=0}
        }
        if liveOn{let lv=cloudLiveAll();payload["liveSources"]=lv;summary["liveSources"]=(lv["sources"] as? [Any])?.count ?? 0}
        else if keepLive,let base=base,let lv=base["liveSources"] as? JSON{payload["liveSources"]=lv;summary["liveSources"]=(lv["sources"] as? [Any])?.count ?? 0}
        let baseViewing=base?["viewing"] as? JSON
        if hist || fav {
            let data=viewing();var v:JSON=[:]
            if hist{v["history"]=data["history"] ?? [JSON]();v["progress"]=data["progress"] ?? JSON();summary["history"]=(data["history"] as? [Any])?.count ?? 0;summary["progress"]=(data["progress"] as? JSON)?.count ?? 0}
            else if let bv=baseViewing,bv["history"] != nil && bv["progress"] != nil{v["history"]=bv["history"] as? [Any] ?? [Any]();v["progress"]=bv["progress"] as? JSON ?? JSON()}
            if fav{v["favorites"]=data["favorites"] ?? [JSON]();summary["favorites"]=(data["favorites"] as? [Any])?.count ?? 0}
            else if let bv=baseViewing,bv["favorites"] != nil{v["favorites"]=bv["favorites"] as? [Any] ?? [Any]()}
            if !v.isEmpty{payload["viewing"]=v}
        }else if let bv=baseViewing{payload["viewing"]=bv;if baseParts?.b("history") == true{parts["history"]=true};if baseParts?.b("favorites") == true{parts["favorites"]=true}}
        return (payload,parts,summary)
    }
    private func cloudUploadPayload(_ payload:JSON,_ parts:JSON,_ summary:JSON,_ now:Int64,_ overwrite:Bool=true)throws->JSON {
        let jsonBytes=try jsonData(payload);let bytes=try cloudZip(jsonBytes);guard bytes.count<=64*1024*1024 else{throw AppleError("备份内容超过 64MB，请减少视频源后再试")}
        let c=newLanzou();let folder=try c.ensureFolder(cloudFolderName);let folderId=folder.s("id");let files=(try c.listFolder(folderId))["files"] as? [JSON] ?? []
        var names=Set<String>(),oldIds:[String]=[]
        for f in files{let n=f.s("name");if !n.isEmpty{names.insert(n)};if overwrite && (n==cloudFileName || n==cloudLegacyName),!f.s("id").isEmpty{oldIds.append(f.s("id"))}}
        let targetName:String
        if overwrite{targetName=cloudFileName;for id in oldIds{try c.deleteFile(id)}}
        else{let df=DateFormatter();df.locale=Locale(identifier:"en_US_POSIX");df.dateFormat="yyyyMMdd-HHmmss";let stampStr=df.string(from:Date(timeIntervalSince1970:Double(now)/1000));var cand="优幕云备份-\(stampStr).zip";var seq=2;while names.contains(cand){cand="优幕云备份-\(stampStr)-\(seq).zip";seq+=1};targetName=cand}
        let uploaded:JSON;do{uploaded=try c.upload(folderId,targetName,bytes)}catch{throw AppleError("上传备份失败：\(error.localizedDescription)")}
        var m=cloudMeta();m["lastBackupAt"]=now;m["parts"]=parts;m["size"]=bytes.count;m["remoteId"]=uploaded.s("id");m["name"]=targetName;m["folderId"]=folderId;m["username"]=c.username;saveCloudMeta(m)
        return ["file":["id":uploaded.s("id"),"name":targetName,"sizeBytes":bytes.count,"time":""],"lastBackupAt":now,"parts":parts,"summary":summary,"folderId":folderId]
    }
    private func cloudLatestPayload(_ c:IOSLanzouClient,_ folderId:String)throws->JSON? {
        let files=(try c.listFolder(folderId))["files"] as? [JSON] ?? [];var target:JSON?=nil
        for f in files{if f.s("name")==cloudFileName{target=f;break};if target == nil && f.s("name").lowercased().hasSuffix(".zip"){target=f}}
        if target == nil{for f in files where f.s("name").lowercased().hasSuffix(".json"){target=f;break}}
        guard let t=target else{return nil}
        guard let rawData=try? c.downloadBytes(t.s("id")),let raw=try? cloudUnpack(rawData),let p=(try? decodeJSON(raw)) as? JSON,p.s("format")=="youmu-cloud-backup",p.n("schema")==1 else{return nil}
        return p
    }
    func cloudBackupBackup(_ selected:JSON,_ overwrite:Bool=true)throws->JSON {
        let c=newLanzou();guard c.isLoggedIn else{throw AppleError("请先登录蓝奏云账号")};let now=stamp();let cap=try cloudCapture(selected,nil);return try cloudUploadPayload(cap.0,cap.1,cap.2,now,overwrite)
    }
    func cloudBackupRestore(_ fileId:String)throws->JSON {
        let c=newLanzou();guard c.isLoggedIn else{throw AppleError("请先登录蓝奏云账号")};let folder=try c.ensureFolder(cloudFolderName);let files=(try c.listFolder(folder.s("id")))["files"] as? [JSON] ?? []
        var target:JSON?=nil;if !fileId.isEmpty{target=files.first{$0.s("id")==fileId}}else{target=files.first{$0.s("name")==cloudFileName} ?? files.first{$0.s("name").lowercased().hasSuffix(".zip")} ?? files.first{$0.s("name").lowercased().hasSuffix(".json")}}
        guard let t=target else{throw AppleError("云端文件夹里还没有可恢复的备份")}
        let downloaded=try c.downloadBytes(t.s("id"));guard downloaded.count<=64*1024*1024 else{throw AppleError("云端备份超过 64MB")}
        let raw=try cloudUnpack(downloaded);guard raw.count<=64*1024*1024 else{throw AppleError("云端备份解压后超过 64MB")}
        let stripped=String(data:raw,encoding:.utf8) ?? "";guard let payload=(try decodeJSON(Data(stripped.replacingOccurrences(of:"^\u{FEFF}",with:"",options:.regularExpression).utf8))) as? JSON,payload.s("format")=="youmu-cloud-backup",payload.n("schema")==1 else{throw AppleError("不是受支持的优幕云备份文件")}
        var result:JSON=["restoredAt":stamp()]
        let mb=payload.s("modulesBase64");if !mb.isEmpty{guard let b=Data(base64Encoded:mb),b.count<=32*1024*1024 else{throw AppleError("视频源备份超过 32MB")};let r=try importBundle(b);result["modules"]=(r["installed"] as? [JSON])?.count ?? 0;result["modulesFailed"]=(r["failed"] as? [JSON])?.count ?? 0}
        if let tv=payload["tvbox"] as? JSON{var s=obj("settings");s["tvboxV1"]=tv;try save("settings",s);result["tvbox"]=(tv["customLinks"] as? [Any])?.count ?? 0}
        if let lv=payload["liveSources"] as? JSON{guard lv.s("format")=="youmu-live-sources",lv.n("schema")==1 else{throw AppleError("直播源备份格式无效")};let srcs=lv["sources"] as? [JSON] ?? [];if srcs.isEmpty{try save("live-sources",[JSON]());result["liveSources"]=0}else{let arr=try liveImport(try jsonData(lv));result["liveSources"]=arr.count}}
        if let v=payload["viewing"] as? JSON{
            if v["history"] != nil && !(v["history"] is [Any]){throw AppleError("历史播放备份格式无效")};if v["favorites"] != nil && !(v["favorites"] is [Any]){throw AppleError("收藏备份格式无效")};if v["progress"] != nil && !(v["progress"] is JSON){throw AppleError("播放进度备份格式无效")}
            let cur=viewing();var merged:JSON=["format":"youmu-viewing-backup","schema":1,"exportedAt":stamp()];merged["history"]=(v["history"] as? [Any]) ?? (cur["history"] as? [Any]) ?? [Any]();merged["favorites"]=(v["favorites"] as? [Any]) ?? (cur["favorites"] as? [Any]) ?? [Any]();merged["progress"]=(v["progress"] as? JSON) ?? (cur["progress"] as? JSON) ?? JSON()
            let r=try importViewing(["text":jsonString(merged),"replace":true]);for k in ["history","favorites","progress"]{if let n=r[k] as? Int{result[k]=n}}
        }
        result["fileName"]=t.s("name");result["fileId"]=t.s("id");return result
    }
    func cloudBackupAutoBackup()->JSON {
        let m=cloudMeta();if !m.b("autoBackup"){return ["status":"disabled"]}
        let c=newLanzou();if !c.isLoggedIn{return ["status":"offline","message":"蓝奏云已掉线，请重新登录"]}
        do{let folder=try c.ensureFolder(cloudFolderName);let base=try cloudLatestPayload(c,folder.s("id"));let cap=try cloudCapture(["history":true,"favorites":true],base);_ = try cloudUploadPayload(cap.0,cap.1,cap.2,stamp(),true);return ["status":"ok"]}
        catch{let msg=error.localizedDescription;if msg.contains("登录状态已失效") || msg.contains("尚未登录") || msg.contains("重新登录") || msg.contains("已掉线"){c.clearSession();return ["status":"offline","message":"蓝奏云已掉线，请重新登录"]};return ["status":"error","message":"自动备份失败：\(msg)"]}
    }
}