document.querySelector('button').onclick=async()=>{
  const status=document.querySelector('[role=status]')
  try{
    const media=await navigator.mediaDevices.getUserMedia({video:true,audio:false})
    media.getTracks().forEach(t=>t.stop())
    status.textContent='Camera off. Close this tab and retry in the panel.'
  }catch{status.textContent='No camera access. Check Chrome permissions and system settings.'}
}
