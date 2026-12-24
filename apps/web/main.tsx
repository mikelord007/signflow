import {createRoot} from 'react-dom/client'
import {Workspace} from '../../packages/ui/workspace'
import {Site} from './site'
createRoot(document.getElementById('root')!).render(<Site><Workspace/></Site>)
