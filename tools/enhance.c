/* CPU edge-aware, luma-guided detail restoration. Original implementation.
 * RGBA input and output have the same dimensions. Source must not alias dst.
 * Strength controls the unsharp mask; denoise protects flat areas. */
static unsigned char clamp8(float x) {return x<0?0:x>255?255:(unsigned char)(x+0.5f);}
static int luma(const unsigned char *p){return (77*p[0]+150*p[1]+29*p[2])>>8;}
static float absf(float x){return x<0?-x:x;}
__attribute__((export_name("enhance")))
void enhance(const unsigned char *src,unsigned char *dst,int w,int h,float strength,float noise,int mode){
  int stride=w*4;
  for(int y=0;y<h;y++)for(int x=0;x<w;x++){
    int i=y*stride+x*4;
    if(x==0||y==0||x==w-1||y==h-1){for(int c=0;c<4;c++)dst[i+c]=src[i+c];continue;}
    int center=luma(src+i),left=luma(src+i-4),right=luma(src+i+4),up=luma(src+i-stride),down=luma(src+i+stride);
    float delta=center-(left+right+up+down)*0.25f;
    float magnitude=absf(delta),weight=magnitude/(magnitude+noise+0.01f);
    /* Limit halos at hard edges and use a shared luma delta to preserve hue. */
    float adjustment=delta*strength*weight/(1.0f+magnitude*0.018f);
    if(mode==2&&magnitude<noise*1.5f)adjustment-=delta*0.20f;
    if(adjustment>26.0f)adjustment=26.0f;if(adjustment< -26.0f)adjustment=-26.0f;
    for(int c=0;c<3;c++)dst[i+c]=clamp8(src[i+c]+adjustment);
    dst[i+3]=src[i+3];
  }
}
