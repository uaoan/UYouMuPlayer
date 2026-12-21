package com.umovie.core

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.security.MessageDigest

/** HGhubX v1 is a separate plugin contract, not a guoapp manifest. */
internal object HgPackage {
    fun matches(pkg: JSONObject): Boolean = pkg.optJSONObject("manifest")?.optJSONObject("runtime")?.optString("kind") == "quickjs" && pkg.optJSONObject("manifest")?.opt("capabilities") is JSONObject
    fun origins(m: JSONObject, key: String): List<String> {
        val a = m.optJSONObject("network")?.optJSONArray(key) ?: JSONArray()
        require(a.length() <= 16) { "网络地址数量超限" }
        return (0 until a.length()).map { i ->
            val raw = a.getString(i); val u = URI(raw)
            require((key == "publishOrigins" || u.rawPath.orEmpty() in listOf("", "/")) && u.rawQuery == null && u.fragment == null) { "网络声明必须为 HTTPS origin" }
            origin(raw)
        }.distinct()
    }
    fun origin(raw: String): String {
        val u = URI(raw)
        require(u.scheme.equals("https", true) && u.host != null && u.userInfo == null) { "仅允许声明的 HTTPS 地址" }
        val port = if (u.port == -1 || u.port == 443) "" else ":${u.port}"
        return "https://${u.host.lowercase()}$port"
    }
    fun convert(pkg: JSONObject): Pair<JSONObject,String> {
        val m = pkg.getJSONObject("manifest")
        require(pkg.optInt("schemaVersion") == 1 && m.optInt("schemaVersion") == 1 && m.optString("apiVersion") == "1" && m.getJSONObject("runtime").optString("entry") == "inline") { "不支持的 HGhubX 包版本" }
        val id = m.optString("id")
        require(id.length in 3..96 && Regex("[a-z0-9][a-z0-9._-]*[a-z0-9]").matches(id) && !id.contains("..")) { "HGhubX 源 ID 无效" }
        require(m.optString("name").length in 1..80 && !m.optString("name").any { it == '<' || it == '>' }) { "HGhubX 名称无效" }
        require(m.optString("version").toByteArray().size in 1..32) { "HGhubX 版本无效" }
        val code = pkg.optString("code"); require(code.isNotBlank() && code.toByteArray().size <= 256*1024) { "HGhubX 规则为空或超限" }
        require(!pkg.has("signature") || pkg.isNull("signature")) { "此包包含签名；当前适配尚不能校验 HGhubX 签名，未安装" }
        val caps = m.getJSONObject("capabilities")
        require(caps.optBoolean("search") && caps.optJSONObject("detail")?.optBoolean("episodes") == true) { "HGhubX 包缺少核心视频接口声明" }
        val api = origins(m,"origins"); val media = origins(m,"mediaOrigins"); origins(m,"publishOrigins")
        val hash = MessageDigest.getInstance("SHA-256").digest(id.toByteArray()).joinToString("") { "%02x".format(it) }.take(28)
        val normalized = JSONObject().put("id","hg_$hash").put("name",m.getString("name")).put("version",m.getString("version")).put("description",m.optString("description")).put("runtime","quickjs").put("api",1).put("dialect","hghubx-v1").put("hgManifest",m).put("capabilities",JSONArray().put("search")).put("hosts",JSONArray((api+media).map { URI(it).host }.distinct())).put("experimental",true)
        return normalized to code
    }
}
