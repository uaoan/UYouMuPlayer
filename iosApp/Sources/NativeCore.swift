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
        let target=method.hasPrefix("category.") ? discoveryQueue : ["net.request","app.remoteConfig","app.updateLog"].contains(method) ? networkQueue : queue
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
        case "app.info":return ["platform":"ios","name":"优幕","version":"1.0.7","proxyBase":server.base,"proxyToken":server.token,"dataDir":root.path,"nativeWindowDecorations":true]
        case "settings.all":return obj("settings")
        case "settings.get":return obj("settings")[p.s("key")] ?? NSNull()
        case "settings.set":var s=obj("settings");s[p.s("key")]=p["value"];try save("settings",s);if p.s("key")=="downloadThreads"{pump()};return true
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
        let update=data.o("update"),url=update.s("iosUrl"),valid=(try? httpURL(url))?.scheme=="https",version="1.0.7"
        return ["currentVersion":version,"notice":data.o("notice"),"update":update,"url":valid ? url:"","newer":valid && validVersion(update.s("version")) && compareVersion(update.s("version"),version)>0,"direct":false]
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
