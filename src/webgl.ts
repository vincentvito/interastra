export const PRIMARY_SPACE_GL:WebGLContextAttributes={alpha:false,antialias:true,powerPreference:'high-performance'}
export const FALLBACK_SPACE_GL:WebGLContextAttributes={alpha:false,antialias:false,powerPreference:'default'}
export const PRIMARY_MAP_GL:WebGLContextAttributes={alpha:true,antialias:true,powerPreference:'high-performance'}
export const FALLBACK_MAP_GL:WebGLContextAttributes={alpha:true,antialias:false,powerPreference:'default'}

const failureKey='interastra.gl.failed'
const webviewPattern=/FBAN|FBAV|Instagram|Line\/|MicroMessenger|Twitter|TikTok|BytedanceWebview|;\s*wv\)/i

export type WebGL2Result={
  context:WebGL2RenderingContext|null
  fallback:boolean
  attrs?:WebGLContextAttributes
  eventFired:boolean
  unsupported:boolean
  statusMessage:string
}

type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>

function safeStorage(storage?:StorageLike):StorageLike|undefined{
  if(storage)return storage
  try{return globalThis.sessionStorage}catch{return undefined}
}

export function createWebGL2(
  canvas:HTMLCanvasElement,
  primary:WebGLContextAttributes,
  fallback:WebGLContextAttributes
):WebGL2Result{
  if(typeof WebGL2RenderingContext==='undefined'){
    return {context:null,fallback:false,eventFired:false,unsupported:true,statusMessage:''}
  }
  let eventFired=false,statusMessage=''
  const onError=(event:Event)=>{
    eventFired=true
    const message=(event as WebGLContextEvent).statusMessage
    if(typeof message==='string'&&message)statusMessage=message
  }
  canvas.addEventListener('webglcontextcreationerror',onError)
  try{
    let context:RenderingContext|null=null
    try{context=canvas.getContext('webgl2',primary)}catch{}
    if(context){
      return {context:context as WebGL2RenderingContext,fallback:false,attrs:primary,eventFired,unsupported:false,statusMessage}
    }
    try{context=canvas.getContext('webgl2',fallback)}catch{}
    if(context){
      return {context:context as WebGL2RenderingContext,fallback:true,attrs:fallback,eventFired,unsupported:false,statusMessage}
    }
    return {context:null,fallback:false,eventFired,unsupported:false,statusMessage}
  }finally{
    canvas.removeEventListener('webglcontextcreationerror',onError)
  }
}

let pendingSpace:{canvas:HTMLCanvasElement,context:WebGL2RenderingContext,attrs:WebGLContextAttributes}|undefined

export function rememberSpaceContext(canvas:HTMLCanvasElement,context:WebGL2RenderingContext,attrs:WebGLContextAttributes){
  pendingSpace={canvas,context,attrs}
}

export function takeSpaceContext(canvas:HTMLCanvasElement){
  if(!pendingSpace||pendingSpace.canvas!==canvas)return undefined
  const entry=pendingSpace
  pendingSpace=undefined
  return entry
}

export function graphicsGuidance(ua:string){
  if(webviewPattern.test(ua)){
    return 'Interastra needs WebGL 2, which this in-app browser blocked. Open interastra.online in Safari or Chrome to fly.'
  }
  if(/iPhone|iPad|iPod/i.test(ua)){
    return 'Interastra needs WebGL 2. Open in Safari or Chrome, check Settings → Safari → Advanced or Lockdown Mode, or watch the flight films below.'
  }
  if(/Android/i.test(ua)){
    return 'Interastra needs WebGL 2. Open interastra.online in Chrome or Firefox with hardware acceleration enabled, or watch the flight films below.'
  }
  return 'Interastra needs WebGL 2. Enable hardware acceleration in your browser settings or try Chrome, Safari, or Firefox.'
}

export function resolveGraphicsFailure({
  eventFired=false,
  unsupported=false,
  storage,
  ua=typeof navigator!=='undefined'?navigator.userAgent:''
}:{
  eventFired?:boolean
  unsupported?:boolean
  storage?:StorageLike
  ua?:string
}={}){
  const store=safeStorage(storage)
  let previous:string|null=null
  let storageOk=false
  if(store){
    try{
      previous=store.getItem(failureKey)
      storageOk=true
    }catch{}
  }
  const persistent=unsupported||eventFired||previous==='1'||!storageOk
  if(!persistent&&store){
    try{store.setItem(failureKey,'1')}catch{}
  }
  return {persistent,message:graphicsGuidance(ua)}
}

export function clearGraphicsFailure(storage?:StorageLike){
  const store=safeStorage(storage)
  if(!store)return
  try{store.removeItem(failureKey)}catch{}
}
