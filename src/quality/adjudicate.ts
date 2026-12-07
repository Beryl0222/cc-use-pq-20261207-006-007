import {digest} from '../fingerprint.js';
import type {Desk} from '../model.js';
import {distinct,fields,label,ref,requireValue,vector,selected} from '../value.js';
import {intersects,within,type CaptionRange,type Label} from './labels.js';
import {buildChecklist,captionDigest,
  type AdjudicationEntry,type AdjudicationLedger,type DualMeasureReport,type Exclusion,
  type GoldItem,type ReconcileChecklist,type ReconcileItem,
  type SupplementResult} from './dual.js';

function isSpan(raw:unknown):raw is CaptionRange['span']{
  if (!raw||typeof raw!=='object') return false;
  const d=raw as Record<string,unknown>;
  return typeof d.start==='number'&&typeof d.end==='number'&&typeof d.quote==='string';
}
export function readChecklist(raw:unknown):ReconcileChecklist{
  const d=fields(raw,['work','batch','leftAnnotator','rightAnnotator','leftFingerprint',
    'rightFingerprint','captionDigests','items','counts','coverage','gaps','fingerprint']);
  requireValue(typeof d.work==='string'&&typeof d.batch==='string'&&typeof d.fingerprint==='string'&&
    Array.isArray(d.items)&&typeof d.counts==='object'&&Array.isArray(d.gaps),
    'checklist-schema','核对清单文件结构不受支持');
  return raw as ReconcileChecklist;
}
export function readLedger(raw:unknown):AdjudicationLedger{
  const d=fields(raw,['work','batch','reviewer','checklistFingerprint','entries','fingerprint']);
  requireValue(typeof d.work==='string'&&typeof d.batch==='string'&&typeof d.reviewer==='string'&&
    typeof d.checklistFingerprint==='string'&&Array.isArray(d.entries)&&typeof d.fingerprint==='string',
    'ledger-schema','审核裁定文件结构不受支持');
  return raw as AdjudicationLedger;
}

const viewChoices=['asserted','fiction','question','hypothesis','negated'] as const;
const kindChoices=['appointment','presence','use'] as const;

function findItem(checklist:ReconcileChecklist,id:string):ReconcileItem{
  const item=checklist.items.find(row=>row.id===id);
  requireValue(item,'adjudicate-item','裁定引用了核对清单中不存在的条目');
  return item;
}

function entryLabels(item:ReconcileItem):Label[]{
  return item.category==='single'?[item.label]:[item.left,item.right];
}

function readEntry(checklist:ReconcileChecklist,raw:unknown):AdjudicationEntry{
  const d=fields(raw,['item','decision','relation','span','note']);
  const item=findItem(checklist,ref(d.item,'核对条目'));
  const decision=selected(d.decision,['adopt','insufficient'],'裁定结果');
  const note=label(d.note,'裁定说明',700);
  if (decision==='insufficient'){
    requireValue(d.relation===null&&d.span===null,'adjudicate-insufficient','现有文本不足以确认时不得附带关系或跨度');
    return {item:item.id,decision:'insufficient',relation:null,span:null,note};
  }
  requireValue(d.relation!==null&&d.span!==null,'adjudicate-adopt','采用裁定必须给出关系和原文跨度');
  const rd=fields(d.relation,['kind','subject','object','year','view']);
  const relation={
    kind:selected(rd.kind,kindChoices,'关系类型'),
    subject:ref(rd.subject,'主体'),
    object:ref(rd.object,'对象'),
    year:typeof rd.year==='number'?rd.year:NaN,
    view:selected(rd.view,viewChoices,'事实性质')
  };
  requireValue(Number.isSafeInteger(relation.year)&&relation.year>=1&&relation.year<=9999,
    'integer','纪年范围错误');
  const labels=entryLabels(item);
  const cue=labels[0];
  requireValue(labels.some(row=>row.kind===relation.kind&&row.subject===relation.subject&&
    row.object===relation.object&&row.year===relation.year&&row.view===relation.view),
    'adjudicate-relation','裁定采用的关系必须来自双方标注之一，不允许新造事实');
  const sd=fields(d.span,['scene','cue','span']);
  requireValue(sd.scene===cue.scene&&sd.cue===cue.cue,'adjudicate-span','裁定跨度必须落在条目所在字幕');
  requireValue(isSpan(sd.span),'adjudicate-span','裁定跨度坐标无效');
  const inner=sd.span;
  const chosen=labels.find(row=>row.scene===sd.scene&&row.cue===sd.cue&&
    row.span.start===inner.start&&row.span.end===inner.end);
  requireValue(chosen,'adjudicate-span','裁定跨度必须原样采用某一方标注的原文坐标');
  return {item:item.id,decision:'adopt',relation,
    span:{scene:chosen.scene,cue:chosen.cue,span:chosen.span},note};
}

