import type {Work} from '../src/model.js';
import {span} from '../src/project.js';
import type {CaptionRange,Label} from '../src/quality/labels.js';

export const dualTexts={
  c1:'阮岑出任校历使。',
  c2:'阮岑是否出任校历使？',
  c3:'青曦二年，阮岑抵达榆渡。',
  w1:'阮馆主抵达梧署。',
  c6:'于是，阮岑出任校历使。',
  d1:'臣阮岑恳请出任校历使。'
};

export function dualWork():Work{
  return {
    id:'dual-drama',
    entities:[
      {id:'ruan',kind:'person',name:'阮岑',aliases:[{word:'阮馆主',from:820,through:822}]},
      {id:'qiao',kind:'person',name:'阮峤',aliases:[{word:'阮馆主',from:823,through:830}]},
      {id:'office',kind:'office',name:'校历使',aliases:[]},
      {id:'ferry',kind:'place',name:'榆渡',aliases:[]},
      {id:'hall',kind:'place',name:'梧署',aliases:[]},
      {id:'rod',kind:'object',name:'青纹筹',aliases:[]}
    ],
    years:[{name:'青曦',first:820,last:830}],
    sources:[{id:'journal',edition:'copy-one',credit:'拟造《校历簿》甲叶',kind:'primary',text:'录事一段。'}],
    attestations:[],
    scenes:[
      {id:'expl',title:'史料说明',style:'explanation',anchorYear:820,cues:[
        {id:'c1',at:0,ends:1200,form:'note',speaker:null,text:dualTexts.c1},
        {id:'c2',at:2000,ends:3200,form:'note',speaker:null,text:dualTexts.c2},
        {id:'c3',at:4000,ends:5200,form:'note',speaker:null,text:dualTexts.c3},
        {id:'c6',at:8000,ends:9200,form:'note',speaker:null,text:dualTexts.c6}
      ]},
      {id:'later',title:'三年说明',style:'explanation',anchorYear:823,cues:[
        {id:'w1',at:0,ends:1200,form:'note',speaker:null,text:dualTexts.w1}
      ]},
      {id:'drama',title:'戏剧情景',style:'drama',anchorYear:820,cues:[
        {id:'d1',at:10000,ends:11200,form:'dialogue',speaker:'ruan',text:dualTexts.d1}
      ]}
    ]
  };
}

export interface LabelSpec {
  id:string;scene:string;cue:string;start:number;end:number;
  kind:Label['kind'];subject:string;object:string;year:number;view:Label['view'];
}
export interface BookSpec {
  annotator:string;
  coverage:Array<{scene:string;cue:string;start:number;end:number}>;
  labels:LabelSpec[];
}

function cueText(work:Work,scene:string,cue:string){
  return work.scenes.find(s=>s.id===scene)!.cues.find(c=>c.id===cue)!.text;
}
export function book(work:Work,spec:BookSpec,batch='batch-dual-1',locked=true){
  const coverage:CaptionRange[]=spec.coverage.map(c=>({
    scene:c.scene,cue:c.cue,span:span(cueText(work,c.scene,c.cue),c.start,c.end)
  }));
  const labels=spec.labels.map(l=>{
    const body=cueText(work,l.scene,l.cue);
    return {id:l.id,
      caption:{scene:l.scene,cue:l.cue,span:span(body,l.start,l.end)},
      kind:l.kind,subject:l.subject,object:l.object,year:l.year,view:l.view};
  });
  return {work:work.id,annotator:spec.annotator,locked,batch,coverage,labels};
}

// 甲：宽选区（c1 取整句，c6 含衔接词整句）
export function leftSpec():BookSpec{
  return {
    annotator:'editor-jia',
    coverage:[
      {scene:'expl',cue:'c1',start:0,end:7},
      {scene:'expl',cue:'c2',start:0,end:9},
      {scene:'expl',cue:'c3',start:0,end:11},
      {scene:'later',cue:'w1',start:0,end:7},
      {scene:'expl',cue:'c6',start:0,end:10},
      {scene:'drama',cue:'d1',start:0,end:10}
    ],
    labels:[
      {id:'L1',scene:'expl',cue:'c1',start:0,end:7,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
      {id:'L2',scene:'expl',cue:'c2',start:0,end:9,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
      {id:'L3',scene:'expl',cue:'c3',start:0,end:11,kind:'presence',subject:'ruan',object:'ferry',year:821,view:'asserted'},
      {id:'L4',scene:'later',cue:'w1',start:0,end:7,kind:'presence',subject:'ruan',object:'hall',year:823,view:'asserted'},
      {id:'L5',scene:'expl',cue:'c6',start:0,end:10,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
      {id:'L6',scene:'drama',cue:'d1',start:0,end:10,kind:'appointment',subject:'ruan',object:'office',year:820,view:'fiction'}
    ]
  };
}

// 乙：只选动作与对象的窄选区（c1 窄范围被甲包含）；对发问判断不同
export function rightSpec():BookSpec{
  return {
    annotator:'editor-yi',
    coverage:[
      {scene:'expl',cue:'c1',start:2,end:7},
      {scene:'expl',cue:'c2',start:0,end:9},
      {scene:'expl',cue:'c3',start:0,end:11},
      {scene:'later',cue:'w1',start:0,end:7}
      // c6、d1 乙未检查
    ],
    labels:[
      {id:'R1',scene:'expl',cue:'c1',start:2,end:7,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
      {id:'R2',scene:'expl',cue:'c2',start:0,end:9,kind:'appointment',subject:'ruan',object:'office',year:820,view:'question'},
      {id:'R3',scene:'expl',cue:'c3',start:0,end:11,kind:'presence',subject:'ruan',object:'ferry',year:821,view:'asserted'},
      {id:'R4',scene:'later',cue:'w1',start:0,end:7,kind:'presence',subject:'qiao',object:'hall',year:823,view:'asserted'}
    ]
  };
}

export const dualBatch='batch-dual-1';
export const dualQuery={batch:dualBatch};
