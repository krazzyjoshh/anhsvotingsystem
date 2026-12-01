// Internal renderer: deliverables in ../png contain finished PNGs only.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {DatabaseSync}=require('node:sqlite');
const depRoot=process.argv[2];
const external=createRequire(path.join(path.resolve(depRoot),'package.json'));
const {Resvg}=external('@resvg/resvg-js');
const fontkit=external('fontkit');
const fontFile='C:/Windows/Fonts/arial.ttf';
const boldFile='C:/Windows/Fonts/arialbd.ttf';
const font=fontkit.openSync(fontFile),bold=fontkit.openSync(boldFile);
const dir=path.resolve(__dirname,'..'),out=path.join(dir,'png');
const work=path.join(dir,'source/png-work');
fs.mkdirSync(out,{recursive:true});fs.mkdirSync(work,{recursive:true});
const originals=fs.readFileSync(path.join(__dirname,'build-docs.cjs'),'utf8');
const flowStart=originals.indexOf('const entities =');
const flowEnd=originals.indexOf('const declaration =');
const model=vm.runInNewContext(originals.slice(flowStart,flowEnd)+'\n({entities,stores,processes,flows,children,internal});');
const {entities,stores,processes,flows,children,internal}=model;
const palette={ink:'#183247',muted:'#50677b',line:'#425c70',process:'#e8f2ff',processStroke:'#3679b5',entity:'#f0f3f6',entityStroke:'#788b9b',store:'#fff3d8',storeStroke:'#b58b36',decision:'#fff0d4',output:'#e6f6ef',boundary:'#d4dee7'};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const measure=(s,size=14,weight='normal')=>{const f=weight==='bold'?bold:font;return f.layout(String(s)).glyphs.reduce((a,g)=>a+g.advanceWidth,0)/f.unitsPerEm*size;};
function wrap(s,width,size=14,weight='normal'){
  const lines=[];
  for(const paragraph of String(s).split('\n')){
    let line='';for(const word of paragraph.split(/\s+/)){
      if(line&&measure(line+' '+word,size,weight)>width){lines.push(line);line=word;}else line+=(line?' ':'')+word;
      assert(measure(word,size,weight)<=width,`Word does not fit: ${word} in ${width}`);
    }lines.push(line);
  }return lines;
}
class Drawing{
  constructor(name,w,h,title,subtitle,legend){
    assert(w>h,name+' must be landscape');
    this.name=name;this.w=w;this.h=h;this.svg=[];this.shapes=[];this.texts=[];this.edges=[];this.notes=[];
    this.svg.push(`<rect width="${w}" height="${h}" fill="white"/>`);
    this.text(title,38,35,w-76,{size:28,weight:'bold',align:'left'});
    this.text(subtitle,38,78,w-76,{size:16,align:'left'});
    this.svg.push(`<path d="M38 119 H${w-38}" stroke="#d6e0e8" stroke-width="1.2"/>`);
    this.text(legend,38,h-62,w-76,{size:14,align:'left'});
    this.text('ANHS Vote  |  300 DPI  |  Documentation baseline: 23 November 2026',38,h-30,w-76,{size:14,align:'left',color:palette.muted});
  }
  text(s,x,y,width,{size=14,weight='normal',align='center',color=palette.ink,lineHeight=size*1.3,owner=null}={}){
    if(!String(s).trim())return 0;
    assert(size>=14,'Minimum font size');
    const lines=wrap(s,width,size,weight),height=lines.length*lineHeight;
    const left=align==='left'?x:align==='right'?x+width:x+width/2;
    const anchor=align==='left'?'start':align==='right'?'end':'middle';
    this.svg.push(`<text font-family="Arial" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${lines.map((l,i)=>`<tspan x="${left}" y="${y+size+i*lineHeight}">${esc(l)}</tspan>`).join('')}</text>`);
    const actualWidth=Math.max(...lines.map(l=>measure(l,size,weight)),0);
    const actualX=align==='left'?x:align==='right'?x+width-actualWidth:x+(width-actualWidth)/2;
    this.texts.push({x:actualX,y,w:actualWidth,h:height,owner,text:s});
    assert(x>=0&&x+width<=this.w+0.1&&y>=0&&y+height<=this.h,`${this.name} text outside canvas: ${s}`);
    return height;
  }
  rect(id,x,y,w,h,kind='process',label='',{size=16,copy='',header='',round=true}={}){
    const fill=kind==='process'?palette.process:kind==='store'?palette.store:kind==='output'?palette.output:palette.entity;
    const stroke=kind==='process'?palette.processStroke:kind==='store'?palette.storeStroke:palette.entityStroke;
    if(kind==='store'){
      this.svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/><path d="M${x+w} ${y}H${x}V${y+h}H${x+w}" stroke="${stroke}" fill="none" stroke-width="2"/>`);
    }else this.svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${kind==='process'&&round?12:kind==='output'?8:0}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>`);
    this.shapes.push({id,x,y,w,h});
    const message=[header,label,copy].filter(Boolean).join('\n'),lines=wrap(message,w-24,size);
    const ty=y+(h-lines.length*size*1.3)/2;
    assert(ty>=y+6,`${this.name}: node too short ${id}`);
    this.text(message,x+12,ty,w-24,{size,owner:id});
    return{x,y,w,h};
  }
  process(id,x,y,w,h,label){
    this.rect(id,x,y,w,h,'process','');
    this.svg.push(`<path d="M${x} ${y+40}H${x+w}" stroke="${palette.processStroke}" stroke-width="1.3"/>`);
    this.text(label.split(' ')[0],x+12,y+10,w-24,{size:18,weight:'bold',owner:id});
    const content=label.slice(label.indexOf(' ')+1),lines=wrap(content,w-30,18,'bold');
    this.text(content,x+15,y+40+(h-40-lines.length*23.4)/2,w-30,{size:18,weight:'bold',owner:id});
  }
  oval(id,x,y,w,h,label){
    this.svg.push(`<ellipse cx="${x+w/2}" cy="${y+h/2}" rx="${w/2}" ry="${h/2}" fill="${palette.process}" stroke="${palette.processStroke}" stroke-width="1.8"/>`);
    this.shapes.push({id,x,y,w,h,ellipse:true});
    const lines=wrap(label,w*.77,16);
    this.text(label,x+w*.115,y+(h-lines.length*20.8)/2,w*.77,{size:16,owner:id});
  }
  actor(id,x,y,w,h,label){
    this.svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${palette.entity}" stroke="${palette.entityStroke}" stroke-width="1.5"/>`);
    this.shapes.push({id,x,y,w,h});
    const compact=h<160;
    const cy=compact?y+h/2-8:y+h/2-34,cx=compact?x+45:x+w/2;
    this.svg.push(`<circle cx="${cx}" cy="${cy-24}" r="12" fill="white" stroke="${palette.ink}" stroke-width="2"/><path d="M${cx} ${cy-12}V${cy+22} M${cx-23} ${cy+2}H${cx+23} M${cx} ${cy+22}L${cx-20} ${cy+44} M${cx} ${cy+22}L${cx+20} ${cy+44}" fill="none" stroke="${palette.ink}" stroke-width="2"/>`);
    if(compact){const lines=wrap(label,w-115,16,'bold');this.text(label,x+95,y+(h-lines.length*20.8)/2,w-115,{size:16,weight:'bold',owner:id});}
    else this.text(label,x+10,cy+57,w-20,{size:16,weight:'bold',owner:id});
  }
  boundary(x,y,w,h,label){
    this.svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${palette.boundary}" stroke-width="2"/><rect x="${x+18}" y="${y-13}" width="220" height="29" fill="white"/>`);
    this.text(label,x+25,y-12,220,{size:16,weight:'bold',align:'left'});
  }
  arrow(id,points,{label='',labelBox=null,dashed=false,startMark=null,endMark='arrow',noAudit=false}={}){
    for(let i=1;i<points.length;i++)assert(points[i][0]===points[i-1][0]||points[i][1]===points[i-1][1],id+' diagonal');
    this.svg.push(`<polyline points="${points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${palette.line}" stroke-width="1.8"${dashed?' stroke-dasharray="7 5"':''}/>`);
    if(!noAudit)this.edges.push({id,points});
    const mark=(type,p,toward)=>{
      if(!type)return;
      const dx=Math.sign(toward[0]-p[0]),dy=Math.sign(toward[1]-p[1]);
      const v=(a,b)=>[p[0]+dx*a-dy*b,p[1]+dy*a+dx*b];
      if(type==='openArrow'){
        this.svg.push(`<polyline points="${[v(10,5),p,v(10,-5)].map(x=>x.join(',')).join(' ')}" fill="none" stroke="${palette.line}" stroke-width="1.7"/>`);
      }else if(type==='arrow'||type==='triangle'){
        const ps=[p,v(10,5),v(10,-5)];this.svg.push(`<polygon points="${ps.map(x=>x.join(',')).join(' ')}" fill="${type==='triangle'?'white':palette.line}" stroke="${palette.line}" stroke-width="1.4"/>`);
      }else{
        const many=type==='many',optional=type==='many'||type==='optionalOne';
        if(many){this.svg.push(`<path d="M${v(0,-7).join(' ')}L${v(13,0).join(' ')}L${v(0,7).join(' ')} M${p.join(' ')}L${v(13,0).join(' ')}" fill="none" stroke="${palette.line}" stroke-width="1.8"/>`);}
        else this.svg.push(`<path d="M${v(8,-7).join(' ')}L${v(8,7).join(' ')}" stroke="${palette.line}" stroke-width="1.8"/>`);
        if(optional){const center=v(many?23:22,0);this.svg.push(`<circle cx="${center[0]}" cy="${center[1]}" r="5" fill="white" stroke="${palette.line}" stroke-width="1.6"/>`);}
        else this.svg.push(`<path d="M${v(18,-7).join(' ')}L${v(18,7).join(' ')}" stroke="${palette.line}" stroke-width="1.8"/>`);
      }
    };
    mark(startMark,points[0],points[1]);mark(endMark,points.at(-1),points.at(-2));
    if(label&&labelBox)this.text(label,labelBox.x,labelBox.y,labelBox.w,{size:14});
  }
  table(id,x,y,w,h,name,cols,store,copy=false){
    this.svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="white" stroke="${palette.storeStroke}" stroke-width="1.7"/><path d="M${x+8} ${y}H${x+w-8}Q${x+w} ${y} ${x+w} ${y+8}V${y+57}H${x}V${y+8}Q${x} ${y} ${x+8} ${y}" fill="${palette.store}"/>`);
    this.shapes.push({id,x,y,w,h});
    this.text(name,x+10,y+9,w-20,{size:17,weight:'bold',owner:id});
    this.text(`${store}${copy?'  (copy)':''}`,x+10,y+32,w-20,{size:14,color:palette.muted,owner:id});
    cols.forEach((c,i)=>{
      const key=[c.pk?'PK':null,c.fk?'FK':null].filter(Boolean).join('/');
      const display=(key?key+'  ':'')+c.name+' : '+c.type;
      this.text(display,x+12,y+69+i*23,w-24,{size:14,align:'left',owner:id});
    });
  }
  audit(){
    const issues=[];
    const isBoundary=(p,r)=>{
      if(r.skew){const k=(p[1]-r.y)/r.h,l=r.x+r.skew*(1-k),rr=r.x+r.w-r.skew*k;return k>=0&&k<=1&&(Math.abs(p[0]-l)<.05||Math.abs(p[0]-rr)<.05)||(Math.abs(p[1]-r.y)<.05&&p[0]>=r.x+r.skew&&p[0]<=r.x+r.w)||(Math.abs(p[1]-r.y-r.h)<.05&&p[0]>=r.x&&p[0]<=r.x+r.w-r.skew);}
      if(r.ellipse){const v=((p[0]-r.x-r.w/2)/(r.w/2))**2+((p[1]-r.y-r.h/2)/(r.h/2))**2;return Math.abs(v-1)<.005;}
      const side=(Math.abs(p[0]-r.x)<.05||Math.abs(p[0]-r.x-r.w)<.05)&&p[1]>=r.y&&p[1]<=r.y+r.h;
      const cap=(Math.abs(p[1]-r.y)<.05||Math.abs(p[1]-r.y-r.h)<.05)&&p[0]>=r.x&&p[0]<=r.x+r.w;
      return side||cap;
    };
    for(const e of this.edges)for(const p of [e.points[0],e.points.at(-1)])if(!this.shapes.some(r=>isBoundary(p,r)))issues.push('Unattached connector endpoint '+e.id+' at '+p.join(','));
    const segments=this.edges.flatMap(e=>e.points.slice(1).map((p,i)=>({edge:e.id,x1:e.points[i][0],y1:e.points[i][1],x2:p[0],y2:p[1]})));
    const within=(v,a,b)=>v>=Math.min(a,b)-.01&&v<=Math.max(a,b)+.01;
    for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
      const a=segments[i],b=segments[j];if(a.edge===b.edge)continue;
      const av=a.x1===a.x2,bv=b.x1===b.x2;
      let hit=false;
      if(av!==bv){const v=av?a:b,h=av?b:a;hit=within(v.x1,h.x1,h.x2)&&within(h.y1,v.y1,v.y2);}
      else if(av&&a.x1===b.x1)hit=Math.max(Math.min(a.y1,a.y2),Math.min(b.y1,b.y2))<=Math.min(Math.max(a.y1,a.y2),Math.max(b.y1,b.y2));
      else if(!av&&!bv&&a.y1===b.y1)hit=Math.max(Math.min(a.x1,a.x2),Math.min(b.x1,b.x2))<=Math.min(Math.max(a.x1,a.x2),Math.max(b.x1,b.x2));
      if(hit)issues.push('Connector intersection '+a.edge+' / '+b.edge);
    }
    const interiorHit=(s,r)=>r.skew&&s.y1===s.y2?skewHit(s,r):r.ellipse?ellipseHit(s,r):s.x1===s.x2
      ?s.x1>r.x+.15&&s.x1<r.x+r.w-.15&&Math.max(s.y1,s.y2)>r.y+.15&&Math.min(s.y1,s.y2)<r.y+r.h-.15
      :s.y1>r.y+.15&&s.y1<r.y+r.h-.15&&Math.max(s.x1,s.x2)>r.x+.15&&Math.min(s.x1,s.x2)<r.x+r.w-.15;
    function ellipseHit(s,r){const cx=r.x+r.w/2,cy=r.y+r.h/2,rx=r.w/2,ry=r.h/2;if(s.x1===s.x2){const k=(s.x1-cx)/rx;if(Math.abs(k)>=1)return false;const v=ry*Math.sqrt(1-k*k);return Math.max(s.y1,s.y2)>cy-v+.2&&Math.min(s.y1,s.y2)<cy+v-.2;}const k=(s.y1-cy)/ry;if(Math.abs(k)>=1)return false;const v=rx*Math.sqrt(1-k*k);return Math.max(s.x1,s.x2)>cx-v+.2&&Math.min(s.x1,s.x2)<cx+v-.2;}
    function skewHit(s,r){const k=(s.y1-r.y)/r.h;if(k<=0||k>=1)return false;const l=r.x+r.skew*(1-k),rr=r.x+r.w-r.skew*k;return Math.max(s.x1,s.x2)>l+.2&&Math.min(s.x1,s.x2)<rr-.2;}
    for(const s of segments){for(const r of this.shapes)if(interiorHit(s,r))issues.push('Connector crosses shape '+s.edge+' / '+r.id);for(const t of this.texts)if(interiorHit(s,t))issues.push('Connector crosses text '+s.edge+' / '+t.text);}
    for(let i=0;i<this.texts.length;i++)for(let j=i+1;j<this.texts.length;j++){
      const a=this.texts[i],b=this.texts[j];
      if(a.x<b.x+b.w-1&&a.x+a.w>b.x+1&&a.y<b.y+b.h-1&&a.y+a.h>b.y+1)issues.push('Text overlap '+a.text+' / '+b.text);
    }
    return [...new Set(issues)];
  }
  save(){
    const errors=this.audit();assert.deepEqual(errors,[],this.name+'\n'+errors.join('\n'));
    const source=`<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}pt" height="${this.h}pt" viewBox="0 0 ${this.w} ${this.h}">${this.svg.join('\n')}</svg>`;
    const old=path.join(work,this.name+'.svg'),target=path.join(out,this.name+'.png');
    if(fs.existsSync(old)&&fs.existsSync(target)&&fs.readFileSync(old,'utf8')===source){const actual=fs.readFileSync(target);manifest.push({file:this.name+'.png',width:actual.readUInt32BE(16),height:actual.readUInt32BE(20),dpi:300,minimumFontPt:14,connectorCount:this.edges.length,geometryIssues:0});console.log('Validated '+this.name);return;}
    fs.writeFileSync(path.join(work,this.name+'.svg'),source);
    const renderer=new Resvg(source,{font:{fontFiles:[fontFile,boldFile],loadSystemFonts:false,defaultFontFamily:'Arial'},fitTo:{mode:'width',value:Math.round(this.w*300/72)}});
    const png=withDpi(renderer.render().asPng());fs.writeFileSync(path.join(out,this.name+'.png'),png);
    manifest.push({file:this.name+'.png',width:png.readUInt32BE(16),height:png.readUInt32BE(20),dpi:300,minimumFontPt:14,connectorCount:this.edges.length,geometryIssues:0});
    console.log('Rendered '+this.name);
  }
}
function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function withDpi(png){const payload=Buffer.alloc(9);payload.writeUInt32BE(11811,0);payload.writeUInt32BE(11811,4);payload[8]=1;const type=Buffer.from('pHYs'),chunk=Buffer.alloc(21);chunk.writeUInt32BE(9,0);type.copy(chunk,4);payload.copy(chunk,8);chunk.writeUInt32BE(crc32(Buffer.concat([type,payload])),17);return Buffer.concat([png.subarray(0,33),chunk,png.subarray(33)]);}
const manifest=[];
const dfdLegend='Gane-Sarson legend: rounded numbered box = process; rectangle = external entity; open-ended box = data store; arrow = named data flow. Copies retain the same ID.';
function externalNode(d,id,x,y,w,h,count){const store=stores[id],text=store||entities[id].slice(3);d.rect(id+'_'+count,x,y,w,h,store?'store':'entity',text,{size:14,header:id==='P0'?'0':id in stores?id:entities[id].split(' ')[0],copy:count>1?'(copy '+count+')':''});}
function star(name,title,hub,edges){
  const incoming=edges.filter(f=>f.to===hub),outgoing=edges.filter(f=>f.from===hub),n=Math.max(incoming.length,outgoing.length);
  const row=106,W=2000,H=Math.max(920,230+n*row),top=156;
  const d=new Drawing(name,W,H,title,'The sheets together preserve the complete parent interface. Every arrow has its own port and label.',dfdLegend);
  const hubX=830,hubW=340,hubH=n*row-16;
  d.process(hub,hubX,top,hubW,hubH,hub==='P0'?'0 ANHS Vote':processes[hub]);
  const counts={};
  incoming.forEach((f,i)=>{const y=top+i*row;counts[f.from]=(counts[f.from]||0)+1;externalNode(d,f.from,38,y+8,316,86,counts[f.from]);d.arrow('in'+i,[[354,y+60],[hubX,y+60]],{label:f.label,labelBox:{x:374,y:y+5,w:436}});});
  outgoing.forEach((f,i)=>{const y=top+i*row;counts[f.to]=(counts[f.to]||0)+1;externalNode(d,f.to,1646,y+8,316,86,counts[f.to]);d.arrow('out'+i,[[hubX+hubW,y+60],[1646,y+60]],{label:f.label,labelBox:{x:1190,y:y+5,w:436}});});
  d.save();
}
const contextFlows=flows.filter(f=>entities[f.from]||entities[f.to]).map(f=>({...f,from:processes[f.from]?'P0':f.from,to:processes[f.to]?'P0':f.to}));
star('02_DFD_Level0_Context','DFD Level 0 | ANHS Vote context','P0',contextFlows);
for(const [p,name] of Object.entries(processes))star('03_DFD_Level1_'+p.slice(1)+'_0','DFD Level 1 | Sheet '+p.slice(1)+' of 5 | '+name,p,flows.filter(f=>f.parent===p));

