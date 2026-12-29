const openApp=document.querySelector('#review')
const message=document.querySelector('#connection')

async function openReview(){
  openApp.disabled=true
  message.textContent='Checking the review server…'
  try{
    const options={cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)}
    const config=await fetch('./review.json?t='+Date.now(),options)
    const {origin}=await config.json()
    if(!config.ok||!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin))throw Error()
    const health=await fetch(origin+'/review-status',options)
    if(!health.ok||(await health.json()).service!=='singularity-review')throw Error()
    message.textContent='Opening the private workspace…'
    location.assign(origin+'/?open=1#inbox')
  }catch{
    message.textContent='The review server is unreachable. Try again shortly, watch the walkthrough or use the browser playground below.'
  }finally{openApp.disabled=false}
}
openApp.addEventListener('click',openReview)
window.addEventListener('pageshow',()=>{openApp.disabled=false;message.textContent=''})
