package com.umovie.core
fun main(){
 fun e(p:Int,id:String,v:String,f:String=id+v)=RepositoryIndexPolicy.Candidate(p,id,v,f)
 val r=RepositoryIndexPolicy.select(listOf(e(1,"valid","1.0"),e(2,"../bad","1.0"),e(3,"valid","1.1"),e(4,"valid","1.1"),e(5,"conflict","2.0","a"),e(6,"conflict","2.0","b"),e(7,"other","1.0"),e(8,"con","1.0"),e(9,"bad_version","x")))
 check(r.rows.map{it.position}==listOf(3,7));check(r.warnings.size==5);check(RepositoryIndexPolicy.validId("a".repeat(64)));check(!RepositoryIndexPolicy.validId("a".repeat(65)));println("PASS repository invalid rows, newest duplicate, conflicting latest, reserved IDs and safe length")
}
