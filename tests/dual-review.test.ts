import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare} from '../src/review/desk.js';
import {Fault} from '../src/value.js';
import {buildChecklist,type ReconcileChecklist,type ReconcileItem} from '../src/quality/dual.js';
import {adjudicate,dualMeasure,supplement} from '../src/quality/adjudicate.js';
import {book,dualQuery,dualWork,leftSpec,rightSpec,dualTexts} from './dual-fixture.js';
import {span} from '../src/project.js';

function setup(){
  const work=dualWork();
  const desk=prepare(work);
  const left=book(work,leftSpec());
  const right=book(work,rightSpec());
  const checklist=buildChecklist(desk,left,right,dualQuery);
  return {work,desk,left,right,checklist};
}
function cueOf(item:ReconcileItem){
  return item.category==='single'?item.label.cue:item.cue;
}
function find(checklist:ReconcileChecklist,cue:string):ReconcileItem{
  const rows=checklist.items.filter(i=>cueOf(i)===cue);
  assert.equal(rows.length,1,'expected one item for cue '+cue);
  return rows[0];
}

test('锁定与批次：只接受两位不同标注人已锁定的同批次标注簿',()=>{
  const {desk,left,right}=setup();
  assert.throws(()=>buildChecklist(desk,{...left,locked:false},right,dualQuery),
    (e:Fault)=>e.code==='book-locked');
  assert.throws(()=>buildChecklist(desk,left,right,{batch:'other-batch'}),
    (e:Fault)=>e.code==='book-batch');
  assert.throws(()=>buildChecklist(desk,left,{...right,annotator:left.annotator},dualQuery),
    (e:Fault)=>e.code==='book-annotator');
});

test('一致但边界轻微不同：同事实五要素相同，仅跨度不同，归 agreed 且保留双方坐标',()=>{
  const {checklist}=setup();
  const item=find(checklist,'c1');
  assert.equal(item.category,'agreed');
  if (item.category!=='agreed') throw new Error('narrow');
  assert.equal(item.reason,'span-only');
  assert.equal(item.left.span.quote,'阮岑出任校历使');
  assert.equal(item.right.span.quote,'出任校历使');
  assert.equal(item.overlap?.quote,'出任校历使');
});

test('完全同坐标同事实：agreed 且 reason 为 null',()=>{
  const {checklist}=setup();
  const item=find(checklist,'c3');
  assert.equal(item.category,'agreed');
  if (item.category!=='agreed') throw new Error('narrow');
  assert.equal(item.reason,null);
});

test('两边都查到但事实判断不同：是否发问归 disputed 并指出 stance',()=>{
  const {checklist}=setup();
  const item=find(checklist,'c2');
  assert.equal(item.category,'disputed');
  if (item.category!=='disputed') throw new Error('narrow');
  assert.equal(item.reason,'stance');
  assert.equal(item.left.view,'asserted');
  assert.equal(item.right.view,'question');
});

test('选区相交但人物不同：归 ambiguous，不用宽重叠把错误人物当成同一事实',()=>{
  const {checklist}=setup();
  const item=find(checklist,'w1');
  assert.equal(item.category,'ambiguous');
  if (item.category!=='ambiguous') throw new Error('narrow');
  assert.equal(item.reason,'subject');
  assert.notEqual(item.left.subject,item.right.subject);
});

test('只被一人检查：区分对方完全检查过与对方未检查，并统计覆盖空档',()=>{
  const {checklist}=setup();
  const items=checklist.items.filter(i=>i.category==='single');
  const c6=items.find(i=>i.label.cue==='c6')!;
  const d1=items.find(i=>i.label.cue==='d1')!;
  assert.ok(c6&&d1);
  assert.equal(c6.reason,'other-not-checked');
  assert.equal(c6.side,'left');
  assert.equal(d1.reason,'other-not-checked');
  assert.equal(checklist.counts.single,2);
  // 覆盖空档：c6、d1 仅 left 覆盖
  const c6gaps=checklist.gaps.filter(g=>g.cue==='c6');
  assert.ok(c6gaps.every(g=>g.coveredBy.length===1&&g.coveredBy[0]==='left'));
});

