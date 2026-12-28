export function validateFile(file){
  if(!file.size || file.size>2097152)throw new Error('Choose a nonempty file up to 2 MB.')
  if(!/\.(docx|xlsx|zip|pdf|txt|log|md|csv|json|js|jsx|ts|tsx|css|html|py|sql|ya?ml|xml|java|go|rs|sh|php|c|cpp|rb)$/i.test(file.name)){
    throw new Error('Choose a document, workbook, ZIP, text or source file.')
  }
}

async function pdfText(file){
  const pdf=await import('./pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.mjs',import.meta.url).href
  const task=pdf.getDocument({data:await file.arrayBuffer(),isOffscreenCanvasSupported:false,useWasm:false})
  const passwordRequired=new Promise((_,reject)=>{
    task.onPassword=()=>reject(new Error('Unlock the PDF first.'))
  })
  try{
    const doc=await Promise.race([task.promise,passwordRequired])
    let text=''
    for(let n=1;n<=Math.min(doc.numPages,25) && text.length<48000;n++){
      const page=await doc.getPage(n)
      const content=await page.getTextContent()
      text+=content.items.map(item=>item.str).join(' ')+'\n'
      page.cleanup()
    }
    return text.slice(0,48000)
  }finally{await task.destroy()}
}

export async function encodeFile(file){
  validateFile(file)
  const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.onerror=()=>reject(new Error('Could not open this file. Choose it again.'))
    reader.readAsDataURL(file)
  })
  const result={name:file.name,data}
  if(/\.pdf$/i.test(file.name)){
    try{result.text=await pdfText(file)}
    catch{throw new Error('Could not read this PDF. Try an unlocked PDF or export it as text.')}
  }
  return result
}
