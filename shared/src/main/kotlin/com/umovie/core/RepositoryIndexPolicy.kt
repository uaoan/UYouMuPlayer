package com.umovie.core

/** Keep the filesystem identity rules identical at listing and installation. */
internal object RepositoryIndexPolicy {
    data class Candidate(val position: Int, val id: String, val version: String, val fingerprint: String)
    data class Selection(val rows: List<Candidate>, val warnings: List<String>)
    private val idPattern = Regex("^[a-z0-9_-]{1,64}$")
    private val reserved = Regex("^(con|prn|aux|nul|com[1-9]|lpt[1-9])$")
    private val versionPattern = Regex("v?[0-9]+(\\.[0-9]+)*")
    fun validId(id: String) = idPattern.matches(id) && !reserved.matches(id)
    fun select(candidates: List<Candidate>): Selection {
        val warnings = mutableListOf<String>()
        val groups = linkedMapOf<String, MutableList<Candidate>>()
        for (row in candidates) {
            if (!validId(row.id) || !versionPattern.matches(row.version.trim())) {
                warnings.add("第 ${row.position} 项 ID 或版本无效，已跳过")
                continue
            }
            groups.getOrPut(row.id) { mutableListOf() }.add(row)
        }
        val rows = mutableListOf<Candidate>()
        for ((id, versions) in groups) {
            val latest = versions.maxWithOrNull(Comparator { a, b -> ModuleFilePolicy.compareVersions(a.version, b.version) })!!
            val matches = versions.filter { ModuleFilePolicy.compareVersions(it.version, latest.version) == 0 }
            if (matches.map { it.fingerprint }.distinct().size > 1) {
                warnings.add("$id 最新版本存在冲突，已跳过，请修正仓库")
                continue
            }
            if (versions.size > 1) warnings.add("$id 重复条目已合并，保留 v${latest.version}")
            rows.add(latest)
        }
        return Selection(rows, warnings)
    }
}
