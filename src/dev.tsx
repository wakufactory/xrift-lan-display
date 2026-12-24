import { createRoot } from 'react-dom/client'
import { RigidBody } from '@react-three/rapier'
import { DevEnvironment } from '@xrift/world-components/dev'
import { Item } from './Item'

const root = document.getElementById('root')
if (!root) throw new Error('Missing root')

createRoot(root).render(
  <DevEnvironment spawnPosition={[0, 1.6, 2.8]}>
    <color attach="background" args={['#17222b']} />
    <Item />
    <RigidBody type="fixed">
      <mesh position={[0, -0.1, 0]}>
        <boxGeometry args={[20, 0.2, 20]} />
        <meshBasicMaterial color="#354552" />
      </mesh>
    </RigidBody>
  </DevEnvironment>,
)
