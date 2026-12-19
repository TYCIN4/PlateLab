const eps=1e-5, q=Math.tan(Math.PI/8);
const mid=(a,b)=>(a+b)/2;

// Walk the upper edge from left to right, then the lower edge in a half-turn.
// An exposed end bends into the last tooth; a break in a run gets a round cap.
function comb(teeth,y,left,right,r,fillet,bend) {
  const side=sign=>{
    const fingers=teeth.filter(t=>t.sign===sign);
    if(sign<0)fingers.reverse();
    const start=sign>0?left:right,end=sign>0?right:left;
    const a=sign*start.x,b=sign*end.x,p=[];
    if(start.cap)p.push([a,-r]);
    else if(!fingers.length || Math.abs(sign*fingers[0].x-a)>eps)
      p.push([a-r,-r+bend,q],[a-r+bend,-r]);
    for(const t of fingers){
      const x=t.x*sign,tip=(t.tip-y)*sign;
      if(start.cap || x>a+eps)p.push([x-r-fillet,-r,-q],[x-r,-r-fillet]);
      p.push([x-r,tip,1],[x+r,tip]);
      if(end.cap || x<b-eps)p.push([x+r,-r-fillet,-q],[x+r+fillet,-r]);
    }
    if(end.cap)p.push([b,-r,1]);
    else if(!fingers.length || Math.abs(sign*fingers.at(-1).x-b)>eps)
      p.push([b+r-bend,-r,q],[b+r,-r+bend]);
    return p.map(([x,v,k=0])=>[x*sign,y+v*sign,k]);
  };
  return [...side(1),...side(-1)];
}

// Detect a physical keypad from occupied grid cells, not from fixed preset
// coordinates. This also works when the layout is rotated as a whole.
export function keypadArea(keys,px,py){
  const unit=[...new Map(keys.filter(k=>Math.abs(k.right-k.left-px)<eps &&
    Math.abs(k.bottom-k.top-py)<eps).map(k=>[+k.x.toFixed(5),k.x])).values()].sort((a,b)=>a-b);
  const numeric=/^(?:num(?:ber)?(?:lock)?|numlk|\d|[+\-*/=.,]|enter)$/i;
  for(let i=unit.length-4;i>=0;i--){
    const cols=unit.slice(i,i+4);
    if(Math.abs(cols[3]-cols[0]-3*px)>eps ||
      cols.some((x,j)=>j&&Math.abs(x-cols[j-1]-px)>eps))continue;
    const l=cols[0]-px/2,r=cols[3]+px/2;
    const members=keys.filter(k=>k.left>=l-eps && k.right<=r+eps);
    if(members.length<12)continue;
    const tops=[...new Set(members.map(k=>+k.top.toFixed(5)))].sort((a,b)=>a-b);
    const runs=[];
    for(const top of tops){
      const last=runs.at(-1);
      if(last && Math.abs(top-last.at(-1)-py)<eps)last.push(top);
      else runs.push([top]);
    }
    for(const rows of runs.sort((a,b)=>b.length-a.length)){
      if(rows.length<4)continue;
      const covers=(row,x)=>members.some(k=>k.left<=x+eps&&k.right>=x-eps&&
        k.top<=row+py/2+eps&&k.bottom>=row+py/2-eps);
      if(!rows.every(row=>cols.every(x=>covers(row,x))))continue;
      const score=members.filter(k=>numeric.test(k.name.replace(/\s+/g,''))).length;
      // A standalone pad can be renamed freely. In a mixed layout require
      // numeric key names so a normal right-hand cluster is left untouched.
      if(members.length!==keys.length && score<5)continue;
      return {ids:new Set(members.map(k=>k.id)),rows,cols};
    }
  }
  return null;
}

// Rows a pitch apart belong to one bank, even when another (offset) bank
// has a row in between. A separate function row must not shift the centre pair.
function rowBanks(keys,py,px){
  const rows=[];
  const area=keypadArea(keys,px,py),slices=[];
  for(const k of keys){
    if(area?.ids.has(k.id) && k.bottom-k.top>py+eps){
      for(const top of area.rows){
        const y=top+py/2;
        if(y>k.top+eps && y<k.bottom-eps)slices.push({...k,y});
      }
    }else if(k.bottom-k.top<=py+eps)slices.push(k);
  }
  for(const k of slices.sort((a,b)=>a.y-b.y)){
    if(!rows.length || k.y-rows.at(-1).y>eps)rows.push({y:k.y,keys:[],teeth:[]});
    rows.at(-1).keys.push(k);
  }
  const banks=[];
  for(const row of rows){
    row.keys.sort((a,b)=>a.x-b.x);
    const bank=banks.find(b=>Math.abs(row.y-b.at(-1).y-py)<eps);
    if(bank)bank.push(row);
    else banks.push([row]);
  }
  return {banks,area};
}