const orders={P1:['P11','P12','P13','P14','P15'],P2:['P21','P22','P23','P25','P24'],P3:['P31','P32','P33','P34','P35'],P4:['P41','P42','P43','P44','P45'],P5:['P51','P52','P54','P53']};
for(const [parent,labels] of Object.entries(children)){
  const boundary=flows.filter(f=>f.parent===parent),order=orders[parent],positions={},columnW=150,gap=36,margin=38;
  let x=margin;
  for(const p of order){const e=boundary.filter(f=>f.child===p),width=Math.max(2,e.length)*columnW;positions[p]={x,w:width,edges:e};x+=width+gap;}
  const W=x-gap+margin,py=552,ph=122;
  const arcs=internal[parent].map(([a,b,label],i)=>({a,b,label,i,left:Math.min(order.indexOf(a),order.indexOf(b)),right:Math.max(order.indexOf(a),order.indexOf(b))}));
  arcs.sort((a,b)=>(a.right-a.left)-(b.right-b.left)||a.i-b.i);
  arcs.forEach((a,i)=>a.y=ph+py+82+i*56);
  const H=Math.max(1000,arcs.at(-1).y+132);
  const d=new Drawing('04_DFD_Level2_'+parent.slice(1)+'_0',W,H,'DFD Level 2 | '+processes[parent],'Boundary arrows above; subprocess flows below. E/D copies prevent crossings; all labels match Level 1 exactly.',dfdLegend);
  const counts={};
  for(const p of order){const pos=positions[p];d.process(p,pos.x,py,pos.w,ph,labels[p]);
    pos.edges.forEach((f,i)=>{const other=f.from===parent?f.to:f.from;counts[other]=(counts[other]||0)+1;const xx=pos.x+i*columnW,port=xx+16;
      externalNode(d,other,xx+5,166,columnW-10,110,counts[other]);
      const incoming=f.to===parent;
      d.arrow('boundary_'+p+'_'+i,incoming?[[port,276],[port,py]]:[[port,py],[port,276]],{label:f.label,labelBox:{x:xx+30,y:322,w:columnW-37}});
    });
  }
  const ports={};
  for(const p of order){const idx=order.indexOf(p),pos=positions[p];const endpoints=arcs.filter(a=>a.a===p||a.b===p).map(a=>({a,other:a.a===p?a.b:a.a}));
    const left=endpoints.filter(e=>order.indexOf(e.other)<idx).sort((a,b)=>order.indexOf(b.other)-order.indexOf(a.other)||a.a.y-b.a.y);
    const right=endpoints.filter(e=>order.indexOf(e.other)>idx).sort((a,b)=>order.indexOf(b.other)-order.indexOf(a.other)||b.a.y-a.a.y);
    [...left,...right].forEach((e,i,all)=>{ports[e.a.i+'_'+p]=pos.x+25+(i+1)*(pos.w-50)/(all.length+1);});
  }
  for(const a of arcs){const xa=ports[a.i+'_'+a.a],xb=ports[a.i+'_'+a.b];d.arrow('internal_'+a.i,[[xa,py+ph],[xa,a.y],[xb,a.y],[xb,py+ph]],{label:a.label,labelBox:{x:Math.min(xa,xb)+12,y:a.y-46,w:Math.abs(xb-xa)-24}});}
  d.save();
}

