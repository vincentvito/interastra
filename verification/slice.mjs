// Copy whole JPL records. Keep the original coverage bounds because the
// simulation uses those dates to blend its long-range model at the edges.
export function sliceOrbits(bytes,from,until){
  const source=Buffer.from(bytes),shift=946728000
  const header=new Float64Array(bytes.slice(0,8*(4+9*16)))
  if(header[0]!==440||header[3]!==16)throw Error('Unknown orbital data format')
  // Include a day at each boundary for UTC → TDB and interpolation.
  const low=from-shift-86400,high=until-shift+86400
  if(!(from<until)||!(low>=header[1]&&high<=header[2]))
    throw Error('Check build year and update the shared JPL series')
  const chunks=[Buffer.from(header.buffer)]
  let cursor=header.byteLength
  for(let i=4;i<header.length;i+=9){
    const [,,start,step,order,count,width,,offset]=header.subarray(i,i+9)
    const a=Math.floor((low-start)/step),b=Math.ceil((high-start)/step)
    if(a<0||b>count)throw Error('Incomplete orbital data')
    const stride=order*3*width
    const records=source.subarray(offset+a*stride,offset+b*stride)
    const pad=(8-records.length%8)%8
    chunks.push(records,Buffer.alloc(pad))
    header[i+2]=start+a*step
    header[i+5]=b-a
    header[i+8]=cursor
    cursor+=records.length+pad
  }
  return Buffer.concat(chunks)
}
