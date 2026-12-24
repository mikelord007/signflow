chrome.action.onClicked.addListener(tab=>chrome.sidePanel.open({windowId:tab.windowId}))
chrome.commands.onCommand.addListener((command,tab)=>{
  if(command==='open-signflow' && tab)chrome.sidePanel.open({windowId:tab.windowId})
})

