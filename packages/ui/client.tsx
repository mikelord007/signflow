import {createRoot} from 'react-dom/client'
import {Workspace} from './workspace'
import {Ink} from './ink'
import {Mascot} from './mascot'
import {QuickBar} from './quick-bar'
const root=createRoot(document.getElementById('root')!)
if(window.ink){
  document.documentElement.classList.add('inkWindow')
  root.render(<Ink/>)
}else if(window.mascot){
  document.documentElement.classList.add('mascotWindow')
  root.render(<Mascot/>)
}else if(window.quickBar){
  document.documentElement.classList.add('barWindow')
  root.render(<QuickBar/>)
}else {
  document.body.classList.add('sfDesktop')
  root.render(<Workspace/>)
}