export function linkedSlots(keys,cfg,powerId,{add,box,vertical,lateral,reserve,between}){
  const {pitchX:px,pitchY:py,slot:width,slotWeb:web}=cfg;
  const r=width/2,margin=web+r,fillet=Math.min(.8,r);
  // Cap the reference R2 outside bend at the concentric radius for thin slots.
  const bend=Math.min(2,width+fillet);
  const reach=py/2-Math.max(3.525,width+web+.3);
  const minimum=Math.max(width,2),bridge=Math.max(3,margin);
  const {banks,area}=rowBanks(keys,py,px),separators=[],loose=[];
  const standaloneKeypad=!!area && area.ids.size===keys.length;
  let skipped=0;

  function line(x1,y1,x2,y2){
    add(box(mid(x1,x2),mid(y1,y2),x2-x1+width,y2-y1+width,r));
    reserve({l:x1-r,r:x2+r,t:y1-r,b:y2+r});
  }
  // Place the bridges before clipping so a notch cannot move distant segments.
  function segmented(a,b,limit,gap,clip,draw){
    const n=Math.ceil((b-a)/limit),length=(b-a-(n-1)*gap)/n;
    if(length<minimum)return;
    for(let i=0;i<n;i++){
      const start=a+i*(length+gap);
      for(const [l,h] of clip(start,start+length))if(h-l>=minimum)draw(l,h);
    }
  }
  for(const row of banks.flat()){
    for(let i=1;i<row.keys.length;i++){
      const a=row.keys[i-1],b=row.keys[i],gap=b.left-a.right;
      if(gap < -eps || gap>px*.55)continue;
      if(cfg.flex?(!a.flex||!b.flex):(!a.flex&&!b.flex))continue;
      if(b.l-a.r<2*margin-eps || reach<minimum/2){skipped++;continue;}
      if(a.id===powerId){
        // The right edge of the reserved Caps switch bay borders the first letter.
        row.teeth.push({x:b.leftSlot??b.left,y:row.y,a,b});
      }else if(gap>=.15*px){
        // Shared gutters beside the navigation cluster and number pad.
        const x=Math.max(a.r+margin,Math.min(b.l-margin,mid(a.right,b.left)));
        separators.push({x,y:row.y});
      }else{
        const prev=row.keys[i-2],next=row.keys[i+1];
        const start=!prev || a.left-prev.right>=.15*px;
        const end=!next || next.left-b.right>=.15*px;
        row.teeth.push({x:between(a,b),y:row.y,a,b,start,end,
          keypad:!!area && area.ids.has(a.id) && area.ids.has(b.id)});
      }
    }
  }
  separators.sort((a,b)=>Math.abs(a.x-b.x)>eps?a.x-b.x:a.y-b.y);
  for(let i=0;i<separators.length;i++){
    const {x,y}=separators[i];
    let bottom=y;
    while(i+1<separators.length && Math.abs(separators[i+1].x-x)<eps &&
        separators[i+1].y-bottom<py*3.25)bottom=separators[++i].y;
    segmented(y-reach,bottom+reach,py*3.4,Math.max(8,2*margin),
      (a,b)=>vertical(x,a,b),(t,u)=>line(x,t,x,u));
  }

  function link(teeth,y,lo,hi){
    const first=teeth[0].x,last=teeth.at(-1).x;
    const keypad=standaloneKeypad && teeth.some(t=>t.keypad);
    const paired=teeth.some(t=>t.sign!==teeth[0].sign);
    const island=!paired && teeth.length>=2 && teeth.length<=3 &&
      teeth.every(t=>t.a && Math.abs(t.b.right-t.a.left-2*px)<eps) &&
      (teeth[0].island || (teeth[0].start && teeth.at(-1).end));
    // Aligned teeth can share a straight end. Very small offsets instead
    // need a short end cap so the two tangent returns cannot cross.
    const end=side=>{
      const x=side<0?first:last;
      // A keypad row must use its full physical width, including the part
      // beyond the outermost finger. Its usable ends already come from the
      // obstacle-clipped lateral span.
      if(keypad){
        const tip=side<0?lo:hi;
        if((tip-x)*side<=r+fillet+eps)return Math.abs(tip-x)<=eps?{x,cap:false}:null;
        return {x:tip,cap:true};
      }
      // Extend only where both rows have a matching outer tooth. Keep each
      // end independent so a blocked key on one side cannot shorten the other.
      const extend=island || (paired && teeth.filter(t=>t.keypad && (side<0?t.start:t.end) &&
        Math.abs(t.x-x)<eps).length===2);
      const close=teeth.some(t=>Math.abs(t.x-x)>eps && Math.abs(t.x-x)<bend+fillet+eps);
      const straight=!close && last-first>=2*r+2*fillet;
      if(straight && !extend)return {x,cap:false};
      const extension=extend?px-Math.max(3.375,margin):3.4;
      const tip=Math.max(lo,Math.min(hi,x+side*extension));
      if((tip-x)*side<=r+fillet+eps)return straight?{x,cap:false}:null;
      return {x:tip,cap:true};
    };
    // The reference has one long double comb and balanced 4/5-tooth
    // outer sections. Put each support bridge midway between actual teeth.
    const groups=paired?Math.max(1,Math.ceil((last-first-eps)/(15*px))):Math.ceil(teeth.length/5);
    const breaks=[0];
    for(let i=1;i<groups;i++){
      const target=first+(last-first)*i/groups;
      let index=Math.round(i*teeth.length/groups);
      if(paired){
        // Keep opposing fingers together, even on an exceptionally wide bank.
        let best=Infinity;
        for(let j=breaks.at(-1)+2;j<=teeth.length-2;j++){
          const l=teeth[j-1].x,h=teeth[j].x;
          const distance=Math.abs(mid(l,h)-target);
          if(h-l>2*(bridge+r+fillet) && distance<best){index=j;best=distance;}
        }
        if(!Number.isFinite(best))continue;
      }
      breaks.push(index);
    }
    breaks.push(teeth.length);
    for(let i=1;i<breaks.length;i++){
      const a=breaks[i-1],b=breaks[i];
      const part=teeth.slice(a,b);
      const left=a?{x:mid(teeth[a-1].x,teeth[a].x)+bridge,cap:true}:end(-1);
      const right=b<teeth.length?{x:mid(teeth[b-1].x,teeth[b].x)-bridge,cap:true}:end(1);
      if((part.length<2 && !part[0].keypad) || !left || !right ||
          (left.cap && part[0].x-left.x<=r+fillet) ||
          (right.cap && right.x-part.at(-1).x<=r+fillet)){
        loose.push(...part);
        continue;
      }
      add(comb(part,y,left,right,r,fillet,bend));
      reserve({l:left.x-r,r:right.x+r,t:y-r,b:y+r});
      for(const {x,tip} of part)
        reserve({l:x-r,r:x+r,t:Math.min(y,tip)-r,b:Math.max(y,tip)+r});
    }
  }

  function spine(y,upper,lower){
    const teeth=[];
    for(const [row,sign] of [[upper,1],[lower,-1]]){
      if(!row)continue;
      for(const tooth of row.teeth){
        const {x}=tooth,tip=row.y-sign*reach;
        const range=vertical(x,Math.min(y,tip),Math.max(y,tip))
          .find(([a,b])=>a<=y+eps && b>=y-eps);
        if(!range || range[1]-range[0]<r+fillet+minimum){
          loose.push(tooth);
          continue;
        }
        teeth.push({...tooth,sign,tip:sign>0?range[0]:range[1]});
      }
    }
    if(!teeth.length)return;
    teeth.sort((a,b)=>a.x-b.x);
    const inset=Math.max(3.375,margin);
    const spans=standaloneKeypad && teeth.some(t=>t.keypad)
      ? lateral(y,area.cols[0]-px/2+inset,area.cols.at(-1)+px/2-inset)
      : lateral(y,teeth[0].x-px,teeth.at(-1).x+px);
    for(const t of teeth)if(!spans.some(([l,h])=>t.x>=l-eps && t.x<=h+eps))loose.push(t);
    for(const [lo,hi] of spans){
      const runs=[];
      for(const t of teeth){
        if(t.x<lo-eps || t.x>hi+eps)continue;
        const prev=runs.at(-1)?.at(-1);
        if(!prev || t.x-prev.x>px*1.48)runs.push([]);
        runs.at(-1).push(t);
      }
      for(const [i,run] of runs.entries()){
        const left=i?mid(runs[i-1].at(-1).x,run[0].x)+bridge:lo;
        const right=i+1<runs.length?mid(run.at(-1).x,runs[i+1][0].x)-bridge:hi;
        link(run,y,left,right);
      }
    }
  }

  // An isolated key above the middle of a three-key bank forms an inverted T.
  // Keep the upper arch separate from the long rail above the three lower keys.
  function arrows(above,row){
    for(let i=0;i+1<row.teeth.length;i++){
      const l=row.teeth[i],h=row.teeth[i+1];
      if(l.keypad || h.keypad || l.b!==h.a || !l.a.flex || !l.b.flex || !h.b.flex ||
          Math.abs(h.x-l.x-px)>eps || Math.abs(l.b.x-mid(l.x,h.x))>eps)continue;
      const over=above.keys.filter(k=>k.right>l.a.left+eps && k.left<h.b.right-eps);
      if(over.length!==1 || !over[0].flex || Math.abs(over[0].x-l.b.x)>eps ||
          Math.abs(over[0].right-over[0].left-px)>eps)continue;
      const arch=[{x:l.x,y:above.y},{x:h.x,y:above.y}];
      spine(above.y-py/2,null,{y:above.y,teeth:arch});
      spine(mid(row.y,above.y),null,{y:row.y,teeth:[{...l,island:true},h]});
      row.teeth.splice(i,2);
      break;
    }
  }

  function functionRail(row,next){
    const y=mid(row.y,next.y),inset=Math.max(3.375,margin);
    const capGap=Math.max(10,2*margin);
    let start;
    for(const [i,k] of row.keys.entries()){
      const after=row.keys[i+1];
      if(!k.flex)continue;
      start??=k.left+inset;
      const gap=after?.flex?after.left-k.right:Infinity;
      if(gap<px*.15-eps)continue;
      // Centre the two round ends on the group gap before clipping either
      // side. Only long, uninterrupted groups still need equal subdivision.
      const center=gap<=px*.55+eps?mid(k.right,after.left):null;
      const end=center===null?k.right-inset:center-capGap/2;
      segmented(start,end,px*5.5,capGap,(a,b)=>lateral(y,a,b),(a,b)=>line(a,y,b,y));
      start=center===null?undefined:center+capGap/2;
    }
  }
  for(const bank of banks){
    const n=bank.length;
    const first=n>=6?1:0;
    const bottom=n>=5 || (n>2 && bank.at(-1).keys.some(k=>k.right-k.left>=px*3));
    const last=bottom?n-2:n-1;
    if(first)functionRail(bank[0],bank[1]);
    if(n===1){
      const next=banks.find(b=>b[0].y>bank[0].y+py && b[0].y<=bank[0].y+py*1.55);
      if(next)functionRail(bank[0],next[0]);
      loose.push(...bank[0].teeth);
      continue;
    }
    arrows(bank[n-2],bank[n-1]);
    const center=Math.floor((first+last-1)/2);
    const keypadBottom=standaloneKeypad && bank.some(row=>row.teeth.some(t=>t.keypad));
    // Reserve the bottom keypad rail before the row above claims the same
    // gutter with finger keep-outs. Wide 0U keys may only leave a shared
    // gutter on the last row, so this rail is planned from the keypad area.
    if(keypadBottom && last+1<n){
      const upper=bank[last],lower=bank[last+1];
      const y=mid(upper.y,lower.y),inset=Math.max(3.375,margin);
      const left=area.cols[0]-px/2+inset,right=area.cols.at(-1)+px/2-inset;
      segmented(left,right,px*5.5,Math.max(10,2*margin),
        (a,b)=>lateral(y,a,b),(a,b)=>line(a,y,b,y));
    }
    spine(mid(bank[center].y,bank[center+1].y),bank[center],bank[center+1]);
    for(let i=0;i<n;i++){
      const row=bank[i];
      if(i<first || i>last)loose.push(...row.teeth);
      else if(i<center)spine(row.y+py/2,row,null);
      else if(i>center+1)spine(row.y-py/2,null,row);
    }
  }
  for(const {x,y} of loose){
    const best=vertical(x,y-reach,y+reach).sort(([a,b],[c,d])=>(d-c)-(b-a))[0];
    if(best && best[1]-best[0]>=minimum)line(x,best[0],x,best[1]);
    else skipped++;
  }
  return skipped;
}
