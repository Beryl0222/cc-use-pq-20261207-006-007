import {digest} from '../fingerprint.js';
import type {Desk,Span} from '../model.js';
import {fields,ref,requireValue,ordered} from '../value.js';
import {annotations,intersects,within,type CaptionRange,type Label} from './labels.js';

export type DualCategory='agreed'|'disputed'|'single'|'ambiguous';
export type SingleReason='other-fully-checked'|'other-not-checked';
export type DisputeReason='stance'|'relation'|'subject'|'object'|'year'|'span-only';
export type AmbiguousReason='relation'|'subject'|'object'|'year'|'stance';
export type Side='left'|'right';

export interface DualBook {
  work:string;
  annotator:string;
  locked:boolean;
  batch:string;
  coverage:CaptionRange[];
  labels:Label[];
}

export interface PairReconcile {
  id:string;
  category:Extract<DualCategory,'agreed'|'disputed'|'ambiguous'>;
  scene:string;
  cue:string;
  left:Label;
  right:Label;
  reason:DisputeReason|AmbiguousReason|null;
  overlap:{start:number;end:number;quote:string}|null;
}
export interface SingleReconcile {
  id:string;
  category:'single';
  side:Side;
  reason:SingleReason;
  label:Label;
  otherCoverage:CaptionRange|null;
}
export type ReconcileItem=PairReconcile|SingleReconcile;

export interface GapRange extends CaptionRange {
  coveredBy:Side[];
}
export interface ReconcileChecklist {
  work:string;
  batch:string;
  leftAnnotator:string;
  rightAnnotator:string;
  leftFingerprint:string;
  rightFingerprint:string;
  captionDigests:Record<string,string>;
  items:ReconcileItem[];
  counts:Record<DualCategory,number>;
  coverage:{left:number;right:number;shared:number};
  gaps:GapRange[];
  fingerprint:string;
}

export interface AdoptedRelation {
  kind:Label['kind'];
  subject:string;
  object:string;
  year:number;
  view:Label['view'];
}
export interface AdjudicationEntry {
  item:string;
  decision:'adopt'|'insufficient';
  relation:AdoptedRelation|null;
  span:CaptionRange|null;
  note:string;
}
export interface AdjudicationLedger {
  work:string;
  batch:string;
  reviewer:string;
  checklistFingerprint:string;
  entries:AdjudicationEntry[];
  fingerprint:string;
}

export interface ReopenRecord {
  item:string;
  changed:Array<'left-label'|'right-label'|'left-caption'|'right-caption'>;
  previous:AdjudicationEntry;
}
export interface SupplementResult {
  work:string;
  batch:string;
  baseChecklist:string;
  newChecklist:ReconcileChecklist;
  retained:AdjudicationEntry[];
  reopened:ReopenRecord[];
  addedItems:ReconcileItem[];
}

export interface GoldItem {
  item:string;
  relation:AdoptedRelation;
  span:CaptionRange;
}
export interface Exclusion {
  item:string;
  reason:'pending-adjudication'|'insufficient-text'|'single-side-label'|
    'ambiguous-identity'|'not-both-checked';
}
export interface DualMeasureReport {
  work:string;
  batch:string;
  ledger:string;
  gold:{
    total:number;
    paired:number;
    missed:Array<{item:string;possible:Array<{id:string;reason:string}>}>;
    items:GoldItem[];
  };
  predictions:{
    inScope:number;
    correct:number;
    extra:Array<{id:string;scene:string;cue:string;reason:string}>;
    partial:Array<{id:string;scene:string;cue:string;span:Span}>;
    outsideBothCoverage:number;
  };
  metrics:{precision:number|null;recall:number|null;f1:number|null};
  excluded:{count:number;byReason:Record<Exclusion['reason'],number>;items:Exclusion[]};
}

const identityFields=['kind','subject','object','year'] as const;
const factFields=['kind','subject','object','year','view'] as const;

function factKey(row:Label){
  return factFields.map(k=>String(row[k])).join('/');
}
function identityKey(row:Label){
  return identityFields.map(k=>String(row[k])).join('/');
}
function captionKey(row:CaptionRange){
  return [row.scene,row.cue,row.span.start,row.span.end].join('/');
}
function sameCaption(left:CaptionRange,right:CaptionRange){
  return captionKey(left)===captionKey(right);
}