test('清单计数与覆盖汇总自洽：共同覆盖按字幕原子交集统计',()=>{
  const {checklist}=setup();
  assert.deepEqual(checklist.counts,{agreed:2,disputed:1,single:2,ambiguous:1});
  assert.equal(checklist.coverage.left,6);
  assert.equal(checklist.coverage.right,4);
  // c1 原子交集 1 段，c2/c3/w1 各 1 段
  assert.equal(checklist.coverage.shared,4);
  const c1=checklist.gaps.filter(g=>g.cue==='c1').map(g=>[g.span.start,g.span.end,g.coveredBy.join('+')]);
  assert.deepEqual(c1,[[0,2,'left'],[2,7,'left+right']]);
});

test('审核裁定：可逐条采用双方之一的关系与原坐标，或判文本不足',()=>{
  const {desk,checklist}=setup();
  const c1=find(checklist,'c1');
  const w1=find(checklist,'w1');
  const ledger=adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:[
      {item:c1.id,decision:'adopt',
        relation:{kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
        span:{scene:'expl',cue:'c1',span:{...span(dualTexts.c1,2,7)}},note:'采用乙的窄跨度'},
      {item:w1.id,decision:'insufficient',relation:null,span:null,note:'别名归属现有文本不足'}
    ]
  });
  assert.equal(ledger.entries.length,2);
  // 不允许新造双方都没标的关系
  assert.throws(()=>adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:[{item:c1.id,decision:'adopt',
      relation:{kind:'appointment',subject:'qiao',object:'office',year:820,view:'asserted'},
      span:{scene:'expl',cue:'c1',span:{...span(dualTexts.c1,2,7)}},note:'造关系'}]
  }),(e:Fault)=>e.code==='adjudicate-relation');
  // 不允许自造坐标
  assert.throws(()=>adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:[{item:c1.id,decision:'adopt',
      relation:{kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
      span:{scene:'expl',cue:'c1',span:{...span(dualTexts.c1,0,4)}},note:'自造坐标'}]
  }),(e:Fault)=>e.code==='adjudicate-span');
  // insufficient 不得带关系或跨度
  assert.throws(()=>adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:[{item:w1.id,decision:'insufficient',
      relation:{kind:'presence',subject:'qiao',object:'hall',year:823,view:'asserted'},
      span:null,note:'错误附带关系'}]
  }),(e:Fault)=>e.code==='adjudicate-insufficient');
});

test('清单指纹变化时拒绝套用旧裁定',()=>{
  const {desk,checklist,work,left}=setup();
  const ledger=adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:[{item:find(checklist,'c3').id,decision:'insufficient',relation:null,span:null,note:'待补'}]
  });
  const changed=rightSpec();
  changed.coverage.push({scene:'expl',cue:'c6',start:0,end:10});
  const next=buildChecklist(desk,left,book(work,changed),dualQuery);
  assert.throws(()=>dualMeasure(desk,next,ledger),(e:Fault)=>e.code==='stale-checklist');
});

function fullLedger(desk:ReturnType<typeof prepare>,checklist:ReconcileChecklist){
  const entries=checklist.items.map(item=>{
    if (item.category==='single'){
      return {item:item.id,decision:'insufficient' as const,relation:null,span:null,note:'单方检查不计入'};
    }
    if (item.category==='ambiguous'){
      return {item:item.id,decision:'insufficient' as const,relation:null,span:null,note:'人物归属不足'};
    }
    const chosen=item.right;
    return {item:item.id,decision:'adopt' as const,
      relation:{kind:chosen.kind,subject:chosen.subject,object:chosen.object,year:chosen.year,view:chosen.view},
      span:{scene:chosen.scene,cue:chosen.cue,span:{...chosen.span}},note:'采用乙坐标'};
  });
  return adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,entries
  });
}

