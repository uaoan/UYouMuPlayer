"""Exercise the production Swift port's network-contract methods with local fixture responses.
Not a full iOS build; no Apple SDK/ZIPFoundation/CryptoKit on Linux. Hash and ZIP paths are not exercised.
"""
from pathlib import Path
import tempfile,subprocess
r=Path(__file__).resolve().parents[1]
s=(r/'iosApp/Sources/NativeCore.swift').read_text()
helpers=s[s.index('    // MARK: - Shared UI network contracts'):s.index('    private func fetchDanmaku')]
# Include the real dispatch cases for the repository/category/live CRUD.
cases=s[s.index('        case "index.list"'):s.index('        case "liveSources.importZip"')]
pre='''import Foundation
import FoundationNetworking
struct SHA256 { static func hash(data:Data)->[UInt8] { fatalError("fixture does not exercise SHA256") } }
final class BlockingHTTP {
 static var requests:[URLRequest]=[]
 static func fetch(_ request:URLRequest,limit:Int=8*1024*1024)throws->(Data,HTTPURLResponse){
 requests.append(request);let u=request.url!,path=u.path;let body:Any
 if path.hasSuffix("index.json"){body=["modules":[["id":"fixture","name":"Fixture","version":"1.1","sha256":["manifest.json":"https://fixture.invalid/manifest.json","main.js":"https://fixture.invalid/main.js"]],["id":"fixture","version":"1.0"],["id":"invalid/id","version":"2"]]]}
 else if path.hasSuffix("manifest.json"){body=["id":"fixture","name":"Fixture","version":"1.1"]}
 else if path.hasSuffix("main.js"){return (Data("module.exports={};".utf8),HTTPURLResponse(url:u,statusCode:200,httpVersion:nil,headerFields:nil)!)}
 else if path.hasSuffix("search_category"){body=["code":0,"data":["styles":["动作"]]]}
 else if path.hasSuffix("/anime/search"){body=["code":0,"data":["list":[["id":123,"moduleId":"m","name":"Animation","thumbnail":"https://fixture.invalid/a.jpg","compositeScore":9.1,"animeKind":"TV"]]]]}
 else if path.hasSuffix("/recommend"){body=["items":[["id":"1","title":"Movie","pic":["large":"https://fixture.invalid/p.jpg"],"rating":["value":9],"card_subtitle":"剧情"]],"total":1]}
 else if path.hasSuffix("app.json"){body=["notice":["enable":true,"content":"Notice"],"update":["version":"1.0.8","iosUrl":"https://fixture.invalid/app"]]}
 else {throw AppleError("Unexpected fixture URL \\(u)")}
 let data=try jsonData(body);return(data,HTTPURLResponse(url:u,statusCode:200,httpVersion:nil,headerFields:nil)!)
 }
}
final class NativeCore {
 private var db:[String:Any]=[:]
 private func modules()->[JSON]{list("modules")}
 private func module(_ id:String)throws->JSON{guard let m=modules().first(where:{$0.o("manifest").s("id")==id})else{throw AppleError("missing")};return m}
 private func install(_ m:JSON,_ js:String)throws->JSON{db["modules"]=[["manifest":m,"enabled":true]];return m}
 private func list(_ name:String)->[JSON]{db[name] as? [JSON] ?? []}
 private func save(_ name:String,_ v:Any)throws{db[name]=v}
 private func text(_ data:Data)throws->String{guard let s=String(data:data,encoding:.utf8)else{throw AppleError("bad UTF8")};return s}
 func call(_ method:String,_ p:JSON=[:])throws->Any {switch method{
'''
post='''default:throw AppleError("bad method")}}
'''+helpers+'''
 func run()throws {
 let repo=try call("index.list") as! [JSON];precondition(repo.count==1 && repo[0].s("version")=="1.1" && !repo[0].b("installed"));print("PASS repository validation, version selection, installed state")
 _ = try call("modules.installIndex",["id":"fixture","version":"1.1"]);let installed=try call("index.list") as! [JSON];precondition(installed[0].b("installed") && installed[0].s("installedVersion")=="1.1");print("PASS repository direct manifest/script install, identity and version checks")
 let movie=try call("category.list",["type":"movie","page":1]) as! JSON;precondition((movie.a("items") as! [JSON])[0].s("title")=="Movie" && !movie.b("hasMore"));let tv=try call("category.list",["type":"tv","genre":"剧情"]) as! JSON;precondition(tv.a("items").count==1);let anime=try call("category.list",["type":"anime","page":1]) as! JSON;precondition((anime.a("items") as! [JSON])[0].s("id")=="m:123");let filters=try call("category.filters") as! JSON;precondition(filters.a("styles").count==1);print("PASS movie/TV/anime category data, pagination and animation filters")
 let rows=try call("liveSources.save",["name":"Custom","url":"https://fixture.invalid/channels.m3u"]) as! [JSON];let id=rows[0].s("id");let export=try call("liveSources.export",["ids":[id]]) as! JSON;precondition(export.a("sources").count==1);let deleted=try call("liveSources.delete",["ids":[id]]) as! [JSON];precondition(deleted.isEmpty);let reimport=try call("liveSources.import",["text":jsonString(export)]) as! [JSON];precondition(reimport.count==1);print("PASS live source save/export/delete/import data contracts")
 let config=try remoteConfig();precondition(config.o("notice").b("enable") && config.b("newer") && config.s("url").contains("fixture.invalid"));print("PASS announcement and iOS update configuration")
 }
}
try NativeCore().run()
'''
with tempfile.TemporaryDirectory() as d:
 p=Path(d)/'main.swift';p.write_text(pre+cases+post)
 subprocess.run(['swiftc',str(r/'appleShared/Sources/BridgeTypes.swift'),str(p),'-o',str(Path(d)/'test')],check=True)
 subprocess.run([str(Path(d)/'test')],check=True)
