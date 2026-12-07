import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dualWork,leftSpec,rightSpec,book,dualQuery,dualBatch} from './dual-fixture.js';
import {prepare} from '../src/review/desk.js';

function exercise(directory:string){
  const file=(name:string)=>join(directory,name+'.json');
  const write=(name:string,body:unknown)=>writeFileSync(file(name),JSON.stringify(body),'utf8');
  const read=(name:string)=>JSON.parse(readFileSync(file(name),'utf8'));
  const run=(command:string,args:string[],output:string)=>{
    const receipt=execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file),'--out',file(output)],
      {encoding:'utf8'});
    assert.equal(JSON.parse(receipt).created,true);
    return read(output);
  };
  const runView=(command:string,args:string[])=>
    JSON.parse(execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file)],{encoding:'utf8'}));

  const work=dualWork();
  const desk=prepare(work);
  write('work',work);
  write('desk',desk);
  write('left',book(work,leftSpec()));
  write('right',book(work,rightSpec()));
  write('query',dualQuery);

  // 1) 从两份锁定标注生成核对清单，四类条目齐全且保留双方原文坐标
  const checklist=run('dual-checklist',['desk','left','right','query'],'checklist');
  assert.deepEqual(checklist.counts,{agreed:2,disputed:1,single:2,ambiguous:1});
  const c1=checklist.items.find((i:{id:string})=>i.id.includes('L1'));
  assert.equal(c1.left.span.quote,'阮岑出任校历使');
  assert.equal(c1.right.span.quote,'出任校历使');

  // 2) 审核裁定：pair 项采用乙坐标；single/ambiguous 判不足
  const entries=checklist.items.map((item:{category:string;id:string;right?:{scene:string;cue:string;span:unknown;kind:string;subject:string;object:string;year:number;view:string}})=>
    item.category==='single'||item.category==='ambiguous'
      ?{item:item.id,decision:'insufficient',relation:null,span:null,note:'暂不计入'}
      :{item:item.id,decision:'adopt',
        relation:{kind:item.right!.kind,subject:item.right!.subject,object:item.right!.object,
          year:item.right!.year,view:item.right!.view},
        span:{scene:item.right!.scene,cue:item.right!.cue,span:item.right!.span},note:'采乙'});
  write('adjudication',{work:checklist.work,batch:checklist.batch,reviewer:'auditor',
    checklistFingerprint:checklist.fingerprint,entries});
  const ledger=run('dual-adjudicate',['desk','checklist','adjudication'],'ledger');

  // 3) 指标：单方未检查不算抽错，错误人物不因宽重叠算对
  const report=runView('dual-measure',['desk','checklist','ledger']);
  assert.equal(report.gold.total,3);
  assert.equal(report.predictions.outsideBothCoverage,2);
  assert.equal(report.metrics.precision,0.75);
  assert.equal(report.metrics.recall,1);
  assert.equal(report.excluded.byReason['ambiguous-identity'],1);
  assert.equal(report.excluded.byReason['not-both-checked'],2);

  // 4) 补标：乙补 c6 后，旧的 single 裁定重开，其余旧裁定保留
  const supplemented=rightSpec();
  supplemented.coverage.push({scene:'expl',cue:'c6',start:0,end:10});
  supplemented.labels.push(
    {id:'R5',scene:'expl',cue:'c6',start:0,end:10,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'});
  write('right-supp',book(work,supplemented));
  const supplementReport=runView('dual-supplement',
    ['desk','desk','left','right-supp','query','checklist','ledger']);
  assert.equal(supplementReport.reopened.length,1);
  assert.ok(supplementReport.reopened[0].changed.includes('right-label'));
  assert.equal(supplementReport.retained.length,ledger.entries.length-1);

  console.log(JSON.stringify({ok:true,batch:dualBatch,counts:checklist.counts,
    gold:report.gold.total,precision:report.metrics.precision,recall:report.metrics.recall,
    excluded:report.excluded.count,reopened:supplementReport.reopened.length,
    retained:supplementReport.retained.length}));
}
const directory=mkdtempSync(join(tmpdir(),'period-dual-'));
try {
  exercise(directory);
} finally {
  rmSync(directory,{recursive:true,force:true});
}