// Proposed normalized ERD, extracted internally. No SQL is delivered with PNGs.
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(fs.readFileSync(path.join(dir,'normalized-design.sql'),'utf8'));
const tableNames=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name);
const q=s=>'"'+s+'"';
const tableGroup={admins:'D1',school_sections:'D2',students:'D2',student_accounts:'D2',email_confirmations:'D2',positions:'D3',candidates:'D3',published_positions:'D3',published_candidates:'D3',elections:'D4',election_runtime:'D4',archived_results:'D4',voting_credentials:'D5',legacy_codes:'D5',registered_credentials:'D5',credential_sessions:'D5',rate_limits:'D5',vote_submissions:'D6',vote_participation:'D6',submission_batches:'D6',receipts:'D7',receipt_transactions:'D7',access_events:'D8',pairing_imports:'D8'};
const allColumns={},relations=[];
for(const t of tableNames){const refs=db.prepare('PRAGMA foreign_key_list('+q(t)+')').all(),cols=db.prepare('PRAGMA table_info('+q(t)+')').all();allColumns[t]=cols.map(c=>({...c,fk:refs.some(r=>r.from===c.name)}));
  const uniques=db.prepare('PRAGMA index_list('+q(t)+')').all().filter(i=>i.unique).map(i=>db.prepare('PRAGMA index_info('+q(i.name)+')').all().map(c=>c.name));
  for(const r of refs){const unique=uniques.some(s=>s.length===1&&s[0]===r.from)||cols.filter(c=>c.pk).length===1&&cols.find(c=>c.pk)?.name===r.from;
    relations.push({parent:r.table,child:t,field:r.from,required:!!cols.find(c=>c.name===r.from).notnull||!!cols.find(c=>c.name===r.from).pk,unique});
  }
}
const remaining=relations.slice(),seen=new Set();let sheet=0;
while(remaining.length){const degree={};for(const r of remaining){degree[r.parent]=(degree[r.parent]||0)+1;degree[r.child]=(degree[r.child]||0)+1;}const hub=Object.entries(degree).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0][0];
  const chosen=remaining.filter(r=>r.parent===hub||r.child===hub).slice(0,3);for(const r of chosen)remaining.splice(remaining.indexOf(r),1);
  const heights=chosen.map(r=>Math.max(135,90+allColumns[r.parent===hub?r.child:r.parent].length*23));
  const W=1870,top=164,total=heights.reduce((a,b)=>a+b,0)+(chosen.length-1)*44,H=Math.max(960,total+top+125);assert(W>H,'ERD sheet landscape');
  const d=new Drawing('06_ERD_3NF_'+String(++sheet).padStart(2,'0'),W,H,'ERD | Proposed 3NF design | Sheet '+sheet,'Schema proposal; not applied to the running app. D1-D8 identify the same logical stores used in the DFDs.','Legend: PK = primary key; FK = foreign key; || = exactly one; circle + bar = zero or one; circle + crow foot = zero or many.');
  const hubX=730,cardW=410;d.table('hub',hubX,top,cardW,Math.max(total,90+allColumns[hub].length*23),hub,allColumns[hub],tableGroup[hub],seen.has(hub));seen.add(hub);
  let y=top;
  for(let i=0;i<chosen.length;i++){const r=chosen[i],other=r.parent===hub?r.child:r.parent,otherLeft=r.child===hub,xx=otherLeft?38:1422,hh=heights[i],cy=y+hh/2;
    d.table('peer'+i,xx,y,cardW,hh,other,allColumns[other],tableGroup[other],seen.has(other));seen.add(other);
    const x1=otherLeft?448:1140,x2=otherLeft?730:1422;
    const startIsParent=otherLeft||hub===r.parent;
    const parentCardinality=r.required?'one':'optionalOne',childCardinality=r.unique?'optionalOne':'many';
    d.arrow('relation'+i,[[x1,cy],[x2,cy]],{startMark:startIsParent?parentCardinality:childCardinality,endMark:startIsParent?childCardinality:parentCardinality,label:r.field,labelBox:{x:x1+28,y:cy-58,w:x2-x1-56}});
    y+=hh+44;
  }d.save();
}
const isolated=tableNames.filter(t=>!seen.has(t));
if(isolated.length){const d=new Drawing('06_ERD_3NF_'+String(++sheet).padStart(2,'0'),1640,990,'ERD | Proposed 3NF design | Sheet '+sheet,'Independent operational tables have no declared FK relationships; no artificial relationship is drawn.','Legend: PK = primary key; D-number = logical store. These tables remain part of the complete 3NF model.');isolated.forEach((t,i)=>d.table('isolated'+i,50+i*760,190,680,90+allColumns[t].length*23,t,allColumns[t],tableGroup[t]));d.save();}
db.close();

