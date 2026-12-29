
/* ================= la libreta en 3D realista: mantel de lino, luz de hojas, cuero, elástico, charm y 3 libritos =================
   Medidas en centímetros. La mesa es el plano y=0; la libreta está acostada con el lomo a la izquierda (x negativo)
   y la parte de abajo hacia quien mira (+z). La cámara mira casi desde arriba.
   API: Scene3D.init(el) → Promise<boolean> (false si no hay WebGL o three.js no carga; entonces se usa la vista 2D)
        Scene3D.set({size, leather, elastic, charm, inserts, open, bk})   Scene3D.snapshot() → canvas
        Scene3D.onPage = fn(bk) cuando ella pasa libritos con el dedo                                     */
const Scene3D=(()=>{
  let T,R,scene,cam,el,canvas,clock,spot,ready=false,raf=0,visible=true,dirty=true,lastT=0,failed=false,dead=false;
  /* nivel de seguridad: si una tarjeta de video no puede con algo, se apaga eso (y se recuerda para la próxima visita) */
  const LV_KEY='delulu-3d-nivel';let level=(()=>{try{return +localStorage.getItem(LV_KEY)||0}catch(_){return 0}})();
  const S={size:'a5',leather:'#6E4127',elastic:'#2457C9',charm:'concha',inserts:['lineas','blancas','puntos'],open:false,bk:0};
  const anim={open:0,openTo:0,page:0,pageTo:0,cam:0,drag:null,tilt:{x:0,y:0,tx:0,ty:0}};
  const parts={};const texCache=new Map();
  const mobile=()=>innerWidth<=860;
  const ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;

  /* ---------- texturas hechas a mano en canvas (nada se descarga) ---------- */
  function rng(seed){let s=seed>>>0||1;return()=>(s=(s*1664525+1013904223)>>>0)/4294967296}
  /* ruido suave que se repite sin costuras */
  function noise(n,cells,seed){const r=rng(seed),g=new Float32Array(cells*cells);for(let i=0;i<g.length;i++)g[i]=r();
    const out=new Float32Array(n*n),f=t=>t*t*(3-2*t);
    for(let y=0;y<n;y++){const gy=y/n*cells,y0=Math.floor(gy),ty=f(gy-y0),y1=(y0+1)%cells;
      for(let x=0;x<n;x++){const gx=x/n*cells,x0=Math.floor(gx),tx=f(gx-x0),x1=(x0+1)%cells;
        const a=g[y0*cells+x0],b=g[y0*cells+x1],c=g[y1*cells+x0],d=g[y1*cells+x1];out[y*n+x]=a+(b-a)*tx+(c-a)*ty+(a-b-c+d)*tx*ty}}return out}
  function fbm(n,base,oct,seed,gain=.5){const out=new Float32Array(n*n);let amp=1,sum=0;
    for(let o=0;o<oct;o++){const l=noise(n,base<<o,seed+o*97);for(let i=0;i<out.length;i++)out[i]+=l[i]*amp;sum+=amp;amp*=gain}
    for(let i=0;i<out.length;i++)out[i]/=sum;return out}
  const cv=(w,h=w)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
  const hex=c=>{const n=parseInt(c.slice(1),16);return[n>>16&255,n>>8&255,n&255]};
  /* mapa de relieve → mapa de normales */
  function normalFrom(h,n,str){const c=cv(n),x=c.getContext('2d'),im=x.createImageData(n,n),d=im.data;
    for(let y=0;y<n;y++)for(let i=0;i<n;i++){const l=h[y*n+(i-1+n)%n],r=h[y*n+(i+1)%n],u=h[((y-1+n)%n)*n+i],b=h[((y+1)%n)*n+i];
      let nx=(l-r)*str,ny=(u-b)*str,nz=1;const k=1/Math.hypot(nx,ny,nz),p=(y*n+i)*4;d[p]=(nx*k*.5+.5)*255;d[p+1]=(ny*k*.5+.5)*255;d[p+2]=(nz*k*.5+.5)*255;d[p+3]=255}
    x.putImageData(im,0,0);return c}
  function tex(c,{srgb=true,rep=1,aniso=8}={}){const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(rep,rep);
    t.anisotropy=Math.min(aniso,R.capabilities.getMaxAnisotropy());if(srgb)t.colorSpace=T.SRGBColorSpace;return t}

  /* cuero: grano de piel, manchas, orillas más oscuras y gastadas, rayitas */
  function leatherMaps(color,seed=7,iris=false){const key='lea'+color+seed+iris;if(texCache.has(key))return texCache.get(key);
    const n=mobile()?512:768,grain=fbm(n,128,2,seed,.5),pore=noise(n,360,seed+9),wr=fbm(n,6,4,seed+2,.55),mott=fbm(n,3,5,seed+5,.6),h=new Float32Array(n*n);
    /* rayitas y marcas de uso */
    const scr=cv(n),sx=scr.getContext('2d'),r=rng(seed+3);sx.strokeStyle='#fff';sx.lineCap='round';
    for(let i=0;i<26;i++){sx.globalAlpha=.08+r()*.18;sx.lineWidth=.5+r()*1.1;sx.beginPath();let px=r()*n,py=r()*n,a=r()*6.28;sx.moveTo(px,py);
      for(let k=0;k<4;k++){a+=(r()-.5)*.35;px+=Math.cos(a)*(4+r()*14);py+=Math.sin(a)*(4+r()*14);sx.lineTo(px,py)}sx.stroke()}
    const sd=sx.getImageData(0,0,n,n).data;
    const [cr,cg,cb]=hex(color),c=cv(n),cx=c.getContext('2d'),im=cx.createImageData(n,n),d=im.data,rc=cv(n),rx=rc.getContext('2d'),rim=rx.createImageData(n,n),rd=rim.data;
    const lum=(cr+cg+cb)/3,light=lum>170;
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x,p=i*4,g=grain[i],s=sd[p]/255,w=wr[i];
      const ex=Math.min(x,n-1-x)/n,ey=Math.min(y,n-1-y)/n,edge=Math.max(0,1-Math.min(ex,ey)/.06);
      /* relieve: grano fino + poros + arrugas suaves */
      h[i]=g*.42+pore[i]*.14+(w-.5)*.25-s*.25;
      /* color: manchas grandes, arrugas un poco más oscuras, orillas gastadas */
      let k=.80+mott[i]*.34+(g-.5)*.06-Math.max(0,.5-w)*.22-edge*(light?.08:.24)+s*(light?-.04:.1);
      const warm=1+(mott[i]-.5)*.06;
      if(iris){/* tornasol: tonos pastel que cambian suave */const hh=(mott[i]*2.2+x/n*.6+y/n*.35)*6.283,pr=226+20*Math.cos(hh),pg=222+20*Math.cos(hh-2.1),pb=232+20*Math.cos(hh+2.1);d[p]=Math.min(255,pr*k*1.08);d[p+1]=Math.min(255,pg*k*1.08);d[p+2]=Math.min(255,pb*k*1.08)}
      else{d[p]=Math.min(255,cr*k*warm);d[p+1]=Math.min(255,cg*k);d[p+2]=Math.min(255,cb*k/warm)}d[p+3]=255;
      const rough=.62+(g-.5)*.12-mott[i]*.12-edge*.06-(w>.6?.04:0);rd[p]=rd[p+1]=rd[p+2]=Math.max(0,Math.min(255,rough*255));rd[p+3]=255}
    cx.putImageData(im,0,0);rx.putImageData(rim,0,0);
    const m={map:tex(c),normal:tex(normalFrom(h,n,mobile()?.65:.8),{srgb:false}),rough:tex(rc,{srgb:false})};texCache.set(key,m);return m}
  /* el revés del cuero: gamuza clara */
  function suedeMap(color){const key='sue'+color;if(texCache.has(key))return texCache.get(key);const n=256,f=fbm(n,32,3,21),[r,g,b]=hex(color),c=cv(n),x=c.getContext('2d'),im=x.createImageData(n,n),d=im.data;
    const mix=(a,w)=>a+(225-a)*w;for(let i=0;i<n*n;i++){const k=.92+f[i]*.14,p=i*4;d[p]=mix(r,.45)*k;d[p+1]=mix(g,.42)*k;d[p+2]=mix(b,.38)*k;d[p+3]=255}x.putImageData(im,0,0);const t=tex(c);texCache.set(key,t);return t}
  /* papel: fibras y el tipo de hoja */
  function paperMap(kind,w,h){const key='pap'+kind+w;if(texCache.has(key))return texCache.get(key);const W=mobile()?512:768,H=Math.round(W*h/w),c=cv(W,H),x=c.getContext('2d');
    x.fillStyle='#F7F1E4';x.fillRect(0,0,W,H);const r=rng(kind.length*31+7);
    for(let i=0;i<1600;i++){x.fillStyle=`rgba(${120+r()*60},${100+r()*40},${70+r()*30},${.03+r()*.05})`;x.fillRect(r()*W,r()*H,1+r()*3,.6+r())}
    const step=W/(w/.6);/* renglones y puntos cada 6 mm */
    if(kind==='lineas'){x.strokeStyle='rgba(88,118,160,.42)';x.lineWidth=Math.max(1,W/700);for(let y=step*2.2;y<H-step*.8;y+=step){x.beginPath();x.moveTo(W*.06,y);x.lineTo(W*.95,y);x.stroke()}}
    if(kind==='puntos'){x.fillStyle='rgba(70,70,70,.45)';const rr=Math.max(.9,W/650);for(let y=step*1.5;y<H-step*.6;y+=step)for(let xx=step*.9;xx<W-step*.5;xx+=step){x.beginPath();x.arc(xx,y,rr,0,7);x.fill()}}
    const t=tex(c);t.wrapS=t.wrapT=T.ClampToEdgeWrapping;texCache.set(key,t);return t}
  /* portada de librito: papel kraft con un sello del número */
  function kraftMap(num,w,h){const key='kra'+num+w;if(texCache.has(key))return texCache.get(key);const W=512,H=Math.round(W*h/w),c=cv(W,H),x=c.getContext('2d'),f=fbm(256,16,3,40+num),r=rng(num+3);
    const g=x.createImageData(256,256);for(let i=0;i<256*256;i++){const k=.9+f[i]*.18,p=i*4;g.data[p]=200*k;g.data[p+1]=168*k;g.data[p+2]=120*k;g.data[p+3]=255}
    const t2=cv(256);t2.getContext('2d').putImageData(g,0,0);x.drawImage(t2,0,0,W,H);
    for(let i=0;i<900;i++){x.fillStyle=`rgba(${70+r()*50},${50+r()*30},30,${.06+r()*.12})`;x.fillRect(r()*W,r()*H,1+r()*2.5,1)}
    if(num){x.save();x.translate(W*.5,H*.42);x.rotate(-.06);x.strokeStyle='rgba(56,102,96,.85)';x.lineWidth=3;x.beginPath();x.arc(0,0,W*.12,0,7);x.stroke();
      x.fillStyle='rgba(56,102,96,.9)';x.font=`${Math.round(W*.13)}px "Bodoni Moda",Georgia,serif`;x.textAlign='center';x.textBaseline='middle';x.fillText(String(num),0,4);
      x.font=`${Math.round(W*.05)}px "Caveat Brush",cursive`;x.fillText('delulu ✦',0,W*.2);x.restore()}
    const t=tex(c);t.wrapS=t.wrapT=T.ClampToEdgeWrapping;texCache.set(key,t);return t}
  /* canto de las hojas: rayitas finas */
  function edgeMap(){if(texCache.has('edge'))return texCache.get('edge');const c=cv(64,256),x=c.getContext('2d');x.fillStyle='#EFE6D4';x.fillRect(0,0,64,256);
    for(let y=0;y<256;y+=2){x.fillStyle=`rgba(110,90,60,${.10+Math.random()*.12})`;x.fillRect(0,y,64,1)}const t=tex(c);texCache.set('edge',t);return t}
  /* mantel de lino: trama (se repite) y arrugas grandes (no se repiten) */
  function linenMaps(){const n=256,c=cv(n),x=c.getContext('2d'),im=x.createImageData(n,n),d=im.data,f=noise(n,32,77),f2=noise(n,8,78),th=16;
    for(let y=0;y<n;y++)for(let i=0;i<n;i++){const p=(y*n+i)*4,wy=Math.sin(y/n*th*6.283)*.5+.5,wx=Math.sin(i/n*th*6.283)*.5+.5,warp=((Math.floor(i/n*th)+Math.floor(y/n*th))&1)?wy:wx;
      const k=.84+warp*.14+f[y*n+i]*.08+f2[y*n+i]*.06;d[p]=222*k;d[p+1]=212*k;d[p+2]=194*k;d[p+3]=255}
    x.putImageData(im,0,0);const weave=tex(c,{rep:46});
    const N=mobile()?512:1024,hh=fbm(N,3,4,90,.55),r=rng(5),folds=[];for(let i=0;i<14;i++)folds.push([r()*N,r()*N,r()*Math.PI,(6+r()*22)*N/1024,(r()-.3)*1]);
    for(let y=0;y<N;y++)for(let xx=0;xx<N;xx++){let v=hh[y*N+xx]*.9;for(const[fx,fy,a,w,s]of folds){const dd=(xx-fx)*Math.sin(a)-(y-fy)*Math.cos(a),along=(xx-fx)*Math.cos(a)+(y-fy)*Math.sin(a);
      v+=s*Math.exp(-(dd*dd)/(2*w*w))*Math.exp(-(along*along)/(2*(N*.28)**2))}hh[y*N+xx]=v}
    return{map:weave,normal:tex(normalFrom(hh,N,26),{srgb:false})}}
  /* sombras de hojas para la luz (blanco = luz, gris = sombra) */
  function leafGobo(){const n=mobile()?512:1024,c=cv(n),x=c.getContext('2d'),r=rng(11);
    const leaf=(cx,cy,s,a)=>{x.save();x.translate(cx,cy);x.rotate(a);x.beginPath();x.moveTo(-s,0);x.quadraticCurveTo(0,-s*.55,s,0);x.quadraticCurveTo(0,s*.55,-s,0);x.fill();x.restore()};
    for(let b=0;b<40;b++){if(r()<.25)continue;let bx=(b%7+.1+r()*.8)/7*n,by=(Math.floor(b/7)+.1+r()*.8)/6*n,a=r()*6.28;x.fillStyle='#000';
      for(let k=0;k<6;k++){bx+=Math.cos(a)*n*.016;by+=Math.sin(a)*n*.016;a+=(r()-.5)*.7;const s=n*(.011+r()*.012);leaf(bx+Math.cos(a+1.6)*s*.9,by+Math.sin(a+1.6)*s*.9,s,a+.7+r()*.4);leaf(bx-Math.cos(a+1.6)*s*.9,by-Math.sin(a+1.6)*s*.9,s,a-.7-r()*.4)}}
    const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;return t}
  /* sombra de contacto suave debajo de la libreta */
  function blobMap(){const c=cv(256),x=c.getContext('2d'),g=x.createRadialGradient(128,128,10,128,128,128);g.addColorStop(0,'rgba(0,0,0,.55)');g.addColorStop(.55,'rgba(0,0,0,.25)');g.addColorStop(1,'rgba(0,0,0,0)');x.fillStyle=g;x.fillRect(0,0,256,256);const t=new T.CanvasTexture(c);return t}

  /* ---------- geometría ---------- */
  function rrShape(w,h,r,rl=r){const s=new T.Shape(),x=-w/2,y=-h/2;s.moveTo(x+rl,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    s.lineTo(x+rl,y+h);s.quadraticCurveTo(x,y+h,x,y+h-rl);s.lineTo(x,y+rl);s.quadraticCurveTo(x,y,x+rl,y);return s}
  /* losa de cuero acostada (grosor en y, de 0 a depth) con UV de 0 a 1 en la cara de arriba */
  function slab(w,h,depth,r,rl){const g=new T.ExtrudeGeometry(rrShape(w,h,r,rl),{depth,bevelEnabled:true,bevelThickness:Math.min(.05,depth*.3),bevelSize:.05,bevelSegments:2,curveSegments:8});
    g.rotateX(-Math.PI/2);g.computeBoundingBox();const b=g.boundingBox,uv=g.attributes.uv,p=g.attributes.position;
    for(let i=0;i<uv.count;i++)uv.setXY(i,(p.getX(i)-b.min.x)/(b.max.x-b.min.x),1-(p.getZ(i)-b.min.z)/(b.max.z-b.min.z));
    g.translate(0,-b.min.y,0);return g}
  /* una hoja que se dobla: tira con grosor cuyo perfil se recalcula en cada cuadro */
  const SEG=28;
  function leafGeometry(){const g=new T.BufferGeometry(),n=(SEG+1)*2,pos=new Float32Array(n*3*3),uv=new Float32Array(n*2*3),idx=[];
    /* tres bandas: arriba, abajo y el canto de adelante (+z); cada banda (SEG+1)*2 vértices */
    for(let b=0;b<3;b++)for(let i=0;i<=SEG;i++)for(let j=0;j<2;j++){const v=b*n+i*2+j;uv[v*2]=b===1?1-i/SEG:i/SEG;uv[v*2+1]=b===2?j:1-j}
    const quad=(o,flip)=>{for(let i=0;i<SEG;i++){const a=o+i*2,b2=a+1,c=a+2,d=a+3;flip?idx.push(a,c,b2,b2,c,d):idx.push(a,b2,c,b2,d,c)}};
    g.setIndex([]);const groups=[];let start=0;
    quad(0,false);groups.push([start,SEG*6,0]);start+=SEG*6;quad(n,true);groups.push([start,SEG*6,1]);start+=SEG*6;quad(2*n,false);groups.push([start,SEG*6,2]);
    g.setIndex(idx);groups.forEach(([s,c,m])=>g.addGroup(s,c,m));g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('uv',new T.BufferAttribute(uv,2));
    const col=new Float32Array(n*3*3);for(let b=0;b<3;b++)for(let i=0;i<=SEG;i++)for(let j=0;j<2;j++){const v=b*n+i*2+j,s0=i/SEG,k=b===2?1:.74+.26*Math.min(1,Math.pow(s0/.16,.7));col[v*3]=col[v*3+1]=col[v*3+2]=k}
    g.setAttribute('color',new T.BufferAttribute(col,3));return g}
  /* perfil de una hoja: sale del doblez F, ancho w, ángulo th (0 = acostada a la derecha, π = a la izquierda), con curva */
  function bendLeaf(g,F,w,depth,th,t,zf,zb,curl){const p=g.attributes.position.array,n=(SEG+1)*2,ds=w/SEG;let x=F.x,y=F.y;const k=-Math.sin(th)*curl;
    const rest=curl===0,bowS=th<Math.PI/2?1:-1;
    /* la curva junto al doblez no debe levantar la hoja: se baja el punto de inicio lo mismo que sube */
    if(rest){let lift=0;for(let i=0;i<=SEG;i++){const s0=i/SEG;lift+=Math.sin(.55*Math.max(0,1-s0/.09)**2)*ds}y-=lift}
    for(let i=0;i<=SEG;i++){const s=i/SEG,bow=rest?bowS*.55*Math.max(0,1-s/.09)**2:0,a=th+k*s*s+bow,nx=-Math.sin(a),ny=Math.cos(a);
      const set=(b,j,px,py,pz)=>{const v=(b*n+i*2+j)*3;p[v]=px;p[v+1]=py;p[v+2]=pz};
      const tx=x+nx*t/2,ty=y+ny*t/2,bx=x-nx*t/2,by=y-ny*t/2;
      set(0,0,tx,ty,zb);set(0,1,tx,ty,zf);set(1,0,bx,by,zb);set(1,1,bx,by,zf);set(2,0,tx,ty,zf);set(2,1,bx,by,zf);
      x+=Math.cos(a)*ds;y+=Math.sin(a)*ds}
    g.attributes.position.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere()}

  /* ---------- la libreta ---------- */
  const DIM={a5:{iw:14.8,ih:21,tb:.5},a6:{iw:10.5,ih:14.8,tb:.42}};
  function dims(){const d=DIM[S.size]||DIM.a5,tc=.24;return{...d,W:d.iw+.8,H:d.ih+.8,tc,top:tc*2+d.tb*3}}
  function safe(o){if(level>=2){delete o.normalMap;delete o.roughnessMap;delete o.normalScale}return o}
  function mat(o){return new T.MeshStandardMaterial(safe({envMapIntensity:.45,...o}))}
  function buildBook(){if(parts.book){scene.remove(parts.book);parts.book.traverse(o=>{o.geometry?.dispose?.()})}
    const D=dims(),book=new T.Group();parts.book=book;scene.add(book);
    const tor=S.leather.toLowerCase()===String(typeof TORNASOL!=='undefined'?TORNASOL:'#e6e1ee').toLowerCase(),lm=leatherMaps(S.leather,7,tor);
    const leather=tor&&level<1?new T.MeshPhysicalMaterial({color:'#ffffff',map:lm.map,normalMap:lm.normal,roughness:.38,metalness:.15,iridescence:1,iridescenceIOR:1.8,iridescenceThicknessRange:[260,900],clearcoat:.6,clearcoatRoughness:.25,envMapIntensity:1.1})
      :mat({map:lm.map,normalMap:lm.normal,roughnessMap:lm.rough,roughness:1,metalness:0});
    const suede=mat({map:suedeMap(S.leather),roughness:.95});parts.leatherMat=leather;
    /* tapa de atrás */
    const back=new T.Mesh(slab(D.W,D.H,D.tc,.9),[leather,leather]);back.castShadow=back.receiveShadow=true;book.add(back);
    /* lomo flexible (se recalcula al abrir) */
    const spineG=new T.PlaneGeometry(1,D.H-.4,10,1);parts.spine=new T.Mesh(spineG,leather);parts.spine.castShadow=true;book.add(parts.spine);
    /* tapa de adelante: gira sobre el lomo */
    const pivot=new T.Group();pivot.position.set(-D.W/2,D.top/2,0);book.add(pivot);parts.pivot=pivot;
    const front=new T.Group();front.position.set(D.W/2,D.top/2-D.tc,0);pivot.add(front);
    const fo=new T.Mesh(slab(D.W,D.H,D.tc*.62,.9),[leather,leather]);fo.position.y=D.tc*.38;fo.castShadow=fo.receiveShadow=true;
    const fi=new T.Mesh(slab(D.W-.12,D.H-.12,D.tc*.38,.85),[suede,suede]);fi.receiveShadow=true;front.add(fo,fi);
    /* solapa encima de la tapa, como la libreta real */
    const fw=D.W*.86,flap=new T.Mesh(slab(fw,D.H-.6,.11,2.6,.3),[leather,leather]);flap.position.set(-(D.W-fw)/2-.02,D.tc,0);flap.castShadow=flap.receiveShadow=true;front.add(flap);
    /* remaches */
    const metal=mat({color:'#b8b3a8',metalness:1,roughness:.28});
    for(const z of[-D.H/2+1.1,D.H/2-1.1]){const rv=new T.Mesh(new T.CylinderGeometry(.22,.24,.12,20),metal);rv.position.set(-D.W/2+.55,D.tc+.15,z);rv.castShadow=true;front.add(rv)}
    parts.front=front;
    /* libritos: 6 hojas (cada librito = mitad de arriba + mitad de abajo) */
    const ins=S.inserts,edge=edgeMap(),leaves=[];parts.leaves=leaves;
    for(let j=0;j<6;j++){const b=j>>1,upper=!(j&1);
      const top=upper?kraftMap(b+1,D.iw,D.ih):paperMap(ins[b],D.iw,D.ih),bottom=upper?paperMap(ins[b],D.iw,D.ih):kraftMap(0,D.iw,D.ih);
      const ms=[mat({map:top,roughness:.92,vertexColors:true}),mat({map:bottom,roughness:.92,vertexColors:true}),mat({map:edge,roughness:.95,vertexColors:true})];
      const m=new T.Mesh(leafGeometry(),ms);m.castShadow=true;m.receiveShadow=true;book.add(m);leaves.push(m)}
    /* elástico y charm */
    parts.elasticMat=mat({color:S.elastic,roughness:.75});buildElastic();buildCharm();
    /* sombra de contacto */
    if(!parts.blob){parts.blob=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:blobMap(),transparent:true,depthWrite:false}));parts.blob.rotation.x=-Math.PI/2;parts.blob.position.y=.02;scene.add(parts.blob)}
    pose(true)}
  /* el elástico: cerrado rodea la libreta; abierta queda suelto sobre la mesa */
  const EP=90;
  function elasticPath(o){const D=dims(),z=-D.H/2+D.H*.45,pts=[],x0=-D.W/2-.05,x1=D.W/2+.14,yT=D.top+.34,yB=-.03,r=.38;
    /* cerrada: arriba de izquierda a derecha, baja por el canto, regresa por abajo, sube por el lomo */
    const loop=[];const seg=(a,b,n)=>{for(let i=0;i<n;i++){const t=i/n;loop.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])}};
    seg([x0,yT],[x1-r,yT],34);seg([x1-r,yT],[x1,yT-r],3);seg([x1,yT-r],[x1,yB+r],5);seg([x1,yB+r],[x1-r,yB],3);seg([x1-r,yB],[x0,yB],34);seg([x0,yB],[x0-.15,D.top/2],5);seg([x0-.15,D.top/2],[x0,yT],6);
    /* abierta: un lazo con curvas sobre la mesa, abajo de la libreta */
    const cx=-D.W*.78,cz=D.H/2+1.9,ax=D.W*.2,az=1.05;
    for(let i=0;i<EP;i++){const ci=loop[Math.floor(i/EP*loop.length)],a=i/EP*6.283,wob=Math.sin(a*3)*.35;
      const open=[cx+Math.cos(a)*(ax+wob)+Math.sin(a*2)*.6,.1,cz+Math.sin(a)*(az+wob*.5)];const closed=[ci[0],ci[1],z];
      pts.push(new T.Vector3(closed[0]+(open[0]-closed[0])*o,closed[1]+(open[1]-closed[1])*o+Math.sin(o*Math.PI)*2.2,closed[2]+(open[2]-closed[2])*o))}
    return pts}
  function buildElastic(){if(parts.elastic){parts.book.remove(parts.elastic);parts.elastic.geometry.dispose()}
    const curve=new T.CatmullRomCurve3(elasticPath(ease(anim.open)),true);
    parts.elastic=new T.Mesh(new T.TubeGeometry(curve,180,.11,8,true),parts.elasticMat);parts.elastic.castShadow=true;parts.book.add(parts.elastic);parts.curve=curve}
  function buildCharm(){if(parts.charm){parts.book.remove(parts.charm)}const ph=typeof CHARM_PHOTOS!=='undefined'&&CHARM_PHOTOS[S.charm];if(!ph){parts.charm=null;return}
    const g=new T.Group(),hcm=S.size==='a6'?2.2:2.8,wcm=hcm*ph.w/ph.h,t=texCache.get('ch'+S.charm)||new T.TextureLoader().load(ph.src,()=>{dirty=true});t.colorSpace=T.SRGBColorSpace;texCache.set('ch'+S.charm,t);
    const m=new T.Mesh(new T.PlaneGeometry(wcm,hcm),new T.MeshStandardMaterial({map:t,transparent:true,alphaTest:.4,roughness:.35,metalness:.35}));
    m.rotation.x=-Math.PI/2;m.position.set(0,.06,hcm/2+.55);m.castShadow=true;m.customDepthMaterial=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,map:t,alphaTest:.4});
    const ring=new T.Mesh(new T.TorusGeometry(.28,.05,8,24),new T.MeshStandardMaterial({color:'#c9a24a',metalness:1,roughness:.3}));ring.rotation.x=-Math.PI/2*.2;ring.position.set(0,.05,.25);ring.castShadow=true;
    g.add(m,ring);parts.charm=g;parts.book.add(g)}
  /* acomoda todo según cuánto está abierta y qué hojas pasaron */
  function pose(force){const D=dims(),o=ease(Math.min(1,anim.open)),th=o*Math.PI;
    parts.pivot.rotation.z=th;
    /* lomo: une la orilla de la tapa de atrás con la de adelante */
    {const g=parts.spine.geometry,p=g.attributes.position,S0=new T.Vector2(-D.W/2,D.tc/2),P=new T.Vector2(-D.W/2,D.top/2),E0=new T.Vector2(-D.W/2,D.top-D.tc/2).sub(P).rotateAround(new T.Vector2(),th).add(P);
      const bulge=.55*Math.cos(th/2)+.05,cols=11;
      for(let i=0;i<p.count;i++){const c=i%cols,t=c/(cols-1),zz=p.getY(i)>0?(D.H-.4)/2:-(D.H-.4)/2;const u=1-t;
        const cA=new T.Vector2(S0.x-bulge,S0.y),cB=new T.Vector2(E0.x-bulge*Math.cos(th),E0.y);
        const x=u*u*u*S0.x+3*u*u*t*cA.x+3*u*t*t*cB.x+t*t*t*E0.x,y=u*u*u*S0.y+3*u*u*t*cA.y+3*u*t*t*cB.y+t*t*t*E0.y;p.setXYZ(i,x,y,zz)}
      p.needsUpdate=true;g.computeVertexNormals()}
    /* hojas: las que ya pasaron quedan a la izquierda, sobre la tapa de adelante */
    const pg=anim.page,F0x=-D.W/2+.3,t=D.tb/2-.03,zf=D.ih/2,zb=-D.ih/2;
    parts.leaves.forEach((m,j)=>{let a=Math.max(0,Math.min(1,pg-j));/* 0 a la derecha, 1 a la izquierda */
      const yR=D.tc+(5-j)*D.tb/2+t/2+.01,yL=D.tc+j*D.tb/2+t/2+.01;
      /* con la tapa cerrada, las hojas siguen a la derecha */
      if(o<1)a=0;const ea=ease(a),angle=ea*Math.PI;
      const F={x:F0x,y:yR+(yL-yR)*ea};bendLeaf(m.geometry,F,D.iw,0,angle,t,zf,zb,a>0&&a<1?.9:0)});
    /* elástico */
    if(force||anim.elasticFor!==anim.open){anim.elasticFor=anim.open;buildElastic()}
    if(parts.charm){const c=parts.curve,u=.2,p0=c.getPointAt(u);parts.charm.position.copy(p0);parts.charm.position.y=Math.max(p0.y-.05,.02);parts.charm.rotation.y=-.12+o*.9}
    /* sombra de contacto y libreta centrada */
    const spread=o;parts.book.position.x=D.W/2*spread;parts.blob.scale.set(D.W*(1.35+spread*1.05),D.H*1.3,1);parts.blob.position.x=parts.book.position.x-D.W/2*spread}

  /* reflejos suaves: un cuarto claro con dos ventanas, para que el cuero, el metal y el charm brillen como en la vida real */
  function studioEnv(){const pm=new T.PMREMGenerator(R),room=new T.Scene(),box=new T.Mesh(new T.BoxGeometry(10,10,10),new T.MeshBasicMaterial({color:'#5a544c',side:T.BackSide}));room.add(box);
    const win=(w,h,x,y,z,ry,c,k)=>{const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(k)}));m.position.set(x,y,z);m.lookAt(0,0,0);room.add(m)};
    win(5,3,3,4.6,-2,0,'#fff3dc',3.2);win(3,6,-4.8,1,2,0,'#e8efff',1.4);win(8,2,0,-4.8,0,0,'#cbbfa8',.8);
    const t=pm.fromScene(room,.04).texture;pm.dispose();return t}
  /* ---------- escena ---------- */
  function buildScene(){scene=new T.Scene();scene.background=new T.Color('#cfc4b1');scene.environment=studioEnv();
    const L=linenMaps(),cloth=new T.Mesh(new T.PlaneGeometry(160,160),mat({map:L.map,normalMap:L.normal,normalScale:new T.Vector2(1.2,1.2),roughness:.96}));
    L.normal.repeat.set(1,1);cloth.rotation.x=-Math.PI/2;cloth.receiveShadow=true;scene.add(cloth);
    scene.add(new T.HemisphereLight('#fff6e8','#8f8574',.75));
    const fill=new T.DirectionalLight('#dfe8ff',.35);fill.position.set(-30,40,20);scene.add(fill);
    spot=new T.SpotLight('#fff1d6',3.6,0,.44,.55,0);spot.position.set(28,90,-34);spot.target.position.set(0,0,0);scene.add(spot,spot.target);
    spot.castShadow=true;spot.shadow.mapSize.set(mobile()?1024:2048,mobile()?1024:2048);spot.shadow.bias=-.0006;spot.shadow.normalBias=.03;spot.shadow.camera.near=40;spot.shadow.camera.far=180;spot.shadow.radius=mobile()?7:11;spot.shadow.blurSamples=mobile()?10:16;
    /* una rama de hojas entre la luz y la mesa: no se ve, solo hace sombra */
    {const g=leafGobo(),m=new T.MeshBasicMaterial({map:g,alphaTest:.5,depthWrite:false,colorWrite:false,side:T.DoubleSide,shadowSide:T.DoubleSide});
      const leaves=new T.Mesh(new T.PlaneGeometry(90,90),m);leaves.rotation.x=-Math.PI/2;leaves.position.set(10,34,-12);leaves.castShadow=true;
      scene.add(leaves);parts.leafPlane=leaves}
    /* lapicero al lado */
    const pen=new T.Group(),body=new T.Mesh(new T.CylinderGeometry(.5,.5,12,28),mat({color:'#efe6d2',roughness:.35})),cap=new T.Mesh(new T.CylinderGeometry(.53,.53,4.2,28),mat({color:'#386660',roughness:.3,metalness:.1})),tip=new T.Mesh(new T.ConeGeometry(.5,1.3,28),mat({color:'#c9a24a',metalness:1,roughness:.25})),clip=new T.Mesh(new T.BoxGeometry(.16,3.4,.28),mat({color:'#c9a24a',metalness:1,roughness:.25}));
    cap.position.y=7.6;tip.position.y=-6.65;tip.rotation.x=Math.PI;clip.position.set(0,7.4,.58);pen.add(body,cap,tip,clip);pen.traverse(o=>{if(o.isMesh)o.castShadow=true});pen.rotation.set(-Math.PI/2,0,-.08);pen.position.y=.52;scene.add(pen);parts.pen=pen;
    /* tarjetita con el logo */
    const lc=cv(512,290),lx=lc.getContext('2d');lx.fillStyle='#F3EEE6';lx.fillRect(0,0,512,290);lx.fillStyle='#386660';lx.fillRect(16,16,480,258);
    const card=new T.Mesh(new T.BoxGeometry(8.5,.05,4.8),[0,0,0,0,0,0].map(()=>mat({color:'#F3EEE6',roughness:.8})));card.castShadow=card.receiveShadow=true;scene.add(card);parts.card=card;
    if(typeof BRAND!=='undefined'){const im=new Image();im.onload=()=>{const k=Math.min(420/im.width,180/im.height);lx.drawImage(im,256-im.width*k/2,145-im.height*k/2,im.width*k,im.height*k);const t=tex(lc);t.wrapS=t.wrapT=T.ClampToEdgeWrapping;card.material[2]=mat({map:t,roughness:.75});dirty=true};im.src=BRAND.logo}
    card.material[2].map=tex(lc)}
  function layoutProps(){const D=dims(),o=ease(Math.min(1,anim.open)),bx=parts.book.position.x;
    parts.pen.position.set(bx+D.W/2+2.6,.52,-.5);parts.pen.rotation.z=-.08;
    parts.card.position.set(-D.W/2-4.2-o*D.W*.6,.03,D.H/2-1.5);parts.card.rotation.y=.22}
  /* la cámara enmarca la libreta cerrada o abierta */
  function frame(){const D=(()=>{const d=DIM.a5;return{W:d.iw+.8,H:d.ih+.8}})(),o=ease(Math.min(1,anim.open)),asp=el.clientWidth/Math.max(1,el.clientHeight),fov=cam.fov*Math.PI/180;
    const needW=(D.W*(1+o)+(mobile()?5:9))/(asp),needH=D.H+(mobile()?8:8),h=Math.max(needW,needH)/(2*Math.tan(fov/2));
    const tx=anim.tilt.x,ty=anim.tilt.y;cam.position.set(tx*2.5,h,h*.16+ty*2.5);cam.lookAt(0,0,.6)}
  function resize(){if(!el)return;const w=el.clientWidth,h=el.clientHeight;if(!w||!h)return;R.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();dirty=true}

  /* ---------- animación ---------- */
  function step(now){raf=requestAnimationFrame(step);if(!visible)return;const dt=Math.min(.1,(now-(lastT||now))/1000);lastT=now;
    const fps30=mobile();if(fps30&&now-(anim.lastDraw||0)<30)return;anim.lastDraw=now;
    let moved=false;const tow=(k,to,speed)=>{const v=anim[k];if(Math.abs(v-to)<.001){if(v!==to){anim[k]=to;moved=true}return}anim[k]=v+Math.sign(to-v)*Math.min(Math.abs(to-v),dt*speed);moved=true};
    if(!anim.drag){tow('open',anim.openTo,1.25);
      /* hojas de una en una */
      if(anim.open>=1)tow('page',anim.pageTo,1.6);else if(anim.page>0)tow('page',0,3)}
    const tl=anim.tilt;tl.x+=(tl.tx-tl.x)*.06;tl.y+=(tl.ty-tl.y)*.06;if(Math.abs(tl.tx-tl.x)+Math.abs(tl.ty-tl.y)>.001)moved=true;
    if(moved||dirty){pose();layoutProps();frame()}
    /* las hojas del árbol se mecen */
    if(!calmMotion()&&parts.leafPlane){const t=now/1000,lp=parts.leafPlane;/* el viento mece la rama */lp.position.x=10+Math.sin(t*.37)*.9+Math.sin(t*1.27)*.22;lp.position.z=-12+Math.cos(t*.29)*.7;lp.rotation.z=Math.sin(t*.21)*.025}
    R.render(scene,cam);dirty=false;if(failed)degrade()}
  /* algo no compiló en esta tarjeta de video: bajar un nivel y volver a intentar; al final, la vista 2D */
  function degrade(){failed=false;level++;try{localStorage.setItem(LV_KEY,String(level))}catch(_){}
    console.warn('Delulu 3D: bajando a nivel',level);
    if(level>=4){fail();return}
    if(level>=1){R.shadowMap.type=T.PCFSoftShadowMap;spot.shadow.map?.dispose();spot.shadow.map=null}
    if(level>=3)R.shadowMap.enabled=false;R.shadowMap.needsUpdate=true;
    scene.traverse(o=>{if(!o.material)return;[].concat(o.material).forEach(m=>{if(level>=1&&m.iridescence)m.iridescence=0;if(level>=2){m.normalMap=null;m.roughnessMap=null}m.needsUpdate=true})});dirty=true}
  function fail(){if(dead)return;dead=true;cancelAnimationFrame(raf);api.ok=false;try{canvas.remove()}catch(_){}if(api.onFail)api.onFail()}
  const calmMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- tocar y arrastrar ---------- */
  function bindInput(){let sx=0,sy=0,st=0,base=null,moved=false;
    canvas.addEventListener('pointerdown',e=>{sx=e.clientX;sy=e.clientY;st=e.timeStamp;moved=false;base={open:anim.open,page:anim.page,openTo:anim.openTo,pageTo:anim.pageTo};canvas.setPointerCapture(e.pointerId)});
    canvas.addEventListener('pointermove',e=>{const r=canvas.getBoundingClientRect();
      if(!base){if(e.pointerType==='mouse'){anim.tilt.tx=((e.clientX-r.left)/r.width-.5);anim.tilt.ty=((e.clientY-r.top)/r.height-.5)}return}
      const dx=e.clientX-sx,dy=e.clientY-sy;if(!moved&&Math.abs(dx)<8)return;if(!moved&&Math.abs(dy)>Math.abs(dx))return;moved=true;e.preventDefault();
      const D=dims(),pxPerCm=r.width/(D.W*2+6),f=-dx/(pxPerCm*D.iw*1.6);anim.drag=true;
      if(base.open<1||(base.page<=0&&f<0)){anim.open=Math.max(0,Math.min(1,base.open+f));}
      else{anim.page=Math.max(0,Math.min(6,base.page+f))}dirty=true});
    const STOPS=[0,1,3,5];
    const end=e=>{if(!base)return;const dt=e.timeStamp-st,dx=e.clientX-sx;
      if(!moved&&dt<350){/* un toque: si está cerrada, se abre */if(anim.openTo<1)api.toggle(true)}
      else if(moved){
        if(anim.open<1){anim.openTo=dx<0?(anim.open>.2?1:0):(anim.open<.8?0:1);if(anim.openTo===1&&anim.pageTo<1)anim.pageTo=1}
        else{const nxt=dx<0?(STOPS.find(v=>v>anim.page+.05)??5):([...STOPS].reverse().find(v=>v<anim.page-.05)??0);
          if(dx>0&&base.page<.05&&anim.page<.05){anim.openTo=0;anim.pageTo=0}else anim.pageTo=nxt}
        S.open=anim.openTo>0;S.bk=Math.max(0,Math.min(2,Math.floor((anim.pageTo-1)/2)));if(api.onPage)api.onPage(S.bk,S.open)}
      anim.drag=null;base=null};
    canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',end);
    canvas.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'&&!base){anim.tilt.tx=anim.tilt.ty=0}})}

  /* ---------- API ---------- */
  const api={onPage:null,ok:false,
    async init(container){el=container;
      try{const t=document.createElement('canvas');if(!(t.getContext('webgl2')||t.getContext('webgl')))return false;
        T=await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js')}catch(e){console.warn('3D no disponible',e);return false}
      if(level>=4)return false;
      R=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});
      R.debug.onShaderError=()=>{failed=true};R.setPixelRatio(Math.min(devicePixelRatio||1,mobile()?1.75:2));
      R.outputColorSpace=T.SRGBColorSpace;R.toneMapping=T.ACESFilmicToneMapping;R.toneMappingExposure=1.05;R.shadowMap.enabled=true;R.shadowMap.type=level>=1?T.PCFSoftShadowMap:T.VSMShadowMap;
      canvas=R.domElement;canvas.addEventListener('webglcontextlost',e=>{try{localStorage.setItem(LV_KEY,String(Math.max(level+1,2)))}catch(_){}fail()});canvas.className='sc-canvas';canvas.setAttribute('aria-label','Tu Delulu en 3D: tocala para abrirla y arrastrá para pasar los libritos');canvas.setAttribute('role','img');el.prepend(canvas);
      cam=new T.PerspectiveCamera(26,1,1,400);buildScene();buildBook();resize();
      new ResizeObserver(resize).observe(el);
      if('IntersectionObserver' in window)new IntersectionObserver(es=>{visible=es[0].isIntersecting;lastT=0}).observe(el);
      document.addEventListener('visibilitychange',()=>{visible=!document.hidden;lastT=0});
      bindInput();ready=true;api.ok=true;raf=requestAnimationFrame(step);return true},
    set(o){if(!ready){Object.assign(S,o);return}const prev={...S,inserts:[...S.inserts]};Object.assign(S,o);
      const rebuild=prev.size!==S.size||prev.leather!==S.leather||prev.inserts.join()!==S.inserts.join();
      if(rebuild)buildBook();else{if(prev.elastic!==S.elastic){parts.elasticMat.color.set(S.elastic)}if(prev.charm!==S.charm||prev.size!==S.size){buildCharm()}}
      anim.openTo=S.open?1:0;if(S.open)anim.pageTo=S.bk*2+1;else anim.pageTo=0;dirty=true},
    toggle(open){S.open=open;anim.openTo=open?1:0;anim.pageTo=open?S.bk*2+1:0;dirty=true;if(api.onPage)api.onPage(S.bk,open)},
    /* foto de la libreta cerrada para la ficha, sin cambiar lo que ve ella */
    snapshot(w=900,h=1100){if(!ready)return null;const keep={open:anim.open,page:anim.page,tilt:{...anim.tilt}},size=new T.Vector2();R.getSize(size);
      anim.open=0;anim.page=0;anim.tilt.x=anim.tilt.y=0;R.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();pose(true);layoutProps();frame();
      const D=dims(),fov=cam.fov*Math.PI/180,d=(D.H+3.2)/(2*Math.tan(fov/2));cam.position.set(0,d,d*.16);cam.lookAt(0,0,.6);
      parts.pen.visible=parts.card.visible=false;R.render(scene,cam);const out=document.createElement('canvas');out.width=w;out.height=h;out.getContext('2d').drawImage(canvas,0,0);
      parts.pen.visible=parts.card.visible=true;Object.assign(anim,{open:keep.open,page:keep.page});anim.tilt.x=keep.tilt.x;anim.tilt.y=keep.tilt.y;
      R.setSize(size.x,size.y,false);resize();pose(true);layoutProps();frame();R.render(scene,cam);return out},
    get level(){return level},onFail:null,
    get state(){return{...S,open:anim.openTo>0,page:anim.pageTo}},_anim:anim,_dbg:()=>({spot,R,scene,parts,cam})};
  return api})();
