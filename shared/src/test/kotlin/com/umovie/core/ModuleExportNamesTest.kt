package com.umovie.core

fun main() {
    val pairs = listOf("普通影视" to "a", "普通影视" to "b", "Test" to "c", "test" to "d",
        "A/B:C*?" to "e", "CON.txt" to "f", ".." to "g", "片名. " to "h", "电影😀".repeat(80) to "i",
        "电影😀".repeat(80) to "j", "COM¹" to "k", "e\u0301" to "l", "é" to "m")
    val names = ModuleExportNames.allocate(pairs)
    check(names.take(8)==listOf("普通影视","普通影视 (2)","Test","test (2)","A_B_C__","_CON.txt","g","片名"))
    check(names[8]!=names[9] && names[9].endsWith(" (2)"))
    check(names[10]=="_COM¹" && names[11]=="é" && names[12]=="é (2)")
    check(names.all { it.toByteArray(Charsets.UTF_8).size<=120 && !it.contains('/') && !it.contains('\\') })
    check(names.map { it.lowercase(java.util.Locale.ROOT) }.distinct().size == names.size)
    println("PASS portable export directory names")
}