export function readBook(desk:Desk,raw:unknown):DualBook{
  const d=fields(raw,['work','annotator','locked','batch','coverage','labels']);
  requireValue(d.work===desk.work.id,'book-work','标注簿不属于此作品');
  const annotator=ref(d.annotator,'标注人');
  const batch=ref(d.batch,'批次');
  requireValue(typeof d.locked==='boolean'&&d.locked,'book-locked','只能核对双方已锁定的标注文档');
  const book=annotations(desk,{work:d.work,coverage:d.coverage,labels:d.labels});
  return {work:d.work,annotator,locked:true,batch,coverage:book.coverage,labels:book.labels};
}

function captionText(desk:Desk,range:CaptionRange){
  const cue=desk.work.scenes.find(s=>s.id===range.scene)!.cues.find(c=>c.id===range.cue)!;
  return cue.text;
}

export function captionDigest(desk:Desk,range:CaptionRange){
  const cue=desk.work.scenes.find(s=>s.id===range.scene)!.cues.find(c=>c.id===range.cue)!;
  return digest({scene:range.scene,cue:range.cue,text:cue.text});
}

function candidateScore(left:Label,right:Label){
  const identitySame=identityKey(left)===identityKey(right);
  const factSame=factKey(left)===factKey(right);
  const spanSame=sameCaption(left,right);
  const overlap=Math.min(left.span.end,right.span.end)-Math.max(left.span.start,right.span.start);
  // 层级：完全一致 > 同关系仅立场/跨度不同 > 同关系跨度不同 > 相交但关系不同；再按重叠长度决胜
  const tier=factSame&&spanSame?0:identitySame?1:2;
  return {tier,overlap,identitySame,factSame,spanSame};
}

function pairReason(left:Label,right:Label):DisputeReason|AmbiguousReason{
  if (left.kind!==right.kind) return 'relation';
  if (left.subject!==right.subject) return 'subject';
  if (left.object!==right.object) return 'object';
  if (left.year!==right.year) return 'year';
  if (left.view!==right.view) return 'stance';
  return 'span-only';
}

function overlapSpan(desk:Desk,left:Label,right:Label){
  if (!intersects(left,right)) return null;
  const start=Math.max(left.span.start,right.span.start);
  const end=Math.min(left.span.end,right.span.end);
  const body=captionText(desk,left);
  return {start,end,quote:body.slice(start,end)};
}

function isFullyCovered(range:CaptionRange,coverage:CaptionRange[]){
  return coverage.some(c=>within(c,range));
}

// 按字幕把双方覆盖切成原子区间，准确表达共同检查的交集与仅单方检查的部分
function mergeGaps(left:CaptionRange[],right:CaptionRange[]):GapRange[]{
  const byCue=new Map<string,CaptionRange[]>();
  const place=(range:CaptionRange)=>{
    const key=[range.scene,range.cue].join('/');
    const list=byCue.get(key)??[];
    list.push(range);
    byCue.set(key,list);
  };
  left.forEach(place);right.forEach(place);
  const out:GapRange[]=[];
  for (const [key,ranges] of byCue){
    const [scene,cue]=key.split('/');
    const points=[...new Set(ranges.flatMap(r=>[r.span.start,r.span.end]))].sort((a,b)=>a-b);
    for (let i=0;i<points.length-1;i++){
      const start=points[i];const end=points[i+1];
      if (start===end) continue;
      const coveredBy:Side[]=[];
      if (left.some(r=>r.scene===scene&&r.cue===cue&&r.span.start<=start&&end<=r.span.end)) coveredBy.push('left');
      if (right.some(r=>r.scene===scene&&r.cue===cue&&r.span.start<=start&&end<=r.span.end)) coveredBy.push('right');
      if (coveredBy.length) out.push({scene,cue,span:{start,end,quote:''},coveredBy});
    }
  }
  return out.sort((a,b)=>ordered(a.scene,b.scene)||ordered(a.cue,b.cue)||a.span.start-b.span.start);
}

function bookFingerprint(book:DualBook){
  return digest({work:book.work,annotator:book.annotator,batch:book.batch,
    coverage:book.coverage,labels:book.labels});
}