// UML use-case sheets: actor associations are straight and use-case relationships have dedicated lanes.
const ucNames={};for(const m of fs.readFileSync(path.join(dir,'diagrams/09-use-cases.mmd'),'utf8').matchAll(/U(\d+)\(\["UC\d+ ([^"]+)"\]\)/g))ucNames[Number(m[1])]=m[2];
const ucLabel=id=>'UC'+String(id).padStart(2,'0')+' '+ucNames[id];
function usecaseList(name,title,ids,primary,support,include=false){const W=1680,row=134,H=Math.max(1000,310+ids.length*row),d=new Drawing(name,W,H,title,'System boundary contains goals; actors remain outside. Supporting actor copies retain their original ID.','Legend: stick figure = actor; oval = use case; solid line = association; dashed arrow = include/extend; hollow triangle = generalization.');
  d.boundary(455,150,748,H-265,'ANHS Vote');d.actor('primary',38,183,310,ids.length===1?180:H-320,entities[primary]);
  const counts={};ids.forEach((id,i)=>{const yy=190+i*row;d.oval('uc'+id,580,yy,500,85,ucLabel(id));
    if(!(include&&id===5))d.arrow('association'+id,[[348,yy+42.5],[580,yy+42.5]],{endMark:null});
    if(support[id]){const a=support[id];counts[a]=(counts[a]||0)+1;d.actor('support'+id,1270,yy-8,370,110,entities[a]+(counts[a]>1?' (copy)':''));d.arrow('supportLine'+id,[[1080,yy+42.5],[1270,yy+42.5]],{endMark:null});}
  });
  if(include){const i=ids.indexOf(4),y=190+i*row+85;d.arrow('include',[[830,y],[830,y+row-85]],{dashed:true,endMark:'openArrow',label:'«include»',labelBox:{x:845,y:y+10,w:120}});}
  d.save();
}
usecaseList('05_Use_Cases_A_Administration','Use cases | Administration',[1,2,5,6,8,9,10,11],'A',{5:'M',9:'B',10:'B',11:'B'});
usecaseList('05_Use_Cases_B_Student_Access','Use cases | Student identity and access',[3,4,5,12,21],'S',{3:'M',4:'B',5:'M',21:'M'},true);
{
  const d=new Drawing('05_Use_Cases_C_Ballot',1800,1120,'Use cases | Ballot submission and recovery','UC13 is the base goal; selected votes and interrupted submissions activate the extension behaviors.','Legend: solid line = actor association; dashed open arrow = include/extend; condition identifies an extension point.');
  d.boundary(410,160,1010,835,'ANHS Vote');d.actor('student',38,405,285,235,entities.S);
  const ellipseRight=y=>645+175*Math.sqrt(1-((y-565)/305)**2);
  d.oval('uc13',470,260,350,610,ucLabel(13));d.arrow('studentAssociation',[[323,522.5],[1290-ellipseRight(522.5),522.5]],{endMark:null});
  [14,15,16,17].forEach((id,i)=>{const y=235+i*177,cy=y+50;d.oval('uc'+id,1070,y,300,100,ucLabel(id));const extend=id===15||id===16,label=extend?'«extend»\n'+(id===15?'one or more selections':'interrupted submission'):'«include»';const port=ellipseRight(cy);d.arrow('relationship'+id,extend?[[1070,cy],[port,cy]]:[[port,cy],[1070,cy]],{dashed:true,endMark:'openArrow',label,labelBox:{x:833,y:cy-75,w:224}});if(id===15){d.actor('chain',1485,y-8,275,120,entities.B);d.arrow('chainAssociation',[[1370,cy],[1485,cy]],{endMark:null});}});d.save();
}
{
  const d=new Drawing('05_Use_Cases_D_Public_and_Generalization',1800,1220,'Use cases | Public information and verification','Administrator / COMELEC and Student Voter inherit the Public Visitor interactions.','Legend: solid line = association; hollow triangle points to the general actor; copied actor symbols preserve the same role.');
  d.boundary(470,158,790,665,'ANHS Vote');d.actor('public',38,190,310,300,entities.V);d.actor('admin',38,540,310,215,entities.A);
  [18,19,20].forEach((id,i)=>{const y=210+i*195;d.oval('uc'+id,600,y,530,100,ucLabel(id));d.arrow('publicAssoc'+id,[[348,y+50],[600,y+50]],{endMark:null});if(id!==19){d.actor('chain'+id,1340,y-8,420,120,entities.B+(id===20?' (copy)':''));d.arrow('chainAssoc'+id,[[1130,y+50],[1340,y+50]],{endMark:null});}});
  d.actor('adminGeneral',90,910,360,180,'E1 Administrator / COMELEC (copy)');d.actor('publicGeneral',720,910,360,180,'E3 Public Visitor (copy)');d.actor('studentGeneral',1350,910,360,180,'E2 Student Voter');
  d.arrow('generalizationA',[[450,1000],[720,1000]],{endMark:'triangle',label:'generalization',labelBox:{x:475,y:947,w:220}});d.arrow('generalizationS',[[1350,1000],[1080,1000]],{endMark:'triangle',label:'generalization',labelBox:{x:1105,y:947,w:220}});d.save();
}
usecaseList('05_Use_Cases_E_Operator','Use cases | Approved school email import',[7],'O',{});

// Flowcharts use a role-selection ladder and independent, level horizontal branches.
{
  const d=new Drawing('01_System_Flowchart_A_Overview',2040,1470,'System flowchart | ANHS Vote overview','Read top to bottom for role selection, then left to right along the selected role.','Legend: rounded terminal = start/end; diamond = decision; parallelogram = input/output; rounded box = activity; open-ended box = store.');
  function node(id,x,y,w,h,label,type='process'){
    if(type==='diamond'){d.svg.push(`<polygon points="${x+w/2},${y} ${x+w},${y+h/2} ${x+w/2},${y+h} ${x},${y+h/2}" fill="${palette.decision}" stroke="${palette.storeStroke}" stroke-width="1.8"/>`);d.shapes.push({id,x,y,w,h});d.text(label,x+w*.22,y+h*.30,w*.56,{size:14,owner:id});}
    else if(type==='io'){d.svg.push(`<polygon points="${x+20},${y} ${x+w},${y} ${x+w-20},${y+h} ${x},${y+h}" fill="${palette.output}" stroke="${palette.entityStroke}" stroke-width="1.8"/>`);d.shapes.push({id,x,y,w,h,skew:20});d.text(label,x+27,y+20,w-54,{size:14,owner:id});}
    else d.rect(id,x,y,w,h,type==='terminal'?'output':'process',label,{size:16});
  }
  node('start',50,145,250,55,'Start','terminal');d.arrow('startFlow',[[175,200],[175,244]]);
  const roles=[['Administrator?', 'Administrator credentials','1.0 Manage Identity and Voting Access','2.0 Manage Student Directory and Ballot','3.0 Manage Election Lifecycle','Lifecycle report'],['Student Voter?','Registration details or voting code','1.0 Manage Identity and Voting Access','4.1 Validate Session, Election, and Ballot','4.4 Finalize Participation and Receipt','Receipt or pending status'],['Public Visitor?','Election, results, or receipt request','5.1 Classify Request and Result Visibility','5.2 Retrieve Election State and Tallies','5.3 Match Receipt and Verify Evidence','Public information'],['System Operator?','Approved pairings and import approval','2.1 Validate Input and Publication Lock','2.3 Save Directory and Approved Email Pairings','2.5 Return Validation and Import Reports','Pairing import report']];
  roles.forEach((r,i)=>{const y=244+i*282;node('role'+i,50,y,250,120,r[0],'diamond');if(i<3)d.arrow('nextRole'+i,[[175,y+120],[175,y+282]],{label:'No',labelBox:{x:187,y:y+166,w:45}});
    const xx=[370,695,1020,1345,1670];for(let j=0;j<5;j++){node('step'+i+'_'+j,xx[j],y+15,265,90,r[j+1],j===0||j===4?'io':'process');d.arrow('stepArrow'+i+'_'+j,[[j===0?300:xx[j-1]+265-(j===1?10:0),y+60],[xx[j]+(j===0||j===4?10:0),y+60]],{label:j===0?'Yes':'',labelBox:j===0?{x:308,y:y+26,w:52}:null});}
    node('end'+i,1700,y+151,205,64,'End of request','terminal');d.arrow('endFlow'+i,[[1802.5,y+105],[1802.5,y+151]]);
    const ids=i===0?['D1','D2','D4']:i===1?['D5','D6','D7']:i===2?['D4','D4','D7']:['D2','D2','D8'];
    ids.forEach((id,k)=>{const px=xx[k+1]+132.5;externalNode(d,id,xx[k+1],y+158,265,76,i===2&&k===1?2:1);d.arrow('storeArrow'+i+'_'+k,[[px,y+105],[px,y+158]],{endMark:'arrow'});});
  });node('unknownRole',50,1280,250,64,'Unknown role; end','terminal');d.arrow('unknownRoleFlow',[[175,1210],[175,1280]],{label:'No',labelBox:{x:187,y:1234,w:45}});d.save();
}
{
  const rows=[['terminal','Start voter request'],['io','Voting code and voter session'],['diamond','Eligible access and open election?'],['process','4.1 Validate Session, Election, and Ballot\nCandidate or abstain per position'],['diamond','Student confirms reviewed ballot?'],['process','4.2 Claim or Recover Submission'],['diamond','Any candidate selections?'],['process','4.3 Submit and Reconcile Transaction Batches'],['diamond','Applicable batches confirmed?'],['process','4.4 Finalize Participation and Receipt'],['io','Receipt code and available transaction references'],['terminal','End']];
  for(const page of ['B','C']){
  const pageRows=page==='B'?[...rows.slice(0,6),['terminal','Continue to voting sheet C']]:[['terminal','Continue from voting sheet B'],...rows.slice(6)];
  const W=1550,H=1370,d=new Drawing('01_System_Flowchart_'+page+'_Voting',W,H,'System flowchart | Voting '+(page==='B'?'access and review':'processing and recovery'),'All-abstain ballots complete locally; pending batches retain the original ballot for a later retry.','Legend: terminal = start/end; diamond = decision; parallelogram = input/output; box = activity; gold = internal data store.');
  const cx=590,y0=152,step=145,nw=370,nh=95;
  pageRows.forEach(([type,label],i)=>{const y=y0+i*step;
    if(type==='diamond'){d.svg.push(`<polygon points="${cx+nw/2},${y} ${cx+nw},${y+nh/2} ${cx+nw/2},${y+nh} ${cx},${y+nh/2}" fill="${palette.decision}" stroke="${palette.storeStroke}" stroke-width="1.8"/>`);d.shapes.push({id:'n'+i,x:cx,y,w:nw,h:nh});d.text(label,cx+90,y+25,nw-180,{size:14,owner:'n'+i});}
    else if(type==='io'){d.svg.push(`<polygon points="${cx+22},${y} ${cx+nw},${y} ${cx+nw-22},${y+nh} ${cx},${y+nh}" fill="${palette.output}" stroke="${palette.entityStroke}" stroke-width="1.8"/>`);d.shapes.push({id:'n'+i,x:cx,y,w:nw,h:nh,skew:22});d.text(label,cx+38,y+22,nw-76,{size:16,owner:'n'+i});}
    else d.rect('n'+i,cx,y,nw,nh,type==='terminal'?'output':'process',label,{size:16});
    if(i<pageRows.length-1)d.arrow('down'+i,[[cx+nw/2,y+nh],[cx+nw/2,y+step]],{label:type==='diamond'?'Yes':'',labelBox:type==='diamond'?{x:cx+nw/2+15,y:y+nh+8,w:60}:null});
  });
  (page==='B'?[[2,'Access error; end request'],[4,'Return to ballot review; end this request']]:[[3,'Pending status; resume original selections later']]).forEach(([i,msg])=>{const y=y0+i*step;d.rect('error'+i,1130,y+5,375,85,'output',msg,{size:16});d.arrow('no'+i,[[cx+nw,y+nh/2],[1130,y+nh/2]],{label:'No',labelBox:{x:1000,y:y+12,w:80}});});
  // All-abstain bypass uses a free lane to the left, away from storage and other arrows.
  if(page==='C'){
  const ya=y0+step+nh/2,yb=y0+4*step+72;
  d.arrow('allAbstain',[[cx,ya],[440,ya],[440,yb],[cx,yb]],{label:'No: all abstain',labelBox:{x:225,y:ya-34,w:200}});
  externalNode(d,'D7',1130,y0+4*step,375,95,1);d.arrow('receiptStore',[[cx+nw,y0+4*step+47.5],[1130,y0+4*step+47.5]]);
  }else{externalNode(d,'D6',45,y0+5*step,310,95,1);d.arrow('submissionStore',[[cx,y0+5*step+47.5],[355,y0+5*step+47.5]]);}
  d.save();
  }
}

// Gantt bars and detail sheets use the same 16-task baseline; predecessors are explicit.
const csv=createRequire(path.resolve(dir,'../../server/package.json'))('csv-parse/sync');
const taskRows=csv.parse(fs.readFileSync(path.join(dir,'project-schedule.csv'),'utf8'),{columns:true});
const phaseColors={Planning:'#4783b8',Analysis:'#4b9a96',Design:'#8b73bc',Development:'#d18a44',Testing:'#61934e',Deployment:'#be6873',Maintenance:'#6b829d'};
const day=s=>Date.parse(s+'T00:00:00Z')/86400000,base=day('2026-08-01');
{
  const W=2240,H=1580,d=new Drawing('07_Gantt_A_Timeline',W,H,'Gantt chart | Assumed SDLC baseline','1 August-15 December 2026 | 137 calendar days | Each task depends on the preceding task (finish-to-start).','Legend: bar colors identify SDLC phases; bars include start/end dates; predecessor IDs show finish-to-start dependencies. Dates are assumed.');
  const x0=665,xw=1500,top=240,rh=73,scale=xw/137;
  const months=[['Aug 2026',0,31],['Sep 2026',31,30],['Oct 2026',61,31],['Nov 2026',92,30],['Dec 2026',122,15]];
  months.forEach(([name,start,duration])=>{const xx=x0+start*scale;d.svg.push(`<rect x="${xx}" y="160" width="${duration*scale}" height="55" fill="#edf3f8" stroke="white"/>`);d.text(name,xx+3,176,duration*scale-6,{size:16,weight:'bold'});});
  d.text('Task / SDLC phase',40,177,520,{size:16,weight:'bold',align:'left'});
  taskRows.forEach((t,i)=>{const y=top+i*rh,xx=x0+(day(t['Start Date'])-base)*scale,bw=Number(t['Duration (calendar days)'])*scale;
    d.text(t.ID+'  '+t.Phase+'\n'+t.Task,40,y-2,600,{size:14,align:'left'});
    d.svg.push(`<rect x="${x0}" y="${y+5}" width="${xw}" height="38" fill="${i%2?'#fafbfd':'#f2f5f8'}"/><rect x="${xx}" y="${y+5}" width="${bw}" height="38" rx="4" fill="${phaseColors[t.Phase]}"/>`);
    const label=t['Start Date'].slice(5)+' to '+t['End Date'].slice(5)+' | '+t['Duration (calendar days)']+'d | pred '+(t.Dependencies||'none');
    d.text(label,x0,y+47,xw,{size:14,align:'left',color:palette.muted});
  });d.save();
}
{
  const W=2280,H=1500,d=new Drawing('07_Gantt_B_Task_Details',W,H,'Gantt chart | Task dates, duration, dependencies, and owner','Dates are inclusive calendar dates. Owners are role assignments, not verified historical staffing.','Legend: T = task; pred = finish-to-start predecessor; d = calendar days. All dates and role assignments are an assumed baseline.');
  const widths=[80,155,760,150,150,95,120,620],starts=[38];widths.forEach((w,i)=>starts.push(starts[i]+w));
  const headers=['ID','SDLC phase','Task','Start','End','Days','Pred','Responsible'];let y=160;
  d.svg.push(`<rect x="38" y="${y}" width="${W-76}" height="48" fill="#e9f1f7"/>`);headers.forEach((s,i)=>d.text(s,starts[i]+8,y+12,widths[i]-16,{size:14,weight:'bold',align:'left'}));y+=58;
  taskRows.forEach((t,j)=>{const values=[t.ID,t.Phase,t.Task,t['Start Date'],t['End Date'],t['Duration (calendar days)'],t.Dependencies||'None',t['Person Responsible']];const hh=Math.max(...values.map((v,i)=>wrap(v,widths[i]-16,14).length))*18.2+24;d.svg.push(`<rect x="38" y="${y}" width="${W-76}" height="${hh}" fill="${j%2?'#f7f9fb':'white'}"/>`);values.forEach((v,i)=>d.text(v,starts[i]+8,y+10,widths[i]-16,{size:14,align:'left'}));y+=hh;});d.save();
}
fs.writeFileSync(path.join(work,'png-manifest.json'),JSON.stringify({pngCount:manifest.length,dfdBoundaryFlows:flows.length,contextExternalFlows:contextFlows.length,erdTables:tableNames.length,erdRelationships:relations.length,images:manifest},null,2)+'\n');
console.log('Finished '+manifest.length+' PNGs');