export function adjudicate(desk:Desk,checklist:ReconcileChecklist,raw:unknown):AdjudicationLedger{
  const d=fields(raw,['work','batch','reviewer','checklistFingerprint','entries']);
  requireValue(d.work===desk.work.id&&d.work===checklist.work,'book-work','裁定不属于此作品');
  requireValue(d.batch===checklist.batch,'book-batch','裁定批次与核对清单不一致');
  requireValue(d.checklistFingerprint===checklist.fingerprint,'stale-checklist','核对清单已变化，旧裁定不能直接套用');
  const reviewer=ref(d.reviewer,'审核员');
  const entries=distinct(vector(d.entries,1,4000,row=>readEntry(checklist,row)),row=>row.item);
  const listed=new Set(checklist.items.map(row=>row.id));
  requireValue(entries.every(row=>listed.has(row.item)),'adjudicate-item','裁定条目超出核对清单范围');
  const body={work:d.work,batch:d.batch,reviewer,checklistFingerprint:checklist.fingerprint,entries};
  return {...body,fingerprint:digest(body)};
}

function labelFingerprint(row:Label){
  return digest({kind:row.kind,subject:row.subject,object:row.object,year:row.year,view:row.view,
    scene:row.scene,cue:row.cue,span:row.span});
}
function sideFingerprint(desk:Desk,item:ReconcileItem,side:'left'|'right'){
  if (item.category==='single'){
    if (item.side!==side) return null;
    return {label:labelFingerprint(item.label),caption:captionDigest(desk,item.label)};
  }
  const row=side==='left'?item.left:item.right;
  return {label:labelFingerprint(row),caption:captionDigest(desk,row)};
}

export function supplement(previousDesk:Desk,desk:Desk,leftRaw:unknown,rightRaw:unknown,query:unknown,
  previousChecklist:ReconcileChecklist,ledger:AdjudicationLedger):SupplementResult{
  const input=fields(query,['batch']);
  const next=buildChecklist(desk,leftRaw,rightRaw,query);
  requireValue(next.batch===previousChecklist.batch&&next.work===previousChecklist.work,
    'book-batch','补标必须沿用原批次与作品');
  requireValue(ledger.checklistFingerprint===previousChecklist.fingerprint,
    'stale-checklist','旧裁定对应的核对清单与登记不一致');
  const prior=new Map(previousChecklist.items.map(row=>[row.id,row]));
  const current=new Map(next.items.map(row=>[row.id,row]));

  const retained:AdjudicationEntry[]=[];
  const reopened:SupplementResult['reopened']=[];
  for (const entry of ledger.entries){
    const oldItem=prior.get(entry.item);
    const newItem=current.get(entry.item);
    if (!oldItem) continue;
    if (!newItem){
      // 条目编号消失（配对关系改变），视作原引用变化，需要重开
      reopened.push({item:entry.item,changed:['left-label','right-label'],previous:entry});
      continue;
    }
    const changed:SupplementResult['reopened'][number]['changed']=[];
    for (const side of ['left','right'] as const){
      const before=sideFingerprint(previousDesk,oldItem,side);
      const after=sideFingerprint(desk,newItem,side);
      if (!before&&!after) continue;
      if (!before||!after||before.label!==after.label) changed.push((side+'-label') as 'left-label'|'right-label');
      if (!before||!after||before.caption!==after.caption){
        changed.push((side+'-caption') as 'left-caption'|'right-caption');
      }
    }
    if (changed.length) reopened.push({item:entry.item,changed:[...new Set(changed)],previous:entry});
    else retained.push(entry);
  }
  const decided=new Set(ledger.entries.map(row=>row.item));
  const reopenedIds=new Set(reopened.map(open=>open.item));
  const addedItems=next.items.filter(row=>!decided.has(row.id)||reopenedIds.has(row.id));
  const body={work:next.work,batch:next.batch,baseChecklist:previousChecklist.fingerprint,
    newChecklist:next,retained,reopened,addedItems};
  return body;
}

function mismatch(reason:{kind:string;subject:string;object:string;year:number;view:string},
  candidate:Desk['checks'][number]['assertion']){
  const other=candidate;
  if (reason.kind!==other.kind) return 'relation';
  if (reason.subject!==other.subject) return 'subject';
  if (reason.object!==other.object) return 'object';
  if (reason.year!==other.year) return 'year';
  if (reason.view!==other.view) return 'stance';
  return null;
}

