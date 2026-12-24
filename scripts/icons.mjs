import {writeFileSync} from 'node:fs'
import {deflateSync,crc32} from 'node:zlib'
function integer(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(type,data){
  const body=Buffer.concat([Buffer.from(type),data])
  return Buffer.concat([integer(data.length),body,integer(crc32(body))])
}
function icon(n){
  const buf=Buffer.alloc((4*n+1)*n)
  const line=(x,y,a,b,c,d)=>Math.hypot(x-(a+(b-a)*Math.min(1,Math.max(0,(x-a)/(b-a)))),
     y-(d+(c-d)*(0.5+0.5*Math.cos(Math.PI*Math.min(1,Math.max(0,(x-a)/(b-a)))))))<2.5
  for(let i=0;i<n*n;i++){
    let sums=[0,0,0,0]
    for(let j=0;j<16;j++){
      const x=((i%n)+(j%4+0.5)/4)*40/n,y=(Math.floor(i/n)+(Math.floor(j/4)+0.5)/4)*40/n
      if(Math.hypot(Math.max(0,Math.abs(x-20)-10),Math.max(0,Math.abs(y-20)-10))>10)continue
      const rgb=Math.hypot(x-31,y-8)<3.2?[255,137,83]:
        (line(x,y,7,21,21,8)||line(x,y,8,29,29,16)||line(x,y,19,33,33,23))?[255,251,239]:[8,77,70]
      rgb.forEach((v,k)=>sums[k]+=v)
      sums[3]++
    }
    const off=Math.floor(i/n)+1+i*4
    for(let k=0;k<3;k++)buf[off+k]=Math.round(sums[k]/(sums[3]||1))
    buf[off+3]=Math.round(sums[3]*255/16)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([integer(n),integer(n),Buffer.from([8,6,0,0,0])])),chunk('IDAT',deflateSync(buf)),chunk('IEND',Buffer.alloc(0))])
}
export function icons(){
  const result={}
  for(const size of [16,32,48,128]){
    result[size]='icon'+size+'.png'
    writeFileSync('dist/extension/'+result[size],icon(size))
  }
  writeFileSync('dist/web/icon32.png',icon(32))
  const png=icon(256),head=Buffer.from('00000100010000000000010020000000000016000000','hex')
  head.writeUInt32LE(png.length,14)
  writeFileSync('dist/desktop/icon.ico',Buffer.concat([head,png]))
  return result
}
