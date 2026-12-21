package com.umovie.core

fun main(args: Array<String>) {
    // Trailing commas left by hand-editing must not break remote notice/update.
    val remoteTv = """
        {
          "notice": {
            "enable": true,
            "content": "官方QQ群：913067425\n有问题可以在群里反馈\n【https://example.com/a.jpg*200dp】"
          },
          "update": {
            "title": "v1.0.10 版本更新",
            "version": "1.0.10",
            "updateTime": "2026-12-21",
            "forceUpdate": false,
            "updateContent": [
              "-修复远程公告",
              "-修复远程更新",
            ],
            "androidtvUrl": "https://ezlink.cc/gmj13",
          }
        }
    """.trimIndent()
    val parsed = RemoteConfigJson.parse(remoteTv)
    check(parsed.getJSONObject("notice").getBoolean("enable"))
    check(parsed.getJSONObject("notice").getString("content").contains("https://example.com/a.jpg*200dp"))
    val update = parsed.getJSONObject("update")
    check(update.getString("version") == "1.0.10")
    check(update.getJSONArray("updateContent").length() == 2)
    check(update.getString("androidtvUrl") == "https://ezlink.cc/gmj13")

    // Commas, braces and quotes inside strings stay untouched.
    val tricky = "\uFEFF{\"notice\":{\"content\":\"逗号, } 和 ] 以及转义\\\"引号\\\" ,\"},\"tags\":[1, 2 ,3,],\n}"
    val t = RemoteConfigJson.parse(tricky)
    check(t.getJSONObject("notice").getString("content") == "逗号, } 和 ] 以及转义\"引号\" ,")
    check(t.getJSONArray("tags").length() == 3)

    // Ordinary syntax errors must still fail instead of being silently accepted.
    val broken = runCatching { RemoteConfigJson.parse("{\"a\": 1 \"b\": 2}") }
    check(broken.isFailure)

    args.firstOrNull()?.let { path ->
        val live = RemoteConfigJson.parse(java.io.File(path).readText(Charsets.UTF_8))
        check(live.has("notice") && live.has("update"))
        check(live.getJSONObject("notice").getBoolean("enable"))
        check(live.getJSONObject("update").getString("androidtvUrl").startsWith("https://"))
        println("PASS live remote payload: " + live.getJSONObject("update").getString("version"))
    }

    println("PASS remote config lenient JSON parsing")
}