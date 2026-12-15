const path={
 grid:'M3 3h7v7H3z M3 14h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z',
 db:'M3.5 5.5c0-4.7 17-4.7 17 0s-17 4.7-17 0v13c0 4.5 17 4.5 17 0v-13M3.5 12c0 4.5 17 4.5 17 0',
 history:'M3 11a9 9 0 1 1 2.45 7.2M3 4.5V11h6 M12 7v5l3 2',
 book:'M12 6q-4-3-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
 expand:'M3 9V4h5 M16 4h5v5 M3 15v5h5 M16 20h5v-5',
 shrink:'M8 4v5H3 M16 4v5h5 M3 15h5v5 M16 20v-5h5',
 reset:'M3 10a9 9 0 1 1 2 8 M3 4v6h6',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 tune:'M3 6h4m4 0h10 M3 12h11m4 0h3M3 18h6m4 0h8M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M9 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2z M4 17l5-5 4 4 3-3 5 5 M13.5 8.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',
 text:'M14 2H5v20h14V7zM14 2v6h5 M9 12h6m-6 4h6',
 box:'m12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10M7.5 4.5l9 5',
 layers:'m12 2 10 5-10 5L2 7z M2 12l10 5 10-5 M2 17l10 5 10-5',
 chevron:'m6 9 6 6 6-6',
 shield:'M12 2 3.5 5.5v6q0 6 8.5 10.5 8.5-4.5 8.5-10.5v-6z M8.5 12l2.5 2.5 5-5',
 flask:'M8 3h8 M10 3v6L3.7 19.2Q3 21 5 21h14q2 0 1.3-1.8L14 9V3 M7 14h10',
 check:'m5 12 4 4 10-10',
 verified:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M7.7 12l3 3 5.9-6',
 cross:'M6 6l12 12M6 18 18 6',
 play:'M6 4q0-2 2-1l12 8q1.5 1 0 2L8 21q-2 1-2-1z',
 scan:'M3 8V5q0-2 2-2h3 M16 3h3q2 0 2 2v3 M3 16v3q0 2 2 2h3 M16 21h3q2 0 2-2v-3 M7 7h10v10H7z',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5M12 7.5v.1',
 chart:'M3 3v18h18 M8 16v-5M13 16V5M18 16V8',
 flow:'M2 3h7v6H2zM15 15h7v6h-7zM2 15h7v6H2z M9 6h6q4 0 4 4v5 M5.5 9v6',
 chat:'M20 3H4Q2 3 2 5v12q0 2 2 2h3v3l5-3h8q2 0 2-2V5q0-2-2-2zM7 9h10M7 13h6',
 search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M16 16l5 5',
 swap:'M3 8h17l-5-5M21 16H4l5 5',
 trend:'M3 6l6 6 4-4 8 9m-6 0h6v-6',
 equal:'M5 9h14M5 15h14',
 alert:'M12 8v4m0 4v.1 M10 4 2 19q-.5 2 2 2h16q2 0 2-2L14 4q-2-3-4 0z',
 code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
 plus:'M12 4v16M4 12h16',
 chip:'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
}
export const ico=(name,size=18)=>'<svg class="icon" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="'+(name==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path[name]+'"/></svg>'
export function cubes(){
 let out=''
 for(let z=0;z<3;z++)for(let a=0;a<3;a++)for(let b=0;b<3;b++){
 const x=77+(a-b)*19,y=62+(a+b)*10.4-z*21
 let t=(z===2&&a===1&&b===1)||(a===2&&b===1&&z===1)||(b===2&&a===1&&z===1)
 out+='<g transform="translate('+x+' '+y+')" stroke="white" stroke-width=".9" stroke-linejoin="round"><path d="M0 0l18 10-18 10-18-10Z" fill="'+(t?'var(--deep)':'var(--light)')+'"/><path d="M-18 10 0 20v20l-18-10Z" fill="'+(t?'var(--strong)':'var(--mid)')+'"/><path d="M18 10 0 20v20l18-10Z" fill="'+(t?'var(--strong)':'var(--deep)')+'"/></g>'
 }
 return '<svg class="cubes" viewBox="0 0 155 150" aria-hidden="true"><g stroke="var(--mid)" stroke-width=".8" fill="none" opacity=".8"><path d="m1 111 77 41 77-41M1 94l77 41 77-41M1 77l77 41 77-41M1 60l77 41 77-41M1 43l77 41 77-41M1 111l77-41 77 41M1 94l77-41 77 41M1 77l77-41 77 41M1 60l77-41 77 41M1 43 78 2l77 41" stroke-dasharray="3 3"/></g>'+out+'</svg>'
}
