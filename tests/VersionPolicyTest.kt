import com.umovie.core.VersionPolicy
fun main(){
    check(VersionPolicy.compare("1.2.0","1.0.0")>0)
    check(VersionPolicy.compare("1.0.10","1.0.9")>0)
    check(VersionPolicy.compare("1.0.0","1.0.0")==0)
    check(VersionPolicy.compare("v1.0","1.0.0")==0)
    check(VersionPolicy.compare("1.0.0","2.0.0")<0)
    check(runCatching{VersionPolicy.compare("invalid","1.0.0")}.isFailure)
    println("PASS Kotlin version comparison: numeric segments, equal, lower, higher, invalid")
}