export function buildChecklist(desk:Desk,leftRaw:unknown,rightRaw:unknown,query:unknown):ReconcileChecklist{
  const input=fields(query,['batch']);
  const batch=ref(input.batch,'批次');
  const left=readBook(desk,leftRaw);
  const right=readBook(desk,rightRaw);
  requireValue(left.work===right.work,'book-work','两份标注簿必须属于同一作品');
  requireValue(left.batch===batch&&right.batch===batch,'book-batch','标注簿批次与核对登记不一致');
  requireValue(left.annotator!==right.annotator,'book-annotator','双标必须来自两位不同标注人');

  // 贪心一对一配对：同字幕且选区相交才可成为候选，先按层级再按重叠长度排序
  interface Edge {l:Label;r:Label;score:ReturnType<typeof candidateScore>}
  const edges=new Map<string,Edge[]>();
  for (const l of left.labels){
    for (const r of right.labels){
      if (l.scene!==r.scene||l.cue!==r.cue||!intersects(l,r)) continue;
      const score=candidateScore(l,r);
      const list=edges.get(l.id)??[];
      list.push({l,r,score});
      edges.set(l.id,list);
    }
  }
  const orderedEdges=[...edges.values()].flat().sort((a,b)=>
    a.score.tier-b.score.tier||b.score.overlap-a.score.overlap||
    ordered(a.l.id,b.l.id)||ordered(a.r.id,b.r.id));

  const pairedLeft=new Set<string>();
  const pairedRight=new Set<string>();
  const pairs:Edge[]=[];
  for (const edge of orderedEdges){
    if (pairedLeft.has(edge.l.id)||pairedRight.has(edge.r.id)) continue;
    pairedLeft.add(edge.l.id);
    pairedRight.add(edge.r.id);
    pairs.push(edge);
  }

  const items:ReconcileItem[]=[];
  const counts:Record<DualCategory,number>={agreed:0,disputed:0,single:0,ambiguous:0};
  for (const {l,r,score} of pairs){
    const base={scene:l.scene,cue:l.cue,left:l,right:r,overlap:overlapSpan(desk,l,r)};
    if (score.factSame){
      items.push({id:'pair-'+l.id+'-'+r.id,category:'agreed',reason:score.spanSame?null:'span-only',...base} as PairReconcile);
    } else if (score.identitySame){
      items.push({id:'pair-'+l.id+'-'+r.id,category:'disputed',reason:pairReason(l,r),...base});
    } else {
      items.push({id:'pair-'+l.id+'-'+r.id,category:'ambiguous',reason:pairReason(l,r),...base});
    }
    counts[items.at(-1)!.category]++;
  }

  const singles:SingleReconcile[]=[];
  for (const label of left.labels){
    if (pairedLeft.has(label.id)) continue;
    const otherCoverage=right.coverage.filter(c=>c.scene===label.scene&&c.cue===label.cue&&intersects(c,label));
    const fully=isFullyCovered(label,right.coverage);
    singles.push({id:'single-l-'+label.id,category:'single',side:'left',
      reason:fully?'other-fully-checked':'other-not-checked',label,
      otherCoverage:otherCoverage.at(0)??null});
  }
  for (const label of right.labels){
    if (pairedRight.has(label.id)) continue;
    const otherCoverage=left.coverage.filter(c=>c.scene===label.scene&&c.cue===label.cue&&intersects(c,label));
    const fully=isFullyCovered(label,left.coverage);
    singles.push({id:'single-r-'+label.id,category:'single',side:'right',
      reason:fully?'other-fully-checked':'other-not-checked',label,
      otherCoverage:otherCoverage.at(0)??null});
  }
  singles.sort((a,b)=>ordered(a.id,b.id));
  for (const row of singles){
    items.push(row);
    counts.single++;
  }

  const gaps=mergeGaps(left.coverage,right.coverage)
    .map(g=>({...g,span:{...g.span,quote:captionText(desk,g).slice(g.span.start,g.span.end)}}));
  const shared=gaps.filter(g=>g.coveredBy.length===2).length;
  const captionDigests:Record<string,string>={};
  for (const g of gaps){
    captionDigests[captionKey(g)]=captionDigest(desk,g);
  }

  const body:Omit<ReconcileChecklist,'fingerprint'>={
    work:desk.work.id,batch,leftAnnotator:left.annotator,rightAnnotator:right.annotator,
    leftFingerprint:bookFingerprint(left),rightFingerprint:bookFingerprint(right),
    captionDigests,items,counts,
    coverage:{left:left.coverage.length,right:right.coverage.length,shared},gaps
  };
  return {...body,fingerprint:digest(body)};
}
