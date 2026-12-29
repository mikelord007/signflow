import {createRoot} from 'react-dom/client'
import {Workspace} from './workspace'
import {QuickBar} from './quick-bar'
const root=createRoot(document.getElementById('root')!)
if(window.quickBar){
  document.documentElement.classList.add('barWindow')
  root.render(<QuickBar/>)
}else root.render(<Workspace/>)
