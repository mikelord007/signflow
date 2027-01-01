import {mkdirSync,writeFileSync} from 'node:fs'
import {deflateSync,crc32} from 'node:zlib'
function integer(n){const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(type,data){
  const body=Buffer.concat([Buffer.from(type),data])
  return Buffer.concat([integer(data.length),body,integer(crc32(body))])
}
const original={tile:[8,77,70],ink:[255,251,239],dot:[255,137,83]}
const iris={tile:[73,68,189],ink:[255,255,255],dot:[255,173,134]}
function mark(x,y,palette){
  const line=(x,y,a,b,c,d)=>Math.hypot(x-(a+(b-a)*Math.min(1,Math.max(0,(x-a)/(b-a)))),
     y-(d+(c-d)*(0.5+0.5*Math.cos(Math.PI*Math.min(1,Math.max(0,(x-a)/(b-a)))))))<2.5
  if(Math.hypot(x-31,y-8)<3.2)return palette.dot
  if(line(x,y,7,21,21,8)||line(x,y,8,29,29,16)||line(x,y,19,33,33,23))return palette.ink
}
export function icon(n,palette=original){
  const buf=Buffer.alloc((4*n+1)*n)
  for(let i=0;i<n*n;i++){
    let sums=[0,0,0,0]
    for(let j=0;j<16;j++){
      const x=((i%n)+(j%4+0.5)/4)*40/n,y=(Math.floor(i/n)+(Math.floor(j/4)+0.5)/4)*40/n
      if(Math.hypot(Math.max(0,Math.abs(x-20)-10),Math.max(0,Math.abs(y-20)-10))>10)continue
      const rgb=mark(x,y,palette)??palette.tile
      rgb.forEach((v,k)=>sums[k]+=v)
      sums[3]++
    }
    const off=Math.floor(i/n)+1+i*4
    for(let k=0;k<3;k++)buf[off+k]=Math.round(sums[k]/(sums[3]||1))
    buf[off+3]=Math.round(sums[3]*255/16)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([integer(n),integer(n),Buffer.from([8,6,0,0,0])])),chunk('IDAT',deflateSync(buf)),chunk('IEND',Buffer.alloc(0))])
}

export const desktopIcon=size=>icon(size,iris)

// Native sizes for Windows title bars, notification icons and Explorer at common DPI scales.
export function windowsIcon(){
  const sizes=[16,20,24,32,40,48,64,128,256]
  const directory=Buffer.alloc(6+16*sizes.length)
  directory.writeUInt16LE(1,2)
  directory.writeUInt16LE(sizes.length,4)
  let offset=directory.length
  const images=sizes.map((size,i)=>{
    const png=desktopIcon(size),entry=6+16*i
    directory[entry]=directory[entry+1]=size===256?0:size
    directory.writeUInt16LE(1,entry+4)
    directory.writeUInt16LE(32,entry+6)
    directory.writeUInt32LE(png.length,entry+8)
    directory.writeUInt32LE(offset,entry+12)
    offset+=png.length
    return png
  })
  return Buffer.concat([directory,...images])
}

// NSIS uses bottom-up 24-bit BMPs with DWORD-aligned rows.
function bitmap(width,height,pixel){
  const stride=(width*3+3)&~3
  const bmp=Buffer.alloc(54+stride*height)
  bmp.write('BM')
  bmp.writeUInt32LE(bmp.length,2)
  bmp.writeUInt32LE(54,10)
  bmp.writeUInt32LE(40,14)
  bmp.writeUInt32LE(width,18)
  bmp.writeUInt32LE(height,22)
  bmp.writeUInt16LE(1,26)
  bmp.writeUInt16LE(24,28)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const offset=54+(height-1-y)*stride+x*3
    const sums=[0,0,0]
    for(let j=0;j<16;j++){
      const rgb=pixel(x+(j%4+.5)/4,y+(Math.floor(j/4)+.5)/4)
      for(let c=0;c<3;c++)sums[c]+=rgb[c]
    }
    for(let c=0;c<3;c++)bmp[offset+2-c]=Math.round(sums[c]/16)
  }
  return bmp
}

export function installerArt(){
  const night=[36,36,86]
  const side=bitmap(164,314,(x,y)=>{
    const logo=mark((x-82)/2.6+20,(y-108)/2.6+20,iris)
    if(logo)return logo
    const wave=y-246-40*Math.cos(Math.PI*(x-5)/164)
    const light=Math.abs(wave)<5||Math.abs(wave-24)<5||Math.abs(wave-48)<5
    return iris.tile.map((v,i)=>v+(night[i]-v)*y/314+(light?22:0))
  })
  const header=bitmap(150,57,(x,y)=>mark(x-96,y-8, {ink:iris.tile,dot:[236,113,62]})??iris.ink)
  return {side,header}
}

export function icons(){
  writeFileSync('dist/web/icon32.png',desktopIcon(32))
  writeFileSync('dist/desktop/icon.ico',windowsIcon())
  mkdirSync('dist/windows',{recursive:true})
  const {side,header}=installerArt()
  writeFileSync('dist/windows/wizard.bmp',side)
  writeFileSync('dist/windows/header.bmp',header)
}
