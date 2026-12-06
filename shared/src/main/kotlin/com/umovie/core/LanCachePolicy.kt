package com.umovie.core

import java.io.File

internal object LanCachePolicy {
    val mediaName=Regex("(?:media\\.mp4|index\\.m3u8|part-[0-9]+\\.(?:bin|ts|m4s|mp4))")
    val coverName=Regex("cover\\.(?:jpg|png|webp|gif)")
    fun allowed(name:String)=mediaName.matches(name)||coverName.matches(name)
    fun validate(type:String,dir:File,allowLocalSidecars:Boolean=false):Long {
        val files=dir.listFiles()?.filterNot{allowLocalSidecars&&it.name in listOf("playlist-id.txt","partial.m3u8","validator.txt")}?:error("缓存目录不存在")
        require(files.isNotEmpty()&&files.size<=30004&&files.all{it.isFile&&allowed(it.name)&&it.length()>0&&!java.nio.file.Files.isSymbolicLink(it.toPath())}){"缓存文件不完整或名称无效"}
        require(files.count{coverName.matches(it.name)}<=1){"封面文件重复"}
        if(type=="mp4"){
            require(File(dir,"media.mp4").isFile&&files.all{it.name=="media.mp4"||coverName.matches(it.name)}){"MP4 缓存文件不完整"}
        }else{
            require(type=="hls"){"不支持的缓存类型"}
            val index=File(dir,"index.m3u8");require(index.isFile&&index.length()<=4*1024*1024){"HLS 清单不存在或过大"}
            val lines=index.readLines().map{it.trim()};require(lines.firstOrNull()=="#EXTM3U"&&lines.contains("#EXT-X-ENDLIST")){"只迁移已完成的 HLS 点播"}
            var segments=0
            for(line in lines){
                if(line.isNotBlank()&&!line.startsWith("#")){require(Regex("part-[0-9]+\\.(?:ts|m4s|mp4)").matches(line)&&File(dir,line).isFile){"HLS 分片缺失"};segments++}
                if(line.startsWith("#")&&line.contains("URI=",true)){
                    val refs=Regex("(?:^|[:,])\\s*URI=\"([^\"]+)\"").findAll(line).map{it.groupValues[1]}.toList()
                    require(refs.isNotEmpty()&&refs.all{Regex("part-[0-9]+\\.(?:bin|ts|m4s|mp4)").matches(it)&&File(dir,it).isFile}){"HLS 包含非本地资源或缺失资源"}
                    if(line.startsWith("#EXT-X-KEY:")){require(line.startsWith("#EXT-X-KEY:METHOD=AES-128,")&&refs.all{File(dir,it).length()==16L}){"不支持的离线密钥"}}
                }
            }
            require(segments>0){"没有已完成分片"}
        }
        return files.filter{mediaName.matches(it.name)}.sumOf{it.length()}
    }
    fun imageExt(b:ByteArray):String?=when{
        b.size>=3&&b[0].toInt() and 255==255&&b[1].toInt() and 255==216&&b[2].toInt() and 255==255->"jpg"
        b.size>=8&&b.copyOfRange(0,8).contentEquals(byteArrayOf(-119,80,78,71,13,10,26,10))->"png"
        b.size>=12&&String(b,0,4,Charsets.US_ASCII)=="RIFF"&&String(b,8,4,Charsets.US_ASCII)=="WEBP"->"webp"
        b.size>=6&&String(b,0,6,Charsets.US_ASCII) in listOf("GIF87a","GIF89a")->"gif"
        else->null
    }
}