test('指标：只在已裁定且双方实际检查范围内计算，单方未检查不算抽错',()=>{
  const {desk,checklist}=setup();
  const ledger=fullLedger(desk,checklist);
  const report=dualMeasure(desk,checklist,ledger);
  // 金标准仅 c1、c2、c3（w1 insufficient；c6/d1 单方；均排除）
  assert.equal(report.gold.total,3);
  // 完全落在双方共同检查区的预测：c1、c2、c3、w1
  assert.equal(report.predictions.inScope,4);
  // c1、c2、c3 关系五要素一致 → 全部命中（c1 仅跨度不同仍算对）
  assert.equal(report.gold.paired,3);
  // w1 系统抽到 qiao，金标准该条因人物争议判 insufficient，无金标准可匹配 → 多抽
  const w1Extra=report.predictions.extra.find(e=>e.cue==='w1');
  assert.ok(w1Extra);
  assert.equal(w1Extra.reason,'no-gold-overlap');
  // c6、d1 仅一方检查：其预测不进入精确率，也不算抽错
  assert.equal(report.predictions.outsideBothCoverage,2);
  // c1 预测整句比共同区多覆盖了甲单方检查的“阮岑”，标记为跨界但仍在计分范围
  assert.deepEqual(report.predictions.partial.map(p=>p.cue),['c1']);
  // 精确率 3/4，召回 3/3
  assert.equal(report.metrics.precision,0.75);
  assert.equal(report.metrics.recall,1);
  // 仍不能计入的范围与数量：w1 人物争议(ambiguous)，c6/d1 单方未共同检查
  assert.equal(report.excluded.count,3);
  assert.equal(report.excluded.byReason['ambiguous-identity'],1);
  assert.equal(report.excluded.byReason['not-both-checked'],2);
  assert.equal(report.excluded.byReason['insufficient-text'],0);
});

test('双方一致但审核判文本不足：该条计入 insufficient-text，不进入金标准也不罚系统',()=>{
  const {desk,checklist}=setup();
  const c3=find(checklist,'c3');
  const ledger=adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:[
      {item:c3.id,decision:'insufficient',relation:null,span:null,note:'原文不足以确认年份'}
    ]
  });
  const report=dualMeasure(desk,checklist,ledger);
  assert.equal(report.gold.total,0);
  assert.equal(report.excluded.byReason['insufficient-text'],1);
  assert.equal(report.excluded.byReason['pending-adjudication'],checklist.items.length-1);
  // 共同检查区内仍有系统预测，但没有可对照的金标准：精确率为 0，召回因无金标准为 null
  assert.ok(report.predictions.inScope>0);
  assert.equal(report.metrics.precision,0);
  assert.equal(report.metrics.recall,null);
});

test('宽范围重叠不会把错误人物当成正确：错误人物预测在共同区内记为多抽',()=>{
  const work=dualWork();
  const desk=prepare(work);
  const left=book(work,leftSpec());
  // 乙把 w1 也判为 ruan（与甲一致），使该条成为可裁定金标准 ruan
  const rSpec=rightSpec();
  rSpec.labels.find(l=>l.id==='R4')!.subject='ruan';
  const rightBook=book(work,rSpec);
  const checklist=buildChecklist(desk,left,rightBook,dualQuery);
  const w1=find(checklist,'w1');
  assert.equal(w1.category,'agreed');
  const ledger=adjudicate(desk,checklist,{
    work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,
    entries:checklist.items.map(item=>item.category==='single'
      ?{item:item.id,decision:'insufficient' as const,relation:null,span:null,note:'单方'}
      :{item:item.id,decision:'adopt' as const,
        relation:{kind:item.right.kind,subject:item.right.subject,object:item.right.object,
          year:item.right.year,view:item.right.view},
        span:{scene:item.right.scene,cue:item.right.cue,span:{...item.right.span}},note:'采乙'})
  });
  const report=dualMeasure(desk,checklist,ledger);
  // 系统在 w1 抽的是 qiao，与金标准 ruan 选区完全重叠但人物不同 → 不配对
  const w1Miss=report.gold.missed.find(m=>m.item===w1.id);
  assert.ok(w1Miss);
  assert.equal(w1Miss.possible[0].reason,'subject');
  const w1Extra=report.predictions.extra.find(e=>e.cue==='w1');
  assert.ok(w1Extra);
  assert.equal(w1Extra.reason,'subject');
});