export function dualMeasure(desk:Desk,checklist:ReconcileChecklist,ledger:AdjudicationLedger):DualMeasureReport{
  requireValue(ledger.checklistFingerprint===checklist.fingerprint,'stale-checklist','指标只能基于当前核对清单对应的裁定');
  const decisions=new Map(ledger.entries.map(row=>[row.item,row]));

  // 金标准：仅已裁定 adopt，且双方都实际检查过该跨度
  const gold:GoldItem[]=[];
  const excluded:Exclusion[]=[];
  const pushExclusion=(item:string,reason:Exclusion['reason'])=>excluded.push({item,reason});

  for (const item of checklist.items){
    const decision=decisions.get(item.id);
    if (!decision){pushExclusion(item.id,'pending-adjudication');continue;}
    // 选区相交但关系身份不同：即使判不足，也按身份不可确认单列，不与“文本不足”混淆
    if (item.category==='ambiguous'){pushExclusion(item.id,'ambiguous-identity');continue;}
    if (item.category==='single'){
      pushExclusion(item.id,item.reason==='other-not-checked'?'not-both-checked':'single-side-label');
      continue;
    }
    if (decision.decision==='insufficient'){pushExclusion(item.id,'insufficient-text');continue;}
    // agreed / disputed 且已 adopt：确认双方覆盖都包含裁定跨度
    const range=decision.span!;
    const leftCovered=checklist.gaps.some(g=>g.coveredBy.includes('left')&&within(g,range));
    const rightCovered=checklist.gaps.some(g=>g.coveredBy.includes('right')&&within(g,range));
    if (!leftCovered||!rightCovered){pushExclusion(item.id,'not-both-checked');continue;}
    gold.push({item:item.id,relation:decision.relation!,span:range});
  }

  // 候选预测按双方实际共同检查的交集分层：
  // 与共同检查区有交集即纳入精确率（边界轻微不同仍可凭关系一致性命中）；
  // 完全不与共同区相交才视为双方都没检查，不算抽错。
  // straddles 额外标出跨越共同区边界、伸到单方检查区的预测，供审核但不改变口径。
  const sharedRanges=checklist.gaps.filter(g=>g.coveredBy.length===2);
  const oneSidedRanges=checklist.gaps.filter(g=>g.coveredBy.length===1);
  const inScope=[];
  const partial=[];
  let outsideBothCoverage=0;
  for (const check of desk.checks){
    const assertion=check.assertion;
    const refRange:CaptionRange={scene:assertion.scene,cue:assertion.cue,span:assertion.span};
    const touchesShared=sharedRanges.some(g=>intersects(g,refRange));
    if (!touchesShared){outsideBothCoverage++;continue;}
    inScope.push(assertion);
    const straddles=oneSidedRanges.some(g=>intersects(g,refRange))&&
      !sharedRanges.some(g=>within(g,refRange));
    if (straddles) partial.push(assertion);
  }

  // 配对：同字幕选区相交且关系五要素完全一致才算命中。
  // 边界轻微不同（仅跨度差异）仍算命中；只要人物等要素不同，重叠再宽也判不命中。
  const used=new Set<string>();
  const paired:Array<{item:string;prediction:string}>=[];
  const missed:DualMeasureReport['gold']['missed']=[];
  for (const g of gold){
    const possible=inScope.filter(p=>p.scene===g.span.scene&&p.cue===g.span.cue&&
      intersects({scene:p.scene,cue:p.cue,span:p.span},g.span));
    const found=possible.find(p=>!used.has(p.id)&&mismatch(g.relation,p)===null);
    if (found){used.add(found.id);paired.push({item:g.item,prediction:found.id});}
    else{
      missed.push({item:g.item,possible:possible.map(p=>({id:p.id,reason:mismatch(g.relation,p)??'taken'}))});
    }
  }
  const extra=inScope.filter(p=>!used.has(p.id)).map(p=>{
    const near=gold.find(g=>g.span.scene===p.scene&&g.span.cue===p.cue&&
      intersects({scene:p.scene,cue:p.cue,span:p.span},g.span));
    return {id:p.id,scene:p.scene,cue:p.cue,
      reason:near?(mismatch(near.relation,p)??'different-relation'):'no-gold-overlap'};
  });

  const total=gold.length;
  const predicted=inScope.length;
  const correct=paired.length;
  const precision=predicted?correct/predicted:null;
  const recall=total?correct/total:null;
  const f1=precision===null||recall===null?null:precision+recall?2*precision*recall/(precision+recall):0;
  const byReason:Record<Exclusion['reason'],number>={
    'pending-adjudication':0,'insufficient-text':0,'single-side-label':0,
    'ambiguous-identity':0,'not-both-checked':0
  };
  for (const row of excluded) byReason[row.reason]++;

  return {
    work:desk.work.id,batch:checklist.batch,ledger:ledger.fingerprint,
    gold:{total,paired:correct,missed,items:gold},
    predictions:{inScope:predicted,correct,
      extra,
      partial:partial.map(p=>({id:p.id,scene:p.scene,cue:p.cue,span:p.span})),
      outsideBothCoverage},
    metrics:{precision,recall,f1},
    excluded:{count:excluded.length,byReason,items:excluded}
  };
}
