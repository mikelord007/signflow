import {createRoot} from 'react-dom/client'
import {Workspace} from '../../packages/ui/workspace'
import {Site} from './site'
import {PhonePage} from '../../packages/ui/phone'
createRoot(document.getElementById('root')!).render(location.pathname==='/phone'?<PhonePage/>:<Site><Workspace/></Site>)
