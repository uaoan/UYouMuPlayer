package com.umovie.core

/** Only publish a contiguous prefix of completely committed files. Existing AES and map declarations are retained. */
internal object HlsPartialPlaylist {
    fun prefix(lines: List<String>, available: (String)->Boolean): String? {
        val out=mutableListOf<String>(); val pending=mutableListOf<String>(); var segments=0;var ended=false
        for(line in lines){
            if(line.isBlank()||line.startsWith("#EXT-X-PLAYLIST-TYPE:"))continue
            if(line=="#EXT-X-ENDLIST"){ended=true;break}
            if(line.startsWith("#")){
                val ref=if(line.startsWith("#EXT-X-KEY:")||line.startsWith("#EXT-X-MAP:")) Regex("URI=\"([^\"]+)\"").find(line)?.groupValues?.get(1) else null
                if(ref!=null&&!available(ref))break
                pending.add(line)
            }else{
                if(!available(line))break
                out.addAll(pending);pending.clear();out.add(line);segments++
            }
        }
        if(segments==0)return null
        out.add(1,"#EXT-X-PLAYLIST-TYPE:EVENT")
        if(ended)out.add("#EXT-X-ENDLIST")
        return out.joinToString("\n",postfix="\n")
    }
}