test('补标：原标注与引用未变则保留旧裁定；任一方标注或字幕变化才重开',()=>{
  const {desk,work,left,right,checklist}=setup();
  const ledger=fullLedger(desk,checklist);
  // 无变化重新提交：全部保留，无重开、无新增
  const same=supplement(desk,desk,left,right,dualQuery,checklist,ledger);
  assert.equal(same.retained.length,ledger.entries.length);
  assert.equal(same.reopened.length,0);
  assert.equal(same.addedItems.length,0);

  // 乙补标 c6：c6 由 single 变为配对，旧的 insufficient 条目重开
  const supplemented=rightSpec();
  supplemented.coverage.push({scene:'expl',cue:'c6',start:0,end:10});
  supplemented.labels.push(
    {id:'R5',scene:'expl',cue:'c6',start:0,end:10,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'});
  const result=supplement(desk,desk,left,book(work,supplemented),dualQuery,checklist,ledger);
  const reopen=result.reopened.find(r=>r.previous.item===find(checklist,'c6').id);
  assert.ok(reopen);
  assert.ok(reopen.changed.includes('right-label'));
  // 其余条目原标注/引用未变，裁定保留
  assert.equal(result.retained.length,ledger.entries.length-1);
  // 新清单里 c6 现在是 agreed
  const newC6=result.newChecklist.items.find(i=>cueOf(i)==='c6')!;
  assert.equal(newC6.category,'agreed');
  assert.ok(result.addedItems.some(i=>i.id===newC6.id));
});

test('字幕原文变化：即使标注坐标未变也按引用变化重开',()=>{
  const {work,desk,left,right,checklist}=setup();
  const ledger=fullLedger(desk,checklist);
  const changed=dualWork();
  const cue=changed.scenes.find(s=>s.id==='expl')!.cues.find(c=>c.id==='c6')!;
  // 在原标注整句之后追加内容：原 [0,10) 坐标与 quote 仍逐字有效，但字幕引用已变化
  cue.text=dualTexts.c6+'次年另有安排。';
  const desk2=prepare(changed);
  const left2=book(changed,leftSpec());
  const right2=book(changed,rightSpec());
  const result=supplement(desk,desk2,left2,right2,dualQuery,checklist,ledger);
  const reopen=result.reopened.find(r=>r.previous.item===find(checklist,'c6').id);
  assert.ok(reopen);
  assert.ok(reopen.changed.some(c=>c.endsWith('caption')));
  // 标注本身未变，不应报 label 变化
  assert.ok(!reopen.changed.some(c=>c.endsWith('label')));
});

test('单方完全检查过却未标：single 归 other-fully-checked，与未检查区分',()=>{
  const work=dualWork();
  const desk=prepare(work);
  const l=leftSpec();
  const r=rightSpec();
  // 乙覆盖 c6 全句但不打标签
  r.coverage.push({scene:'expl',cue:'c6',start:0,end:10});
  const checklist=buildChecklist(desk,book(work,l),book(work,r),dualQuery);
  const c6=checklist.items.find(i=>i.category==='single'&&i.label.cue==='c6')!;
  assert.equal(c6.reason,'other-fully-checked');
});
